import type { PluginReleaseQuery } from "../vendor/bookorbit-plugin-api.js";
import type { CatalogEntry } from "./parser.js";

const HONORIFICS_AND_SUFFIXES = new Set([
  "sir",
  "dame",
  "dr",
  "mr",
  "mrs",
  "ms",
  "prof",
  "rev",
  "st",
  "saint",
  "count",
  "baron",
  "lord",
  "lady",
  "jr",
  "sr",
  "ii",
  "iii",
  "iv",
]);

const NOBILIARY_PARTICLES = new Set([
  "de",
  "del",
  "della",
  "von",
  "van",
  "di",
  "da",
  "la",
  "le",
  "du",
  "der",
  "den",
  "ter",
]);

const TITLE_STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "and",
  "or",
  "by",
  "with",
  "from",
  "as",
  "into",
  "upon",
  "de",
  "la",
  "le",
  "les",
  "du",
  "des",
]);

const ANONYMOUS_NAMES = new Set(["anonymous", "unknown", "various"]);

const OMNIBUS_EXACT_TITLES = new Set([
  "poetry",
  "short fiction",
  "dialogues",
  "essays",
  "plays",
  "letters",
  "novels",
  "philosophical works",
  "works",
]);

const OMNIBUS_PREFIXES = [
  "selected ",
  "collected ",
  "complete ",
  "works of ",
  "the works of ",
];

