# BookOrbit Standard Ebooks Plugin

Standalone [BookOrbit](https://github.com/bookorbit/bookorbit) indexer plugin for [Standard Ebooks](https://standardebooks.org/) — free, carefully formatted public-domain ebooks with no account, API key, or browser helper required.

## Features

- Searches Standard Ebooks by relevance (`https://standardebooks.org/ebooks?query=...&sort=relevance`) with an automatic title-only fallback if a `title + author` query has no hits.
- Configurable **Preferred formats** list in BookOrbit's indexer settings, returned in your chosen preference order:
  - `epub` — Compatible EPUB (`*.epub`)
  - `kepub` — Kobo KEPUB (`*.kepub.epub`)
  - `azw3` — Kindle AZW3 (`*.azw3`)
  - `advanced-epub` — Advanced EPUB (`*_advanced.epub`)
- Resolves Standard Ebooks' short-lived `download-token` redirect cleanly in `resolveFile()` without requiring cookies or double-counting downloads against IP rate limits.
- Respects BookOrbit's `host.fetch` boundary and keeps the bundled `dist/index.mjs` well under the 512 KiB upload cap.

## Installation in BookOrbit

1. Download `index.mjs` from the [latest GitHub Release](https://github.com/elliottback/bookorbit-standardebooks-plugin/releases/latest) (or build locally with `pnpm check`).
2. In BookOrbit, open **Settings → Server → Requests → Install a plugin** and upload `index.mjs`.
3. Add a new indexer of type **Standard Ebooks**:
   - **Base URL:** `https://standardebooks.org` (default)
   - **Preferred formats:** pick any subset and order of `epub`, `kepub`, `azw3`, `advanced-epub` (default: `epub,kepub`)
4. Click **Test** to verify connectivity.

## Development

```sh
pnpm install --frozen-lockfile
pnpm check
```

`pnpm check` runs Prettier formatting checks, Knip unused-code checks, TypeScript typechecking, unit tests, and the esbuild bundle + isolated BookOrbit upload-shape verification (emitting `dist/index.mjs` and `dist/plugin.json`).

## License

Public domain ([The Unlicense](LICENSE)). Standard Ebooks editions are dedicated to the public domain under CC0 1.0 (US public domain; check local copyright laws outside the US).

## AI Disclosure

This is entirely vibe-coded.
