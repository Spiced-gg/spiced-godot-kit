import { type Finding } from "../preflight/file-rules.js";
export interface PackOptions {
    /** The build folder. */
    dir: string;
    /** The zip to write. */
    out: string;
    /** A platform.json to put at the zip's root, in place of any in the build. */
    manifest?: string;
    /** Write the zip even when preflight refuses the build. */
    force?: boolean;
    /**
     * Tests only: the compression ratio above which the writer stores a file
     * instead of deflating it, in place of the published limit. Lets a test
     * make a zip that only the read-back check refuses. Not a CLI option.
     */
    writeRatioLimit?: number;
}
export interface PackResult {
    /** Whether the zip was written. */
    written: boolean;
    out: string;
    /** Preflight's findings on the build as it would be packed (the folder, with --manifest in place). */
    findings: Finding[];
    /** Preflight's findings on the written zip, read back (empty when nothing was written). */
    zipFindings: Finding[];
    /** Every refusal from either check, each listed once. */
    failures: Finding[];
    /** The names written to the zip, in order. */
    files: string[];
    /** Files in the folder that were not packed, because the platform would leave them out. */
    dropped: string[];
    /** Files stored rather than deflated, so they stay within the compression ratio limit. */
    storedForRatio: string[];
    /** The zip's size in bytes (0 when nothing was written). */
    bytes: number;
}
/** A pack that cannot start: a missing folder or manifest, an output path that cannot be written. */
export declare class PackInputError extends Error {
}
/** Runs preflight on the build, then (if it passes, or with --force) writes the zip and checks it read back. */
export declare function pack(opts: PackOptions): Promise<PackResult>;
