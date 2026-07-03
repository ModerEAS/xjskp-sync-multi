import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("system UI renders flower rack target from the current profile and ignores stale save responses", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");
  const index = await readFile("work/system/public/index.html", "utf8");

  assert.match(app, /QUEUE_MODULE_GROUPS/);
  assert.match(index, /data-queue-tab/);
  assert.match(app, /function renderFlowerRackQueueCard\(/);
  assert.match(app, /profile\?\.settings\?\.flowerRackTargetArtId/);
  assert.match(app, /flowerRackTargetSelect/);
  assert.match(app, /updateProfileSettings\(\s*\{\s*flowerRackTargetArtId/s);
  assert.match(app, /const profileId = profile\.id/);
  assert.match(app, /state\.selectedProfileId !== profileId/);
});

test("system UI shows server before level, formats progress, and avoids duplicated flower rack notes", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");
  const styles = await readFile("work/system/public/styles.css", "utf8");

  assert.match(app, /serverText/);
  assert.match(app, /formatAccountLevelProgress/);
  assert.match(app, /formatWanNumber/);
  assert.match(app, /renderQueueNote\(row\?\.rule/);
  assert.doesNotMatch(app, /shortenRule\(row\.rule\)/);
  assert.match(styles, /queue-layout-secondary-5[\s\S]*grid-column:\s*span 6/);
  assert.match(styles, /queue-layout-secondary-6[\s\S]*queue-layout-secondary-7[\s\S]*grid-column:\s*span 3/);
});
