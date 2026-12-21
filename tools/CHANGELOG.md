# Changelog

All notable changes to `@spiced-gg/dev-tools`. This package follows [Semantic Versioning](https://semver.org/) and is tagged `dev-tools-vX.Y.Z`.

Add a line under Unreleased in the same commit as any change a user would notice. `./release.sh bump <version> <task-id>` turns that section into a release.

## [Unreleased]

## [0.1.0] - 2026-12-13

- One command, `spiced-dev-tools`, with `serve`, `preflight` and `pack` (`npx @spiced-gg/dev-tools <command>`).
- Package skeleton: TypeScript build, tests, no runtime dependencies.
- Generated rule and SDK tables in `generated/`, from the public spiced-skills repo.
- Mock SDK (`mock/mock-sdk.js`): every `window.spiced` member in the public SDK table, ported from the Godot kit's mock, with `?guest=1` and `?config=<json>`. Type-checked against `@spiced-gg/sdk-types`.
- Preflight, file-level checks: `index.html` at the root, left-out files and nested archives listed, entry, size and compression limits, case-colliding and duplicate paths, links, reserved names, name endings, path and name lengths, control characters, `..` and absolute paths. Reads a zip in place without extracting it. Ships the generated tables in `generated/`.
- Preflight, HTML and `platform.json` checks: exactly one `<head>` before `<body>` and no unterminated constructs in the entry document; no inline `<script>` (JSON data blocks allowed), no published event-handler attribute, no `javascript:` URL in the published attributes, no `<script src>` off the build, no frame onto another site; `platform.json` keys, bounds, retired keys, size limit and zero bytes. Reads HTML and `platform.json` from a zip in memory.
- Serve: a local server for a build folder that sends spiced.gg's published script policy and the cross-origin isolation headers on every response, injects the mock SDK into `<head>` as an external script (`--no-mock` to leave it out), leaves `?guest=1` and `?config=<json>` on the page URL for the mock, serves `.wasm`, `.pck`, `.data` and `.unityweb` with engine MIME types, binds 127.0.0.1 by default and warns on any other host. The policy is a new generated table, `generated/script-policy.json`.
- Pack: zips a build folder with `index.html` at the root, adding `--manifest` as the root `platform.json`. Gated on preflight: a build spiced.gg would refuse gets no zip and exit 1, unless `--force`, which writes it and names every failure on stderr. The written zip is read back and checked again. Files spiced.gg would leave out are not packed; a file that would compress past the ratio limit is stored.
