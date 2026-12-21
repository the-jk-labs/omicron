// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Creates an empty restic repository that opens instantly, for retention.test.sh only:
//   node backup/tests/fast-repository.mjs <directory>
//
// Restic makes every command spend about 0.8 s deriving the key from the password, which protects real
// backups. The test runs restic nearly 200 times, and `restic init` can't lower that cost, so this writes the
// two files a new repository consists of itself, with the cheapest scrypt parameters.
// Format: https://restic.readthedocs.io/en/stable/100_references.html#repository-format
import { createCipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

const PASSWORD = "test-password"; // The one retention.test.sh uses.
const SCRYPT = { N: 2, r: 1, p: 1 };

const directory = process.argv[2];
if (!directory) throw new Error("Usage: node fast-repository.mjs <directory>");

const littleEndian = (bytes) => bytes.reduceRight((number, byte) => (number << 8n) | BigInt(byte), 0n);

// Restic authenticates with Poly1305-AES, which Node doesn't offer.
function poly1305Aes({ k, r }, nonce, message) {
  const s = createCipheriv("aes-128-ecb", k, null).update(nonce);
  const clamped = Buffer.from(r);
  for (const i of [3, 7, 11, 15]) clamped[i] &= 15;
  for (const i of [4, 8, 12]) clamped[i] &= 252;
  const multiplier = littleEndian(clamped);
  let sum = 0n;
  for (let i = 0; i < message.length; i += 16) {
    const block = Buffer.concat([message.subarray(i, i + 16), Buffer.from([1])]);
    sum = ((sum + littleEndian(block)) * multiplier) % ((1n << 130n) - 5n);
  }
  const tag = BigInt.asUintN(128, sum + littleEndian(s));
  return Buffer.from(tag.toString(16).padStart(32, "0"), "hex").reverse();
}

function encrypt(key, json) {
  const nonce = randomBytes(16);
  const ciphertext = createCipheriv("aes-256-ctr", key.encrypt, nonce).update(JSON.stringify(json));
  return Buffer.concat([nonce, ciphertext, poly1305Aes(key, nonce, ciphertext)]);
}

const master = { encrypt: randomBytes(32), k: randomBytes(16), r: randomBytes(16) };
const salt = randomBytes(64);
const derived = scryptSync(PASSWORD, salt, 64, SCRYPT);
const user = { encrypt: derived.subarray(0, 32), k: derived.subarray(32, 48), r: derived.subarray(48) };

const key = JSON.stringify({
  created: new Date().toISOString(),
  username: "test",
  hostname: "test",
  kdf: "scrypt",
  ...SCRYPT,
  salt: salt.toString("base64"),
  data: encrypt(user, {
    mac: { k: master.k.toString("base64"), r: master.r.toString("base64") },
    encrypt: master.encrypt.toString("base64"),
  }).toString("base64"),
});

mkdirSync(join(directory, "keys"), { recursive: true });
writeFileSync(join(directory, "keys", createHash("sha256").update(key).digest("hex")), key);
writeFileSync(
  join(directory, "config"),
  // The polynomial only decides where large files are split; this is the one from restic's documentation.
  encrypt(master, { version: 2, id: randomBytes(32).toString("hex"), chunker_polynomial: "25b468838dcb75" }),
);
