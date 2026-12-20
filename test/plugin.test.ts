import assert from "node:assert/strict";
import { describe, it } from "node:test";
import plugin from "../src/index.js";
import {
  parseBookDownloadUrl,
  parseMetaRefreshUrl,
  parseSearchHtml,
} from "../src/parser.js";
import type {
  PluginHost,
  PluginIndexerConfig,
  PluginReleaseQuery,
  PluginRequestInit,
  PluginSearchFailure,
} from "../vendor/bookorbit-plugin-api.js";

class MockHostError extends Error {
  constructor(
    readonly failure: PluginSearchFailure,
    message: string,
  ) {
    super(message);
    this.name = "MockHostError";
  }
}

function makeConfig(
  overrides: Partial<PluginIndexerConfig> = {},
): PluginIndexerConfig {
  return {
    id: 1,
    name: "Standard Ebooks",
    baseUrl: "https://standardebooks.org",
    credential: null,
    allowPrivateAddress: false,
    categories: { ebook: [], audiobook: [], comic: [] },
    settings: null,
    ...overrides,
  };
}

function makeQuery(
  overrides: Partial<PluginReleaseQuery> = {},
): PluginReleaseQuery {
  return {
    title: "Mehalah",
    author: "Sabine Baring-Gould",
    isbn13: null,
    isbn13s: [],
    mediaKind: "ebook",
    language: "en",
    limit: 20,
    ...overrides,
  };
}

function makeHost(
  responder: (
    url: string,
    init?: PluginRequestInit,
  ) => Promise<Response> | Response,
): { host: PluginHost; calls: string[]; logs: string[]; warnings: string[] } {
  const calls: string[] = [];
  const logs: string[] = [];
  const warnings: string[] = [];
  const host: PluginHost = {
    async fetch(url, init) {
      calls.push(url);
      return await responder(url, init);
    },
    logger: {
      log(message) {
        logs.push(message);
      },
      warn(message) {
        warnings.push(message);
      },
    },
    buildSearchText(query) {
      return [query.title, query.author].filter(Boolean).join(" ");
    },
    async saveCredential() {
      // Unused by Standard Ebooks plugin.
    },
    fail(failure, message) {
      return new MockHostError(failure, message);
    },
  };
  return { host, calls, logs, warnings };
}

const SEARCH_MEHALAH_HTML = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" lang="en-US">
<body>
  <header>
    <a href="/honeypot" hidden="hidden" class="honeypot" rel="nofollow">Trap</a>
  </header>
  <main class="ebooks">
    <ol class="ebooks-list grid">
      <li typeof="schema:Book" about="/ebooks/sabine-baring-gould/mehalah">
        <p><a href="/ebooks/sabine-baring-gould/mehalah" property="schema:url"><span property="schema:name">Mehalah</span></a></p>
        <p class="author" typeof="schema:Person" property="schema:author" resource="/ebooks/sabine-baring-gould">
          <a href="https://standardebooks.org/ebooks/sabine-baring-gould" property="schema:url"><span property="schema:name">Sabine Baring-Gould</span></a>
        </p>
      </li>
    </ol>
  </main>
</body>
</html>`;

const SEARCH_MULTI_HTML = `<html xmlns="http://www.w3.org/1999/xhtml">
<body>
  <ol class="ebooks-list grid">
    <li typeof="schema:Book" about="/ebooks/homer/the-odyssey/william-cullen-bryant">
      <p><a href="/ebooks/homer/the-odyssey/william-cullen-bryant" property="schema:url"><span property="schema:name">The Odyssey</span></a></p>
      <p class="author"><a href="/ebooks/homer"><span property="schema:name">Homer</span></a></p>
    </li>
    <li typeof="schema:Book" about="/ebooks/karl-marx_friedrich-engels/the-communist-manifesto/samuel-moore">
      <p><a href="/ebooks/karl-marx_friedrich-engels/the-communist-manifesto/samuel-moore" property="schema:url"><span property="schema:name">The Communist Manifesto</span></a></p>
      <p class="author"><span property="schema:name">Karl Marx</span></p>
      <p class="author"><span property="schema:name">Friedrich Engels</span></p>
    </li>
    <li typeof="schema:Book" about="https://evil.example/ebooks/foo/bar">
      <p><a href="https://evil.example/ebooks/foo/bar" property="schema:url"><span property="schema:name">Cross Origin</span></a></p>
    </li>
    <li typeof="schema:Book" about="/honeypot">
      <p><a href="/honeypot" property="schema:url"><span property="schema:name">Trap</span></a></p>
    </li>
  </ol>
</body>
</html>`;

const SEARCH_EMPTY_HTML = `<html xmlns="http://www.w3.org/1999/xhtml">
<body>
  <main class="ebooks">
    <p class="no-results">No ebooks matched your filters.</p>
  </main>
