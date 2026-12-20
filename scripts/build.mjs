import { build } from "esbuild";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";

const MAX_PLUGIN_BYTES = 512 * 1024;

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.mjs",
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  minify: true,
  legalComments: "eof",
});

const packageInfo = JSON.parse(await readFile("package.json", "utf8"));
const releaseConfig = JSON.parse(await readFile("release.json", "utf8"));
const bytes = (await readFile("dist/index.mjs")).byteLength;
assert(
  bytes <= MAX_PLUGIN_BYTES,
  `Plugin is ${bytes} bytes; BookOrbit allows at most ${MAX_PLUGIN_BYTES}`,
);

// Mirror BookOrbit's isolated child-process ESM inspection and plugin-shape checks.
const inspect = `
const { pathToFileURL } = await import('node:url');
const { default: plugin } = await import(pathToFileURL(process.argv[1]).href);
process.stdout.write(JSON.stringify({
  apiVersion: plugin.apiVersion,
  version: plugin.version,
  update: plugin.update,
  type: plugin.type,
  label: plugin.label,
  requiresCredential: plugin.requiresCredential,
  credentialKind: plugin.credentialKind,
  usesCategories: plugin.usesCategories,
  seedsBack: plugin.seedsBack,
  mediaKinds: plugin.mediaKinds,
  supportsIsbnSearch: plugin.supportsIsbnSearch,
  defaultBaseUrl: plugin.defaultBaseUrl,
  settingsFields: plugin.settingsFields,
  hasSearch: typeof plugin.search === 'function',
  hasTest: typeof plugin.test === 'function',
  hasResolveFile: typeof plugin.resolveFile === 'function',
  hasFetchTorrentFile: typeof plugin.fetchTorrentFile === 'function',
}));
`;

const { stdout } = await promisify(execFile)(
  process.execPath,
  ["--input-type=module", "-e", inspect, resolve("dist/index.mjs")],
  {
    timeout: 5000,
    maxBuffer: 64 * 1024,
    env: { PATH: process.env.PATH ?? "" },
  },
);

const plugin = JSON.parse(stdout);
assert.equal(plugin.apiVersion, 1);
assert.equal(plugin.version, packageInfo.version);
assert.equal(plugin.type, releaseConfig.type);
assert.match(plugin.type, /^[a-z0-9][a-z0-9-]{0,29}$/);
assert(
  typeof plugin.label === "string" && plugin.label.trim() !== "",
  "Plugin must declare a non-empty label",
);
assert.equal(typeof plugin.requiresCredential, "boolean");
assert.equal(typeof plugin.usesCategories, "boolean");
assert.equal(typeof plugin.seedsBack, "boolean");
assert(
  Array.isArray(plugin.mediaKinds) && plugin.mediaKinds.length > 0,
  "Plugin must declare at least one media kind",
);
assert(
  plugin.hasSearch && plugin.hasTest && plugin.hasResolveFile,
  "Bundle must expose BookOrbit's search, test, and resolveFile methods",
);
assert(
  !plugin.hasFetchTorrentFile,
  "Direct-file plugins must not also declare fetchTorrentFile",
);
assert(
  plugin.update && typeof plugin.update === "object",
  "Missing update channel",
);
assert.equal(plugin.update.ed25519PublicKey, releaseConfig.publicKey);
assert.match(plugin.update.ed25519PublicKey, /^[A-Za-z0-9_-]{43}$/);
assert.equal(new URL(plugin.update.manifestUrl).protocol, "https:");

await writeFile("dist/plugin.json", JSON.stringify(plugin, null, 2) + "\n");
console.log(
  `BookOrbit upload checks passed: ${bytes}/${MAX_PLUGIN_BYTES} bytes, isolated import succeeded (${plugin.type}@${plugin.version}).`,
);
