/** One attribute, its value with character references decoded (null when it has none). */
export interface Attr {
    name: string;
    value: string | null;
}
/** One start tag. Names are lower case. */
export interface StartTag {
    name: string;
    attrs: Attr[];
    /** Offset of the `<` in the document. */
    offset: number;
    /** Offset just after the tag's closing `>`. */
    end: number;
}
/** What was left unterminated, as the public rules name it. */
export type Construct = "comment" | "tag" | "script element" | "CDATA section" | "declaration";
export interface Unterminated {
    construct: Construct;
    offset: number;
}
export interface Tokens {
    tags: StartTag[];
    /** Each script element: its start tag and the text up to `</script`. */
    scripts: {
        tag: StartTag;
        body: string;
    }[];
    /** The first unterminated construct, if any. Tokenizing stops there. */
    unterminated?: Unterminated;
}
/** Decodes numeric character references, and the named ones that spell URL separators. */
export declare function decodeReferences(s: string): string;
/** Line number (from 1) of an offset. */
export declare function lineOf(text: string, offset: number): number;
/** Tokenizes a document. */
export declare function tokenize(html: string): Tokens;
