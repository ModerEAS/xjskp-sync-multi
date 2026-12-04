// 把 capture-credentials.mjs 抓到的 PC 端凭据写入账号 Profile（DPAPI 加密）。
// 只更新 CTOKEN / PC_USER_ID / PC_TOKEN，保留已有 BABI_TOKEN 与 OPEN_ID。
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createProfileStore } from "./system/profile-store.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const inputPath = path.join(rootDir, "runtime", "tmp", "ego-credentials.json");

const raw = await fs.readFile(inputPath, "utf8").catch(() => "");
if (!raw.trim()) {
  console.error(JSON.stringify({ ok: false, message: `未找到抓取结果：${inputPath}` }));
  process.exitCode = 1;
} else {
  const captured = JSON.parse(raw);
  const store = createProfileStore();
  const profiles = await store.listProfiles();
  if (!profiles.length) {
    console.error(JSON.stringify({ ok: false, message: "没有已导入的账号" }));
    process.exitCode = 1;
  } else {
    const target = profiles.find((item) => item.id === captured.pcUserId) || profiles[0];
    const existing = await store.loadProfileCredentialFields(target.id, [
      "CTOKEN",
      "PC_USER_ID",
      "PC_TOKEN",
      "BABI_TOKEN",
      "OPEN_ID",
    ]);
    await store.importProfile({
      id: target.id,
      label: target.label || "主号",
      credentials: {
        CTOKEN: captured.ctoken || existing.CTOKEN,
        PC_USER_ID: captured.pcUserId || existing.PC_USER_ID,
        PC_TOKEN: captured.pcToken || existing.PC_TOKEN,
        BABI_TOKEN: existing.BABI_TOKEN,
        OPEN_ID: existing.OPEN_ID,
      },
    });
    console.log(JSON.stringify({
      ok: true,
      profile: target.id,
      label: target.label,
      message: "凭据已刷新，请在控制台点「验证账号」确认。",
    }));
    await fs.rm(inputPath, { force: true }).catch(() => {});
  }
}
