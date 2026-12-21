# @spiced-gg/dev-tools

Local tools for building browser games for [spiced.gg](https://spiced.gg): a local server with spiced.gg's headers and a mock SDK, a build checker (`preflight`) and a zip packer (`pack`).

## Use

One command, `spiced-dev-tools`, with three subcommands. Run it without installing anything:

```sh
npx @spiced-gg/dev-tools preflight path/to/build
npx @spiced-gg/dev-tools serve path/to/build
npx @spiced-gg/dev-tools pack path/to/build -o game.zip
```

or install it in a project (`npm install --save-dev @spiced-gg/dev-tools`) and run `npx spiced-dev-tools <command>`. Run it with no command to print the usage.

Requires Node 22 or later. No runtime dependencies.

## Mock SDK

`mock/mock-sdk.js` is a local stand-in for `window.spiced`, for testing a game on your own machine. It is not the real SDK and never belongs in a build: spiced.gg injects the real one when you upload. It covers every member of the public SDK table and is type-checked against `@spiced-gg/sdk-types`. Add `?guest=1` to the page URL to play signed out, and `?config=<json>` to pretend a remote config is published. Where the public docs are silent, the mock's choice is marked `GUESS` in the file.

## Serve

`serve <dir>` serves a build folder on your machine the way spiced.gg serves it. Every response carries the script policy spiced.gg runs every game under, exactly as the public docs publish it (`script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval' blob:`, so an inline script is blocked here as it is there), and the cross-origin isolation headers (`Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`). It puts the mock SDK at the top of `index.html`'s `<head>` as a `<script src>` served by the tool itself, where spiced.gg puts the real SDK; `--no-mock` leaves it out, so you see the page as any other host would show it. Query flags such as `?guest=1` and `?config=<json>` stay on the page URL for the mock to read. `.wasm`, `.pck`, `.data` and `.unityweb` files get the types engines expect.

It listens on 127.0.0.1, port 8060, by default (`--host`, `--port`), and warns when the host is not a loopback address, because then anyone who can reach your machine can load the build. It is a local test server, not the platform: it serves every file in the folder, including ones spiced.gg would leave out, so run `preflight` too.

## Preflight

`preflight` checks a build folder or zip against the public spiced.gg upload rules that can be checked on your machine. The file-level checks are in place: `index.html` at the root, the served-extension list (files that would be left out are listed as warnings, as are archives inside the archive), the entry and size limits and the compression ratio, paths that differ only in case or resolve to the same path, symlinks and hard links, Windows reserved names, names ending in a space or a dot, path and name lengths, control characters, `..` and absolute paths. It also reads every HTML file and the root `platform.json`: the entry document must have exactly one `<head>`, before `<body>`, with no unterminated comment, tag, script element, CDATA section or declaration; no HTML file may have an inline `<script>` (a `<script type="application/json">` data block is fine), an event-handler attribute from the published list, a `javascript:` URL in the published attributes, a `<script src>` that is absolute, `//`, `data:` or `blob:`, or an `<iframe>` or `<frame>` onto another site; and `platform.json` must not be empty or over its size limit, and must hold only the published keys, with values in their bounds and no retired key. A zip is read in place and never extracted: the few files it reads are inflated in memory. A file it cannot read is listed as a warning, not passed. Each finding is one line with its rule ID. The exit code is 0 only when nothing would be refused. Preflight does not check for store, payment, ad, card-field or miner content: spiced.gg checks that at upload, and the public docs give no list to check it against.

Every number and list it checks comes from the tables in `generated/`, which are generated from the public spiced.gg developer docs. Where they differ, the docs win.

## Pack

`pack <dir> [--manifest platform.json] [--force] -o out.zip` zips a build folder with `index.html` at the root of the zip, and puts `platform.json` at the root if you pass `--manifest` (it replaces any `platform.json` already in the folder). It runs `preflight` on the build first. If spiced.gg would refuse it, `pack` writes no zip and exits 1. `--force` writes the zip anyway, exits 0, and prints a warning on stderr that names every failure by rule ID. Then it reads the written zip back and checks it again, because some limits (the zip's own size, each file's compression ratio) only show in a zip; a zip that fails that check is removed unless you passed `--force`.

Files spiced.gg would leave out (an extension it does not serve, an archive inside the archive) are not packed, and each is named on stdout. Symlinks are never followed. A file that would compress past the platform's compression ratio limit is stored uncompressed instead. A zip that passes is still not an upload: only spiced.gg decides what it accepts.

## License

MIT, copyright Kinetic Flux, LLC. See [LICENSE](LICENSE).
