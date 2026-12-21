// A small zip writer (PKWARE APPNOTE.TXT) for `pack`: one file at a time,
// deflated, or stored when deflating would not shrink it or would push its
// compression ratio past the platform's limit. Node's zlib only; no zip64,
// because every limit spiced.gg publishes is far below where zip64 starts.
import { readFile } from "node:fs/promises";
import { deflateRawSync } from "node:zlib";
/** A build too big for a zip without zip64 (only reachable past preflight with --force). */
export class ZipTooLargeError extends Error {
}
const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const VERSION = 20; // 2.0: deflate
const MADE_BY = (3 << 8) | VERSION; // Unix host, so the mode below is read
const FILE_MODE = 0o100644; // a regular file, never a link
const FLAG_UTF8 = 0x0800;
const METHOD_STORED = 0;
const METHOD_DEFLATED = 8;
const U16_MAX = 0xffff;
const U32_MAX = 0xffffffff;
let crcTable;
/** CRC-32 (ISO 3309), as the zip format stores it. */
export function crc32(data) {
    if (crcTable === undefined) {
        crcTable = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++)
                c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            crcTable[n] = c >>> 0;
        }
    }
    const t = crcTable;
    let c = 0xffffffff;
    for (let i = 0; i < data.length; i++)
        c = t[(c ^ data[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}
/** A local time as DOS date and time; dates before 1980 become 1980-01-01. */
function dosDateTime(d) {
    if (d.getFullYear() < 1980)
        return { date: (0 << 9) | (1 << 5) | 1, time: 0 };
    const year = Math.min(d.getFullYear(), 2107);
    return {
        date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
        time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    };
}
function fits32(n, what) {
    if (n > U32_MAX)
        throw new ZipTooLargeError(`${what} is ${n} bytes, more than a zip without zip64 can hold`);
    return n;
}
/**
 * Writes `files` as a zip through `fh`, in the order given. `maxRatio` is the
 * platform's per-file compression ratio limit: a file that would compress
 * past it is stored instead, so the zip never trips that rule by itself.
 */
export async function writeZip(fh, files, maxRatio) {
    if (files.length > U16_MAX)
        throw new ZipTooLargeError(`${files.length} files are more than a zip without zip64 can hold`);
    const central = [];
    const storedForRatio = [];
    let offset = 0;
    const write = async (buf) => {
        let done = 0;
        while (done < buf.length) {
            const { bytesWritten } = await fh.write(buf, done, buf.length - done, offset + done);
            done += bytesWritten;
        }
        offset += buf.length;
    };
    for (const f of files) {
        const data = await readFile(f.source);
        const size = fits32(data.length, f.name);
        const crc = crc32(data);
        let method = METHOD_STORED;
        let body = data;
        if (size > 0) {
            const deflated = deflateRawSync(data, { level: 9 });
            if (deflated.length < size) {
                if (size > deflated.length * maxRatio)
                    storedForRatio.push(f.name);
                else
                    (method = METHOD_DEFLATED), (body = deflated);
            }
        }
        const packed = fits32(body.length, f.name);
        const name = Buffer.from(f.name, "utf8");
        const { date, time } = dosDateTime(f.mtime);
        const localOffset = fits32(offset, "the zip");
        const local = Buffer.alloc(30);
        local.writeUInt32LE(SIG_LOCAL, 0);
        local.writeUInt16LE(VERSION, 4);
        local.writeUInt16LE(FLAG_UTF8, 6);
        local.writeUInt16LE(method, 8);
        local.writeUInt16LE(time, 10);
        local.writeUInt16LE(date, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(packed, 18);
        local.writeUInt32LE(size, 22);
        local.writeUInt16LE(name.length, 26);
        local.writeUInt16LE(0, 28);
        await write(local);
        await write(name);
        await write(body);
        const cd = Buffer.alloc(46);
        cd.writeUInt32LE(SIG_CENTRAL, 0);
        cd.writeUInt16LE(MADE_BY, 4);
        cd.writeUInt16LE(VERSION, 6);
        cd.writeUInt16LE(FLAG_UTF8, 8);
        cd.writeUInt16LE(method, 10);
        cd.writeUInt16LE(time, 12);
        cd.writeUInt16LE(date, 14);
        cd.writeUInt32LE(crc, 16);
        cd.writeUInt32LE(packed, 20);
        cd.writeUInt32LE(size, 24);
        cd.writeUInt16LE(name.length, 28);
        // extra length, comment length, disk number, internal attributes: 0
        cd.writeUInt32LE((FILE_MODE << 16) >>> 0, 38);
        cd.writeUInt32LE(localOffset, 42);
        central.push(cd, name);
    }
    const cdOffset = fits32(offset, "the zip");
    const cdBuf = Buffer.concat(central);
    await write(cdBuf);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(SIG_EOCD, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(fits32(cdBuf.length, "the central directory"), 12);
    eocd.writeUInt32LE(cdOffset, 16);
    await write(eocd);
    return { files: files.length, bytes: offset, storedForRatio };
}
