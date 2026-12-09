import * as fsPromises from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { createProfileStore } from "../system/profile-store.mjs";

export function makeCredentialProfile(id) {
  return {
    id,
    label: id,
    credentials: {
      CTOKEN: `ct-${id}`,
      PC_USER_ID: id,
      PC_TOKEN: `pc-${id}`,
      BABI_TOKEN: `babi-${id}`,
      OPEN_ID: `open-${id}`,
    },
  };
}

export async function createProfileStoreFixture(options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profile-queue-"));
  let pendingRenameFailures = options.failRenameOnce === true ? 1 : 0;
  let mainWriteBlockEnabled = false;
  let notifyMainWriteStarted;
  let releaseMainWrite;
  const mainWriteStarted = new Promise((resolve) => {
    notifyMainWriteStarted = resolve;
  });
  const mainWriteGate = new Promise((resolve) => {
    releaseMainWrite = resolve;
  });
  const fsImpl = {
    ...fsPromises,
    async writeFile(filePath, data, writeOptions) {
      if (mainWriteBlockEnabled && String(filePath).includes("main.json")) {
        notifyMainWriteStarted();
        await mainWriteGate;
      }
      return fsPromises.writeFile(filePath, data, writeOptions);
    },
    async rename(from, to) {
      if (pendingRenameFailures > 0) {
        pendingRenameFailures -= 1;
        throw Object.assign(new Error("rename failed"), { code: "EIO" });
      }
      return fsPromises.rename(from, to);
    },
  };
  const store = createProfileStore({
    accountsDir: dir,
    protect: (value) => `p:${value}`,
    unprotect: (value) => value.slice(2),
    fs: fsImpl,
  });
  return {
    store,
    dir,
    mainWriteStarted,
    enableMainWriteBlock() {
      mainWriteBlockEnabled = options.blockMainWrite === true;
    },
    armRenameFailure() {
      pendingRenameFailures += 1;
    },
    releaseMainWrite,
    async close() {
      await rm(dir, { recursive: true, force: true });
    },
  };
}
