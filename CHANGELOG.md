# Changelog

## 0.2.0 (unreleased)

**Breaking: the tools need Node 22 or later instead of Python.** `tools/serve.py`,
`tools/pack.py` and `tools/mock-sdk.js` are gone. `tools/` now carries
`@spiced-gg/dev-tools` 0.1.0, a byte copy of the published npm package recorded in
`tools/PIN.json`, and runs with Node alone (nothing to install). Commands change:

| 0.1.x | 0.2.0 |
| --- | --- |
| `python3 tools/serve.py build` | `node tools/dist/cli.js serve build` |
| `python3 tools/pack.py build --manifest examples/platform.json -o my-game.zip` | `node tools/dist/cli.js pack build --manifest examples/platform.json -o my-game.zip` |
| (warnings printed by `serve.py` at start) | `node tools/dist/cli.js preflight build` |

- `preflight` checks the full set of public spiced.gg upload rules that can be
  checked locally (file types, sizes and counts, paths, the HTML rules,
  `platform.json`), where `serve.py` checked only the `<head>`, inline scripts,
  `on*` attributes and `boot.js`.
- `pack` runs `preflight` first and writes no zip when spiced.gg would refuse the
  build (`--force` overrides). It leaves out files spiced.gg would not serve, by
  the published extension list, where `pack.py` left out dotfiles, `.map`,
  `.import`, `.uid` and `.zip` files.
- `serve` no longer prints upload warnings when it starts; run `preflight`.
- Neither `preflight` nor `pack` checks that `boot.js` is in the export, as
  `serve.py` and `pack.py` did. The README's quick start checks for it.
- CI: `scripts/pin-check.mjs` fails when `tools/` differs from the published
  package by a byte.

Mock SDK behaviour that differs from 0.1.1:

- `save('')`, or a save that serialises to nothing, now rejects with
  `request_failed`, status 400 (the docs say an empty save is refused). 0.1.1
  stored it.
- `purchaseItem` logs the item and currency it was called with. It still
  resolves and starts no purchase.

Everything else is unchanged, including every rejection code and status the
example relies on: 0.1.1's 9-check `?selftest=1` gave the same results on 0.1.1's
mock and on this one, signed in and as a guest.

Example and testing:

- `?selftest=1` now calls all 20 public SDK members, one check each, and ends
  with `SELFTEST N of 20 passing`. With `&guest=1` each check expects the
  documented signed-out answer. The run itself still goes through the game's own
  code (three grabs, then End run submits the score).
- Tested on Godot 4.8 stable as well as 4.7.2: both exports pass `preflight` with
  0 errors and 0 warnings, and the self-test passes 20 of 20 in headless
  Chromium, signed in and as a guest, with 0 console errors.
- The self-test also puts its results on the page as JSON in
  `<pre id="selftest-report" data-done>`, the format the JS kits use, so one
  browser runner reads every kit. The `SELFTEST` console lines are unchanged.
- Tested in Safari 27.3 on macOS (2026-12-21): 20 of 20, signed in and as a guest,
  with 0 console errors.

## 0.1.1 (2026-12-07)

- Mock SDK: adds consumeItem, getAchievements and unlockAchievement, which
  spiced.gg added after 0.1.0. Achievements unlock locally on first call;
  consumeItem rejects because the mock holds no items.

## 0.1.0 (2026-11-21)

First release. Tested on Godot 4.7.2 stable and 4.8-dev7 (Compatibility renderer,
single-threaded web export) in Chromium.

- Custom web shell with no inline script (`godot/shell/`). A threaded build served
  without cross-origin isolation names the missing features on the page and in the
  console, as Godot's stock shell does, instead of hanging at 100%.
- Spiced Web Shell export plugin: on web export, copies only `boot.js` next to
  `index.html`.
- `JsAwait`: await JavaScript Promises from GDScript. A rejection comes back with
  its message, code and status.
- Example project covering saves, leaderboards, remote config, events, anti-cheat
  logging and guest play, with a `?selftest=1` mode that runs only against the mock
  SDK.
- `tools/serve.py` (local server with spiced.gg's headers and a mock SDK) and
  `tools/pack.py` (upload-ready zip).
- Templates: scope card, playtest notes, five-beat gameplay short.
