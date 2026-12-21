import { formatFinding } from "../preflight/index.js";
import { pack } from "./index.js";
const defaultIo = {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
};
export const PACK_USAGE = "usage: spiced-dev-tools pack <dir> [--manifest platform.json] [--force] -o out.zip";
function parse(args) {
    let dir;
    let out;
    let manifest;
    let force = false;
    for (let i = 0; i < args.length; i++) {
        const a = args[i] ?? "";
        if (a === "--force")
            force = true;
        else if (a === "-o" || a === "--output" || a === "--manifest") {
            const v = args[++i];
            if (v === undefined || v === "")
                return `${a} needs a value`;
            if (a === "--manifest")
                manifest = v;
            else
                out = v;
        }
        else if (a.startsWith("-"))
            return `unknown option ${a}`;
        else if (dir === undefined)
            dir = a;
        else
            return `one build folder only (got ${dir} and ${a})`;
    }
    if (dir === undefined)
        return "no build folder given";
    if (out === undefined)
        return "no output zip given (-o out.zip)";
    return manifest === undefined ? { dir, out, force } : { dir, out, manifest, force };
}
/**
 * Runs `pack`. Preflight's findings go to stderr, one line each with its rule
 * ID; the "wrote" line goes to stdout. Exit code: 0 when the zip was written
 * (with --force, even for a build spiced.gg would refuse, after a warning that
 * names every failure); 1 when preflight refuses the build and no zip was
 * written; 2 for a usage error or an input or output that cannot be used.
 */
export async function packCommand(args, io = defaultIo) {
    const opts = parse(args);
    if (typeof opts === "string") {
        io.err(`pack: ${opts}`);
        io.err(PACK_USAGE);
        return 2;
    }
    let r;
    try {
        r = await pack(opts);
    }
    catch (e) {
        io.err(`pack: ${e instanceof Error ? e.message : String(e)}`);
        return 2;
    }
    for (const f of r.findings)
        io.err(formatFinding(f));
    for (const f of r.failures.filter((x) => !r.findings.includes(x)))
        io.err(`${formatFinding(f)} (in the written zip)`);
    if (!r.written) {
        io.err(`pack: spiced.gg would refuse this build (${r.failures.length} error(s)), so no zip was written; fix them, or pass --force to write it anyway`);
        return 1;
    }
    if (r.failures.length > 0) {
        io.err(`pack: warning: --force: wrote ${r.out} although spiced.gg would refuse it, for ${r.failures.length} failure(s):`);
        for (const f of r.failures)
            io.err(`pack: warning:   ${formatFinding(f)}`);
    }
    for (const p of r.dropped)
        io.out(`left out ${p}: spiced.gg would not serve it`);
    for (const p of r.storedForRatio)
        io.out(`stored ${p} uncompressed, to stay within the compression ratio limit`);
    io.out(`wrote ${r.out} (${r.files.length} files, ${(r.bytes / 1_048_576).toFixed(1)} MB).${r.files.includes("index.html") ? " index.html is at the root." : ""}`);
    return 0;
}
