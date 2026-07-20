import fs from "node:fs/promises";
import path from "node:path";

import { normalizeProfileSettings } from "./profile-store.mjs";

export function createRuntimeSettingsStore(options = {}) {
  const runtimeDir = options.runtimeDir || path.join(process.cwd(), "runtime");
  const fileSystem = options.fs || fs;
  const onWriteQueued = options.onWriteQueued || (() => {});
  const writeQueues = new Map();

  function settingsPath(profileId) {
    return path.join(runtimeDir, "settings", `${profileId}.json`);
  }

  function write(profileId, settings = {}) {
    const previous = writeQueues.get(profileId) || Promise.resolve();
    const current = previous.catch(() => {}).then(async () => {
      const filePath = settingsPath(profileId);
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
      await fileSystem.mkdir(path.dirname(filePath), { recursive: true });
      try {
        await fileSystem.writeFile(tmpPath, `${JSON.stringify(normalizeProfileSettings(settings), null, 2)}\n`, "utf8");
        await fileSystem.rename(tmpPath, filePath);
      } finally {
        await fileSystem.rm(tmpPath, { force: true }).catch(() => {});
      }
    });
    let tracked;
    tracked = current.finally(() => {
      if (writeQueues.get(profileId) === tracked) writeQueues.delete(profileId);
    });
    writeQueues.set(profileId, tracked);
    onWriteQueued(profileId);
    return tracked;
  }

  async function drain(profileId) {
    await (writeQueues.get(profileId) || Promise.resolve());
  }

  return { settingsPath, write, drain };
}
