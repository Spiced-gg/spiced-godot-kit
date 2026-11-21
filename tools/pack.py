#!/usr/bin/env python3
"""Zip a Godot web export so it uploads cleanly to spiced.gg (or itch.io).

    python3 tools/pack.py build/ --manifest examples/platform.json -o my-game.zip

- puts index.html at the root of the zip (the most common reason uploads fail)
- adds platform.json at the root if you pass --manifest
- leaves out what a host skips, refuses, or shouldn't get: dotfiles and dot-folders,
  source maps (.map), Godot's .import and .uid files, .zip archives (such as an old
  pack), symlinks (never followed), the output zip itself, and the build's own
  platform.json when --manifest replaces it
- refuses if index.html loads boot.js and boot.js is missing

Python 3.8+, standard library only.
"""
import argparse
import json
import pathlib
import sys
import zipfile

SKIP_SUFFIXES = {".map", ".import", ".uid", ".zip"}  # compared lowercase


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("build", help="export folder that contains index.html")
    ap.add_argument("--manifest", help="platform.json to add at the zip root")
    ap.add_argument("-o", "--output", default="build.zip")
    args = ap.parse_args()

    root = pathlib.Path(args.build).resolve()
    index = root / "index.html"
    if not index.is_file():
        print(f"error: {index} not found. Export to this folder first.", file=sys.stderr)
        return 1
    if 'src="boot.js"' in index.read_text(encoding="utf-8", errors="replace") and not (root / "boot.js").is_file():
        print("error: index.html loads boot.js but it isn't in the export. Enable the Spiced Web Shell plugin, or copy shell/boot.js in.", file=sys.stderr)
        return 1

    manifest = None
    if args.manifest:
        manifest = pathlib.Path(args.manifest)
        try:
            json.loads(manifest.read_text(encoding="utf-8"))  # fail early on bad JSON
        except (OSError, ValueError) as e:  # ValueError covers JSON and UTF-8 errors
            print(f"error: --manifest {manifest}: {e}", file=sys.stderr)
            return 1

    out = pathlib.Path(args.output).resolve()
    count = 0
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for path in sorted(root.rglob("*")):
            rel = path.relative_to(root)
            if path.is_symlink() or path.is_dir() or path == out:
                continue
            if any(p.startswith(".") for p in rel.parts) or path.suffix.lower() in SKIP_SUFFIXES:
                continue
            if rel.as_posix() == "platform.json" and manifest:
                continue
            z.write(path, rel.as_posix())
            count += 1
        if manifest:
            z.write(manifest, "platform.json")
            count += 1
    print(f"wrote {out} ({count} files, {out.stat().st_size / 1_048_576:.1f} MB). index.html is at the root.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
