import { createHash, randomUUID } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";

import { sanitizeProfileId } from "./profile-store.mjs";
import {
  PROFILE_SETTINGS_CANONICAL_KEYS,
  isCanonicalProfileSettingsId,
  isProfileSettingsEpoch,
  isProfileSettingsRevision,
  normalizeCanonicalProfileSettings,
} from "./profile-settings-protocol.mjs";
import {
  ACTIVE_ALIAS_CODE, assertCanonicalId, backupPathFor, buildJournal, canonicalizeHistoricalId,
  collision, evaluateSource, existsExact, hashText, inventoryContext, isAliasSource, isPlainRecord,
  migrationError, pendingJournalPath, prepareGroupPlan, readJsonStrict, removeExact, safeResolve,
  sortSources, toPublicSource, writeJsonAtomic, writeTextAtomic,
} from "./profile-canonical-migration-internals.mjs";
export function createProfileCanonicalMigration(options = {}) {
  const runtimeSettingsStore = options.runtimeSettingsStore;
  const desiredRunStore = options.desiredRunStore;
  if (typeof runtimeSettingsStore?.runCanonicalMigrationExclusive !== "function") {
    throw new TypeError("runtimeSettingsStore canonical migration support is required");
  }
  if (typeof desiredRunStore?.runCanonicalMigrationExclusive !== "function") {
    throw new TypeError("desiredRunStore canonical migration support is required");
  }

  const fs = options.fs || fsp;
  const runtimeDir = options.runtimeDir || runtimeSettingsStore.runtimeDir;
  if (!path.isAbsolute(runtimeDir || "")) {
    throw new TypeError("An absolute runtimeDir is required for canonical migration");
  }
  const backupDir = options.backupDir
    || path.join(runtimeDir, "system", "canonical-migration-backups");
  if (typeof options.isAliasActive !== "function") {
    throw new TypeError("isAliasActive authority is required for canonical migration");
  }
  const isAliasActive = options.isAliasActive;
  const beforeMigrationStep = options.beforeMigrationStep || (() => {});
  const onMigrationStep = options.onMigrationStep || (() => {});
  const now = options.now || (() => new Date());
  const createMigrationId = options.createMigrationId || randomUUID;
  const discoveryContexts = [
    {
      kind: "runtime",
      directory: path.dirname(runtimeSettingsStore.settingsPath("canonical-inventory-probe")),
    },
    {
      kind: "desired",
      directory: desiredRunStore.dir,
    },
  ];

  async function reconcile(canonicalId) {
    assertCanonicalId(canonicalId);
    return await runtimeSettingsStore.runCanonicalMigrationExclusive(
      canonicalId,
      async (runtimeContext) => await desiredRunStore.runCanonicalMigrationExclusive(
        canonicalId,
        async (desiredContext) => await reconcileLocked(
          canonicalId,
          [runtimeContext, desiredContext],
        ),
      ),
    );
  }

  async function listCanonicalIds() {
    const ids = new Set();
    for (const context of discoveryContexts) {
      let entries;
      try {
        entries = await fs.readdir(context.directory, { withFileTypes: true });
      } catch (error) {
        if (error?.code === "ENOENT") continue;
        throw error;
      }
      for (const entry of entries) {
        if (!entry.name.toLowerCase().endsWith(".json")) continue;
        const rawBase = entry.name.slice(0, -5);
        let sourceId = rawBase;
        try {
          sourceId = decodeURIComponent(rawBase);
        } catch {
          // The raw filename still identifies the fail-closed group.
        }
        const fileCanonicalId = canonicalizeHistoricalId(sourceId);
        if (fileCanonicalId && isCanonicalProfileSettingsId(fileCanonicalId)) {
          ids.add(fileCanonicalId);
        }
        if (context.kind !== "desired" || !entry.isFile()) continue;
        try {
          const parsed = JSON.parse(await fs.readFile(path.join(context.directory, entry.name), "utf8"));
          if (isPlainRecord(parsed) && typeof parsed.profileId === "string") {
            const ownerCanonicalId = canonicalizeHistoricalId(parsed.profileId);
            if (ownerCanonicalId && isCanonicalProfileSettingsId(ownerCanonicalId)) {
              ids.add(ownerCanonicalId);
            }
          }
        } catch {
          // Filename discovery remains authoritative for malformed records.
        }
      }
    }
    return [...ids].sort();
  }

  async function reconcileLocked(canonicalId, contexts) {
    const recovery = await recoverPreparedMigration(canonicalId, contexts);
    if (recovery?.status === "collision") return recovery;
    const recovered = recovery?.recovered === true;
    const sources = sortSources((await Promise.all(
      contexts.map((context) => inventoryContext(fs, context, canonicalId)),
    )).flat());
    const publicSources = sources.map(toPublicSource);

    const invalid = sources.find((source) => source.invalidReason);
    if (invalid) {
      return collision(canonicalId, "invalid-source", publicSources);
    }
    const ownerMismatch = sources.find((source) => (
      source.recordCanonicalId
      && source.fileCanonicalId
      && source.recordCanonicalId !== source.fileCanonicalId
    ));
    if (ownerMismatch) {
      return collision(canonicalId, "owner-mismatch", publicSources);
    }

    let activeAlias = false;
    for (const source of sources.filter((item) => isAliasSource(item, canonicalId))) {
      const aliasId = source.recordProfileId != null && source.recordProfileId !== canonicalId
        ? source.recordProfileId
        : source.sourceId;
      if (await isAliasActive(aliasId, {
        kind: source.kind,
        canonicalId,
        source: toPublicSource(source),
      })) activeAlias = true;
    }
    if (activeAlias) {
      return {
        status: "collision",
        code: ACTIVE_ALIAS_CODE,
        reason: "active-alias",
        canonicalId,
        sources: publicSources,
      };
    }

    const plans = [];
    for (const context of contexts) {
      const group = sources.filter((source) => source.kind === context.kind);
      const prepared = prepareGroupPlan(context, canonicalId, group);
      if (prepared.collision) {
        return collision(canonicalId, prepared.collision, publicSources);
      }
      if (prepared.plan) plans.push(prepared.plan);
    }

    if (plans.length === 0) {
      return {
        status: "clear",
        canonicalId,
        migrated: recovered,
        sources: publicSources,
      };
    }

    const migrationId = createMigrationId();
    const preparedPlans = [];
    let journalPrepared = false;
    try {
      for (const plan of plans) {
        preparedPlans.push(plan);
        await prepareTarget(plan, migrationId);
      }
      const backupSources = preparedPlans.flatMap((plan) => plan.backupSources);
      for (const source of backupSources) await ensureBackup(source, canonicalId);

      const journal = buildJournal({
        migrationId,
        canonicalId,
        plans: preparedPlans,
        createdAt: now().toISOString(),
        runtimeDir,
      });
      await runBefore("journal-write", { canonicalId });
      await writeJsonAtomic(fs, pendingJournalPath(backupDir, canonicalId), journal);
      journalPrepared = true;
      did("journal-prepared", { canonicalId });

      await promotePreparedPlans(preparedPlans);
      await completeJournal(journal);
    } catch (error) {
      for (const plan of preparedPlans) {
        if (plan.createdNormalTarget && !plan.targetVerified) {
          await removeExact(fs, plan.targetPath).catch(() => {});
        }
        if (plan.stagePath && !plan.targetVerified) {
          await removeExact(fs, plan.stagePath).catch(() => {});
        }
        if (plan.stagePath && !journalPrepared) {
          await removeExact(fs, plan.stagePath).catch(() => {});
        }
      }
      throw error;
    }

    return {
      status: "clear",
      canonicalId,
      migrated: true,
      sources: publicSources,
    };
  }

  async function prepareTarget(plan, migrationId) {
    if (!plan.special) {
      if (!plan.exactTarget) {
        await runBefore("target-write", { canonicalId: plan.canonicalId, kind: plan.kind });
        await writeTextAtomic(fs, plan.targetPath, plan.canonicalText);
        plan.createdNormalTarget = true;
      }
      await runBefore("target-verify", { canonicalId: plan.canonicalId, kind: plan.kind });
      await verifyTarget(plan.targetPath, plan.kind, plan.canonicalId, plan.semanticHash);
      plan.targetVerified = true;
      did("target-verified", { canonicalId: plan.canonicalId, kind: plan.kind });
      return plan;
    }

    plan.stagePath = `${plan.targetPath}.${migrationId}.stage`;
    await runBefore("case-stage-write", { canonicalId: plan.canonicalId, kind: plan.kind });
    await writeTextAtomic(fs, plan.stagePath, plan.canonicalText);
    await verifyTarget(plan.stagePath, plan.kind, plan.canonicalId, plan.semanticHash);
    plan.targetVerified = true;
    did("case-stage-verified", { canonicalId: plan.canonicalId, kind: plan.kind });
    return plan;
  }

  async function ensureBackup(source, canonicalId) {
    const backupPath = backupPathFor(backupDir, canonicalId, source);
    source.backupPath = backupPath;
    await runBefore("backup-write", { canonicalId, kind: source.kind });
    if (await existsExact(fs, backupPath)) {
      const existing = await fs.readFile(backupPath, "utf8");
      if (hashText(existing) !== source.contentHash) {
        throw migrationError(
          "PROFILE_CANONICAL_MIGRATION_BACKUP_MISMATCH",
          "Canonical migration backup does not match its source",
        );
      }
    } else {
      await writeTextAtomic(fs, backupPath, source.rawText);
    }
    const verified = await fs.readFile(backupPath, "utf8");
    if (hashText(verified) !== source.contentHash) {
      throw migrationError(
        "PROFILE_CANONICAL_MIGRATION_BACKUP_VERIFY_FAILED",
        "Canonical migration backup verification failed",
      );
    }
    did("backup-verified", { canonicalId, kind: source.kind });
  }

  async function promotePreparedPlans(plans) {
    for (const plan of plans) {
      if (plan.special) {
        await runBefore("case-promote", { canonicalId: plan.canonicalId, kind: plan.kind });
        for (const source of plan.backupSources) {
          await removeExact(fs, source.filePath);
        }
        await fs.rename(plan.stagePath, plan.targetPath);
        await verifyTarget(plan.targetPath, plan.kind, plan.canonicalId, plan.semanticHash);
        did("case-promoted", { canonicalId: plan.canonicalId, kind: plan.kind });
      } else {
        for (const source of plan.backupSources) {
          await removeExact(fs, source.filePath);
        }
      }
    }
  }

  async function recoverPreparedMigration(canonicalId, contexts) {
    const journalPath = pendingJournalPath(backupDir, canonicalId);
    if (!await existsExact(fs, journalPath)) return { recovered: false };
    const journal = await readJsonStrict(fs, journalPath, "PROFILE_CANONICAL_MIGRATION_JOURNAL_INVALID");
    if (
      !isPlainRecord(journal)
      || journal.status !== "prepared"
      || journal.canonicalId !== canonicalId
      || !Array.isArray(journal.targets)
      || !Array.isArray(journal.sources)
    ) {
      throw migrationError(
        "PROFILE_CANONICAL_MIGRATION_JOURNAL_INVALID",
        "Canonical migration journal is invalid",
      );
    }

    const currentSources = sortSources((await Promise.all(
      contexts.map((context) => inventoryContext(fs, context, canonicalId)),
    )).flat());
    const publicSources = currentSources.map(toPublicSource);
    if (currentSources.some((source) => source.invalidReason)) {
      return collision(canonicalId, "invalid-source", publicSources);
    }
    if (currentSources.some((source) => (
      source.recordCanonicalId
      && source.fileCanonicalId
      && source.recordCanonicalId !== source.fileCanonicalId
    ))) {
      return collision(canonicalId, "owner-mismatch", publicSources);
    }
    let activeAlias = false;
    const activeCandidates = [
      ...currentSources.filter((source) => isAliasSource(source, canonicalId)).map((source) => ({
        kind: source.kind,
        sourceId: source.sourceId,
        recordProfileId: source.recordProfileId,
        publicSource: toPublicSource(source),
      })),
      ...journal.sources.map((source) => ({
        kind: source.kind,
        sourceId: source.sourceId,
        recordProfileId: source.recordProfileId || null,
        publicSource: {
          kind: source.kind,
          sourceId: source.sourceId,
          fileName: path.basename(source.source),
          ...(source.recordProfileId ? { recordProfileId: source.recordProfileId } : {}),
        },
      })),
    ];
    const seenActive = new Set();
    for (const source of activeCandidates) {
      const key = `${source.kind}\0${source.sourceId}\0${source.recordProfileId || ""}`;
      if (seenActive.has(key)) continue;
      seenActive.add(key);
      const aliasId = source.recordProfileId != null && source.recordProfileId !== canonicalId
        ? source.recordProfileId
        : source.sourceId;
      if (await isAliasActive(aliasId, {
        kind: source.kind,
        canonicalId,
        source: source.publicSource,
      })) activeAlias = true;
    }
    if (activeAlias) {
      return {
        status: "collision",
        code: ACTIVE_ALIAS_CODE,
        reason: "active-alias",
        canonicalId,
        sources: publicSources,
      };
    }
    for (const target of journal.targets) {
      const hashes = new Set([
        target.semanticHash,
        ...currentSources
          .filter((source) => source.kind === target.kind)
          .map((source) => source.semanticHash),
      ]);
      if (hashes.size > 1) {
        return collision(canonicalId, "semantic-conflict", publicSources);
      }
    }

    const contextByKind = new Map(contexts.map((context) => [context.kind, context]));
    for (const target of journal.targets) {
      const context = contextByKind.get(target.kind);
      if (!context) throw migrationError("PROFILE_CANONICAL_MIGRATION_JOURNAL_INVALID", "Unknown migration target");
      const targetPath = safeResolve(runtimeDir, target.target);
      const stagePath = target.stage ? safeResolve(runtimeDir, target.stage) : null;
      let targetReady = await exactTargetMatches(targetPath, target.kind, canonicalId, target.semanticHash);
      if (!targetReady && stagePath && await existsExact(fs, stagePath)) {
        for (const source of journal.sources.filter((item) => item.kind === target.kind)) {
          await removeExact(fs, safeResolve(runtimeDir, source.source));
        }
        await fs.rename(stagePath, targetPath);
        targetReady = await exactTargetMatches(targetPath, target.kind, canonicalId, target.semanticHash);
      }
      if (!targetReady) {
        const backup = journal.sources.find((item) => item.kind === target.kind);
        if (!backup) throw migrationError("PROFILE_CANONICAL_MIGRATION_RECOVERY_FAILED", "No migration backup is available");
        const backupPath = safeResolve(runtimeDir, backup.backup);
        const backupText = await fs.readFile(backupPath, "utf8");
        if (hashText(backupText) !== backup.contentHash) {
          throw migrationError("PROFILE_CANONICAL_MIGRATION_BACKUP_MISMATCH", "Migration backup is corrupt");
        }
        const evaluatedBackup = evaluateSource(target.kind, canonicalId, backupText);
        if (evaluatedBackup.invalidReason || evaluatedBackup.semanticHash !== target.semanticHash) {
          throw migrationError("PROFILE_CANONICAL_MIGRATION_BACKUP_MISMATCH", "Migration backup is invalid");
        }
        await writeTextAtomic(
          fs,
          targetPath,
          `${JSON.stringify(evaluatedBackup.canonicalValue, null, 2)}\n`,
        );
        targetReady = await exactTargetMatches(targetPath, target.kind, canonicalId, target.semanticHash);
      }
      if (!targetReady) {
        throw migrationError("PROFILE_CANONICAL_MIGRATION_RECOVERY_FAILED", "Migration target recovery failed");
      }

      for (const source of journal.sources.filter((item) => item.kind === target.kind)) {
        const backupPath = safeResolve(runtimeDir, source.backup);
        const backupText = await fs.readFile(backupPath, "utf8");
        if (hashText(backupText) !== source.contentHash) {
          throw migrationError("PROFILE_CANONICAL_MIGRATION_BACKUP_MISMATCH", "Migration backup is corrupt");
        }
        await removeExact(fs, safeResolve(runtimeDir, source.source));
      }
    }
    await completeJournal(journal);
    return { recovered: true };
  }

  async function completeJournal(journal) {
    await runBefore("journal-complete", { canonicalId: journal.canonicalId });
    const timestamp = journal.createdAt;
    for (const source of journal.sources) {
      const sourceHash = hashText(`${source.kind}\0${source.source}`).slice(0, 16);
      const completedPath = path.join(
        backupDir,
        "records",
        encodeURIComponent(journal.canonicalId),
        `${journal.migrationId}-${sourceHash}.json`,
      );
      const completed = {
        version: 1,
        kind: source.kind,
        canonicalId: journal.canonicalId,
        sourceRelativePath: source.source,
        backupRelativePath: source.backup,
        status: "complete",
        timestamp,
      };
      if (!await existsExact(fs, completedPath)) {
        await writeJsonAtomic(fs, completedPath, completed);
      } else {
        const existing = await readJsonStrict(
          fs,
          completedPath,
          "PROFILE_CANONICAL_MIGRATION_JOURNAL_INVALID",
        );
        if (JSON.stringify(existing) !== JSON.stringify(completed)) {
          throw migrationError(
            "PROFILE_CANONICAL_MIGRATION_JOURNAL_INVALID",
            "Completed canonical migration record does not match the pending journal",
          );
        }
      }
    }
    await removeExact(fs, pendingJournalPath(backupDir, journal.canonicalId));
  }

  async function verifyTarget(filePath, kind, canonicalId, semanticHash) {
    const text = await fs.readFile(filePath, "utf8");
    const evaluated = evaluateSource(kind, canonicalId, text);
    if (
      evaluated.invalidReason
      || evaluated.semanticHash !== semanticHash
      || (kind === "desired" && evaluated.recordProfileId !== canonicalId)
      || (kind === "runtime" && evaluated.recordProfileId && evaluated.recordProfileId !== canonicalId)
    ) {
      throw migrationError(
        "PROFILE_CANONICAL_MIGRATION_TARGET_VERIFY_FAILED",
        "Canonical migration target verification failed",
      );
    }
  }

  async function exactTargetMatches(filePath, kind, canonicalId, semanticHash) {
    if (!await existsExact(fs, filePath)) return false;
    try {
      await verifyTarget(filePath, kind, canonicalId, semanticHash);
      return true;
    } catch {
      return false;
    }
  }

  async function runBefore(step, context) {
    await beforeMigrationStep(step, context);
  }

  function did(step, context) {
    onMigrationStep(step, context);
  }

  return { reconcile, listCanonicalIds };
}
