import { load } from "cheerio/slim";
import {
  isValidEbookPath,
  resolveSameOriginUrl,
  type StandardEbooksFormat,
} from "./types.js";

export interface CatalogEntry {
  readonly path: string;
  readonly title: string;
  readonly author?: string;
  readonly authors: readonly string[];
  /** Readable translator/edition qualifier from a 3-segment path, when present. */
  readonly qualifier?: string;
}

const PLACEHOLDER_CLASSES = ["not-pd", "in-progress", "wanted"] as const;

const cleanText = (value: string): string => value.replace(/\s+/g, " ").trim();

function formatSlugQualifier(path: string): string | undefined {
  const segments = path.slice("/ebooks/".length).split("/").filter(Boolean);
  if (segments.length < 3) return undefined;
  const qualifierSegments = segments.slice(2);
  return qualifierSegments
    .flatMap((segment) => segment.split("_").filter(Boolean))
    .map((person) =>
      person
        .split("-")
        .filter(Boolean)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" "),
    )
    .join(", ");
}

/**
 * Parse Standard Ebooks search/browse HTML (`ol.ebooks-list li[typeof="schema:Book"]`).
 * Scoped strictly to book cards so header/footer links (including `/honeypot`) are never touched.
 */
export function parseSearchHtml(html: string, origin: string): CatalogEntry[] {
  const $ = load(html);
  const entries: CatalogEntry[] = [];
  const seen = new Set<string>();

  $('ol.ebooks-list li[typeof="schema:Book"]').each((_, element) => {
    const item = $(element);
    if (
      PLACEHOLDER_CLASSES.some((cls) => item.hasClass(cls)) ||
      item.find(".placeholder-cover").length > 0
    ) {
      return;
    }

    const rawHref =
      item.attr("about") ??
      item.find('a[property="schema:url"]').first().attr("href") ??
      "";
    const resolved = resolveSameOriginUrl(rawHref, origin);
    if (!resolved || !isValidEbookPath(resolved.pathname)) return;
    if (seen.has(resolved.pathname)) return;

    const title = cleanText(
      item
        .find('a[property="schema:url"] [property="schema:name"]')
        .first()
        .text() || item.find('p a[href^="/ebooks/"]').first().text(),
    );
    if (!title) return;

    const authors = item
      .find("p.author")
      .map((__, authorEl) => {
        const node = $(authorEl);
        return cleanText(
          node.find('[property="schema:name"]').first().text() || node.text(),
        );
      })
      .get()
      .filter(Boolean);

    seen.add(resolved.pathname);
    entries.push({
      path: resolved.pathname,
      title,
      author: authors.length > 0 ? authors.join(", ") : undefined,
      authors,
      qualifier: formatSlugQualifier(resolved.pathname),
    });
  });

  return entries;
}

function matchesVariantHref(
  pathname: string,
  variant: StandardEbooksFormat,
): boolean {
  const lower = pathname.toLowerCase();
  if (!lower.includes("/downloads/")) return false;
  switch (variant) {
    case "kepub":
      return lower.endsWith(".kepub.epub");
    case "azw3":
      return lower.endsWith(".azw3");
    case "advanced-epub":
      return lower.endsWith("_advanced.epub");
    case "epub":
      return (
        lower.endsWith(".epub") &&
        !lower.endsWith(".kepub.epub") &&
        !lower.endsWith("_advanced.epub")
      );
  }
}

/**
 * Extract the exact same-origin download URL for the requested format from a book detail page.
 */
export function parseBookDownloadUrl(
  html: string,
  origin: string,
  variant: StandardEbooksFormat,
): URL | null {
  const $ = load(html);
  const candidates = $(
    '#download a[property="schema:contentUrl"], #download a[href*="/downloads/"]',
  );

  for (const element of candidates.toArray()) {
    const href = $(element).attr("href") ?? "";
    const resolved = resolveSameOriginUrl(href, origin);
    if (!resolved) continue;
    if (matchesVariantHref(resolved.pathname, variant)) {
      return resolved;
    }
  }

  return null;
}

/**
 * Extract the tokenized download redirect URL from the "Your Download Has Started!" HTML page's
 * `<meta http-equiv="refresh" content="0; url=..." />` tag.
 */
export function parseMetaRefreshUrl(html: string, origin: string): URL | null {
  const $ = load(html);
  const metas = $("meta[http-equiv]");

  for (const element of metas.toArray()) {
    const equiv = ($(element).attr("http-equiv") ?? "").trim().toLowerCase();
    if (equiv !== "refresh") continue;
    const content = $(element).attr("content") ?? "";
    const match = /\burl\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i.exec(
      content,
    );
    const rawTarget = (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
    if (!rawTarget) continue;
    const resolved = resolveSameOriginUrl(rawTarget, origin);
    if (!resolved) continue;
    if (resolved.pathname.toLowerCase().includes("/downloads/")) {
      return resolved;
    }
  }

  return null;
}
