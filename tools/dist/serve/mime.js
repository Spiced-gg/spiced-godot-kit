// Content types for the files a build may hold. The served-extension list is
// the platform's (generated/extensions.json); this map only says how a browser
// should read each one. A test checks every served extension has an entry, so
// a new one in the table fails until it is added here.
//
// Engine data (.data, .pck, .unityweb and the like) is plain bytes to the
// browser: each engine's loader fetches and reads it itself.
const TEXT = "; charset=utf-8";
const BYTES = "application/octet-stream";
export const MIME_TYPES = Object.freeze({
    html: `text/html${TEXT}`,
    htm: `text/html${TEXT}`,
    js: `text/javascript${TEXT}`,
    mjs: `text/javascript${TEXT}`,
    wasm: "application/wasm",
    data: BYTES,
    symbols: `text/plain${TEXT}`,
    mem: BYTES,
    css: `text/css${TEXT}`,
    json: `application/json${TEXT}`,
    txt: `text/plain${TEXT}`,
    xml: `application/xml${TEXT}`,
    md: `text/markdown${TEXT}`,
    toml: `application/toml${TEXT}`,
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    avif: "image/avif",
    ico: "image/x-icon",
    cur: "image/x-icon",
    mp3: "audio/mpeg",
    ogg: "audio/ogg",
    wav: "audio/wav",
    webm: "video/webm",
    mp4: "video/mp4",
    m4a: "audio/mp4",
    woff: "font/woff",
    woff2: "font/woff2",
    ttf: "font/ttf",
    otf: "font/otf",
    pck: BYTES,
    unityweb: BYTES,
    bundle: BYTES,
    bin: BYTES,
    atlas: `text/plain${TEXT}`,
    glb: "model/gltf-binary",
    gltf: `model/gltf+json${TEXT}`,
});
/** The content type for a file name; bytes when the extension is unknown. */
export function mimeType(name) {
    const dot = name.lastIndexOf(".");
    if (dot <= 0 || dot === name.length - 1)
        return BYTES;
    return MIME_TYPES[name.slice(dot + 1).toLowerCase()] ?? BYTES;
}
