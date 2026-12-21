import { type FileHandle } from "node:fs/promises";
/** One file to write. */
export interface ZipFile {
    /** The stored name, with "/" between folders. */
    name: string;
    /** The file on disk its contents come from. */
    source: string;
    /** Modification time, stored in the entry's DOS date and time. */
    mtime: Date;
}
/** What was written. */
export interface ZipWritten {
    files: number;
    bytes: number;
    /** Files stored rather than deflated, because deflating would trip the ratio limit. */
    storedForRatio: string[];
}
/** A build too big for a zip without zip64 (only reachable past preflight with --force). */
export declare class ZipTooLargeError extends Error {
}
/** CRC-32 (ISO 3309), as the zip format stores it. */
export declare function crc32(data: Uint8Array): number;
/**
 * Writes `files` as a zip through `fh`, in the order given. `maxRatio` is the
 * platform's per-file compression ratio limit: a file that would compress
 * past it is stored instead, so the zip never trips that rule by itself.
 */
export declare function writeZip(fh: FileHandle, files: ZipFile[], maxRatio: number): Promise<ZipWritten>;
