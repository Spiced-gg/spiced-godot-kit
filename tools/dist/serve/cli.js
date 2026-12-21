import { BuildFolderError, DEFAULT_HOST, DEFAULT_PORT, serve } from "./index.js";
const defaultIo = {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
};
export const SERVE_USAGE = `usage: spiced-dev-tools serve <dir> [--host ${DEFAULT_HOST}] [--port ${DEFAULT_PORT}] [--no-mock]`;
function parse(args) {
    let root;
    let host = DEFAULT_HOST;
    let port = DEFAULT_PORT;
    let mock = true;
    for (let i = 0; i < args.length; i++) {
        const a = args[i] ?? "";
        if (a === "--no-mock")
            mock = false;
        else if (a === "--host" || a === "--port") {
            const v = args[++i];
            if (v === undefined || v === "")
                return `${a} needs a value`;
            if (a === "--host")
                host = v;
            else {
                if (!/^\d+$/.test(v) || Number(v) > 65535)
                    return `--port must be a whole number from 0 to 65535, not ${v}`;
                port = Number(v);
            }
        }
        else if (a.startsWith("-"))
            return `unknown option ${a}`;
        else if (root === undefined)
            root = a;
        else
            return `one build folder only (got ${root} and ${a})`;
    }
    if (root === undefined)
        return "no build folder given";
    return { root, host, port, mock };
}
/**
 * Runs `serve <dir>`. Serves until `signal` aborts (or, with no signal, until
 * Ctrl-C), then resolves 0. Resolves 2 for a usage error, a build folder with
 * no index.html, or a port it cannot listen on. A host that is not a loopback
 * address gets a warning on stderr.
 */
export async function serveCommand(args, io = defaultIo, signal) {
    const opts = parse(args);
    if (typeof opts === "string") {
        io.err(`serve: ${opts}`);
        io.err(SERVE_USAGE);
        return 2;
    }
    let running;
    try {
        running = await serve(opts, io);
    }
    catch (e) {
        if (e instanceof BuildFolderError)
            io.err(`serve: ${e.message}`);
        else
            io.err(`serve: cannot listen on ${opts.host}:${opts.port}: ${e instanceof Error ? e.message : String(e)}`);
        return 2;
    }
    io.out(`serving ${opts.root} at ${running.url} (${opts.mock ? "mock SDK on" : "no SDK"})`);
    if (opts.mock)
        io.out("add ?guest=1 to play signed out, ?config=<json> for a remote config; this is a mock, not the real SDK");
    await new Promise((done) => {
        if (signal !== undefined) {
            if (signal.aborted)
                return done();
            signal.addEventListener("abort", () => done(), { once: true });
        }
        else
            process.once("SIGINT", () => done());
    });
    await running.close();
    return 0;
}
