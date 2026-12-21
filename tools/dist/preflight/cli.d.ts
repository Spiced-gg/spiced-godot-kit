export interface Io {
    out: (line: string) => void;
    err: (line: string) => void;
}
export declare const PREFLIGHT_USAGE = "usage: spiced-dev-tools preflight <dir|zip>";
/**
 * Runs `preflight <dir|zip>`. Findings go to stdout, one line each with its
 * rule ID; the summary goes to stderr. Exit code: 0 when nothing would be
 * refused (left-out files alone do not fail), 1 when something would be,
 * 2 for a usage error or an input that cannot be read.
 */
export declare function preflightCommand(args: string[], io?: Io): Promise<number>;
