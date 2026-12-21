// The generated rule tables (SK-002), read at run time from the package's own
// generated/ folder. Every number and list preflight checks comes from here;
// nothing in src/preflight types a limit by hand.
import { readFileSync } from "node:fs";
/** The package's generated/ folder: dist/preflight/ → ../../generated/. */
const GENERATED = new URL("../../generated/", import.meta.url);
function readTable(name) {
    return JSON.parse(readFileSync(new URL(name, GENERATED), "utf8"));
}
function limit(rows, id) {
    const row = rows.find((r) => r.id === id);
    if (!row || !Number.isFinite(row.value))
        throw new Error(`preflight: generated/limits.json has no limit ${id}`);
    return row.value;
}
let cached;
/** Loads (once) the tables the file rules read. */
export function fileTables() {
    if (cached)
        return cached;
    const extensions = readTable("extensions.json");
    const limits = readTable("limits.json");
    const pathRules = readTable("path-rules.json");
    cached = {
        extensions,
        limits: {
            maxZipBytes: limit(limits.archive, "max_zip_bytes"),
            maxEntries: limit(limits.archive, "max_entries"),
            maxUnpackedBytes: limit(limits.archive, "max_unpacked_bytes"),
            maxFileBytes: limit(limits.archive, "max_file_bytes"),
            maxHtmlFileBytes: limit(limits.archive, "max_html_file_bytes"),
            maxCompressionRatio: limit(limits.archive, "max_compression_ratio"),
            maxPathChars: limit(limits.paths, "max_path_chars"),
            maxNameChars: limit(limits.paths, "max_name_chars"),
        },
        pathRules,
    };
    return cached;
}
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isStrings = (v) => Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === "string" && s !== "");
/** Checks one platform.json key row has every bound its type needs, so a table change fails loudly. */
function checkManifestKey(k) {
    const fail = (why) => {
        throw new Error(`preflight: generated/platform-json.json key ${String(k["key"])}: ${why}`);
    };
    if (typeof k["key"] !== "string" || k["key"] === "")
        fail("no key name");
    switch (k["type"]) {
        case "string":
            if (!isNum(k["maxLength"]))
                fail("a string key with no maxLength");
            break;
        case "integer":
            if (!isNum(k["min"]) || !isNum(k["max"]))
                fail("an integer key with no min or max");
            break;
        case "boolean":
            break;
        case "object":
            if (!isNum(k["maxEntries"]) || !isNum(k["keyMinLength"]) || !isNum(k["keyMaxLength"]))
                fail("an object key with no entry or key-length bounds");
            break;
        default:
            fail(`a type preflight does not know: ${String(k["type"])}`);
    }
    return k;
}
let cachedContent;
/** Loads (once) the tables the HTML and platform.json rules read. */
export function contentTables() {
    if (cachedContent)
        return cachedContent;
    const handlers = readTable("event-handlers.json").attributes;
    if (!isStrings(handlers))
        throw new Error("preflight: generated/event-handlers.json has no attribute list");
    const rows = readTable("javascript-url-attributes.json").rows;
    if (!Array.isArray(rows) || rows.length === 0)
        throw new Error("preflight: generated/javascript-url-attributes.json has no rows");
    const javascriptUrl = rows.map((r) => {
        const attribute = r["attribute"];
        const elements = r["elements"];
        if (typeof attribute !== "string" || attribute === "" || !(elements === "*" || isStrings(elements))) {
            throw new Error(`preflight: generated/javascript-url-attributes.json has a row it cannot read: ${JSON.stringify(r)}`);
        }
        return { attribute: attribute.toLowerCase(), elements: elements === "*" ? "*" : elements.map((e) => e.toLowerCase()) };
    });
    const pj = readTable("platform-json.json");
    if (!isNum(pj["maxBytes"]) || typeof pj["zeroBytesRejected"] !== "boolean" || !Array.isArray(pj["keys"]) || pj["keys"].length === 0 || !isStrings(pj["retiredKeys"])) {
        throw new Error("preflight: generated/platform-json.json is missing maxBytes, zeroBytesRejected, keys or retiredKeys");
    }
    cachedContent = {
        eventHandlers: handlers.map((h) => h.toLowerCase()),
        javascriptUrl,
        platformJson: {
            maxBytes: pj["maxBytes"],
            zeroBytesRejected: pj["zeroBytesRejected"],
            keys: pj["keys"].map(checkManifestKey),
            retiredKeys: pj["retiredKeys"],
        },
    };
    return cachedContent;
}
