# 2026-06-24 update flower art graph from latest game data

## Goal

Use the safest "path 3" flow to refresh the flower-to-flower-art graph from the latest game package and authenticated read-only game session data.

## Scope

- Add a local default static config resolver that picks the newest `work/g-data.*.text`.
- Add a read-only sync script that:
  - refreshes public game info,
  - calls login and `pack/init`,
  - opens the game websocket only through login and `gs.usr.lazySync`,
  - resolves `mo/zh/data/g-data` from the current resource index,
  - downloads the matching static config to `work/g-data.<version>.text`,
  - writes sanitized evidence to `outputs/latest-static-config-sync.json`.
- Regenerate `work/flower-names.json` and `outputs/flower-art-graph.html`.

## Verification

- `node --test work/static-config-path.test.mjs`
- `npm run check`
- `npm test`
- `npm run sync-config`
- `node work/extract-flower-names.mjs`
- `npm run flower-art-graph`

## Notes

The workspace contains a `.git` directory, but `git status` currently reports that this path is not a valid Git repository, so this run cannot rely on Git for change isolation.
