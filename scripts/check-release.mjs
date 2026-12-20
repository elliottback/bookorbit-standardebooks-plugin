import assert from "node:assert/strict";
import { createHash, createPublicKey, verify } from "node:crypto";
import { appendFile, readFile } from "node:fs/promises";

const config = JSON.parse(await readFile("release.json", "utf8"));
const { version } = JSON.parse(await readFile("package.json", "utf8"));
assert.match(version, /^\d+\.\d+\.\d+$/, "package.json version must be semver");

const headers = {
  Accept: "application/vnd.github+json",
  ...(process.env.GH_TOKEN
    ? { Authorization: `Bearer ${process.env.GH_TOKEN}` }
    : {}),
};

let release = true;

const latestResponse = await fetch(
  `https://api.github.com/repos/${config.repository}/releases/latest`,
  { headers, signal: AbortSignal.timeout(15000) },
);
if (latestResponse.status !== 404) {
  assert(
    latestResponse.ok,
    `Latest release lookup failed: HTTP ${latestResponse.status}`,
  );
  const latest = await latestResponse.json();
  if (/^v\d+\.\d+\.\d+$/.test(latest.tag_name ?? "")) {
    const currentParts = version.split(".").map(Number);
    const latestParts = latest.tag_name.slice(1).split(".").map(Number);
    const firstDiff = currentParts.findIndex(
      (part, index) => part !== latestParts[index],
    );
    assert(
      firstDiff === -1 || currentParts[firstDiff] > latestParts[firstDiff],
      `Version ${version} must not be older than latest release ${latest.tag_name}`,
    );
  }
}

const tagResponse = await fetch(
  `https://api.github.com/repos/${config.repository}/releases/tags/v${version}`,
  { headers, signal: AbortSignal.timeout(15000) },
);
if (tagResponse.status !== 404) {
  assert(
    tagResponse.ok,
    `GitHub release lookup failed: HTTP ${tagResponse.status}`,
  );
  const existing = await tagResponse.json();
  assert(
    !existing.draft,
    "A draft release already exists for this version; finish or delete it before retrying",
  );
  const asset = existing.assets.find((a) => a.name === `${config.type}.json`);
  assert(asset, `Published release v${version} is missing ${config.type}.json`);
  const manifestResponse = await fetch(asset.browser_download_url, {
    signal: AbortSignal.timeout(15000),
  });
  assert(
    manifestResponse.ok,
    `Could not download published manifest: HTTP ${manifestResponse.status}`,
  );
  const manifest = await manifestResponse.json();
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.type, config.type);
  assert.equal(manifest.version, version);

  const source = await readFile("dist/index.mjs");
  const digest = createHash("sha256").update(source).digest("hex");
  assert.equal(
    manifest.sha256,
    digest,
    `Plugin bundle changed since v${version} was published; bump package.json version`,
  );

  const key = createPublicKey({
    key: { kty: "OKP", crv: "Ed25519", x: config.publicKey },
    format: "jwk",
  });
  assert(
    verify(null, source, key, Buffer.from(manifest.signature, "base64")),
    "Published Ed25519 signature is invalid",
  );
  release = false;
}

if (process.env.GITHUB_OUTPUT) {
  await appendFile(
    process.env.GITHUB_OUTPUT,
    `release=${release}\nversion=${version}\n`,
  );
}

console.log(
  release
    ? `Version ${version} is ready for signed release.`
    : `Version ${version} is already published and verified.`,
);
