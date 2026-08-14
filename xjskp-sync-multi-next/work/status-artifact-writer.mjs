import fs from "node:fs";

function sleepSync(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function isRetryableRenameError(err) {
  return err?.code === "EPERM" || err?.code === "EBUSY" || err?.code === "EACCES";
}

export function writeStatusArtifacts(files, options = {}) {
  const fsModule = options.fsModule || fs;
  const maxRetries = Math.max(1, Math.floor(options.maxRetries ?? 5));
  const retryDelayMs = Math.max(0, Math.floor(options.retryDelayMs ?? 50));
  const results = [];

  for (const file of files) {
    const tmpPath = `${file.path}.tmp`;
    let attempts = 0;
    let lastError = null;
    try {
      fsModule.writeFileSync(tmpPath, file.content, "utf8");
      while (attempts < maxRetries) {
        attempts++;
        try {
          fsModule.renameSync(tmpPath, file.path);
          lastError = null;
          break;
        } catch (err) {
          lastError = err;
          if (!isRetryableRenameError(err) || attempts >= maxRetries) {
            break;
          }
          sleepSync(retryDelayMs);
        }
      }
    } catch (err) {
      lastError = err;
    }

    if (lastError) {
      results.push({
        path: file.path,
        ok: false,
        attempts: Math.max(attempts, 1),
        errorCode: lastError.code || null,
        errorMessage: lastError.message,
      });
      continue;
    }

    results.push({
      path: file.path,
      ok: true,
      attempts: Math.max(attempts, 1),
    });
  }

  return results;
}
