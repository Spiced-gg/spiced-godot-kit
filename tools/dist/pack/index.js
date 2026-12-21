// `pack <dir> [--manifest platform.json] [--force] -o out.zip`: zips a build
// with index.html at the root, as the Godot kit's pack.py does, gated on
// preflight (KIT-ADR-016): a build preflight refuses gets no zip unless
// --force is given. The baseline's hand-typed skip list is replaced by
// preflight's own verdict: files the platform would leave out are not packed.
import { lstat, open, rename, stat, unlink } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { readDir, readZip } from "../preflight/entries.js";
import { MANIFEST } from "../preflight/content-rules.js";
import { isLeftover, segmentsOf } from "../preflight/file-rules.js";
import { checkBuild } from "../preflight/index.js";
import { fileTables } from "../preflight/tables.js";
import { writeZip } from "./zip.js";
/** A pack that cannot start: a missing folder or manifest, an output path that cannot be written. */
export class PackInputError extends Error {
}
/** Rules whose findings name a file the platform leaves out of the build. */
const LEFT_OUT_RULES = new Set(["left-out", "nested-archive"]);
function errorsOf(findings) {
    return findings.filter((f) => f.severity === "error");
}
/** The build folder's entries, with --manifest put in at the root and the output zip left out. */
async function readInput(opts, outAbs, partialAbs) {
    const dir = resolve(opts.dir);
    let st;
    try {
        st = await stat(dir);
    }
    catch {
        throw new PackInputError(`${opts.dir} does not exist`);
    }
    if (!st.isDirectory())
        throw new PackInputError(`${opts.dir} is not a folder; pack takes a build folder`);
    const build = await readDir(dir);
    const inside = (abs) => {
        const rel = relative(dir, abs);
        return rel === "" || rel.startsWith("..") || isAbsolute(rel) ? undefined : rel.split(sep).join("/");
    };
    const skip = new Set([inside(outAbs), inside(partialAbs)].filter((p) => p !== undefined));
    let entries = build.entries.filter((e) => !skip.has(e.path));
    if (opts.manifest !== undefined) {
        const file = resolve(opts.manifest);
        let mst;
        try {
            mst = await lstat(file);
        }
        catch {
            throw new PackInputError(`--manifest ${opts.manifest} does not exist`);
        }
        if (!mst.isFile())
            throw new PackInputError(`--manifest ${opts.manifest} is not a regular file`);
        const manifest = { path: MANIFEST, dir: false, size: mst.size, symlink: false, hardLink: false, file };
        entries = [...entries.filter((e) => e.path !== MANIFEST), manifest];
    }
    return { ...build, entries };
}
/** Runs preflight on the build, then (if it passes, or with --force) writes the zip and checks it read back. */
export async function pack(opts) {
    const outAbs = resolve(opts.out);
    const partialAbs = `${outAbs}.${process.pid}.partial`;
    const build = await readInput(opts, outAbs, partialAbs);
    const findings = await checkBuild(build);
    const result = {
        written: false,
        out: opts.out,
        findings,
        zipFindings: [],
        failures: errorsOf(findings),
        files: [],
        dropped: [],
        storedForRatio: [],
        bytes: 0,
    };
    if (result.failures.length > 0 && !opts.force)
        return result;
    const tables = fileTables();
    const leftOut = new Set(findings.filter((f) => LEFT_OUT_RULES.has(f.rule) && f.path !== undefined).map((f) => f.path));
    const toWrite = [];
    for (const e of build.entries) {
        if (e.dir || e.symlink)
            continue; // folders are implied by paths; links are never followed
        if (leftOut.has(e.path) || isLeftover(tables, segmentsOf(e.path))) {
            result.dropped.push(e.path);
            continue;
        }
        toWrite.push({ entry: e, source: e.file ?? join(build.source ?? "", ...e.path.split("/")) });
    }
    let fh;
    try {
        fh = await open(partialAbs, "wx");
    }
    catch (e) {
        throw new PackInputError(`cannot write ${opts.out}: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
        const files = await Promise.all(toWrite.map(async ({ entry, source }) => ({ name: entry.path, source, mtime: (await stat(source)).mtime })));
        const written = await writeZip(fh, files, opts.writeRatioLimit ?? tables.limits.maxCompressionRatio);
        await fh.close();
        fh = undefined;
        result.files = files.map((f) => f.name);
        result.storedForRatio = written.storedForRatio;
        result.bytes = written.bytes;
        result.zipFindings = await checkBuild(await readZip(partialAbs));
        const seen = new Set(result.failures.map((f) => `${f.rule}\0${f.path ?? ""}`));
        for (const f of errorsOf(result.zipFindings)) {
            const key = `${f.rule}\0${f.path ?? ""}`;
            if (!seen.has(key))
                seen.add(key), result.failures.push(f);
        }
        if (result.failures.length > 0 && !opts.force) {
            await unlink(partialAbs);
            return result;
        }
        await rename(partialAbs, outAbs);
        result.written = true;
        return result;
    }
    catch (e) {
        await fh?.close().catch(() => undefined);
        await unlink(partialAbs).catch(() => undefined);
        throw e;
    }
}
