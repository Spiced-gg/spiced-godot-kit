import type { Io } from "../preflight/cli.js";
export declare const PACK_USAGE = "usage: spiced-dev-tools pack <dir> [--manifest platform.json] [--force] -o out.zip";
/**
 * Runs `pack`. Preflight's findings go to stderr, one line each with its rule
 * ID; the "wrote" line goes to stdout. Exit code: 0 when the zip was written
 * (with --force, even for a build spiced.gg would refuse, after a warning that
 * names every failure); 1 when preflight refuses the build and no zip was
 * written; 2 for a usage error or an input or output that cannot be used.
 */
export declare function packCommand(args: string[], io?: Io): Promise<number>;
