// `preflight <dir|zip>`: checks a build against the public spiced.gg upload
// rules that can be checked locally: the file-level rules (SK-005) and the
// HTML and platform.json rules (SK-006).
import { stat } from "node:fs/promises";
import { readDir, readZip, ZipFormatError } from "./entries.js";
import { checkContent, CONTENT_RULES } from "./content-rules.js";
import { checkFiles, FILE_RULES } from "./file-rules.js";
import { contentTables, fileTables } from "./tables.js";
export { FILE_RULES, PATH_RULE_COVERAGE } from "./file-rules.js";
export { CONTENT_RULES } from "./content-rules.js";
/** Every preflight rule, file-level and content, with its severity and what it checks. */
export const RULES = { ...FILE_RULES, ...CONTENT_RULES };
/** Reads a folder, or a zip in place, into an entry list. */
export async function readBuild(input) {
    const st = await stat(input);
    return st.isDirectory() ? readDir(input) : readZip(input);
}
/** Applies every preflight rule, file-level and content, to a build already read. */
export async function checkBuild(build) {
    const tables = fileTables();
    return [...checkFiles(build, tables), ...(await checkContent(build, tables, contentTables()))];
}
/** Runs preflight on a folder or a zip. A zip is read in place and never extracted. */
export async function preflight(input) {
    const st = await stat(input);
    const kind = st.isDirectory() ? "dir" : "zip";
    let findings;
    try {
        findings = await checkBuild(await readBuild(input));
    }
    catch (e) {
        if (!(e instanceof ZipFormatError))
            throw e;
        findings = [{ rule: "zip-unreadable", severity: FILE_RULES["zip-unreadable"].severity, message: e.message }];
    }
    return { input, kind, findings, ok: findings.every((f) => f.severity !== "error") };
}
/** Control characters shown as escapes, so every finding stays on one line. */
function printable(s) {
    return s.replace(/\p{Cc}/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
/** One line per finding: `<severity> <rule-id> <path>: <message>`. */
export function formatFinding(f) {
    const where = f.path === undefined ? "" : ` ${printable(f.path)}`;
    return `${f.severity} ${f.rule}${where}: ${printable(f.message)}`;
}
