import { type Build } from "./entries.js";
import { type Finding } from "./file-rules.js";
export { FILE_RULES, PATH_RULE_COVERAGE, type FileRuleId, type Finding, type Severity } from "./file-rules.js";
export { CONTENT_RULES, type ContentRuleId } from "./content-rules.js";
export type { Build, Entry } from "./entries.js";
/** Every preflight rule, file-level and content, with its severity and what it checks. */
export declare const RULES: {
    "index-html": {
        readonly severity: "error";
        readonly summary: "index.html is a file at the archive root";
    };
    "left-out": {
        readonly severity: "warning";
        readonly summary: "a file whose extension is not served is left out of the build";
    };
    "nested-archive": {
        readonly severity: "warning";
        readonly summary: "an archive inside the archive is left out and never unpacked";
    };
    entries: {
        readonly severity: "error";
        readonly summary: "entry count limit (folders and left-out files count)";
    };
    "unpacked-size": {
        readonly severity: "error";
        readonly summary: "total unpacked size limit";
    };
    "file-size": {
        readonly severity: "error";
        readonly summary: "single file size limit";
    };
    "html-size": {
        readonly severity: "error";
        readonly summary: "HTML file size limit";
    };
    "zip-size": {
        readonly severity: "error";
        readonly summary: "uploaded zip size limit";
    };
    "compression-ratio": {
        readonly severity: "error";
        readonly summary: "per-file compression ratio limit";
    };
    "case-collision": {
        readonly severity: "error";
        readonly summary: "two paths differing only in case";
    };
    "duplicate-path": {
        readonly severity: "error";
        readonly summary: "two entries that resolve to the same path";
    };
    symlink: {
        readonly severity: "error";
        readonly summary: "symbolic links";
    };
    "hard-link": {
        readonly severity: "error";
        readonly summary: "hard links";
    };
    "reserved-name": {
        readonly severity: "error";
        readonly summary: "Windows reserved names as a file or folder name";
    };
    "name-ending": {
        readonly severity: "error";
        readonly summary: "a name ending in a space or a dot";
    };
    "path-length": {
        readonly severity: "error";
        readonly summary: "path length limit";
    };
    "name-length": {
        readonly severity: "error";
        readonly summary: "single name length limit";
    };
    "control-character": {
        readonly severity: "error";
        readonly summary: "a name with a control character";
    };
    "parent-path": {
        readonly severity: "error";
        readonly summary: "a path that climbs out of the archive with ..";
    };
    "absolute-path": {
        readonly severity: "error";
        readonly summary: "an absolute path";
    };
    "zip-unreadable": {
        readonly severity: "error";
        readonly summary: "the zip cannot be read";
    };
    head: {
        readonly severity: "error";
        readonly summary: "the entry document has exactly one <head>, before any <body>";
    };
    unterminated: {
        readonly severity: "error";
        readonly summary: "the entry document has no unterminated comment, tag, script element, CDATA section or declaration";
    };
    "inline-script": {
        readonly severity: "error";
        readonly summary: "no inline <script> in any HTML file (a JSON data block is allowed)";
    };
    "event-handler": {
        readonly severity: "error";
        readonly summary: "no event-handler attribute from the published list";
    };
    "javascript-url": {
        readonly severity: "error";
        readonly summary: "no javascript: URL in the published attributes";
    };
    "script-src": {
        readonly severity: "error";
        readonly summary: "no <script src> off the build (absolute, //, data:, blob:)";
    };
    "frame-src": {
        readonly severity: "error";
        readonly summary: "every <iframe> and <frame> loads a page from the build by relative path";
    };
    "platform-json-empty": {
        readonly severity: "error";
        readonly summary: "platform.json is not zero bytes";
    };
    "platform-json-size": {
        readonly severity: "error";
        readonly summary: "platform.json size limit";
    };
    "platform-json-syntax": {
        readonly severity: "error";
        readonly summary: "platform.json is a JSON object";
    };
    "platform-json-key": {
        readonly severity: "error";
        readonly summary: "platform.json uses only the published keys";
    };
    "platform-json-retired": {
        readonly severity: "error";
        readonly summary: "platform.json has no retired key";
    };
    "platform-json-value": {
        readonly severity: "error";
        readonly summary: "each platform.json value has its key's shape and bounds";
    };
    "content-unreadable": {
        readonly severity: "warning";
        readonly summary: "a file whose contents preflight must check cannot be read, so it was not checked";
    };
};
export type RuleId = keyof typeof RULES;
export interface PreflightResult {
    input: string;
    kind: "dir" | "zip";
    findings: Finding[];
    /** True when nothing would be refused. Left-out files alone do not fail. */
    ok: boolean;
}
/** Reads a folder, or a zip in place, into an entry list. */
export declare function readBuild(input: string): Promise<Build>;
/** Applies every preflight rule, file-level and content, to a build already read. */
export declare function checkBuild(build: Build): Promise<Finding[]>;
/** Runs preflight on a folder or a zip. A zip is read in place and never extracted. */
export declare function preflight(input: string): Promise<PreflightResult>;
/** One line per finding: `<severity> <rule-id> <path>: <message>`. */
export declare function formatFinding(f: Finding): string;
