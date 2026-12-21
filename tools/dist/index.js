import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const manifest = require("../package.json");
/** This package's name, as published. */
export const NAME = manifest.name;
/** This package's version, read from its own package.json so it can never disagree with it. */
export const VERSION = manifest.version;
export { checkBuild, CONTENT_RULES, FILE_RULES, PATH_RULE_COVERAGE, formatFinding, preflight, readBuild, RULES, } from "./preflight/index.js";
export { pack, PackInputError } from "./pack/index.js";
export { PACK_USAGE, packCommand } from "./pack/cli.js";
export { crc32, writeZip, ZipTooLargeError } from "./pack/zip.js";
export { PREFLIGHT_USAGE, preflightCommand } from "./preflight/cli.js";
export { BuildFolderError, createHandler, DEFAULT_HOST, DEFAULT_PORT, ENTRY_DOCUMENT, injectMock, isLoopback, MOCK_PATH, MOCK_TAG, nonLoopbackWarning, serve, SERVE_HEADERS, } from "./serve/index.js";
export { MIME_TYPES, mimeType } from "./serve/mime.js";
export { SERVE_USAGE, serveCommand } from "./serve/cli.js";
