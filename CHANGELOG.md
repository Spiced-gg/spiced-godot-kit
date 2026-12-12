# Changelog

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