export function stripParentheticals(value: string): string {
  return value
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeBase(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2018\u2019\u02bc']/g, "'")
    .replace(/'s\b/gi, "")
    .replace(/'/g, "")
    .toLowerCase();
}

function tokenize(value: string): string[] {
  return normalizeBase(value)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Optimal string alignment (Damerau-Levenshtein) distance with an early bailout at maxDistance + 1.
 */
function editDistance(a: string, b: string, maxDistance = 2): number {
  if (a === b) return 0;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDistance) return maxDistance + 1;

  const matrix: number[][] = Array.from({ length: lenA + 1 }, () =>
    new Array<number>(lenB + 1).fill(0),
  );
  for (let i = 0; i <= lenA; i++) matrix[i][0] = i;
  for (let j = 0; j <= lenB; j++) matrix[0][j] = j;

  for (let i = 1; i <= lenA; i++) {
    let rowMin = maxDistance + 1;
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, matrix[i - 2][j - 2] + 1);
      }
      matrix[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDistance) return maxDistance + 1;
  }

  return matrix[lenA][lenB];
}

function authorTokenMatches(
  a: string,
  b: string,
  allowInitials: boolean,
): boolean {
  if (a === b) return true;
  if (allowInitials) {
    if (a.length === 1 && b.startsWith(a)) return true;
    if (b.length === 1 && a.startsWith(b)) return true;
  }
  const minLen = Math.min(a.length, b.length);
  if (minLen >= 5) {
    const threshold = minLen >= 8 ? 2 : 1;
    return editDistance(a, b, threshold) <= threshold;
  }
  if (minLen >= 3 && a[0] === b[0]) {
    return editDistance(a, b, 1) <= 1;
  }
  return false;
}

function extractAuthorTokens(name: string): string[] {
  const tokens = tokenize(name).filter(
    (token) => !HONORIFICS_AND_SUFFIXES.has(token),
  );
  const withoutParticles = tokens.filter(
    (token) => !NOBILIARY_PARTICLES.has(token),
  );
  return withoutParticles.length > 0 ? withoutParticles : tokens;
}

function splitQueryAuthors(raw: string): string[] {
  const primaryParts = raw
    .split(/\s*(?:;|&|\band\b|\/)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);

  const expanded: string[] = [];
  for (const part of primaryParts) {
    const commaParts = part
      .split(",")
      .map((segment) => segment.trim())
      .filter(Boolean);
    if (commaParts.length === 1) {
      expanded.push(part);
      continue;
    }
    if (commaParts.length === 2) {
      const leftWords = commaParts[0]
        .split(/\s+/)
        .filter((w) => !NOBILIARY_PARTICLES.has(normalizeBase(w)));
      // "Austen, Jane", "Baring-Gould, Sabine", "de Cervantes, Miguel" -> flip to "First Last"
      if (leftWords.length <= 1) {
        expanded.push(`${commaParts[1]} ${commaParts[0]}`);
        continue;
      }
    }
    // Co-author list such as "Karl Marx, Friedrich Engels"
    for (const coAuthor of commaParts) {
      expanded.push(coAuthor);
    }
  }
  return expanded;
}

function singleAuthorMatches(queryName: string, entryName: string): boolean {
  const qTokens = extractAuthorTokens(queryName);
  const eTokens = extractAuthorTokens(entryName);
  if (qTokens.length === 0 || eTokens.length === 0) return false;

  // Mononym on either side (e.g. "Homer", "Plato", "Voltaire", "Dante" vs "Dante Alighieri").
  if (qTokens.length === 1 || eTokens.length === 1) {
    const single = qTokens.length === 1 ? qTokens[0] : eTokens[0];
    const other = qTokens.length === 1 ? eTokens : qTokens;
    if (single.length < 2) return false;
    return other.some((token) => authorTokenMatches(single, token, false));
  }

  // Exact two-token swap (e.g. East Asian or unpunctuated "Last First" order).
  if (
    qTokens.length === 2 &&
    eTokens.length === 2 &&
    authorTokenMatches(qTokens[0], eTokens[1], false) &&
    authorTokenMatches(qTokens[1], eTokens[0], true)
  ) {
    return true;
  }

  const qLast = qTokens[qTokens.length - 1];
  const eLast = eTokens[eTokens.length - 1];
  const surnameMatches =
    authorTokenMatches(qLast, eLast, false) ||
    eTokens.slice(1).some((token) => authorTokenMatches(qLast, token, false)) ||
    qTokens.slice(1).some((token) => authorTokenMatches(eLast, token, false));
  if (!surnameMatches) return false;

  const qGiven = qTokens.slice(0, -1);
  const eGiven = eTokens.slice(0, -1);
  return qGiven.some((qt) =>
    eGiven.some((et) => authorTokenMatches(qt, et, true)),
  );
}

export function matchesAuthor(
  queryAuthor: string,
  entry: CatalogEntry,
): boolean {
  const trimmed = queryAuthor.trim();
  if (!trimmed) return true;

  const queryAuthors = splitQueryAuthors(trimmed);
  if (queryAuthors.length === 0) return true;

  const isAnonymousEntry =
    entry.authors.length === 0 || entry.path.startsWith("/ebooks/anonymous/");

  if (
    queryAuthors.some((qa) => ANONYMOUS_NAMES.has(normalizeBase(qa).trim()))
  ) {
    return isAnonymousEntry;
  }

  if (entry.authors.length > 0) {
    return queryAuthors.some((qa) =>
      entry.authors.some((ea) => singleAuthorMatches(qa, ea)),
    );
  }

  // Anonymous works on Standard Ebooks may still list a translator qualifier in the slug.
  if (entry.qualifier) {
    return queryAuthors.some((qa) => singleAuthorMatches(qa, entry.qualifier!));
  }

  return false;
}

interface TitleForm {
  readonly full: string;
  readonly noLeadArticle: string;
  readonly significant: readonly string[];
}

function buildTitleForm(raw: string): TitleForm | null {
  const tokens = tokenize(raw);
  if (tokens.length === 0) return null;
  const full = tokens.join(" ");
  const noLeadArticle =
    tokens.length > 1 &&
    (tokens[0] === "the" || tokens[0] === "a" || tokens[0] === "an")
      ? tokens.slice(1).join(" ")
      : full;
  const filtered = tokens.filter((token) => !TITLE_STOP_WORDS.has(token));
  const significant = [...new Set(filtered.length > 0 ? filtered : tokens)];
  return { full, noLeadArticle, significant };
}

function extractTitleForms(raw: string): TitleForm[] {
  const cleaned = stripParentheticals(raw);
  const candidates = [cleaned];
  const mainTitle = cleaned.split(/\s*(?::|;|\u2014|\s-\s)\s*/)[0]?.trim();
  if (mainTitle && mainTitle !== cleaned) {
    candidates.push(mainTitle);
  }
  const forms: TitleForm[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const form = buildTitleForm(candidate);
    if (form && !seen.has(form.full)) {
      seen.add(form.full);
      forms.push(form);
    }
  }
  return forms;
}

function titleTokenMatches(a: string, b: string): boolean {
  if (a === b) return true;
  if (
    Math.max(a.length, b.length) >= 6 &&
    Math.min(a.length, b.length) >= 5 &&
    a[0] === b[0]
  ) {
    return editDistance(a, b, 1) <= 1;
  }
  return false;
}

function titleFormMatches(q: TitleForm, e: TitleForm): boolean {
  if (q.full === e.full || q.noLeadArticle === e.noLeadArticle) {
    return true;
  }

  let matched = 0;
  for (const qt of q.significant) {
    if (e.significant.some((et) => titleTokenMatches(qt, et))) {
      matched++;
    }
  }
  if (matched === 0) return false;

  const qCoverage = matched / q.significant.length;
  const eCoverage = matched / e.significant.length;

  // All significant query words appear in the entry title (e.g. "Alice in Wonderland" ->
  // "Alice's Adventures in Wonderland", "Dr. Jekyll and Mr. Hyde" -> "The Strange Case of ..."),
  // while rejecting single-word coincidences in long unrelated titles.
  if (qCoverage === 1 && eCoverage >= 0.5) {
    return true;
  }

  // All significant entry words appear in a longer full query title (e.g. "The Life and
  // Adventures of Robinson Crusoe" -> "Robinson Crusoe"), requiring >= 2 entry words so a
  // generic 1-word title like "Poetry" doesn't match unrelated multi-word titles.
  if (eCoverage === 1 && e.significant.length >= 2 && qCoverage >= 0.5) {
    return true;
  }

  // Strong mutual overlap for longer titles with minor wording differences.
  if (
    q.significant.length >= 3 &&
    e.significant.length >= 3 &&
    qCoverage >= 0.75 &&
    eCoverage >= 0.75
  ) {
    return true;
  }

  return false;
}

export function matchesTitle(queryTitle: string, entryTitle: string): boolean {
  const queryForms = extractTitleForms(queryTitle);
  const entryForms = extractTitleForms(entryTitle);
  if (queryForms.length === 0 || entryForms.length === 0) return false;

  for (const qForm of queryForms) {
    for (const eForm of entryForms) {
      if (titleFormMatches(qForm, eForm)) return true;
    }
  }
  return false;
}

function isOmnibusTitle(entryTitle: string): boolean {
  const normalized = tokenize(entryTitle).join(" ");
  if (OMNIBUS_EXACT_TITLES.has(normalized)) return true;
  return OMNIBUS_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function filterMatchingEntries(
  entries: readonly CatalogEntry[],
  query: Pick<PluginReleaseQuery, "title" | "author">,
  options: { readonly allowOmnibus?: boolean } = {},
): CatalogEntry[] {
  const hasAuthor = Boolean(query.author?.trim());
  const authorMatched = hasAuthor
    ? entries.filter((entry) => matchesAuthor(query.author!, entry))
    : [...entries];

  const directMatches = authorMatched.filter((entry) =>
    matchesTitle(query.title, entry.title),
  );
  if (directMatches.length > 0) {
    return directMatches;
  }

  // On a combined title+author search, Standard Ebooks can legitimately match a poem, short story,
  // or dialogue inside an author's omnibus collection (e.g. "The Raven" -> Poe's "Poetry").
  if (options.allowOmnibus && hasAuthor) {
    return authorMatched.filter((entry) => isOmnibusTitle(entry.title));
  }

  return [];
}
