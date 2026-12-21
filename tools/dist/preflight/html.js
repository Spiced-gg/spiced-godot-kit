// A small HTML tokenizer for preflight's HTML rules (SK-006). It finds start
// tags with their attributes, script element bodies, and the constructs the
// public rules refuse when left unterminated: a comment, a tag, a script
// element, a CDATA section or a declaration (`<!...`, `<?...`). It builds no
// tree and never guesses: where it cannot tell, it reports the construct.
//
// Only script and style are read as raw text, so a tag inside any other
// element (noscript, textarea, template) is still checked. That errs toward
// reporting, never toward letting something through.
const WS = /[\t\n\f\r ]/;
const LETTER = /[A-Za-z]/;
const RAW_TEXT = new Set(["script", "style"]);
/** Decodes numeric character references, and the named ones that spell URL separators. */
export function decodeReferences(s) {
    if (!s.includes("&"))
        return s;
    return s.replace(/&(?:#[xX]([0-9A-Fa-f]+)|#([0-9]+)|(Tab|NewLine|colon));?/g, (m, hex, dec, named) => {
        if (named === "Tab")
            return "\t";
        if (named === "NewLine")
            return "\n";
        if (named === "colon")
            return ":";
        const cp = hex !== undefined ? parseInt(hex, 16) : parseInt(dec ?? "", 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    });
}
/** Line number (from 1) of an offset. */
export function lineOf(text, offset) {
    let line = 1;
    for (let i = text.indexOf("\n"); i !== -1 && i < offset; i = text.indexOf("\n", i + 1))
        line++;
    return line;
}
/** Finds `</name` followed by whitespace, `/` or `>`, case-insensitively, from `from`. */
function findEndTag(html, name, from) {
    const re = new RegExp(`</${name}(?=[\\t\\n\\f\\r />]|$)`, "gi");
    re.lastIndex = from;
    const m = re.exec(html);
    return m === null ? -1 : m.index;
}
/**
 * Reads a tag's attributes from just after its name. Returns the attributes and
 * the offset after the closing `>`, or -1 when the document ends first.
 */
function readAttrs(html, i) {
    const attrs = [];
    const n = html.length;
    for (;;) {
        while (i < n && (WS.test(html[i] ?? "") || html[i] === "/"))
            i++;
        if (i >= n)
            return { attrs, end: -1 };
        if (html[i] === ">")
            return { attrs, end: i + 1 };
        // Attribute name: up to whitespace, "/", ">" or "=" (a leading "=" is part of the name).
        const start = i;
        i++;
        while (i < n && !WS.test(html[i] ?? "") && html[i] !== "/" && html[i] !== ">" && html[i] !== "=")
            i++;
        const name = html.slice(start, i).toLowerCase();
        let j = i;
        while (j < n && WS.test(html[j] ?? ""))
            j++;
        if (html[j] !== "=") {
            attrs.push({ name, value: null });
            continue;
        }
        j++;
        while (j < n && WS.test(html[j] ?? ""))
            j++;
        if (j >= n)
            return { attrs, end: -1 };
        const q = html[j];
        if (q === '"' || q === "'") {
            const close = html.indexOf(q, j + 1);
            if (close === -1)
                return { attrs, end: -1 };
            attrs.push({ name, value: decodeReferences(html.slice(j + 1, close)) });
            i = close + 1;
        }
        else {
            let k = j;
            while (k < n && !WS.test(html[k] ?? "") && html[k] !== ">")
                k++;
            attrs.push({ name, value: decodeReferences(html.slice(j, k)) });
            i = k;
        }
    }
}
/** Tokenizes a document. */
export function tokenize(html) {
    const tags = [];
    const scripts = [];
    const stop = (construct, offset) => ({ tags, scripts, unterminated: { construct, offset } });
    let i = 0;
    for (;;) {
        const lt = html.indexOf("<", i);
        if (lt === -1)
            return { tags, scripts };
        const c = html[lt + 1] ?? "";
        if (html.startsWith("<!--", lt)) {
            const body = lt + 4;
            if (html.startsWith(">", body))
                i = body + 1;
            else if (html.startsWith("->", body))
                i = body + 2;
            else {
                const a = html.indexOf("-->", body);
                const b = html.indexOf("--!>", body);
                if (a === -1 && b === -1)
                    return stop("comment", lt);
                i = a !== -1 && (b === -1 || a < b) ? a + 3 : b + 4;
            }
        }
        else if (html.startsWith("<![CDATA[", lt)) {
            const end = html.indexOf("]]>", lt + 9);
            if (end === -1)
                return stop("CDATA section", lt);
            i = end + 3;
        }
        else if (c === "!" || c === "?") {
            const end = html.indexOf(">", lt + 2);
            if (end === -1)
                return stop("declaration", lt);
            i = end + 1;
        }
        else if (c === "/") {
            const d = html[lt + 2] ?? "";
            if (d === ">")
                i = lt + 3;
            else if (LETTER.test(d)) {
                let k = lt + 2;
                while (k < html.length && !WS.test(html[k] ?? "") && html[k] !== "/" && html[k] !== ">")
                    k++;
                const { end } = readAttrs(html, k);
                if (end === -1)
                    return stop("tag", lt);
                i = end;
            }
            else {
                // A bogus comment, closed by the next ">".
                const end = html.indexOf(">", lt + 2);
                if (end === -1)
                    return stop("tag", lt);
                i = end + 1;
            }
        }
        else if (LETTER.test(c)) {
            let k = lt + 1;
            while (k < html.length && !WS.test(html[k] ?? "") && html[k] !== "/" && html[k] !== ">")
                k++;
            const name = html.slice(lt + 1, k).toLowerCase();
            const { attrs, end } = readAttrs(html, k);
            if (end === -1)
                return stop("tag", lt);
            const tag = { name, attrs, offset: lt, end };
            tags.push(tag);
            i = end;
            if (RAW_TEXT.has(name)) {
                const close = findEndTag(html, name, end);
                if (close === -1) {
                    if (name === "script") {
                        scripts.push({ tag, body: html.slice(end) });
                        return stop("script element", lt);
                    }
                    return { tags, scripts }; // an unclosed style runs to the end; the rules name only script
                }
                if (name === "script")
                    scripts.push({ tag, body: html.slice(end, close) });
                i = close;
            }
        }
        else {
            i = lt + 1; // a "<" that starts no tag is text
        }
    }
}