</body>
</html>`;

const BOOK_DETAIL_HTML = `<html xmlns="http://www.w3.org/1999/xhtml">
<body>
  <article class="ebook" typeof="schema:Book" about="/ebooks/sabine-baring-gould/mehalah">
    <section id="download">
      <ul>
        <li>
          <a property="schema:contentUrl" href="/ebooks/sabine-baring-gould/mehalah/downloads/sabine-baring-gould_mehalah.epub" class="epub">Compatible epub</a>
        </li>
        <li>
          <a property="schema:contentUrl" href="/ebooks/sabine-baring-gould/mehalah/downloads/sabine-baring-gould_mehalah.azw3" class="amazon">azw3</a>
        </li>
        <li>
          <a property="schema:contentUrl" href="/ebooks/sabine-baring-gould/mehalah/downloads/sabine-baring-gould_mehalah.kepub.epub" class="kobo">kepub</a>
        </li>
        <li>
          <a property="schema:contentUrl" href="/ebooks/sabine-baring-gould/mehalah/downloads/sabine-baring-gould_mehalah_advanced.epub" class="epub">Advanced epub</a>
        </li>
      </ul>
    </section>
  </article>
</body>
</html>`;

const THANK_YOU_HTML = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
  <title>Your Download Has Started!</title>
  <meta http-equiv="refresh" content="0; url=/ebooks/sabine-baring-gould/mehalah/downloads/sabine-baring-gould_mehalah.kepub.epub?download-token=1797761993.abc123def456" />
</head>
<body><h1>Your Download Has Started!</h1></body>
</html>`;

describe("Standard Ebooks parser", () => {
  it("parses search results, multi-author entries, and qualifiers while skipping honeypot and cross-origin links", () => {
    const entries = parseSearchHtml(
      SEARCH_MULTI_HTML,
      "https://standardebooks.org",
    );
    assert.deepEqual(entries, [
      {
        path: "/ebooks/homer/the-odyssey/william-cullen-bryant",
        title: "The Odyssey",
        author: "Homer",
        qualifier: "William Cullen Bryant",
      },
      {
        path: "/ebooks/karl-marx_friedrich-engels/the-communist-manifesto/samuel-moore",
        title: "The Communist Manifesto",
        author: "Karl Marx, Friedrich Engels",
        qualifier: "Samuel Moore",
      },
    ]);
  });

  it("extracts the exact download URL for each supported format variant", () => {
    const origin = "https://standardebooks.org";
    assert.equal(
      parseBookDownloadUrl(BOOK_DETAIL_HTML, origin, "epub")?.pathname,
      "/ebooks/sabine-baring-gould/mehalah/downloads/sabine-baring-gould_mehalah.epub",
    );
    assert.equal(
      parseBookDownloadUrl(BOOK_DETAIL_HTML, origin, "kepub")?.pathname,
      "/ebooks/sabine-baring-gould/mehalah/downloads/sabine-baring-gould_mehalah.kepub.epub",
    );
    assert.equal(
      parseBookDownloadUrl(BOOK_DETAIL_HTML, origin, "azw3")?.pathname,
      "/ebooks/sabine-baring-gould/mehalah/downloads/sabine-baring-gould_mehalah.azw3",
    );
    assert.equal(
      parseBookDownloadUrl(BOOK_DETAIL_HTML, origin, "advanced-epub")?.pathname,
      "/ebooks/sabine-baring-gould/mehalah/downloads/sabine-baring-gould_mehalah_advanced.epub",
    );
  });

  it("parses same-origin meta-refresh download URLs and rejects cross-origin targets", () => {
    const parsed = parseMetaRefreshUrl(
      THANK_YOU_HTML,
      "https://standardebooks.org",
    );
    assert.equal(
      parsed?.href,
      "https://standardebooks.org/ebooks/sabine-baring-gould/mehalah/downloads/sabine-baring-gould_mehalah.kepub.epub?download-token=1797761993.abc123def456",
    );

    const evilHtml =
      '<head><meta http-equiv="refresh" content="0; url=https://evil.example/ebooks/a/b/downloads/a_b.epub?download-token=1" /></head>';
    assert.equal(
      parseMetaRefreshUrl(evilHtml, "https://standardebooks.org"),
      null,
    );
  });
});

