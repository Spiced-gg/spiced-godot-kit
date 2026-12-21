/** This package's name, as published. */
export declare const NAME: string;
/** This package's version, read from its own package.json so it can never disagree with it. */
export declare const VERSION: string;
export { checkBuild, CONTENT_RULES, FILE_RULES, PATH_RULE_COVERAGE, formatFinding, preflight, readBuild, RULES, type Build, type ContentRuleId, type Entry, type FileRuleId, type Finding, type PreflightResult, type RuleId, type Severity, } from "./preflight/index.js";
export { pack, PackInputError, type PackOptions, type PackResult } from "./pack/index.js";
export { PACK_USAGE, packCommand } from "./pack/cli.js";
export { crc32, writeZip, ZipTooLargeError, type ZipFile, type ZipWritten } from "./pack/zip.js";
export { PREFLIGHT_USAGE, preflightCommand, type Io } from "./preflight/cli.js";
export { BuildFolderError, createHandler, DEFAULT_HOST, DEFAULT_PORT, ENTRY_DOCUMENT, injectMock, isLoopback, MOCK_PATH, MOCK_TAG, nonLoopbackWarning, serve, SERVE_HEADERS, type Log, type Running, type ServeOptions, } from "./serve/index.js";
export { MIME_TYPES, mimeType } from "./serve/mime.js";
export { SERVE_USAGE, serveCommand } from "./serve/cli.js";
