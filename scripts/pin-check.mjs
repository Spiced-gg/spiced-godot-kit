#!/usr/bin/env node
// Pin check (KIT-ADR-005): tools/ must be a byte-for-byte copy of the published
// @spiced-gg/dev-tools tarball at the version tools/PIN.json records.
//
//   node scripts/pin-check.mjs [--tarball FILE]
//
// 1. Fetch the tarball for PIN's version from the npm registry (or read
//    --tarball FILE, for offline runs).
// 2. Its sha512 integrity must equal PIN.integrity, and its sha256 must equal
//    PIN.tarball_sha256.
// 3. Every file in the tarball's package/ folder must exist in tools/ with the
//    same bytes, and tools/ must hold no file the tarball lacks (PIN.json
//    aside).
//
// Node 22+ standard library only, so it runs from a fresh clone with no
// npm install. Exit 0 = pin holds; 1 = any mismatch; 2 = usage or fetch error.

import { createHash } from "node:crypto";
import { readFileSync, readdirSync, lstatSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const toolsDir = join(root, "tools");
const pin = JSON.parse(readFileSync(join(toolsDir, "PIN.json"), "utf8"));

for (const key of ["package", "version", "integrity", "tarball_sha256"]) {
  if (typeof pin[key] !== "string" || pin[key] === "") {
    console.error(`pin-check: tools/PIN.json has no ${key}`);
    process.exit(2);
  }
}

async function fetchTarball() {
  const i = process.argv.indexOf("--tarball");
  if (i !== -1) return readFileSync(process.argv[i + 1]);
  const name = pin.package;
  const base = name.split("/").pop();
  const url = `https://registry.npmjs.org/${name}/-/${base}-${pin.version}.tgz`;
  console.log(`pin-check: fetching ${url}`);
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) {
    console.error(`pin-check: HTTP ${res.status} for ${url}`);
    process.exit(2);
  }
  return Buffer.from(await res.arrayBuffer());
}

// Minimal ustar reader: regular files only, with pax `path` overrides.
function untar(buf) {
  const files = new Map();
  let off = 0;
  let paxPath = null;
  const str = (b) => b.toString("utf8").replace(/\0.*$/s, "");
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const size = parseInt(str(h.subarray(124, 136)).trim() || "0", 8);
    const type = String.fromCharCode(h[156] || 48);
    const prefix = str(h.subarray(345, 500));
    let name = str(h.subarray(0, 100));
    if (prefix) name = `${prefix}/${name}`;
    const body = buf.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "x") {
      const m = /\d+ path=([^\n]*)\n/.exec(body.toString("utf8"));
      paxPath = m ? m[1] : null;
      continue;
    }
    if (type === "g") continue;
    if (paxPath) {
      name = paxPath;
      paxPath = null;
    }
    if (type === "0" || type === "\0" || type === "7") files.set(name, Buffer.from(body));
  }
  return files;
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    const st = lstatSync(p);
    if (st.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const tgz = await fetchTarball();
const failures = [];

const integrity = "sha512-" + createHash("sha512").update(tgz).digest("base64");
const sha256 = createHash("sha256").update(tgz).digest("hex");
console.log(`pin-check: ${pin.package}@${pin.version}`);
console.log(`  integrity  ${integrity}`);
console.log(`  sha256     ${sha256}`);
if (integrity !== pin.integrity) failures.push(`tarball integrity ${integrity} != PIN ${pin.integrity}`);
if (sha256 !== pin.tarball_sha256) failures.push(`tarball sha256 ${sha256} != PIN ${pin.tarball_sha256}`);

const entries = untar(gunzipSync(tgz));
const expected = new Map();
for (const [name, bytes] of entries) {
  if (!name.startsWith("package/")) {
    failures.push(`tarball entry outside package/: ${name}`);
    continue;
  }
  expected.set(name.slice("package/".length), bytes);
}

const pkgJson = expected.get("package.json");
if (!pkgJson) failures.push("tarball has no package.json");
else {
  const meta = JSON.parse(pkgJson.toString("utf8"));
  if (meta.name !== pin.package || meta.version !== pin.version) {
    failures.push(`tarball is ${meta.name}@${meta.version}, PIN says ${pin.package}@${pin.version}`);
  }
}

const present = new Set();
for (const abs of walk(toolsDir)) {
  const rel = relative(toolsDir, abs).split(sep).join("/");
  if (rel === "PIN.json") continue;
  present.add(rel);
  const want = expected.get(rel);
  if (!want) {
    failures.push(`tools/${rel}: not in the published tarball`);
    continue;
  }
  const have = readFileSync(abs);
  if (!have.equals(want)) failures.push(`tools/${rel}: differs from the published tarball`);
}
for (const rel of expected.keys()) {
  if (!present.has(rel)) failures.push(`tools/${rel}: missing (in the published tarball)`);
}

console.log(`  files      ${expected.size} in tarball, ${present.size} in tools/ (PIN.json aside)`);
if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f}`);
  console.error(`pin-check: ${failures.length} failure(s): tools/ does not match ${pin.package}@${pin.version}`);
  process.exit(1);
}
console.log(`pin-check: OK, tools/ equals ${pin.package}@${pin.version}`);
