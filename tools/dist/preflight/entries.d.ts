/** One archive entry, as the platform would see it. */
export interface Entry {
    /** The path as stored: zip entry name, or a folder walk's relative path with "/". */
    path: string;
    /** Whether the entry is a folder. */
    dir: boolean;
    /** Unpacked size in bytes (0 for a folder). */
    size: number;
    /** Packed size in bytes, when read from a zip. */
    packedSize?: number;
    /** A symbolic link. */
    symlink: boolean;
    /** A file with more than one hard link (folder input only; a zip cannot record one). */
    hardLink: boolean;
    /** Where the entry's data lives, when read from a zip: its local header, compression method and flags. */
    zip?: {
        localOffset: number;
        method: number;
        flags: number;
    };
    /**
     * Folder input only: the file this entry's contents come from, when it is
     * not at `path` under the folder (pack's `--manifest` puts a platform.json
     * from elsewhere at the root).
     */
    file?: string;
}
/** A build read for checking. */
export interface Build {
    kind: "dir" | "zip";
    /** The folder or zip file the build was read from, for reading file contents. */
    source?: string;
    /** The zip file's own size, for a zip input. */
    zipBytes?: number;
    entries: Entry[];
}
/** A zip the reader cannot make sense of. Preflight reports it as a refusal. */
export declare class ZipFormatError extends Error {
}
/** Walks a folder without following links. Every file and folder is one entry. */
export declare function readDir(root: string): Promise<Build>;
/** Reads a zip's entry list from its central directory, never its contents. */
export declare function readZip(file: string): Promise<Build>;
/** A file whose contents preflight cannot read, with the reason. */
export declare class UnreadableEntry extends Error {
}
/**
 * Reads one file's contents into memory, never more than `maxBytes`. A zip
 * entry is read from its local header and inflated in memory; nothing is
 * written anywhere. Throws UnreadableEntry when the contents cannot be read.
 */
export declare function readEntryData(build: Build, entry: Entry, maxBytes: number): Promise<Buffer>;
