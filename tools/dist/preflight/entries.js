// A build as a flat list of entries, read from a folder or from a zip in
// place. Listing a zip touches only its central directory. The few files
// preflight reads (HTML and platform.json, SK-006) are inflated in memory,
// up to a size cap; nothing is extracted or written anywhere.
import { lstat, open, opendir } from "node:fs/promises";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
/** A zip the reader cannot make sense of. Preflight reports it as a refusal. */
export class ZipFormatError extends Error {
}
// ── Folder ──────────────────────────────────────────────────────────────────
/** Walks a folder without following links. Every file and folder is one entry. */
export async function readDir(root) {
    const entries = [];
    async function walk(abs, rel) {
        const dir = await opendir(abs);
        const names = [];
        for await (const d of dir)
            names.push(d.name);
        names.sort();
        for (const name of names) {
            const childAbs = join(abs, name);
            const childRel = rel === "" ? name : `${rel}/${name}`;
            const st = await lstat(childAbs);
            if (st.isSymbolicLink()) {
                entries.push({ path: childRel, dir: false, size: 0, symlink: true, hardLink: false });
            }
            else if (st.isDirectory()) {
                entries.push({ path: childRel, dir: true, size: 0, symlink: false, hardLink: false });
                await walk(childAbs, childRel);
            }
            else {
                entries.push({ path: childRel, dir: false, size: st.size, symlink: false, hardLink: st.nlink > 1 });
            }
        }
    }
    await walk(root, "");
    return { kind: "dir", source: root, entries };
}
// ── Zip ─────────────────────────────────────────────────────────────────────
// Format: PKWARE APPNOTE.TXT. Only the end-of-central-directory records and
// the central directory are read.
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const SIG_CENTRAL = 0x02014b50;
const EOCD_SIZE = 22;
const ZIP64_LOCATOR_SIZE = 20;
const MAX_COMMENT = 0xffff;
const U16_MAX = 0xffff;
const U32_MAX = 0xffffffff;
const ZIP64_EXTRA = 0x0001;
/** "Version made by" hosts whose external attributes carry a Unix mode. */
const UNIX_HOSTS = new Set([3, 19]);
const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;
const S_IFDIR = 0o040000;
const MSDOS_DIR = 0x10;
const FLAG_UTF8 = 0x0800;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const latin1 = new TextDecoder("latin1");
function u64(buf, at) {
    const n = buf.readBigUInt64LE(at);
    if (n > BigInt(Number.MAX_SAFE_INTEGER))
        throw new ZipFormatError("zip64 value too large");
    return Number(n);
}
/** Reads a zip's entry list from its central directory, never its contents. */
export async function readZip(file) {
    const fh = await open(file, "r");
    try {
        const { size } = await fh.stat();
        const read = async (position, length) => {
            if (position < 0 || length < 0 || position + length > size)
                throw new ZipFormatError("a record points outside the file");
            const buf = Buffer.alloc(length);
            const { bytesRead } = await fh.read(buf, 0, length, position);
            if (bytesRead !== length)
                throw new ZipFormatError("short read");
            return buf;
        };
        // End of central directory: the last EOCD signature in the final 64 KiB + 22 bytes.
        if (size < EOCD_SIZE)
            throw new ZipFormatError("not a zip: too short");
        const tailLen = Math.min(size, EOCD_SIZE + MAX_COMMENT);
        const tail = await read(size - tailLen, tailLen);
        let at = -1;
        for (let i = tail.length - EOCD_SIZE; i >= 0; i--) {
            if (tail.readUInt32LE(i) === SIG_EOCD && i + EOCD_SIZE + tail.readUInt16LE(i + 20) === tail.length) {
                at = i;
                break;
            }
        }
        if (at < 0)
            throw new ZipFormatError("not a zip: no end-of-central-directory record");
        const eocdPos = size - tailLen + at;
        let count = tail.readUInt16LE(at + 10);
        let cdSize = tail.readUInt32LE(at + 12);
        let cdOffset = tail.readUInt32LE(at + 16);
        if (count === U16_MAX || cdSize === U32_MAX || cdOffset === U32_MAX) {
            const locPos = eocdPos - ZIP64_LOCATOR_SIZE;
            const loc = await read(locPos, ZIP64_LOCATOR_SIZE);
            if (loc.readUInt32LE(0) !== SIG_ZIP64_LOCATOR)
                throw new ZipFormatError("zip64 locator missing");
            const z = await read(u64(loc, 8), 56);
            if (z.readUInt32LE(0) !== SIG_ZIP64_EOCD)
                throw new ZipFormatError("zip64 end-of-central-directory record missing");
            count = u64(z, 32);
            cdSize = u64(z, 40);
            cdOffset = u64(z, 48);
        }
        const cd = await read(cdOffset, cdSize);
        const entries = [];
        let p = 0;
        for (let n = 0; n < count; n++) {
            if (p + 46 > cd.length || cd.readUInt32LE(p) !== SIG_CENTRAL)
                throw new ZipFormatError(`central directory entry ${n + 1} is malformed`);
            const madeBy = cd.readUInt16LE(p + 4);
            const flags = cd.readUInt16LE(p + 8);
            let packed = cd.readUInt32LE(p + 20);
            let unpacked = cd.readUInt32LE(p + 24);
            const nameLen = cd.readUInt16LE(p + 28);
            const extraLen = cd.readUInt16LE(p + 30);
            const commentLen = cd.readUInt16LE(p + 32);
            const external = cd.readUInt32LE(p + 38);
            let localOffset = cd.readUInt32LE(p + 42);
            const end = p + 46 + nameLen + extraLen + commentLen;
            if (end > cd.length)
                throw new ZipFormatError(`central directory entry ${n + 1} runs past the directory`);
            const rawName = cd.subarray(p + 46, p + 46 + nameLen);
            const extra = cd.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen);
            if (unpacked === U32_MAX || packed === U32_MAX || localOffset === U32_MAX) {
                for (let e = 0; e + 4 <= extra.length;) {
                    const id = extra.readUInt16LE(e);
                    const len = extra.readUInt16LE(e + 2);
                    if (id === ZIP64_EXTRA) {
                        let q = e + 4;
                        if (unpacked === U32_MAX && q + 8 <= e + 4 + len)
                            (unpacked = u64(extra, q)), (q += 8);
                        if (packed === U32_MAX && q + 8 <= e + 4 + len)
                            (packed = u64(extra, q)), (q += 8);
                        if (localOffset === U32_MAX && q + 8 <= e + 4 + len)
                            localOffset = u64(extra, q);
                    }
                    e += 4 + len;
                }
            }
            let path;
            if (flags & FLAG_UTF8) {
                try {
                    path = utf8.decode(rawName);
                }
                catch {
                    throw new ZipFormatError(`entry ${n + 1} has a name that is not valid UTF-8`);
                }
            }
            else {
                try {
                    path = utf8.decode(rawName);
                }
                catch {
                    path = latin1.decode(rawName);
                }
            }
            const host = madeBy >> 8;
            const mode = UNIX_HOSTS.has(host) ? external >>> 16 : 0;
            const symlink = (mode & S_IFMT) === S_IFLNK;
            const dir = !symlink && (path.endsWith("/") || (mode & S_IFMT) === S_IFDIR || (host === 0 && (external & MSDOS_DIR) !== 0));
            const method = cd.readUInt16LE(p + 10);
            entries.push({ path, dir, size: dir ? 0 : unpacked, packedSize: packed, symlink, hardLink: false, zip: { localOffset, method, flags } });
            p = end;
        }
        return { kind: "zip", source: file, zipBytes: size, entries };
    }
    finally {
        await fh.close();
    }
}
// ── Reading one file's contents ─────────────────────────────────────────────
const SIG_LOCAL = 0x04034b50;
const LOCAL_SIZE = 30;
const METHOD_STORED = 0;
const METHOD_DEFLATED = 8;
const FLAG_ENCRYPTED = 0x0001;
/** A file whose contents preflight cannot read, with the reason. */
export class UnreadableEntry extends Error {
}
/**
 * Reads one file's contents into memory, never more than `maxBytes`. A zip
 * entry is read from its local header and inflated in memory; nothing is
 * written anywhere. Throws UnreadableEntry when the contents cannot be read.
 */
