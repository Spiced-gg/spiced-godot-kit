import { type Build } from "./entries.js";
import { type Finding } from "./file-rules.js";
import type { ContentTables, FileTables } from "./tables.js";
/** Every content rule, with what it checks. */
export declare const CONTENT_RULES: {
    readonly head: {
        readonly severity: "error";
        readonly summary: "the entry document has exactly one <head>, before any <body>";
    };
    readonly unterminated: {
        readonly severity: "error";
        readonly summary: "the entry document has no unterminated comment, tag, script element, CDATA section or declaration";
    };
    readonly "inline-script": {
        readonly severity: "error";
        readonly summary: "no inline <script> in any HTML file (a JSON data block is allowed)";
    };
    readonly "event-handler": {
        readonly severity: "error";
        readonly summary: "no event-handler attribute from the published list";
    };
    readonly "javascript-url": {
        readonly severity: "error";
        readonly summary: "no javascript: URL in the published attributes";
    };
    readonly "script-src": {
        readonly severity: "error";
        readonly summary: "no <script src> off the build (absolute, //, data:, blob:)";
    };
    readonly "frame-src": {
        readonly severity: "error";
        readonly summary: "every <iframe> and <frame> loads a page from the build by relative path";
    };
    readonly "platform-json-empty": {
        readonly severity: "error";
        readonly summary: "platform.json is not zero bytes";
    };
    readonly "platform-json-size": {
        readonly severity: "error";
        readonly summary: "platform.json size limit";
    };
    readonly "platform-json-syntax": {
        readonly severity: "error";
        readonly summary: "platform.json is a JSON object";
    };
    readonly "platform-json-key": {
        readonly severity: "error";
        readonly summary: "platform.json uses only the published keys";
    };
    readonly "platform-json-retired": {
        readonly severity: "error";
        readonly summary: "platform.json has no retired key";
    };
    readonly "platform-json-value": {
        readonly severity: "error";
        readonly summary: "each platform.json value has its key's shape and bounds";
    };
    readonly "content-unreadable": {
        readonly severity: "warning";
        readonly summary: "a file whose contents preflight must check cannot be read, so it was not checked";
    };
};
export type ContentRuleId = keyof typeof CONTENT_RULES;
/** The archive-root manifest. */
export declare const MANIFEST = "platform.json";
type Add = (rule: ContentRuleId, message: string, path: string) => void;
/** The HTML rules, on one HTML file. The head and unterminated rules apply to the entry document only. */
export declare function checkHtml(path: string, html: string, entryDocument: boolean, t: ContentTables, add: Add): void;
/** The platform.json rules, on its contents. Its size has already been checked. */
export declare function checkManifest(path: string, data: Buffer, t: ContentTables, add: Add): void;
/** Applies every content rule to a build, reading its HTML files and platform.json. */
export declare function checkContent(build: Build, ft: FileTables, t: ContentTables): Promise<Finding[]>;
export {};
