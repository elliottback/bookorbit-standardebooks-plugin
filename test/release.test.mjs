import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { signRelease } from "../scripts/sign-release.mjs";

test("built bundle declares the pinned signed update channel", async () => {
  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  const releaseConfig = JSON.parse(await readFile("release.json", "utf8"));
  const descriptor = JSON.parse(await readFile("dist/plugin.json", "utf8"));

  assert.equal(descriptor.version, pkg.version);
  assert.equal(descriptor.type, releaseConfig.type);
  assert.equal(
    descriptor.update.manifestUrl,
    `https://github.com/${releaseConfig.repository}/releases/latest/download/${releaseConfig.type}.json`,
  );
  assert.equal(descriptor.update.ed25519PublicKey, releaseConfig.publicKey);
  assert.match(releaseConfig.publicKey, /^[A-Za-z0-9_-]{43}$/);
});

test("signRelease creates a BookOrbit-verifiable Ed25519 manifest", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pubX = publicKey.export({ format: "jwk" }).x;
  const pem = privateKey.export({ format: "pem", type: "pkcs8" });
  const source = Buffer.from("export default { apiVersion: 1 };\n");
  const config = {
    repository: "elliottback/bookorbit-standardebooks-plugin",
    type: "standard-ebooks",
    publicKey: pubX,
  };
  const descriptor = {
    type: "standard-ebooks",
    version: "1.2.3",
    update: { ed25519PublicKey: pubX },
  };

  const manifest = signRelease(source, descriptor, pem, config);
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.type, "standard-ebooks");
  assert.equal(manifest.version, "1.2.3");
  assert.equal(
    manifest.sourceUrl,
    "https://github.com/elliottback/bookorbit-standardebooks-plugin/releases/download/v1.2.3/index.mjs",
  );

  // Verify using BookOrbit's exact JWK Ed25519 verification path.
  const verifyKey = createPublicKey({
    key: { kty: "OKP", crv: "Ed25519", x: pubX },
    format: "jwk",
  });
  assert.equal(
    verify(null, source, verifyKey, Buffer.from(manifest.signature, "base64")),
    true,
  );
});
