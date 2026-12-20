import type {
  PluginHost,
  PluginIndexerConfig,
  PluginReleaseCandidate,
  PluginReleaseFile,
  PluginReleaseQuery,
  PluginTestResult,
} from "../vendor/bookorbit-plugin-api.js";
import { filterMatchingEntries, stripParentheticals } from "./matcher.js";
import {
  parseBookDownloadUrl,
  parseMetaRefreshUrl,
  parseSearchHtml,
  type CatalogEntry,
} from "./parser.js";
import {
  decodeReleaseGuid,
  encodeReleaseGuid,
  FORMAT_SPECS,
  normalizeBaseUrl,
  parseConfiguredFormats,
  type StandardEbooksFormat,
} from "./types.js";

const DEFAULT_HEADERS: Record<string, string> = {
  Accept: "application/xhtml+xml, text/html;q=0.9, */*;q=0.1",
};

function throwIfAborted(
  signal: AbortSignal | undefined,
  host: PluginHost,
): void {
  if (signal?.aborted) {
    throw host.fail("timeout", "Request cancelled or timed out.");
  }
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" || error.name === "TimeoutError")
  );
}

async function fetchHtml(
  url: string,
  host: PluginHost,
  signal?: AbortSignal,
): Promise<string> {
  throwIfAborted(signal, host);
  let response: Response;
  try {
    response = await host.fetch(url, {
      method: "GET",
      headers: DEFAULT_HEADERS,
      redirect: "follow",
    });
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) {
      throw host.fail("timeout", "Standard Ebooks request timed out.");
    }
    throw error;
  }

  throwIfAborted(signal, host);
  if (response.status === 429) {
    throw host.fail(
      "throttled",
      "Standard Ebooks rate limit reached. Try again shortly.",
    );
  }
  if (response.status === 404) {
    throw host.fail(
      "error",
      "Requested page was not found on Standard Ebooks.",
    );
  }
  if (response.status >= 500) {
    throw host.fail(
      "unreachable",
      `Standard Ebooks returned HTTP ${response.status}.`,
    );
  }
  if (!response.ok) {
    throw host.fail(
      "error",
      `Standard Ebooks returned unexpected HTTP ${response.status}.`,
    );
  }

  const body = await response.text();
  throwIfAborted(signal, host);
  return body;
}

function choosePerPage(limit: number, formatsPerBook: number): number {
  const neededBooks = Math.ceil(
    Math.max(1, Math.min(100, limit)) / Math.max(1, formatsPerBook),
  );
  if (neededBooks <= 12) return 12;
  if (neededBooks <= 24) return 24;
  return 48;
}

function buildSearchUrl(origin: string, term: string, perPage: number): string {
  const params = new URLSearchParams({
    query: term,
    sort: "relevance",
    view: "grid",
    "per-page": String(perPage),
  });
  return `${origin}/ebooks?${params.toString()}`;
}

function toCandidates(
  entries: readonly CatalogEntry[],
  formats: readonly StandardEbooksFormat[],
  limit: number,
): PluginReleaseCandidate[] {
  const maxResults = Math.max(1, Math.min(100, limit));
  const candidates: PluginReleaseCandidate[] = [];

  for (const entry of entries) {
    for (const variant of formats) {
      if (candidates.length >= maxResults) return candidates;
      const spec = FORMAT_SPECS[variant];
      const titleBase = entry.qualifier
        ? `${entry.title} (${entry.qualifier})`
        : entry.title;
      const displayTitle = entry.author
        ? `${titleBase} — ${entry.author}`
        : titleBase;
      candidates.push({
        guid: encodeReleaseGuid({ path: entry.path, variant }),
        title: `${displayTitle} · Standard Ebooks (${spec.label})`,
        bookTitle: entry.title,
        author: entry.author,
        format: spec.bookOrbitFormat,
        language: "en",
        sizeBytes: null,
        seeders: null,
        leechers: null,
        fileCount: 1,
        primaryFileCount: 1,
      });
    }
  }

  return candidates;
}

export async function searchCatalog(
  query: PluginReleaseQuery,
  config: PluginIndexerConfig,
  host: PluginHost,
  signal: AbortSignal,
): Promise<PluginReleaseCandidate[]> {
  if (query.mediaKind !== "ebook") {
    throw host.fail(
      "unsupportedMedium",
      "Standard Ebooks only provides ebooks.",
    );
  }

  const origin = normalizeBaseUrl(config, host);
  const formats = parseConfiguredFormats(config, host);
  const perPage = choosePerPage(query.limit, formats.length);

  const primaryTerm = host.buildSearchText(query).trim() || query.title.trim();
  if (!primaryTerm) return [];

  const primaryHtml = await fetchHtml(
    buildSearchUrl(origin, primaryTerm, perPage),
    host,
    signal,
  );
  const rawPrimaryEntries = parseSearchHtml(primaryHtml, origin);
  let entries = filterMatchingEntries(rawPrimaryEntries, query, {
    allowOmnibus: true,
  });

  // Fall back to bare title if "title + author" had no matching hits (e.g. author initials,
  // honorifics, or transliteration mismatch), while still verifying both author and title.
  const fallbackTitle = stripParentheticals(query.title);
  if (
    entries.length === 0 &&
    fallbackTitle &&
    fallbackTitle.toLowerCase() !== primaryTerm.toLowerCase()
  ) {
    const fallbackHtml = await fetchHtml(
      buildSearchUrl(origin, fallbackTitle, perPage),
      host,
      signal,
    );
    const rawFallbackEntries = parseSearchHtml(fallbackHtml, origin);
    entries = filterMatchingEntries(rawFallbackEntries, query, {
      allowOmnibus: false,
    });
  }

  const candidates = toCandidates(entries, formats, query.limit);
  host.logger.log(
    `standard-ebooks: ${entries.length} matched book(s) -> ${candidates.length} release(s) for "${primaryTerm}".`,
  );
  return candidates;
}

