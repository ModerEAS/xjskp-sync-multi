// 控制台样式架构门禁：令牌文件、加载顺序、已迁移文件不得写死颜色、基础元件必须取令牌。
// 新增样式时：颜色、间距、圆角、阴影一律用 styles-tokens.css 里的令牌；
// 某个样式文件全部改用令牌后，把文件名加进 TOKENIZED_STYLE_FILES。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

const publicDir = path.join(import.meta.dirname, "system", "public");

// 已经迁移到令牌、不得再出现写死颜色的样式文件。每完成一个任务往这里加文件名。
const TOKENIZED_STYLE_FILES = [
  "styles-base.css",
  "styles-dialogs.css",
  "styles-account-layout.css",
  "styles-action-log.css",
  "styles-responsive.css",
  "styles-guard-summary.css",
  "styles-queue-cards.css",
  "styles-queue-cards-detail.css",
  "styles-settings.css",
  "styles-team-orders.css",
];

const REQUIRED_TOKENS = [
  "--bg", "--surface", "--surface-2", "--surface-3", "--surface-sunken",
  "--border", "--border-strong",
  "--text", "--text-2", "--text-3",
  "--accent", "--accent-ink", "--accent-hover", "--accent-soft", "--accent-border",
  "--ok", "--ok-soft", "--ok-border",
  "--warn", "--warn-soft", "--warn-border",
  "--danger", "--danger-soft", "--danger-border",
  "--info", "--info-soft", "--info-border",
  "--space-1", "--space-2", "--space-3", "--space-4", "--space-5", "--space-6",
  "--radius-sm", "--radius-md", "--radius-lg", "--radius-pill",
  "--shadow-sm", "--shadow-md", "--shadow-lg",
  "--text-xs", "--text-sm", "--text-base", "--text-md", "--text-lg", "--text-xl",
  "--text-2xl",
  "--ring", "--font-sans", "--font-mono",
  "--qr-paper",
  "--backdrop",
];

const HARDCODED_COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

function readStyle(name) {
  return readFile(path.join(publicDir, name), "utf8");
}

test("styles.css 先加载令牌文件，再加载基础样式", async () => {
  const styles = await readStyle("styles.css");
  const tokensAt = styles.indexOf('url("./styles-tokens.css")');
  const baseAt = styles.indexOf('url("./styles-base.css")');
  assert.ok(tokensAt >= 0, "styles.css 必须 @import styles-tokens.css");
  assert.ok(baseAt > tokensAt, "令牌文件必须排在 styles-base.css 前面");
});

test("令牌文件定义全部必需令牌", async () => {
  const tokens = await readStyle("styles-tokens.css");
  for (const name of REQUIRED_TOKENS) {
    assert.match(tokens, new RegExp(`${name}\\s*:`), `缺少令牌 ${name}`);
  }
});

test("已迁移的样式文件不再写死颜色", async () => {
  for (const name of TOKENIZED_STYLE_FILES) {
    const css = await readStyle(name);
    css.split("\n").forEach((line, index) => {
      assert.doesNotMatch(line, HARDCODED_COLOR, `${name}:${index + 1} 仍有写死的颜色：${line.trim()}`);
    });
  }
});

test("基础元件的圆角、底色、边框取自令牌", async () => {
  const base = await readStyle("styles-base.css");
  const dialogs = await readStyle("styles-dialogs.css");
  assert.match(base, /button\s*{[^}]*border-radius:\s*var\(--radius-md\)/s);
  assert.match(base, /button\.primary\s*{[^}]*background:\s*var\(--accent\)/s);
  assert.match(base, /\.panel,[\s\S]*?{[^}]*border-radius:\s*var\(--radius-lg\)/);
  assert.match(base, /\.meta-pill,[\s\S]*?{[^}]*border-radius:\s*var\(--radius-pill\)/);
  assert.match(
    dialogs,
    /:where\(input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\)\),[\s\S]*?{[^}]*background:\s*var\(--surface-sunken\)/,
  );
});
