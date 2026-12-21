/** One limit row from generated/limits.json. */
export interface Limit {
    id: string;
    value: number;
    unit: string;
    text: string;
}
export interface ExtensionsTable {
    served: string[];
    archives: string[];
    leftovers: string[];
}
export interface LimitsTable {
    archive: Limit[];
    paths: Limit[];
}
export interface PathRulesTable {
    rules: {
        id: string;
        text: string;
    }[];
    reservedNames: {
        names: string[];
        examples: string[];
    };
    nameEndings: string[];
}
/** The tables preflight's file rules read, with the limits looked up by id. */
export interface FileTables {
    extensions: ExtensionsTable;
    limits: {
        maxZipBytes: number;
        maxEntries: number;
        maxUnpackedBytes: number;
        maxFileBytes: number;
        maxHtmlFileBytes: number;
        maxCompressionRatio: number;
        maxPathChars: number;
        maxNameChars: number;
    };
    pathRules: PathRulesTable;
}
/** Loads (once) the tables the file rules read. */
export declare function fileTables(): FileTables;
/** One row of generated/javascript-url-attributes.json: "*" means any element. */
export interface JavascriptUrlRow {
    attribute: string;
    elements: "*" | string[];
}
/** One platform.json key and its bounds, from generated/platform-json.json. */
export type ManifestKey = {
    key: string;
    type: "string";
    maxLength: number;
    meaning: string;
} | {
    key: string;
    type: "integer";
    min: number;
    max: number;
    meaning: string;
} | {
    key: string;
    type: "boolean";
    meaning: string;
} | {
    key: string;
    type: "object";
    maxEntries: number;
    keyMinLength: number;
    keyMaxLength: number;
    meaning: string;
};
export interface PlatformJsonTable {
    maxBytes: number;
    zeroBytesRejected: boolean;
    keys: ManifestKey[];
    retiredKeys: string[];
}
/** The tables preflight's HTML and platform.json rules read. */
export interface ContentTables {
    /** The published event-handler attribute names, lower case. */
    eventHandlers: string[];
    javascriptUrl: JavascriptUrlRow[];
    platformJson: PlatformJsonTable;
}
/** Loads (once) the tables the HTML and platform.json rules read. */
export declare function contentTables(): ContentTables;
