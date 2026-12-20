import packageInfo from "../package.json" with { type: "json" };
import releaseConfig from "../release.json" with { type: "json" };
import type { IndexerPlugin } from "../vendor/bookorbit-plugin-api.js";
import { resolveReleaseFile, searchCatalog, testConnection } from "./client.js";
import { DEFAULT_BASE_URL, DEFAULT_FORMATS, FORMAT_OPTIONS } from "./types.js";

const plugin: IndexerPlugin = {
  apiVersion: 1,
  version: packageInfo.version,
  type: releaseConfig.type,
  label: "Standard Ebooks",
  update: {
    manifestUrl: `https://github.com/${releaseConfig.repository}/releases/latest/download/${releaseConfig.type}.json`,
    ed25519PublicKey: releaseConfig.publicKey,
  },
  requiresCredential: false,
  credentialKind: null,
  mediaKinds: ["ebook"],
  supportsIsbnSearch: false,
  usesCategories: false,
  seedsBack: false,
  defaultBaseUrl: DEFAULT_BASE_URL,
  baseUrlHint:
    "Leave as https://standardebooks.org unless pointing at a local test mirror.",
  settingsFields: [
    {
      key: "formats",
      type: "string",
      format: "list",
      options: FORMAT_OPTIONS,
      minItems: 1,
      label: "Preferred formats",
      default: DEFAULT_FORMATS.join(","),
      hint: "Formats to return in preference order: epub (Compatible EPUB), kepub (Kobo KEPUB), azw3 (Kindle AZW3), or advanced-epub (Advanced EPUB).",
    },
  ],
  search(query, config, host, signal) {
    return searchCatalog(query, config, host, signal);
  },
  test(config, host) {
    return testConnection(config, host);
  },
  resolveFile(release, config, host, signal) {
    return resolveReleaseFile(release, config, host, signal);
  },
};

export default plugin;
