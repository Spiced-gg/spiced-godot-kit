import type { Build } from "./entries.js";
import type { ContentRuleId } from "./content-rules.js";
import type { FileTables } from "./tables.js";
/** "error": the platform would refuse the build. "warning": the file is left out, the build goes ahead. */
export type Severity = "error" | "warning";
export interface Finding {
    rule: FileRuleId | ContentRuleId;
    severity: Severity;
    /** The entry the finding is about, when there is one. */
    path?: string;
    message: string;
}
/** Every file-level rule, with what it checks. */
export declare const FILE_RULES: {
    readonly "index-html": {
        readonly severity: "error";
        readonly summary: "index.html is a file at the archive root";
    };
    readonly "left-out": {
        readonly severity: "warning";
        readonly summary: "a file whose extension is not served is left out of the build";
    };
    readonly "nested-archive": {
        readonly severity: "warning";
        readonly summary: "an archive inside the archive is left out and never unpacked";
    };
    readonly entries: {
        readonly severity: "error";
        readonly summary: "entry count limit (folders and left-out files count)";
    };
    readonly "unpacked-size": {
        readonly severity: "error";
        readonly summary: "total unpacked size limit";
    };
    readonly "file-size": {
        readonly severity: "error";
        readonly summary: "single file size limit";
    };
    readonly "html-size": {
        readonly severity: "error";
        readonly summary: "HTML file size limit";
    };
    readonly "zip-size": {
        readonly severity: "error";
        readonly summary: "uploaded zip size limit";
    };
    readonly "compression-ratio": {
        readonly severity: "error";
        readonly summary: "per-file compression ratio limit";
    };
    readonly "case-collision": {
        readonly severity: "error";
        readonly summary: "two paths differing only in case";
    };
    readonly "duplicate-path": {
        readonly severity: "error";
        readonly summary: "two entries that resolve to the same path";
    };
    readonly symlink: {
        readonly severity: "error";
        readonly summary: "symbolic links";
    };
    readonly "hard-link": {
        readonly severity: "error";
        readonly summary: "hard links";
    };
    readonly "reserved-name": {
        readonly severity: "error";
        readonly summary: "Windows reserved names as a file or folder name";
    };
    readonly "name-ending": {
        readonly severity: "error";
        readonly summary: "a name ending in a space or a dot";
    };
    readonly "path-length": {
        readonly severity: "error";
        readonly summary: "path length limit";
    };
    readonly "name-length": {
        readonly severity: "error";
        readonly summary: "single name length limit";
    };
    readonly "control-character": {
        readonly severity: "error";
        readonly summary: "a name with a control character";
    };
    readonly "parent-path": {
        readonly severity: "error";
        readonly summary: "a path that climbs out of the archive with ..";
    };
    readonly "absolute-path": {
        readonly severity: "error";
        readonly summary: "an absolute path";
    };
    readonly "zip-unreadable": {
        readonly severity: "error";
        readonly summary: "the zip cannot be read";
    };
};
export type FileRuleId = keyof typeof FILE_RULES;
/**
 * Which preflight rules implement each generated path rule. A path rule the
 * generator emits that is missing here stops preflight rather than going
 * unchecked.
 */
export declare const PATH_RULE_COVERAGE: Record<string, FileRuleId[]>;
/** The extensions an HTML file has. Each must be on the served list. */
export declare const HTML_EXTENSIONS: string[];
export declare const ROOT_DOCUMENT = "index.html";
/** Whether the platform drops this path silently (the generated leftover list). */
export declare function isLeftover(t: FileTables, segments: string[]): boolean;
export declare function extension(name: string): string | undefined;
/** The path's segments with "\" read as "/", and empty and "." segments dropped. */
export declare function segmentsOf(path: string): string[];
/** Applies every file-level rule to a build. */
export declare function checkFiles(build: Build, t: FileTables): Finding[];
