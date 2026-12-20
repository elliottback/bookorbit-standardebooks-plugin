import type {
  PluginHost,
  PluginIndexerConfig,
} from "../vendor/bookorbit-plugin-api.js";

export const DEFAULT_BASE_URL = "https://standardebooks.org";

export const FORMAT_OPTIONS = [
  "epub",
  "kepub",
  "azw3",
  "advanced-epub",
] as const;

export type StandardEbooksFormat = (typeof FORMAT_OPTIONS)[number];

export const DEFAULT_FORMATS: readonly StandardEbooksFormat[] = [
  "epub",
  "kepub",
];

interface FormatSpec {
  readonly variant: StandardEbooksFormat;
  /** BookOrbit canonical release format token. */
  readonly bookOrbitFormat: "epub" | "kepub" | "azw3";
  /** Human-readable suffix shown in the release title. */
  readonly label: string;
}

export const FORMAT_SPECS: Record<StandardEbooksFormat, FormatSpec> = {
  epub: {
    variant: "epub",
    bookOrbitFormat: "epub",
    label: "EPUB",
  },
  kepub: {
    variant: "kepub",
    bookOrbitFormat: "kepub",
    label: "KEPUB",
  },
  azw3: {
    variant: "azw3",
    bookOrbitFormat: "azw3",
    label: "AZW3",
  },
  "advanced-epub": {
    variant: "advanced-epub",
    bookOrbitFormat: "epub",
    label: "Advanced EPUB",
  },
};

interface ReleaseGuid {
  readonly path: string;
  readonly variant: StandardEbooksFormat;
}

const FORMAT_SET = new Set<string>(FORMAT_OPTIONS);

function isStandardEbooksFormat(value: string): value is StandardEbooksFormat {
  return FORMAT_SET.has(value);
}

export function normalizeBaseUrl(
  config: PluginIndexerConfig,
  host: PluginHost,
): string {
  const raw = (config.baseUrl || DEFAULT_BASE_URL).trim();
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw host.fail("error", `Invalid Standard Ebooks base URL: "${raw}".`);
  }
  const allowedProtocols = config.allowPrivateAddress
    ? new Set(["https:", "http:"])
    : new Set(["https:"]);
  if (!allowedProtocols.has(parsed.protocol)) {
    throw host.fail(
      "error",
      "Standard Ebooks base URL must use https:// (or enable Allow private addresses for http://).",
    );
  }
  return parsed.origin;
}

export function parseConfiguredFormats(
  config: PluginIndexerConfig,
  host: PluginHost,
): StandardEbooksFormat[] {
  const raw = config.settings?.formats;
  if (raw === undefined || raw === null || raw === "") {
    return [...DEFAULT_FORMATS];
  }
  if (typeof raw !== "string") {
    throw host.fail("error", "Invalid formats setting: expected a string.");
  }

  const seen = new Set<StandardEbooksFormat>();
  const ordered: StandardEbooksFormat[] = [];
  for (const part of raw.split(",")) {
    const normalized = part.trim().toLowerCase();
    if (!normalized) continue;
    if (!isStandardEbooksFormat(normalized)) {
      throw host.fail(
        "error",
        `Unsupported Standard Ebooks format "${part.trim()}". Allowed: ${FORMAT_OPTIONS.join(", ")}.`,
      );
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      ordered.push(normalized);
    }
  }

  if (ordered.length === 0) {
    throw host.fail("error", "Select at least one Standard Ebooks format.");
  }
  return ordered;
}

export function encodeReleaseGuid(guid: ReleaseGuid): string {
  return JSON.stringify(guid);
}

export function decodeReleaseGuid(raw: string, host: PluginHost): ReleaseGuid {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw host.fail("error", "Invalid Standard Ebooks release identifier.");
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw host.fail("error", "Invalid Standard Ebooks release identifier.");
  }
  const record = parsed as Record<string, unknown>;
  const path = record.path;
  const variant = record.variant;
  if (
    typeof path !== "string" ||
    !isValidEbookPath(path) ||
    typeof variant !== "string" ||
    !isStandardEbooksFormat(variant)
  ) {
    throw host.fail("error", "Invalid Standard Ebooks release identifier.");
  }
  return { path, variant };
}

export function isValidEbookPath(path: string): boolean {
  if (!path.startsWith("/ebooks/")) return false;
  if (path.includes("..") || path.includes("?") || path.includes("#")) {
    return false;
  }
  if (path.toLowerCase().includes("/honeypot")) return false;
  const segments = path.slice("/ebooks/".length).split("/").filter(Boolean);
  return segments.length >= 2 && segments.length <= 4;
}

export function resolveSameOriginUrl(href: string, origin: string): URL | null {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  if (url.pathname.toLowerCase().includes("/honeypot")) return null;
  return url;
}