export async function testConnection(
  config: PluginIndexerConfig,
  host: PluginHost,
): Promise<PluginTestResult> {
  try {
    const origin = normalizeBaseUrl(config, host);
    parseConfiguredFormats(config, host);
    const html = await fetchHtml(`${origin}/ebooks?per-page=12`, host);
    const entries = parseSearchHtml(html, origin);
    if (entries.length === 0) {
      return {
        success: false,
        error:
          "Standard Ebooks responded, but no catalog entries could be parsed.",
      };
    }
    return {
      success: true,
      indexerName: "Standard Ebooks",
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Connection test failed.",
    };
  }
}

function filenameFromUrl(
  url: URL,
  fallbackVariant: StandardEbooksFormat,
): string {
  const segment = url.pathname.split("/").filter(Boolean).pop();
  if (segment && /\.(?:epub|azw3)$/i.test(segment)) {
    return decodeURIComponent(segment);
  }
  switch (fallbackVariant) {
    case "kepub":
      return "book.kepub.epub";
    case "azw3":
      return "book.azw3";
    case "advanced-epub":
      return "book_advanced.epub";
    case "epub":
      return "book.epub";
  }
}

function isHtmlContentType(contentType: string): boolean {
  const lower = contentType.toLowerCase();
  return lower.includes("text/html") || lower.includes("application/xhtml+xml");
}

function parseContentLength(header: string | null): number | null {
  if (!header) return null;
  const parsed = Number(header);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function resolveReleaseFile(
  release: PluginReleaseCandidate,
  config: PluginIndexerConfig,
  host: PluginHost,
  signal: AbortSignal,
): Promise<PluginReleaseFile> {
  const origin = normalizeBaseUrl(config, host);
  const { path, variant } = decodeReleaseGuid(release.guid, host);
  const spec = FORMAT_SPECS[variant];

  // 1. Fetch the book page to confirm the exact download URL for this format.
  const bookHtml = await fetchHtml(`${origin}${path}`, host, signal);
  const downloadPageUrl = parseBookDownloadUrl(bookHtml, origin, variant);
  if (!downloadPageUrl) {
    throw host.fail(
      "error",
      `Standard Ebooks does not offer a ${spec.label} download for this title.`,
    );
  }

  // 2. Request the download URL to obtain either the file directly or the signed download-token URL.
  throwIfAborted(signal, host);
  let response: Response;
  try {
    response = await host.fetch(downloadPageUrl.href, {
      method: "GET",
      headers: DEFAULT_HEADERS,
      redirect: "follow",
    });
  } catch (error) {
    if (signal.aborted || isAbortError(error)) {
      throw host.fail("timeout", "Standard Ebooks download lookup timed out.");
    }
    throw error;
  }

  throwIfAborted(signal, host);
  if (response.status === 429) {
    throw host.fail(
      "throttled",
      "Standard Ebooks download rate limit reached. Try again later.",
    );
  }
  if (response.status === 404) {
    throw host.fail(
      "error",
      `Standard Ebooks ${spec.label} file was not found.`,
    );
  }
  if (response.status >= 500) {
    throw host.fail(
      "unreachable",
      `Standard Ebooks returned HTTP ${response.status} while resolving download.`,
    );
  }
  if (!response.ok) {
    throw host.fail(
      "error",
      `Standard Ebooks returned HTTP ${response.status} while resolving download.`,
    );
  }

  const contentType = response.headers.get("content-type") ?? "";
  const fileName = filenameFromUrl(downloadPageUrl, variant);

  if (!isHtmlContentType(contentType)) {
    // Discard unread body so the connection closes cleanly.
    await response.body?.cancel().catch(() => undefined);
    return {
      url: response.url || downloadPageUrl.href,
      fileName,
      sizeBytes: parseContentLength(response.headers.get("content-length")),
      format: spec.bookOrbitFormat,
    };
  }

  const thankYouHtml = await response.text();
  throwIfAborted(signal, host);

  const tokenizedUrl = parseMetaRefreshUrl(thankYouHtml, origin);
  if (!tokenizedUrl) {
    throw host.fail(
      "error",
      "Could not extract the Standard Ebooks download token from the download page.",
    );
  }

  // Return the tokenized URL directly without probing it (probing counts against the IP download limit).
  return {
    url: tokenizedUrl.href,
    fileName: filenameFromUrl(tokenizedUrl, variant),
    sizeBytes: null,
    format: spec.bookOrbitFormat,
  };
}
