/** Every file-level rule, with what it checks. */
export const FILE_RULES = {
    "index-html": { severity: "error", summary: "index.html is a file at the archive root" },
    "left-out": { severity: "warning", summary: "a file whose extension is not served is left out of the build" },
    "nested-archive": { severity: "warning", summary: "an archive inside the archive is left out and never unpacked" },
    "entries": { severity: "error", summary: "entry count limit (folders and left-out files count)" },
    "unpacked-size": { severity: "error", summary: "total unpacked size limit" },
    "file-size": { severity: "error", summary: "single file size limit" },
    "html-size": { severity: "error", summary: "HTML file size limit" },
    "zip-size": { severity: "error", summary: "uploaded zip size limit" },
    "compression-ratio": { severity: "error", summary: "per-file compression ratio limit" },
    "case-collision": { severity: "error", summary: "two paths differing only in case" },
    "duplicate-path": { severity: "error", summary: "two entries that resolve to the same path" },
    "symlink": { severity: "error", summary: "symbolic links" },
    "hard-link": { severity: "error", summary: "hard links" },
    "reserved-name": { severity: "error", summary: "Windows reserved names as a file or folder name" },
    "name-ending": { severity: "error", summary: "a name ending in a space or a dot" },
    "path-length": { severity: "error", summary: "path length limit" },
    "name-length": { severity: "error", summary: "single name length limit" },
    "control-character": { severity: "error", summary: "a name with a control character" },
    "parent-path": { severity: "error", summary: "a path that climbs out of the archive with .." },
    "absolute-path": { severity: "error", summary: "an absolute path" },
    "zip-unreadable": { severity: "error", summary: "the zip cannot be read" },
};
/**
 * Which preflight rules implement each generated path rule. A path rule the
 * generator emits that is missing here stops preflight rather than going
 * unchecked.
 */
