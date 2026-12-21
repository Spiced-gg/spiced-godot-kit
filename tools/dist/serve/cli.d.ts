import type { Io } from "../preflight/cli.js";
export declare const SERVE_USAGE = "usage: spiced-dev-tools serve <dir> [--host 127.0.0.1] [--port 8060] [--no-mock]";
/**
 * Runs `serve <dir>`. Serves until `signal` aborts (or, with no signal, until
 * Ctrl-C), then resolves 0. Resolves 2 for a usage error, a build folder with
 * no index.html, or a port it cannot listen on. A host that is not a loopback
 * address gets a warning on stderr.
 */
export declare function serveCommand(args: string[], io?: Io, signal?: AbortSignal): Promise<number>;
