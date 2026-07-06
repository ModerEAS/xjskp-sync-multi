import fs from "node:fs/promises";
import path from "node:path";

export async function readJsonFileSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    try {
      return {
        ok: true,
        path: filePath,
        data: JSON.parse(raw),
      };
    } catch (err) {
      return {
        ok: false,
        path: filePath,
        errorType: "invalid-json",
        message: err.message,
      };
    }
  } catch (err) {
    return {
      ok: false,
      path: filePath,
      errorType: err.code === "ENOENT" ? "not-found" : "read-error",
      message: err.message,
    };
  }
}

export async function listLogFiles(logDir, options = {}) {
  const limit = Math.max(1, Number(options.limit || 20));
  try {
    const entries = await fs.readdir(logDir, { withFileTypes: true });
    const logs = [];
    for (const entry of entries) {
      if (!entry.isFile() || !/^auto-plant-.*\.log(?:\.gz)?$/i.test(entry.name)) continue;
      const filePath = path.join(logDir, entry.name);
      const stat = await fs.stat(filePath);
      logs.push({
        name: entry.name,
        path: filePath,
        size: stat.size,
        updatedAt: stat.mtime.toISOString(),
      });
    }
    return logs
      .sort((a, b) => b.name.localeCompare(a.name))
      .slice(0, limit);
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

export async function readLogFile(logDir, name, options = {}) {
  if (!/^auto-plant-.*\.log(?:\.gz)?$/i.test(name)) {
    throw new Error("Unsupported log file name");
  }
  const maxBytes = Math.max(1, Number(options.maxBytes || 200_000));
  const filePath = path.join(logDir, name);
  const file = await fs.open(filePath, "r");
  try {
    const stat = await file.stat();
    const start = Math.max(0, stat.size - maxBytes);
    const length = stat.size - start;
    const buffer = Buffer.alloc(length);
    await file.read(buffer, 0, length, start);
    return {
      name,
      path: filePath,
      size: stat.size,
      truncated: start > 0,
      content: buffer.toString("utf8"),
    };
  } finally {
    await file.close();
  }
}