export const PATH_RULE_COVERAGE = {
    case_collision: ["case-collision"],
    links: ["symlink", "hard-link"],
    reserved_names: ["reserved-name", "name-ending"],
    same_path: ["duplicate-path"],
    lengths_and_control_characters: ["path-length", "name-length", "control-character"],
    absolute_and_parent: ["absolute-path", "parent-path"],
};
/** The extensions an HTML file has. Each must be on the served list. */
export const HTML_EXTENSIONS = ["html", "htm"];
export const ROOT_DOCUMENT = "index.html";
/** A leftover pattern from the generated list, as a test on one entry's path segments. */
function leftoverMatcher(pattern) {
    if (/^[^*/]+\/$/.test(pattern)) {
        const folder = pattern.slice(0, -1);
        return (segs) => segs.slice(0, -1).includes(folder);
    }
    if (/^\*\.[^*/]+$/.test(pattern)) {
        const ext = pattern.slice(1);
        return (segs) => (segs.at(-1) ?? "").endsWith(ext);
    }
    if (/^[^*/]+$/.test(pattern))
        return (segs) => segs.at(-1) === pattern;
    throw new Error(`preflight: generated leftover pattern has a shape it does not know: ${pattern}`);
}
const leftoverCache = new WeakMap();
/** The leftover matchers for these tables, built once; an unknown pattern shape throws. */
function leftoverMatchers(t) {
    let matchers = leftoverCache.get(t);
    if (matchers === undefined) {
        matchers = t.extensions.leftovers.map(leftoverMatcher);
        leftoverCache.set(t, matchers);
    }
    return matchers;
}
/** Whether the platform drops this path silently (the generated leftover list). */
export function isLeftover(t, segments) {
    return leftoverMatchers(t).some((m) => m(segments));
}
/** Checks the tables hold what the rules below need, so a table change fails loudly. */
function checkTables(t) {
    for (const ext of HTML_EXTENSIONS) {
        if (!t.extensions.served.includes(ext))
            throw new Error(`preflight: ${ext} is not on the generated served list`);
    }
    for (const r of t.pathRules.rules) {
        if (!(r.id in PATH_RULE_COVERAGE))
            throw new Error(`preflight: generated path rule ${r.id} has no check`);
    }
    leftoverMatchers(t);
}
export function extension(name) {
    const dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : undefined;
}
/** Characters, counted as code points. */
const chars = (s) => [...s].length;
/** The path's segments with "\" read as "/", and empty and "." segments dropped. */
export function segmentsOf(path) {
    return path.replace(/\\/g, "/").split("/").filter((s) => s !== "" && s !== ".");
}
const CONTROL = /\p{Cc}/u;
/** Applies every file-level rule to a build. */
export function checkFiles(build, t) {
    checkTables(t);
    const L = t.limits;
    const out = [];
    const add = (rule, message, path) => {
        out.push(path === undefined ? { rule, severity: FILE_RULES[rule].severity, message } : { rule, severity: FILE_RULES[rule].severity, path, message });
    };
    const served = new Set(t.extensions.served);
    const archives = new Set(t.extensions.archives);
    const reserved = new Set(t.pathRules.reservedNames.names.map((n) => n.toUpperCase()));
    const files = build.entries.filter((e) => !e.dir);
    // Archive-wide limits.
    if (build.entries.length > L.maxEntries) {
        add("entries", `${build.entries.length} entries; at most ${L.maxEntries} are accepted, folders and left-out files included`);
    }
    const unpacked = files.reduce((sum, e) => sum + e.size, 0);
    if (unpacked > L.maxUnpackedBytes)
        add("unpacked-size", `${unpacked} bytes unpacked; at most ${L.maxUnpackedBytes} are accepted`);
    if (build.zipBytes !== undefined && build.zipBytes > L.maxZipBytes) {
        add("zip-size", `the zip is ${build.zipBytes} bytes; at most ${L.maxZipBytes} are accepted`);
    }
    // index.html at the root, as a regular file.
    if (!build.entries.some((e) => !e.dir && !e.symlink && e.path === ROOT_DOCUMENT)) {
        add("index-html", `no ${ROOT_DOCUMENT} file at the archive root`);
    }
    // Per entry.
    const byNormal = new Map();
    for (const e of build.entries) {
        const raw = e.path;
        const slash = raw.replace(/\\/g, "/");
        const segs = segmentsOf(raw);
        const normal = segs.join("/");
        const list = byNormal.get(normal) ?? [];
        list.push(e);
        byNormal.set(normal, list);
        if (/^\//.test(slash) || /^[A-Za-z]:/.test(raw))
            add("absolute-path", "absolute paths are refused", raw);
        if (segs.includes(".."))
            add("parent-path", "paths that climb out of the archive with .. are refused", raw);
        const stored = e.dir ? raw.replace(/[\\/]+$/, "") : raw;
        if (chars(stored) > L.maxPathChars)
            add("path-length", `path is ${chars(stored)} characters; at most ${L.maxPathChars} are accepted`, raw);
        if (e.symlink)
            add("symlink", "symbolic links are refused", raw);
        if (e.hardLink)
            add("hard-link", "hard links are refused", raw);
        if (e.dir || e.symlink)
            continue;
        if (e.size > L.maxFileBytes)
            add("file-size", `${e.size} bytes; at most ${L.maxFileBytes} are accepted for one file`, raw);
        const name = segs.at(-1) ?? "";
        const ext = extension(name);
        if (ext !== undefined && HTML_EXTENSIONS.includes(ext) && e.size > L.maxHtmlFileBytes) {
            add("html-size", `${e.size} bytes; at most ${L.maxHtmlFileBytes} are accepted for an HTML file`, raw);
        }
        if (e.packedSize !== undefined && e.size > 0 && e.size > e.packedSize * L.maxCompressionRatio) {
            const ratio = e.packedSize === 0 ? "unbounded" : `${Math.floor(e.size / e.packedSize)}:1`;
            add("compression-ratio", `compressed ${ratio}; at most ${L.maxCompressionRatio}:1 is accepted`, raw);
        }
        if (isLeftover(t, segs))
            continue; // dropped silently by the platform, so not listed
        if (ext !== undefined && archives.has(ext))
            add("nested-archive", "an archive inside the archive is left out of the build and never unpacked", raw);
        else if (ext === undefined || !served.has(ext)) {
            add("left-out", `${ext === undefined ? "no extension" : `.${ext} is not served`}; left out of the build, and a request for it gets a 404`, raw);
        }
    }
    // Two entries that resolve to the same path.
    for (const [normal, list] of byNormal) {
        if (list.length > 1)
            add("duplicate-path", `${list.length} entries resolve to this path: ${list.map((e) => JSON.stringify(e.path)).join(", ")}`, normal);
    }
    // Every file and folder name, implied folders included, checked once each.
    const nodes = new Set();
    for (const normal of byNormal.keys()) {
        const segs = normal.split("/").filter((s) => s !== "");
        for (let i = 1; i <= segs.length; i++)
            nodes.add(segs.slice(0, i).join("/"));
    }
    const byFolded = new Map();
    for (const node of [...nodes].sort()) {
        const folded = node.toLowerCase();
        byFolded.set(folded, [...(byFolded.get(folded) ?? []), node]);
        const name = node.slice(node.lastIndexOf("/") + 1);
        if (name === "..")
            continue;
        const stem = name.split(".")[0] ?? "";
        if (reserved.has(stem.toUpperCase()))
            add("reserved-name", `${stem} is a Windows reserved name`, node);
        if (t.pathRules.nameEndings.some((end) => name.endsWith(end)))
            add("name-ending", "names ending in a space or a dot are refused", node);
        if (chars(name) > L.maxNameChars)
            add("name-length", `name is ${chars(name)} characters; at most ${L.maxNameChars} are accepted`, node);
        if (CONTROL.test(name))
            add("control-character", "names with a control character are refused", node);
    }
    // Two paths differing only in case: only paths that differ at their last
    // segment, so one clash between two folders is reported once, not per file.
    for (const spellings of byFolded.values()) {
        if (spellings.length < 2)
            continue;
        const parents = new Set(spellings.map((s) => s.slice(0, s.lastIndexOf("/") + 1)));
        if (parents.size === spellings.length)
            continue; // they differ only in a parent folder, reported there
        add("case-collision", `paths differing only in case: ${spellings.map((s) => JSON.stringify(s)).join(", ")}`, spellings[0]);
    }
    return out;
}
