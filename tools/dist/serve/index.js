// `serve`: a local server that serves a build the way spiced.gg does (SK-007).
// The Godot kit's tools/serve.py is the behavioural baseline, ported to Node.
//
// Every response carries the game script policy, exactly as the public docs
// publish it (generated/script-policy.json), and the cross-origin isolation
// headers the play page sends to every game. The entry document gets the mock
// SDK as an external <script src> at the top of its <head>, where the
// platform injects the real one: an inline script would break the policy.
import { readFileSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { isIP } from "node:net";
import { basename, resolve, sep } from "node:path";
import { tokenize } from "../preflight/html.js";
import { mimeType } from "./mime.js";
/** Where the mock SDK is served from. It never collides with the build's own paths in practice. */
export const MOCK_PATH = "/__spiced__/mock-sdk.js";
/** The page the platform injects the SDK into. */
export const ENTRY_DOCUMENT = "index.html";
export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PORT = 8060;
const PACKAGE = new URL("../../", import.meta.url); // dist/serve/ → the package root
function readScriptPolicy() {
    const table = JSON.parse(readFileSync(new URL("generated/script-policy.json", PACKAGE), "utf8"));
    if (typeof table.policy !== "string" || !table.policy.startsWith("script-src ")) {
        throw new Error("serve: generated/script-policy.json has no script policy");
    }
    return table.policy;
}
/**
 * The headers on every response. The policy is the published one, byte for
 * byte. COOP and COEP are the isolation headers the play page sends to every
 * game (spiced-dev-tools Architecture, serve row).
 */
export const SERVE_HEADERS = Object.freeze({
    "Content-Security-Policy": readScriptPolicy(),
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
    "Cache-Control": "no-store",
});
/** The tag serve puts at the top of the entry document's <head>. */
export const MOCK_TAG = `<script src="${MOCK_PATH}"></script>`;
/**
 * Puts the mock's <script src> just after the document's first <head> start
 * tag, found by the same tokenizer preflight uses, so a `<head>` inside a
 * comment or a script is never the one chosen. Returns null when the document
 * has no <head> (spiced.gg refuses such a build; preflight says why).
 */
export function injectMock(html) {
    const head = tokenize(html).tags.find((t) => t.name === "head");
    if (head === undefined)
        return null;
    return html.slice(0, head.end) + MOCK_TAG + html.slice(head.end);
}
/** True for localhost and any loopback address (127.0.0.0/8, ::1, ::ffff:127.x). */
export function isLoopback(host) {
    const h = host.replace(/^\[|\]$/g, "").toLowerCase();
    if (h === "localhost")
        return true;
    if (isIP(h) === 4)
        return h.startsWith("127.");
    if (isIP(h) === 6)
        return h === "::1" || /^(0:){7}1$/.test(h) || /^::ffff:127\./.test(h);
    return false;
}
export function nonLoopbackWarning(host, root) {
    return `serve: warning: --host ${host} is not a loopback address, so anyone who can reach this machine can load ${root}`;
}
/** A folder that does not exist or has no index.html: the server would serve nothing a player could open. */
export class BuildFolderError extends Error {
}
function send(res, status, type, body, head) {
    const bytes = typeof body === "string" ? Buffer.from(body, "utf8") : body;
    res.writeHead(status, { ...SERVE_HEADERS, "Content-Type": type, "Content-Length": String(bytes.length) });
    res.end(head ? undefined : bytes);
}
/**
 * The request handler: the mock at MOCK_PATH, the entry document with the
 * mock injected, and the build's files as they are. Query strings (?guest=1,
 * ?config=<json>, ?selftest=1) are left on the page URL for the mock and the
 * game to read; they never change which file is served.
 */
export function createHandler(root, mock, log) {
    const mockSource = mock ? readFileSync(new URL("mock/mock-sdk.js", PACKAGE)) : undefined;
    let warnedHead = false;
    async function handle(req, res) {
        const head = req.method === "HEAD";
        if (req.method !== "GET" && !head) {
            res.setHeader("Allow", "GET, HEAD");
            return send(res, 405, "text/plain; charset=utf-8", "method not allowed\n", false);
        }
        const rawPath = (req.url ?? "/").split(/[?#]/, 1)[0] ?? "/";
        let path;
        try {
            path = decodeURIComponent(rawPath);
        }
        catch {
            return send(res, 400, "text/plain; charset=utf-8", "bad request\n", head);
        }
        if (!path.startsWith("/") || path.includes("\0"))
            return send(res, 400, "text/plain; charset=utf-8", "bad request\n", head);
        if (mockSource !== undefined && path === MOCK_PATH)
            return send(res, 200, "text/javascript; charset=utf-8", mockSource, head);
        if (path === "/" || path === `/${ENTRY_DOCUMENT}`) {
            const html = await readFile(resolve(root, ENTRY_DOCUMENT), "utf8");
            let page = html;
            if (mockSource !== undefined) {
                const injected = injectMock(html);
                if (injected === null) {
                    if (!warnedHead)
                        log.err(`serve: warning: ${ENTRY_DOCUMENT} has no <head>, so the mock SDK was not injected; spiced.gg refuses this build (run preflight)`);
                    warnedHead = true;
                }
                else
                    page = injected;
            }
            return send(res, 200, "text/html; charset=utf-8", page, head);
        }
        // Any other file, as it is. A trailing slash serves that folder's index.html.
        let file = resolve(root, `.${path}`);
        if (path.endsWith("/"))
            file = resolve(file, "index.html");
        if (!(await inside(root, file)))
            return send(res, 404, "text/plain; charset=utf-8", "not found\n", head);
        const info = await stat(file).catch(() => undefined);
        if (info === undefined || !info.isFile())
            return send(res, 404, "text/plain; charset=utf-8", "not found\n", head);
        return send(res, 200, mimeType(basename(file)), await readFile(file), head);
    }
    return (req, res) => {
        handle(req, res).catch((e) => {
            log.err(`serve: ${req.method} ${req.url}: ${e instanceof Error ? e.message : String(e)}`);
            if (!res.headersSent)
                send(res, 500, "text/plain; charset=utf-8", "server error\n", req.method === "HEAD");
            else
                res.destroy();
        });
    };
}
/** True when `file`, with links resolved, is inside `root` (already resolved). A missing file counts as inside; stat finds it missing. */
async function inside(root, file) {
    if (file !== root && !file.startsWith(root + sep))
        return false;
    const real = await realpath(file).catch(() => undefined);
    return real === undefined || real === root || real.startsWith(root + sep);
}
/**
 * Starts the server. Resolves once it is listening. Warns on `log.err` when
 * the host is not a loopback address, before binding.
 */
export async function serve(options, log) {
    const host = options.host ?? DEFAULT_HOST;
    const port = options.port ?? DEFAULT_PORT;
    const root = await realpath(resolve(options.root)).catch(() => {
        throw new BuildFolderError(`${resolve(options.root)} does not exist`);
    });
    if (!(await stat(root)).isDirectory())
        throw new BuildFolderError(`${root} is not a folder`);
    const entry = await stat(resolve(root, ENTRY_DOCUMENT)).catch(() => undefined);
    if (entry === undefined || !entry.isFile())
        throw new BuildFolderError(`${resolve(root, ENTRY_DOCUMENT)} not found: the build needs index.html at its root`);
    if (!isLoopback(host))
        log.err(nonLoopbackWarning(host, root));
    const server = createServer(createHandler(root, options.mock ?? true, log));
    await new Promise((ok, fail) => {
        server.once("error", fail);
        server.listen(port, host, () => {
            server.off("error", fail);
            ok();
        });
    });
    const address = server.address();
    const shown = address.family === "IPv6" || host.includes(":") ? `[${address.address}]` : host;
    return {
        server,
        url: `http://${shown}:${address.port}/`,
        close: () => new Promise((ok) => {
            server.close(() => ok());
            server.closeAllConnections();
        }),
    };
}
