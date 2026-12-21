# spiced-godot-kit

Free tools for shipping a Godot 4 game to the web, from the
[spiced.gg](https://spiced.gg/developers) developer docs and spiced.gg's Godot web
tutorial series [on YouTube](https://www.youtube.com/playlist?list=PLCZmw3nGOlUA) (hosted by Spicy,
the spiced.gg mascot). Most of it works on any host; the SDK parts need spiced.gg or
the included mock.

| What | Where | What it's for |
| --- | --- | --- |
| Custom web shell | `godot/shell/` | Godot's stock shell boots from an inline script, which a strict host blocks: a black screen, or a refused upload on spiced.gg. This one has none. |
| Shell export plugin | `godot/addons/spiced_shell/` | Godot's export doesn't copy `boot.js` next to `index.html`. The plugin does. |
| Web export preset | `godot/export_presets.cfg` | Threads off, custom shell on. |
| `JsAwait` | `godot/spiced/js_await.gd` | `await` a JavaScript Promise in GDScript, without the callback that silently never fires. |
| Example project | `godot/` | Saves (local + cloud), leaderboard, remote config, events, anti-cheat logging, guest play. With a self-test. |
| Local test server | `tools/` (`serve`) | Serves your export with spiced.gg's security headers and a mock SDK. |
| Build checker | `tools/` (`preflight`) | Checks an export folder or zip against the public spiced.gg upload rules that can be checked locally. |
| Packer | `tools/` (`pack`) | Zips an export with `index.html` at the root, plus `platform.json`, after a passing preflight. |
| Examples | `examples/` | `platform.json` with remote-config keys, an anti-cheat manifest. |
| Templates | `templates/` | Scope card, playtest notes, five-beat gameplay short. |

**Strict hosts:** a host is strict when its Content Security Policy blocks inline
scripts, such as spiced.gg, or your own server sending
`Content-Security-Policy: script-src 'self'`. On a host without a strict CSP the
stock Godot shell works and this shell is optional.

## Requirements

- Godot 4.7 or later, with the Web export templates installed. Tested on Godot 4.7.2
  stable and 4.8 stable (Compatibility renderer, single-threaded web export). The
  example project targets 4.7; 4.8 upgrades it on open.
- Node 22 or later for the tools. Nothing to install: `tools/` is a pinned copy of
  [`@spiced-gg/dev-tools`](https://www.npmjs.com/package/@spiced-gg/dev-tools)
  0.1.0, recorded in `tools/PIN.json`, and runs with Node alone.
- Tested in Chromium and in Safari 27.3 on macOS (2026-12-21): the example's
  self-test passes 20 of 20, signed in and as a guest, with 0 console errors.

## Quick start: use the shell in your own project

1. Copy `godot/shell/`, `godot/addons/spiced_shell/` and `godot/spiced/` to the root
   of your project, so you get `res://shell/`, `res://addons/spiced_shell/` and
   `res://spiced/`. The plugin and the export setting expect those paths. `spiced/`
   holds `JsAwait` for the SDK calls below; the shell doesn't need it.
2. Project > Project Settings > Plugins: enable **Spiced Web Shell**.
3. Project > Export > Web:
   - **Custom HTML Shell**: `res://shell/index.html`
   - **Thread Support**: off (unless you really need threads; see below)
4. Export, and check that `boot.js` sits next to `index.html` in the export folder.
   The plugin copies only `boot.js`. Copy any other files your shell needs by hand.

No plugin? Copy `shell/boot.js` into the export folder by hand after every export.
Exporting without it gives `Refused to execute script ... MIME type` in the console,
which looks like a server problem but is a missing file.

**Threads:** a threaded web export needs the host to send cross-origin isolation
headers (COOP and COEP). spiced.gg sends them for every game, but its play page uses
an embedder policy (`credentialless`) that Safari and every iPhone/iPad browser (all
WebKit) don't support, so a threaded build won't run there. Many other hosts don't
send the headers at all, so single-threaded is the safe default. This shell has no
service-worker fallback.

## Quick start: the example project

Run these from the repo root:

```sh
mkdir -p build
godot --path godot --headless --import    # a fresh clone has no class cache yet
godot --path godot --headless --export-release "Web" ../build/index.html   # path is relative to godot/
ls build/boot.js                          # the shell plugin copies it; no boot.js, no game
node tools/dist/cli.js preflight build    # 0 errors, 0 warnings before you upload
node tools/dist/cli.js serve build
# open http://127.0.0.1:8060/?selftest=1 and watch the browser console:
# one line per SDK call, then "SELFTEST 20 of 20 passing". Add &guest=1 to
# check the signed-out answers. The self-test only runs against this mock SDK,
# never on spiced.gg.
```

Flags for the local server's mock SDK: `?guest=1` plays signed out,
`?config=` plus URL-encoded JSON pretends a remote config is published. Run with
`--no-mock` to see how the game behaves on a host without the SDK. Use
`--export-debug` while developing: release builds don't print GDScript errors.
`serve` binds to 127.0.0.1, port 8060, by default (`--host`, `--port`) and warns
when the host is not a loopback address.

**In CI:** Godot's headless import and export exit 0 even when a script fails to
parse, so search the output for `SCRIPT ERROR` and `Parse Error` rather than trust
the exit code. The other way round, Godot 4.8 stable's first `--import` of a fresh
clone can crash on exit (signal 11) after the import has finished; run it again and
it exits 0.

## Talking to the spiced.gg SDK from GDScript

On spiced.gg the platform adds `window.spiced` to your page. Every call returns a
Promise, so pair it with `JsAwait`:

```gdscript
var spiced: JavaScriptObject

func _ready() -> void:
    if not OS.has_feature("web"):
        return
    # Check first: get_interface logs an error for a missing interface.
    if _truthy(JavaScriptBridge.eval("typeof window.spiced === 'object' && window.spiced !== null", true)):
        spiced = JavaScriptBridge.get_interface("spiced")
    if spiced == null:
        return  # another host: fall back to local saves
    var r: Array = await JsAwait.new().run(spiced.load())
    if r[0] and r[1] != null:
        print("cloud save: ", JSON.parse_string(str(r[1])))

# eval can hand back a bool or an int, and `1 == true` is an error in GDScript.
static func _truthy(v) -> bool:
    if v is bool:
        return v
    if v is int or v is float:
        return v != 0
    return false
```

Things the example handles that are easy to miss:

- Signed-out players can play, but `load`, `save`, `getUser`, `submitScore`,
  `getScores`, `getItems`, `getAchievements` and `getIdentityToken` reject with
  `code: 'no_session'`. `unlockAchievement` never rejects; signed out it resolves
  `{ unlocked: false }`.
  Always keep a local save too.
- Rejections carry `status` and `code` (`no_session`, `save_too_large`,
  `request_failed`, `rate_limited`, `network`, `config_unavailable`). Branch on
  `code`, not the message. When `r[0]` is false, `r[1]` is
  `{"message": String, "code": String, "status": int}`, so check `r[1]["code"]`.
- `submitScore` takes whole numbers only. Submit once, when the run ends, not from
  `_process`.
- `getConfig()` resolves to `{ version: 0, config: {} }` until you publish a config.
  Keep your own defaults and only override keys you know. Remote config keys must
  be declared in `platform.json`.
- `reportEvent()` is local and synchronous; its log goes up with the next
  `submitScore`. Every action you report must be in your anti-cheat manifest. The
  manifest isn't part of the upload: paste it (like `examples/anti-cheat.json`) into
  the Anti-cheat tab on your game's page in the developer dashboard.
- Objects and arrays come back as `JavaScriptObject`; `JsAwait.to_variant()` turns
  them into Dictionaries and Arrays. Booleans from `JavaScriptBridge.eval` can come
  back as ints, so compare loosely.

**Platform limits:** a round's event log holds at most 2,000 entries or 64 KB. Past
that the SDK drops the whole log and submits the score unverified rather than
refusing it. `submitScore` ends the round. Log per checkpoint or per level, not per
frame, and submit once per round.

The full API is in the [spiced.gg developer docs](https://spiced.gg/developers/docs).

## Uploading

```sh
node tools/dist/cli.js pack build --manifest examples/platform.json -o my-game.zip
```

`pack` runs `preflight` first and writes no zip if spiced.gg would refuse the build.
Files spiced.gg would leave out are not packed, and each is named. `preflight` does
not check that `boot.js` is in the export, so check that yourself (see above).
A zip that passes is still not an upload: only spiced.gg decides what it accepts.

`tools/` is a byte copy of the published package, and CI fails if it differs
(`node scripts/pin-check.mjs`). Don't edit it; take a newer kit release instead.

## Licences

- Code (`godot/`, `tools/`, `examples/`): MIT, see `LICENSE`.
- Templates (`templates/`): CC0, see `templates/LICENSE`.
- The web shell is derived from Godot Engine's web shell (MIT), see `NOTICE.md`.
- "Spiced", "spiced.gg", Spicy and their logos are not covered by these licences.

Issues and pull requests welcome.
