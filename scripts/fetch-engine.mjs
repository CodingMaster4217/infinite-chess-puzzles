/**
 * Fetch the Stockfish lite-single WASM binary (GPLv3) at build/dev time.
 *
 * The engine JS glue is vendored in public/engine/, but the .wasm is a
 * binary that our snapshot-push route cannot upload, so it is downloaded
 * here from the pinned npm package mirrors and verified by SHA-256.
 * The deployed site serves it same-origin; no CDN is contacted at runtime.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "19.0.2";
const FILE = "stockfish-19-lite-single.wasm";
const SHA256 = "ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de";
const MIRRORS = [
  `https://github.com/nmrugg/stockfish.js/releases/download/v${VERSION}/${FILE}`,
  `https://unpkg.com/stockfish@${VERSION}/bin/${FILE}`,
];

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dest = join(root, "public", "engine", FILE);

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

if (existsSync(dest) && sha256(readFileSync(dest)) === SHA256) {
  console.log(`[engine] ${FILE} already present and verified`);
  process.exit(0);
}

let lastError;
for (const url of MIRRORS) {
  try {
    console.log(`[engine] downloading ${url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (sha256(buf) !== SHA256) throw new Error("SHA-256 mismatch");
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, buf);
    console.log(`[engine] ${FILE} saved (${buf.length} bytes, SHA-256 verified)`);
    process.exit(0);
  } catch (err) {
    lastError = err;
    console.warn(`[engine] ${url} failed: ${err.message}`);
  }
}
console.error(`[engine] could not fetch ${FILE}: ${lastError?.message}`);
process.exit(1);
