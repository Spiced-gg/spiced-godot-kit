// Preflight, content half (SK-006): the HTML and platform.json rules of the
// public spiced.gg packaging rules, checked against the contents of a build's
// HTML files and its platform.json. Every list and bound comes from the
// generated tables (tables.ts). The few literal strings below are the source
// text's own words, as `index.html` is in the file rules: the data-block type
// it names, the URL scheme it refuses, and the frame elements it names.
import { readEntryData, UnreadableEntry } from "./entries.js";
import { extension, HTML_EXTENSIONS, isLeftover, ROOT_DOCUMENT, segmentsOf } from "./file-rules.js";
import { lineOf, tokenize } from "./html.js";
/** Every content rule, with what it checks. */
export const CONTENT_RULES = {
    "head": { severity: "error", summary: "the entry document has exactly one <head>, before any <body>" },
    "unterminated": { severity: "error", summary: "the entry document has no unterminated comment, tag, script element, CDATA section or declaration" },
    "inline-script": { severity: "error", summary: "no inline <script> in any HTML file (a JSON data block is allowed)" },
    "event-handler": { severity: "error", summary: "no event-handler attribute from the published list" },
    "javascript-url": { severity: "error", summary: "no javascript: URL in the published attributes" },
    "script-src": { severity: "error", summary: "no <script src> off the build (absolute, //, data:, blob:)" },
    "frame-src": { severity: "error", summary: "every <iframe> and <frame> loads a page from the build by relative path" },
    "platform-json-empty": { severity: "error", summary: "platform.json is not zero bytes" },
    "platform-json-size": { severity: "error", summary: "platform.json size limit" },
    "platform-json-syntax": { severity: "error", summary: "platform.json is a JSON object" },
    "platform-json-key": { severity: "error", summary: "platform.json uses only the published keys" },
    "platform-json-retired": { severity: "error", summary: "platform.json has no retired key" },
    "platform-json-value": { severity: "error", summary: "each platform.json value has its key's shape and bounds" },
    "content-unreadable": { severity: "warning", summary: "a file whose contents preflight must check cannot be read, so it was not checked" },
};
/** The archive-root manifest. */
export const MANIFEST = "platform.json";
/** The one data-block type the public rules name: "A `<script type="application/json">` data block is fine". */
const DATA_BLOCK_TYPE = "application/json";
/** "A `javascript:` URL is refused in ...". */
const JAVASCRIPT_SCHEME = "javascript:";
/** "Every `<iframe>` and `<frame>` loads a page from the build by relative path". */
const FRAMES = new Set(["iframe", "frame"]);
/** A URL attribute value as a URL parser reads it: outer controls and spaces trimmed, tabs and newlines dropped. */
function urlOf(value) {
    return value.replace(/^[\u0000- ]+|[\u0000- ]+$/g, "").replace(/[\t\n\r]/g, "");
}
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const PROTOCOL_RELATIVE = /^[\\/]{2}/;
/** Why a URL does not point at the build's own files by relative path, or undefined when it does. */
function offBuild(url) {
    if (PROTOCOL_RELATIVE.test(url))
        return "a protocol-relative // URL";
    const scheme = SCHEME.exec(url)?.[0].toLowerCase();
    if (scheme === undefined)
        return undefined;
    if (scheme === "data:" || scheme === "blob:")
        return `a ${scheme} URL`;
    return `an absolute ${scheme} URL`;
}
const attr = (tag, name) => tag.attrs.find((a) => a.name === name);
const chars = (s) => [...s].length;
/** The HTML rules, on one HTML file. The head and unterminated rules apply to the entry document only. */
export function checkHtml(path, html, entryDocument, t, add) {
    const tok = tokenize(html);
    const at = (offset) => `line ${lineOf(html, offset)}`;
    const handlers = new Set(t.eventHandlers);
    if (entryDocument) {
        if (tok.unterminated) {
            add("unterminated", `${at(tok.unterminated.offset)}: an unterminated ${tok.unterminated.construct}; spiced.gg refuses it rather than guess`, path);
        }
        const heads = tok.tags.filter((tag) => tag.name === "head");
        const body = tok.tags.find((tag) => tag.name === "body");
        const first = heads[0];
        if (first === undefined)
            add("head", "no <head> element; the SDK is injected into it, so the entry document needs exactly one", path);
        else if (heads.length > 1)
            add("head", `${heads.length} <head> elements (${heads.map((h) => at(h.offset)).join(", ")}); exactly one is accepted`, path);
        else if (body !== undefined && body.offset < first.offset)
            add("head", `the <head> (${at(first.offset)}) comes after <body> (${at(body.offset)}); it must come before`, path);
    }
    for (const tag of tok.tags) {
        for (const a of tag.attrs) {
            if (handlers.has(a.name))
                add("event-handler", `${at(tag.offset)}: ${a.name} on <${tag.name}> is inline script; attach the handler with addEventListener from a .js file`, path);
            if (a.value === null)
                continue;
            const row = t.javascriptUrl.find((r) => r.attribute === a.name && (r.elements === "*" || r.elements.includes(tag.name)));
            if (row && urlOf(a.value).toLowerCase().startsWith(JAVASCRIPT_SCHEME)) {
                add("javascript-url", `${at(tag.offset)}: a javascript: URL in ${a.name} on <${tag.name}> is inline script`, path);
            }
        }
        const src = attr(tag, "src");
        if (src?.value == null)
            continue;
        const url = urlOf(src.value);
        if (tag.name === "script") {
            const why = offBuild(url);
            if (why)
                add("script-src", `${at(tag.offset)}: <script src> is ${why}; every script must be a file in the build`, path);
        }
        else if (FRAMES.has(tag.name) && !url.toLowerCase().startsWith(JAVASCRIPT_SCHEME)) {
            const why = offBuild(url);
            if (why)
                add("frame-src", `${at(tag.offset)}: <${tag.name} src> is ${why}; a frame onto another site never loads, so load a page from the build by relative path`, path);
        }
    }
    for (const { tag } of tok.scripts) {
        if (attr(tag, "src") !== undefined)
            continue;
        const type = attr(tag, "type")?.value ?? null;
        const essence = type?.split(";")[0]?.trim().toLowerCase();
        if (essence === DATA_BLOCK_TYPE)
            continue;
        const shown = type === null ? "" : ` type="${type}"`;
        add("inline-script", `${at(tag.offset)}: an inline <script${shown}> never runs (no 'unsafe-inline'); move it into a .js file loaded with src`, path);
    }
}
/** Whether a value has a platform.json key's shape and bounds; the reason when it does not. */
function badValue(k, v) {
    switch (k.type) {
        case "string":
            if (typeof v !== "string")
                return "must be a string";
            if (chars(v) > k.maxLength)
                return `is ${chars(v)} characters; at most ${k.maxLength} are accepted`;
            return undefined;
        case "integer":
            if (typeof v !== "number" || !Number.isInteger(v))
                return "must be a whole number";
            if (v < k.min || v > k.max)
                return `is ${v}; it must be from ${k.min} to ${k.max}`;
            return undefined;
        case "boolean":
            return typeof v === "boolean" ? undefined : "must be true or false";
        case "object": {
            if (typeof v !== "object" || v === null || Array.isArray(v))
                return "must be a JSON object";
            const names = Object.keys(v);
            if (names.length > k.maxEntries)
                return `has ${names.length} entries; at most ${k.maxEntries} are accepted`;
            const bad = names.find((n) => chars(n) < k.keyMinLength || chars(n) > k.keyMaxLength);
            if (bad !== undefined)
                return `has the name ${JSON.stringify(bad)}; names must be ${k.keyMinLength} to ${k.keyMaxLength} characters`;
            return undefined;
        }
    }
}
const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
/** The platform.json rules, on its contents. Its size has already been checked. */
export function checkManifest(path, data, t, add) {
    const pj = t.platformJson;
    let text;
    try {
        text = strictUtf8.decode(data);
    }
    catch {
        add("platform-json-syntax", "not UTF-8 text; the whole manifest is rejected", path);
        return;
    }
    let doc;
    try {
        doc = JSON.parse(text);
    }
    catch (e) {
        add("platform-json-syntax", `not valid JSON (${e instanceof Error ? e.message : String(e)}); the whole manifest is rejected`, path);
        return;
    }
    if (typeof doc !== "object" || doc === null || Array.isArray(doc)) {
        add("platform-json-syntax", "must be a JSON object; the whole manifest is rejected", path);
        return;
    }
    const keys = new Map(pj.keys.map((k) => [k.key, k]));
    for (const [name, value] of Object.entries(doc)) {
        const k = keys.get(name);
        if (pj.retiredKeys.includes(name)) {
            add("platform-json-retired", `"${name}" is a retired key and is rejected by name; remove it`, path);
        }
        else if (k === undefined) {
            add("platform-json-key", `"${name}" is not a platform.json key (${pj.keys.map((x) => x.key).join(", ")}); the whole manifest is rejected`, path);
        }
        else {
            const why = badValue(k, value);
            if (why)
                add("platform-json-value", `"${name}" ${why}; the whole manifest is rejected`, path);
        }
    }
}
const utf8 = new TextDecoder("utf-8");
/** Applies every content rule to a build, reading its HTML files and platform.json. */
export async function checkContent(build, ft, t) {
    const out = [];
    const add = (rule, message, path) => {
        out.push({ rule, severity: CONTENT_RULES[rule].severity, path, message });
    };
    const read = async (e, max) => {
        try {
            return await readEntryData(build, e, max);
        }
        catch (err) {
            if (!(err instanceof UnreadableEntry))
                throw err;
            add("content-unreadable", `${err.message}; its content rules were not checked`, e.path);
            return undefined;
        }
    };
    const pj = t.platformJson;
    for (const e of build.entries) {
        if (e.dir || e.symlink)
            continue;
        const segs = segmentsOf(e.path);
        if (isLeftover(ft, segs))
            continue; // the platform drops it, so it is never served
        if (e.path === MANIFEST) {
            if (e.size === 0 && pj.zeroBytesRejected) {
                add("platform-json-empty", "a platform.json of zero bytes is rejected; leave the file out instead", e.path);
                continue;
            }
            if (e.size > pj.maxBytes) {
                add("platform-json-size", `${e.size} bytes; at most ${pj.maxBytes} are accepted`, e.path);
                continue;
            }
            const data = await read(e, pj.maxBytes);
            if (data !== undefined)
                checkManifest(e.path, data, t, add);
            continue;
        }
        const ext = extension(segs.at(-1) ?? "");
        if (ext === undefined || !HTML_EXTENSIONS.includes(ext))
            continue;
        if (e.size > ft.limits.maxHtmlFileBytes)
            continue; // refused by html-size; not read
        const data = await read(e, ft.limits.maxHtmlFileBytes);
        if (data !== undefined)
            checkHtml(e.path, utf8.decode(data), e.path === ROOT_DOCUMENT, t, add);
    }
    return out;
}