export async function readEntryData(build, entry, maxBytes) {
    if (build.source === undefined)
        throw new UnreadableEntry("the build has no source to read from");
    if (entry.size > maxBytes)
        throw new UnreadableEntry(`${entry.size} bytes is more than the ${maxBytes} preflight reads`);
    if (build.kind === "dir") {
        const fh = await open(entry.file ?? join(build.source, ...entry.path.split("/")), "r");
        try {
            const buf = Buffer.alloc(entry.size);
            const { bytesRead } = await fh.read(buf, 0, entry.size, 0);
            return buf.subarray(0, bytesRead);
        }
        finally {
            await fh.close();
        }
    }
    const z = entry.zip;
    if (z === undefined || entry.packedSize === undefined)
        throw new UnreadableEntry("no local header recorded for this entry");
    if (z.flags & FLAG_ENCRYPTED)
        throw new UnreadableEntry("the entry is encrypted");
    if (z.method !== METHOD_STORED && z.method !== METHOD_DEFLATED)
        throw new UnreadableEntry(`compression method ${z.method} is not one preflight reads (stored or deflated)`);
    const fh = await open(build.source, "r");
    try {
        const { size } = await fh.stat();
        const read = async (position, length) => {
            if (position < 0 || length < 0 || position + length > size)
                throw new UnreadableEntry("the entry's data runs outside the zip");
            const buf = Buffer.alloc(length);
            const { bytesRead } = await fh.read(buf, 0, length, position);
            if (bytesRead !== length)
                throw new UnreadableEntry("short read");
            return buf;
        };
        const local = await read(z.localOffset, LOCAL_SIZE);
        if (local.readUInt32LE(0) !== SIG_LOCAL)
            throw new UnreadableEntry("the entry's local header is missing");
        const dataAt = z.localOffset + LOCAL_SIZE + local.readUInt16LE(26) + local.readUInt16LE(28);
        const packed = await read(dataAt, entry.packedSize);
        let data;
        if (z.method === METHOD_STORED)
            data = packed;
        else {
            try {
                data = inflateRawSync(packed, { maxOutputLength: Math.max(1, maxBytes) });
            }
            catch (e) {
                throw new UnreadableEntry(`the entry does not inflate: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
        if (data.length !== entry.size)
            throw new UnreadableEntry(`the entry holds ${data.length} bytes, not the ${entry.size} its directory records`);
        return data;
    }
    finally {
        await fh.close();
    }
}