describe("Standard Ebooks plugin", () => {
  it("declares valid BookOrbit plugin metadata and configurable formats setting", () => {
    assert.equal(plugin.apiVersion, 1);
    assert.equal(plugin.type, "standard-ebooks");
    assert.equal(plugin.requiresCredential, false);
    assert.equal(plugin.credentialKind, null);
    assert.deepEqual(plugin.mediaKinds, ["ebook"]);
    assert.equal(plugin.supportsIsbnSearch, false);
    assert.equal(plugin.usesCategories, false);
    assert.equal(plugin.seedsBack, false);
    assert.equal(plugin.defaultBaseUrl, "https://standardebooks.org");
    assert.equal(plugin.settingsFields?.length, 1);
    assert.equal(plugin.settingsFields?.[0].key, "formats");
    assert.deepEqual(plugin.settingsFields?.[0].options, [
      "epub",
      "kepub",
      "azw3",
      "advanced-epub",
    ]);
    assert.equal(plugin.settingsFields?.[0].default, "epub,kepub");
    assert.equal(plugin.settingsFields?.[0].minItems, 1);
  });

  it("returns default epub and kepub candidates in order", async () => {
    const { host, calls } = makeHost(
      () =>
        new Response(SEARCH_MEHALAH_HTML, {
          status: 200,
          headers: { "content-type": "application/xhtml+xml; charset=utf-8" },
        }),
    );

    const results = await plugin.search(
      makeQuery(),
      makeConfig(),
      host,
      new AbortController().signal,
    );

    assert.equal(calls.length, 1);
    assert.match(calls[0], /\/ebooks\?query=Mehalah\+Sabine\+Baring-Gould/);
    assert.match(calls[0], /sort=relevance/);
    assert.equal(results.length, 2);
    assert.equal(results[0].format, "epub");
    assert.equal(results[0].title, "Mehalah · Standard Ebooks (EPUB)");
    assert.equal(results[0].bookTitle, "Mehalah");
    assert.equal(results[0].author, "Sabine Baring-Gould");
    assert.equal(results[0].language, "en");
    assert.equal(results[1].format, "kepub");
    assert.equal(results[1].title, "Mehalah · Standard Ebooks (KEPUB)");
  });

  it("respects custom format preference order, deduplication, and limit", async () => {
    const { host } = makeHost(
      () =>
        new Response(SEARCH_MULTI_HTML, {
          status: 200,
          headers: { "content-type": "application/xhtml+xml" },
        }),
    );

    const results = await plugin.search(
      makeQuery({ title: "The Odyssey", author: "Homer", limit: 3 }),
      makeConfig({
        settings: { formats: "kepub, advanced-epub, azw3, kepub" },
      }),
      host,
      new AbortController().signal,
    );

    assert.equal(results.length, 3);
    assert.deepEqual(
      results.map((r) => [r.title, r.format]),
      [
        [
          "The Odyssey (William Cullen Bryant) · Standard Ebooks (KEPUB)",
          "kepub",
        ],
        [
          "The Odyssey (William Cullen Bryant) · Standard Ebooks (Advanced EPUB)",
          "epub",
        ],
        [
          "The Odyssey (William Cullen Bryant) · Standard Ebooks (AZW3)",
          "azw3",
        ],
      ],
    );
  });

  it("falls back to title-only search when title + author returns no results", async () => {
    const { host, calls } = makeHost((url) => {
      if (url.includes("Baring")) {
        return new Response(SEARCH_EMPTY_HTML, { status: 200 });
      }
      return new Response(SEARCH_MEHALAH_HTML, { status: 200 });
    });

    const results = await plugin.search(
      makeQuery({ title: "Mehalah", author: "S. Baring Gould" }),
      makeConfig({ settings: { formats: "kepub" } }),
      host,
      new AbortController().signal,
    );

    assert.equal(calls.length, 2);
    assert.match(calls[1], /query=Mehalah&/);
    assert.equal(results.length, 1);
    assert.equal(results[0].format, "kepub");
  });

  it("rejects unsupported media kinds and invalid format settings", async () => {
    const { host } = makeHost(() => new Response("", { status: 200 }));

    await assert.rejects(
      () =>
        plugin.search(
          makeQuery({ mediaKind: "audiobook" }),
          makeConfig(),
          host,
          new AbortController().signal,
        ),
      (err: unknown) =>
        err instanceof MockHostError && err.failure === "unsupportedMedium",
    );

    await assert.rejects(
      () =>
        plugin.search(
          makeQuery(),
          makeConfig({ settings: { formats: "pdf" } }),
          host,
          new AbortController().signal,
        ),
      (err: unknown) => err instanceof MockHostError && err.failure === "error",
    );
  });

  it("resolves tokenized KEPUB downloads from the book page and thank-you redirect without extra probes", async () => {
    const { host, calls } = makeHost((url) => {
      if (url.endsWith("/ebooks/sabine-baring-gould/mehalah")) {
        return new Response(BOOK_DETAIL_HTML, {
          status: 200,
          headers: { "content-type": "application/xhtml+xml; charset=utf-8" },
        });
      }
      if (url.endsWith("/downloads/sabine-baring-gould_mehalah.kepub.epub")) {
        return new Response(THANK_YOU_HTML, {
          status: 200,
          headers: { "content-type": "application/xhtml+xml; charset=utf-8" },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const resolved = await plugin.resolveFile!(
      {
        guid: JSON.stringify({
          path: "/ebooks/sabine-baring-gould/mehalah",
          variant: "kepub",
        }),
        title: "Mehalah · Standard Ebooks (KEPUB)",
        sizeBytes: null,
        seeders: null,
        leechers: null,
      },
      makeConfig(),
      host,
      new AbortController().signal,
    );

    assert.equal(calls.length, 2);
    assert.deepEqual(resolved, {
      url: "https://standardebooks.org/ebooks/sabine-baring-gould/mehalah/downloads/sabine-baring-gould_mehalah.kepub.epub?download-token=1797761993.abc123def456",
      fileName: "sabine-baring-gould_mehalah.kepub.epub",
      sizeBytes: null,
      format: "kepub",
    });
  });

  it("handles direct binary responses when the server skips the thank-you page", async () => {
    const { host } = makeHost((url) => {
      if (url.endsWith("/ebooks/sabine-baring-gould/mehalah")) {
        return new Response(BOOK_DETAIL_HTML, {
          status: 200,
          headers: { "content-type": "application/xhtml+xml" },
        });
      }
      return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
        status: 200,
        headers: {
          "content-type": "application/epub+zip",
          "content-length": "566376",
        },
      });
    });

    const resolved = await plugin.resolveFile!(
      {
        guid: JSON.stringify({
          path: "/ebooks/sabine-baring-gould/mehalah",
          variant: "epub",
        }),
        title: "Mehalah · Standard Ebooks (EPUB)",
        sizeBytes: null,
        seeders: null,
        leechers: null,
      },
      makeConfig(),
      host,
      new AbortController().signal,
    );

    assert.deepEqual(resolved, {
      url: "https://standardebooks.org/ebooks/sabine-baring-gould/mehalah/downloads/sabine-baring-gould_mehalah.epub",
      fileName: "sabine-baring-gould_mehalah.epub",
      sizeBytes: 566376,
      format: "epub",
    });
  });

  it("maps HTTP 429, 503, missing formats, and aborts to BookOrbit failure codes", async () => {
    const throttled = makeHost(
      () => new Response("Slow down", { status: 429 }),
    );
    await assert.rejects(
      () =>
        plugin.search(
          makeQuery(),
          makeConfig(),
          throttled.host,
          new AbortController().signal,
        ),
      (err: unknown) =>
        err instanceof MockHostError && err.failure === "throttled",
    );

    const unreachable = makeHost(() => new Response("Down", { status: 503 }));
    await assert.rejects(
      () =>
        plugin.search(
          makeQuery(),
          makeConfig(),
          unreachable.host,
          new AbortController().signal,
        ),
      (err: unknown) =>
        err instanceof MockHostError && err.failure === "unreachable",
    );

    const aborted = new AbortController();
    aborted.abort();
    await assert.rejects(
      () =>
        plugin.search(
          makeQuery(),
          makeConfig(),
          throttled.host,
          aborted.signal,
        ),
      (err: unknown) =>
        err instanceof MockHostError && err.failure === "timeout",
    );

    const placeholder = makeHost(
      () =>
        new Response("<article><section id='download'></section></article>", {
          status: 200,
        }),
    );
    await assert.rejects(
      () =>
        plugin.resolveFile!(
          {
            guid: JSON.stringify({
              path: "/ebooks/sabine-baring-gould/mehalah",
              variant: "kepub",
            }),
            title: "Mehalah",
            sizeBytes: null,
            seeders: null,
            leechers: null,
          },
          makeConfig(),
          placeholder.host,
          new AbortController().signal,
        ),
      (err: unknown) => err instanceof MockHostError && err.failure === "error",
    );
  });

  it("verifies connectivity in test() and reports parse/config failures cleanly", async () => {
    const okHost = makeHost(
      () => new Response(SEARCH_MEHALAH_HTML, { status: 200 }),
    );
    assert.deepEqual(await plugin.test(makeConfig(), okHost.host), {
      success: true,
      indexerName: "Standard Ebooks",
    });

    const emptyHost = makeHost(
      () => new Response(SEARCH_EMPTY_HTML, { status: 200 }),
    );
    const emptyResult = await plugin.test(makeConfig(), emptyHost.host);
    assert.equal(emptyResult.success, false);
    assert.match(emptyResult.error ?? "", /no catalog entries/i);

    const badConfigResult = await plugin.test(
      makeConfig({ baseUrl: "http://standardebooks.org" }),
      okHost.host,
    );
    assert.equal(badConfigResult.success, false);
    assert.match(badConfigResult.error ?? "", /https/i);
  });
});
