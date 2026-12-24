// Builds windows-update.json with SHA-256 hashes and Ed25519 signatures matching Sparkle's EdDSA key.
// Usage: node scripts/win-update-manifest.mjs <version> <download-url-prefix> <output.json> [x64=<path>] [arm64=<path>]
// Reads the base64 Ed25519 private seed (same format as SPARKLE_PRIVATE_KEY) from stdin.
import { createHash, createPrivateKey, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const [version, prefix, output, ...entries] = process.argv.slice(2);
if (!version || !prefix || !output || entries.length === 0) {
  console.error("Usage: node win-update-manifest.mjs <version> <url-prefix> <output> x64=<path> [arm64=<path>]");
  process.exit(1);
}

const rawKey = Buffer.from(readFileSync(0, "utf8").trim(), "base64");
// Sparkle's generate_keys outputs a 32-byte seed (or 64-byte seed+public key in legacy exports).
const seed = rawKey.length === 32 || rawKey.length === 64 ? rawKey.subarray(0, 32) : null;
if (!seed) {
  console.error(`Unexpected Ed25519 private key length: ${rawKey.length} bytes`);
  process.exit(1);
}

// Wrap the 32-byte seed in RFC 8410 PKCS#8 DER for Node's native Ed25519 signer.
const pkcs8Header = Buffer.from("302e020100300506032b657004220420", "hex");
const privateKey = createPrivateKey({ key: Buffer.concat([pkcs8Header, seed]), format: "der", type: "pkcs8" });

const baseUrl = prefix.endsWith("/") ? prefix : `${prefix}/`;
const manifest = { version };

const validArches = new Set(["x64", "arm64"]);

for (const entry of entries) {
  const sep = entry.indexOf("=");
  const arch = sep > 0 ? entry.slice(0, sep) : "";
  const file = sep > 0 ? entry.slice(sep + 1) : "";
  if (!validArches.has(arch) || !file) {
    console.error(`Invalid entry "${entry}", expected x64=<path> or arm64=<path>`);
    process.exit(1);
  }
  const bytes = readFileSync(file);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  manifest[arch] = {
    url: `${baseUrl}${basename(file)}`,
    sha256,
    // The updater of 0.4.0 checks only this one, over the file alone.
    signature: sign(null, bytes, privateKey).toString("base64"),
    release_signature: sign(null, Buffer.from(`OpenStreamDeck ${version} ${arch} ${sha256}`), privateKey).toString("base64"),
  };
}

writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
