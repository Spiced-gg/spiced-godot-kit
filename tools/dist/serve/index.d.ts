import { type IncomingMessage, type Server, type ServerResponse } from "node:http";
/** Where the mock SDK is served from. It never collides with the build's own paths in practice. */
export declare const MOCK_PATH = "/__spiced__/mock-sdk.js";
/** The page the platform injects the SDK into. */
export declare const ENTRY_DOCUMENT = "index.html";
export declare const DEFAULT_HOST = "127.0.0.1";
export declare const DEFAULT_PORT = 8060;
/**
 * The headers on every response. The policy is the published one, byte for
 * byte. COOP and COEP are the isolation headers the play page sends to every
 * game (spiced-dev-tools Architecture, serve row).
 */
export declare const SERVE_HEADERS: Readonly<Record<string, string>>;
/** The tag serve puts at the top of the entry document's <head>. */
export declare const MOCK_TAG = "<script src=\"/__spiced__/mock-sdk.js\"></script>";
/**
 * Puts the mock's <script src> just after the document's first <head> start
 * tag, found by the same tokenizer preflight uses, so a `<head>` inside a
 * comment or a script is never the one chosen. Returns null when the document
 * has no <head> (spiced.gg refuses such a build; preflight says why).
 */
export declare function injectMock(html: string): string | null;
/** True for localhost and any loopback address (127.0.0.0/8, ::1, ::ffff:127.x). */
export declare function isLoopback(host: string): boolean;
export declare function nonLoopbackWarning(host: string, root: string): string;
export interface ServeOptions {
    /** The build folder; it must hold index.html at its root. */
    root: string;
    host?: string;
    /** 0 picks a free port. */
    port?: number;
    /** false serves the build with no window.spiced, as any other host would. */
    mock?: boolean;
}
export interface Running {
    server: Server;
    /** The page URL, e.g. http://127.0.0.1:8060/ */
    url: string;
    close: () => Promise<void>;
}
export interface Log {
    err: (line: string) => void;
}
/** A folder that does not exist or has no index.html: the server would serve nothing a player could open. */
export declare class BuildFolderError extends Error {
}
/**
 * The request handler: the mock at MOCK_PATH, the entry document with the
 * mock injected, and the build's files as they are. Query strings (?guest=1,
 * ?config=<json>, ?selftest=1) are left on the page URL for the mock and the
 * game to read; they never change which file is served.
 */
export declare function createHandler(root: string, mock: boolean, log: Log): (req: IncomingMessage, res: ServerResponse) => void;
/**
 * Starts the server. Resolves once it is listening. Warns on `log.err` when
 * the host is not a loopback address, before binding.
 */
export declare function serve(options: ServeOptions, log: Log): Promise<Running>;
