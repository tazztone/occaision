# OccAIsion Agent Guidelines

## Context Pointers

- [`ARCHITECTURE.md`](ARCHITECTURE.md): system topology, module seams, SQLite storage, auth/CORS/CSP, extension scraper/autofill, `make` commands, tests, and CI/CD.
- [`GLOSSARY.md`](GLOSSARY.md): canonical domain terms and `_Avoid_` synonyms — consult when naming models, API fields, or UI labels.
- [`README.md`](README.md): user quick starts, AI provider setup, and workflows — update when changing `.env.example` defaults or user-facing behavior.

## Identity & Neutral Branding

- Canonical name: **`OccAIsion`** (slug: `occaision`, extension artifact: `dist/occaision.zip`, container: `occaision`).
- Keep third-party marketplace names (Tutti, Ricardo, eBay, Kleinanzeigen, Idealo, Toppreise, Digitec, Galaxus) out of app/extension/package/artifact identity (manifest metadata, package names, build artifacts, title/logo). Allowed in destination tabs, platform cards, verification links, scrapers, URL routes, DOM selectors, and docs.
- Version source of truth: `backend.__version__ = "1.1.0"`. Keep `backend/main.py` and `extension/manifest.json` aligned with it.

## Architecture & Extension Boundaries

- Proxy all content-script backend calls through `extension/background.js` (`browser.runtime.sendMessage`). Host page CSP/CORS blocks direct `fetch` from `extension/content.js` to `127.0.0.1:8000`.
- Keep zero-bundler JS modules (`extension/lib/`, `extension/scrapers/`, `extension/autofill/`, `frontend/*.js`) registered in `extension/manifest.json`, `frontend/index.html`, and `scripts/build_extension.sh`.
- Preserve the Node.js `require()` loader and `module.exports` blocks in `extension/background.js` and `extension/content.js` for `tests/test_phase4_extension.py`.
- Keep the Smart-Panel isolated inside Shadow DOM (`#occaision-panel-host`), and preserve `isDashboardSender` and `ALLOWED_EXTERNAL_IMAGE_HOSTS` guards in `extension/background.js`.
- Keep `docker-compose.yml` loopback-only (`127.0.0.1:8000`). Enable external hosting strictly via `docker-compose.saas.yml` and opt-in `ALLOWED_HOSTS` / `ALLOWED_ORIGINS`.

## Data, Sanitization & Localization Invariants

- Persist drafts and settings in SQLite WAL (`data/occaision.db`) via `DraftStore`. Preserve the `StorageService = DraftStore` alias and optimistic `revision` checks.
- Strip EXIF/GPS metadata on image upload. Clamp AI-bound images to ≤ 1024×1024 px (`create_ai_input_variant`).
- `backend/platforms.py` is the single source of truth for platform limits, orthography, and legal disclaimers:
  - Swiss fields (`tutti_*`, `ricardo_*`, general): replace `ß` with `ss` and ensure `SWISS_LEGAL_DISCLAIMER`.
  - German fields (`ebay_de_*`, `kleinanzeigen_*`): retain `ß` and ensure `GERMAN_LEGAL_DISCLAIMER`.
- Keep strict CSP (`script-src 'self'`) and safe DOM APIs (`createElement`, `textContent`, `replaceChildren`).

## Testing & Integrity

- Isolate all tests with `tmp_path` or `monkeypatch`. Keep tests off `./data/` and live external APIs.
- Fix production code rather than weakening assertions, relaxing bounds, or skipping failing tests.
- Run `make check` before committing code changes.
