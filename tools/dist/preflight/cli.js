// The `preflight` command's handler. The package's single `bin` (SK-011)
// dispatches `spiced-dev-tools preflight <dir|zip>` here.
import { formatFinding, preflight } from "./index.js";
const defaultIo = {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
};
export const PREFLIGHT_USAGE = "usage: spiced-dev-tools preflight <dir|zip>";
/**
 * Runs `preflight <dir|zip>`. Findings go to stdout, one line each with its
 * rule ID; the summary goes to stderr. Exit code: 0 when nothing would be
 * refused (left-out files alone do not fail), 1 when something would be,
 * 2 for a usage error or an input that cannot be read.
 */
export async function preflightCommand(args, io = defaultIo) {
    if (args.length !== 1 || args[0] === undefined || args[0].startsWith("-")) {
        io.err(PREFLIGHT_USAGE);
        return 2;
    }
    let result;
    try {
        result = await preflight(args[0]);
    }
    catch (e) {
        io.err(`preflight: cannot read ${args[0]}: ${e instanceof Error ? e.message : String(e)}`);
        return 2;
    }
    for (const f of result.findings)
        io.out(formatFinding(f));
    const errors = result.findings.filter((f) => f.severity === "error").length;
    const warnings = result.findings.length - errors;
    io.err(`preflight: ${errors} error(s), ${warnings} warning(s): ${result.ok ? "nothing would be refused" : "spiced.gg would refuse this build"}`);
    return result.ok ? 0 : 1;
}
