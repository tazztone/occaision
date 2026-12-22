# OccAIsion Architecture

Technical reference for developers and contributors. For agent invariants see [`AGENTS.md`](AGENTS.md); for domain vocabulary see [`GLOSSARY.md`](GLOSSARY.md); for user setup see [`README.md`](README.md).

## 1. System Overview

```mermaid
flowchart TD
    User["User (Desktop / Mobile PWA)"] --> UI["Dashboard SPA (frontend/)"]

    subgraph Browser["Firefox Browser & MV3 Extension"]
        Bridge["Dashboard postMessage Bridge (content.js)"]
        Panel["Smart-Panel Shadow DOM (content.js + autofill/)"]
        Bg["Background Worker (background.js + lib/ + scrapers/)"]
        Sources["7 Market Sources (CH & DE)"]
        Forms["Listing Forms (ricardo.ch, tutti.ch, ebay.de, kleinanzeigen.de)"]

        UI <-->|window.postMessage| Bridge
        Bridge <-->|runtime.sendMessage| Bg
        Panel <-->|runtime.sendMessage| Bg
        Bg -->|fetch + inactive tab fallback| Sources
        Panel -->|DOM autofill + File upload| Forms
    end

    subgraph Backend["FastAPI Backend (backend/, 127.0.0.1:8000)"]
        API["REST API & Static Mount (main.py + middleware.py)"]
        Store["DraftStore (storage.py)"]
        Img["ImageService (services/image_service.py)"]
        AI["AIService (services/ai_service.py)"]
        Reg["Platform Registry (platforms.py)"]
        DB[("SQLite WAL\ndata/occaision.db")]
        Files[("EXIF-stripped Images\ndata/images/")]

        UI <-->|REST + HttpOnly Cookie| API
        Bg <-->|REST + Bearer Token| API
        API --> Store
        API --> Img
        API --> AI
        AI --> Reg
        Store --> DB
        Img --> Files
        AI --> Providers["OpenRouter / Google Gemini"]
    end
```

## 2. Module Boundaries

### `backend/`

| Module | Responsibility |
|---|---|
| `__init__.py` | Canonical version source of truth (`__version__ = "1.1.0"`). |
| `main.py` | FastAPI app factory (`create_app`), lifespan cleanup, REST routes, static mount, pairing codes, backup endpoints, concurrent analysis orchestration & merge (`merge_analysis_results`). |
| `config.py` | Pydantic `Settings` (env > `data/config.json` > defaults) and logger factory. |
| `platforms.py` | Declarative `PlatformSpec` registry (`PLATFORMS`), CH/DE legal disclaimers, prompt rules, JSON schema fields, and `build_verification_links_dict`. |
| `middleware.py` | Host header validation, CORS (`moz-extension://.*` + configured origins), Bearer/cookie auth, CSRF checks (`Sec-Fetch-Site`, `Origin`/`Referer`), static no-cache headers, and CSP. |
| `models.py` | Pydantic domain models (`Draft`, listings, `PriceAnalysis`, `MarketSourceStats`, `PresetSettings`, CH/DE `ShippingPreset` tariffs, `UpdateDraftRequest`, `AnalyzeDraftRequest`, `validate_identifier`). |
| `storage.py` | `DraftStore` (`StorageService` alias): SQLite WAL persistence, legacy JSON migration, optimistic `revision` locking, ZIP backup/restore with SHA-256 manifest, orphan image quarantine. |
| `path_utils.py` | `resolve_safe_path` rejecting separators, traversal, and symlink escapes outside base dir. |
| `services/image_service.py` | HEIC registration, EXIF transpose & metadata stripping, `optimized`/`ai` variant creation, cached `rembg` alpha mask, `cutout`/`blurred` compositing. |
| `services/ai_service.py` | Dual-provider multimodal client (OpenRouter & Gemini), `AIAnalysisResponse` Pydantic validation, grounding auto-disable, `post_process_ai_output` (length caps, orthography, disclaimers). |

### `frontend/` (Zero-Bundler SPA / PWA)

Loaded in order by `index.html`: `api.js` → `toast.js` → `gallery.js` → `scraper_bridge.js` → `app.js`.
- `api.js`: uniform `fetch` wrapper with structured error status handling.
- `toast.js`: safe DOM toast notifications.
- `gallery.js`: client-side upload validation (`15` files / `25 MB` max, JPG/PNG/WebP/HEIC/HEIF) and gallery rendering.
- `scraper_bridge.js`: extension auto-detect (`OCCAISION_PING`/`PONG`), token forwarding, and scrape request correlation.
- `app.js`: state sync, inline onboarding banner, platform tabs, target-platform toggles, copy buttons, Web Share API handoff, settings modal, backup UI.
- `styles.css`, `manifest.webmanifest`, `icon.svg`: responsive layout with collapsible drawer below `768px` and Android "Add to Home Screen" metadata.

### `extension/` (Zero-Bundler Firefox MV3)

- `manifest.json`: MV3 permissions (`storage`, `activeTab`, `tabs`, `scripting`), host permissions, Gecko min version `109.0`, `id: listing-assistant@local.dev`.
- `background.js`: CORS/CSP proxy, auth token handling, `isDashboardSender`, `ALLOWED_EXTERNAL_IMAGE_HOSTS` SSRF guard (`10 MB` cap), deduplicated hybrid scraper, Node.js `require()` loader & `module.exports`.
- `content.js`: Shadow DOM Smart-Panel (`#occaision-panel-host`), dashboard `window.postMessage` bridge, step orchestration, eBay multi-page auto-resume via `sessionStorage`, Node.js `require()` loader & `module.exports`.
- `lib/price_parser.js`: URL builders, price parsing, JSON-LD extraction, token-overlap product matching, 10%-trimmed median stats.
- `lib/page_extractor.js`: self-contained DOM card extractor shared by `background.js` (`executeScript({ func })`) and `content.js` (`EXTRACT_PAGE_DATA`).
- `scrapers/{ebay,kleinanzeigen,ricardo,tutti,idealo,toppreise,digitec}.js`: per-source HTML/DOM parsers.
- `autofill/{dom,platforms,ricardo,tutti,ebay}.js`: hostname detection, native value setters, `contenteditable`/iframe description writer, MUI v5 combobox helper, Xray-safe `DataTransfer` upload, platform-specific wizard steps.
- `panel.css`: Shadow DOM panel stylesheet (`web_accessible_resources`).

## 3. Core Flows & Invariants

### Multi-Step Analysis Workflow
1. **Upload:** Images pass client & server validation (`MAX_FILES_PER_BATCH = 15`, `MAX_FILE_SIZE = 25 MB`). Batch failures roll back written files atomically.
2. **Optional Hybrid Price Scrape (Extension):** Dashboard posts `OCCAISION_SCRAPE_PRICES` → `background.js` queries enabled sources concurrently:
   - Fast `fetch()` with `5s` timeout first; falls back to an inactive background tab (`tabs.create` + `scripting.executeScript` + cleanup unless `keepTabsOpen`) when `fetch()` yields 0 items.
   - Tab-only sources: `digitec`, `ricardo`, `tutti`.
   - Computes 10%-trimmed median when `sample_count >= 4`.
   - Detects eBay login redirects (`login_required`).
3. **AI Analysis (`POST /api/drafts/{id}/analyze`):**
   - Bounded by `asyncio.Semaphore(2)` and `90s` timeout; rejects duplicate concurrent analysis for the same draft with `409 Conflict`.
   - Automatically disables Gemini Google Search Grounding when extension market prices are present (avoids Free Tier `429` quota exhaustion).
   - Merges AI results onto the live draft state via `merge_analysis_results`, preserving user edits made during inference and never resurrecting deleted drafts (`404`).

### Storage & Backup
- SQLite database `data/occaision.db` (`PRAGMA journal_mode=WAL`, `busy_timeout=5000`) with tables `drafts` and `kv_store`.
- One-time startup migration moves legacy `data/drafts.json` and `data/settings.json` to `*.migrated.bak`.
- Every mutation checks `revision`; stale updates raise `RevisionConflictError` (`409 Conflict`).
- Corrupt DB/JSON files are copied to `<name>.corrupt.<timestamp>` before raising `StorageCorruptedError` (`500`).
- Full ZIP backup (`occaision_backup_v1`, max compressed upload `500 MB`, max uncompressed `1 GB`, max `10,000` entries) validates paths against traversal, rejects symlinks, stream-extracts within the uncompressed cap, verifies SHA-256 checksums from `manifest.json`, stages files, and rolls back on failure.
- JSON import/export (`MAX_IMPORT_SIZE = 10 MB`) remains available for metadata-only backups.
- Startup moves orphaned image folders (without matching DB rows) into `data/quarantine/`.

### Image Pipeline
- `Image.MAX_IMAGE_PIXELS = 50_000_000`, HEIC/HEIF via `pillow-heif`.
- Fresh pixel copy after `ImageOps.exif_transpose` guarantees EXIF/GPS removal.
- `optimized`: autocontrast (`cutoff=0.5`), max `2048×2048`, JPEG q90.
- `ai`: max `1024×1024`, JPEG q85 (sent to AI providers).
- `cutout` & `blurred`: share a cached foreground alpha mask (`<image_id>_mask.png`) computed once via `rembg` (`u2netp` default). `cutout` composites onto `#F8F9FA`; `blurred` composites over `GaussianBlur(radius=18)`.
- All file writes use atomic temp-file + `replace()`.

### Config Precedence & Platforms
- Precedence: environment variables > `data/config.json` (mode `0600`) > `Settings` defaults (`backend/config.py`).
- `GET /api/config` is read-only and reports `env_locked_fields`. `POST /api/config` skips env-locked fields so unlocked keys (e.g., onboarding banner) still persist.
- If `AI_PROVIDER` is unset in env and `config.json`, `create_app()` defaults to `openrouter` (`deepseek/deepseek-flash-latest`, `OPENROUTER_ZDR=true`) and auto-switches to `gemini` when only a non-placeholder `GEMINI_API_KEY` is set.
- `backend/platforms.py` enforces title/description caps and legal disclaimers:
  - `ricardo` (CH, CHF): title ≤ 60, `ß` → `ss`, `SWISS_LEGAL_DISCLAIMER`.
  - `tutti` (CH, CHF): title ≤ 60, desc ≤ 4000, `ß` → `ss`, `SWISS_LEGAL_DISCLAIMER`.
  - `ebay_de` (DE, EUR): title ≤ 80, retain `ß`, `GERMAN_LEGAL_DISCLAIMER`.
  - `kleinanzeigen` (DE, EUR): title ≤ 65, retain `ß`, `GERMAN_LEGAL_DISCLAIMER`.

## 4. Security Model

- **Network exposure:** `docker-compose.yml` binds strictly to `127.0.0.1:8000`. `docker-compose.saas.yml` runs behind Caddy with `basic_auth`, forwarding `X-Forwarded-Proto`, and setting opt-in `ALLOWED_HOSTS` / `ALLOWED_ORIGINS`. Wildcards (`*`) are ignored by host/origin parsers.
- **Auth & pairing:** `data/auth_token.txt` (mode `0600`) stores the local token. `GET /` issues an `HttpOnly`, `SameSite=Strict` cookie (`occaision_token`, `Secure` over HTTPS). `/api/auth/pairing-code` mints 6-digit single-use codes (`60s` TTL, max `100`). Extension uses `Authorization: Bearer <token>`.
- **CSRF & Host checks:** Cookie-authenticated writes verify `Sec-Fetch-Site != cross-site` and validate `Origin`/`Referer` against allowed hosts/origins. Untrusted `Host` headers return `403`.
- **CSP & XSS:** Static HTML/JS/CSS responses emit `no-cache` headers and CSP:
  `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' http://127.0.0.1:<port> http://localhost:<port>;`
- **Extension guards:** Smart-Panel renders in Shadow DOM; `SET_AUTH_TOKEN` and `SCRAPE_ALL_PRICE_SOURCES` require `isDashboardSender`; `FETCH_EXTERNAL_IMAGE` restricts hosts to `ALLOWED_EXTERNAL_IMAGE_HOSTS` (`ebayimg.com`, `ricardostatic.ch`, `kleinanzeigen.de`, `tutti.ch`), image content types, and `10 MB`.
- **Path safety:** Every ID matches `^[a-zA-Z0-9_-]{1,64}$` and resolves via `resolve_safe_path`.

## 5. Development, Testing & Release

### Prerequisites & Commands
- Python 3.11+, Node.js 22+ (required for `web-ext@10` MV3 linting; JS syntax/DOM tests also work on 18+), optional Dev Container (`.devcontainer/`, wrapper `./scripts/agy-container.sh`).
- Setup: `python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements-dev.txt && cp .env.example .env`.
- `Makefile` targets:
  - `make run` — runs `scripts/start.sh` (creates `.env` from `.env.example`, auto-picks free port if busy, starts `uvicorn`).
  - `make lint` — runs `ruff check backend tests` and `node -c` on all JS files in `extension/` and `frontend/`.
  - `make test` — runs `pytest` via `scripts/test.sh` (auto-detects `.venv`).
  - `make check` — runs `lint` then `test`.
  - `make test-extension` — runs `tests/test_phase4_extension.py`, then builds `dist/occaision.zip`.
  - `make build-extension` — zips `manifest.json background.js content.js panel.css lib scrapers autofill` into `dist/occaision.zip`.
  - `make build-docker` — builds `occaision:latest` via `scripts/build_docker.sh`.

### Test Suite (11 Files)

| File | Coverage |
|---|---|
| `test_phase1_image_and_storage.py` | Image processing, EXIF stripping, variants, `DraftStore` CRUD & limits. |
| `test_phase1_security_containment.py` | Path traversal, identifier validation, batch/size caps, CORS/host boundaries. |
| `test_phase2_pricing_and_ai.py` | Prompt/output parsing, orthography/disclaimer safeguards, verification links, mocked AI. |
| `test_phase2_pairing_auth.py` | Pairing code lifecycle, single-use consumption, TTL, origin checks, cookie/bearer auth. |
| `test_phase3_api_and_ui.py` | FastAPI CRUD lifecycle, static HTML elements, settings endpoints. |
| `test_phase3_analysis_concurrency.py` | Concurrent analysis locking, timeout handling, `merge_analysis_results`, deleted-draft guard. |
| `test_phase4_extension.py` | MV3 manifest validity, Node.js syntax/DOM/scraper/autofill tests, Xray/CORS guards. |
| `test_phase5_backup_restore.py` | ZIP backup/restore, SHA-256 verification, traversal rejection, rollback. |
| `test_phase6_ai_validation.py` | `AIAnalysisResponse` schema validation, `is_draft_ready`, price sanitization. |
| `test_hardening_security.py` | Version alignment (`1.1.0`), loopback compose invariant, CSP, CSRF, config precedence, corruption backup. |
| `test_e2e_tutti_simulation.py` | End-to-end Tutti workflow simulation across backend and extension scripts. |

### CI/CD Workflows
- `.github/workflows/ci.yml`: runs on push/PR to `main` (Node 22) — `make check`, `scripts/build_extension.sh` (asserts `dist/occaision.zip`), `npx --yes web-ext@10 lint --source-dir extension`, and `docker build -t occaision:test .`.
- `.github/workflows/release.yml`: runs on tag `v*` or `workflow_dispatch` (Node 22) — `make check`, `npx --yes web-ext@10 lint --source-dir extension`, builds versioned `dist/occaision.zip`, builds/exports `dist/occaision-docker.tar.gz`, pushes `ghcr.io/<owner>/occaision:<tag>`, and attaches both archives to a GitHub Release.
- Firefox MV3 validation & debugging: `scripts/lint.sh` runs `web-ext lint --source-dir extension` automatically when `web-ext` is in `PATH` (optional local install: `npm i -g web-ext@10`, keeping offline `make check` fast); for interactive real-Firefox debugging, configure `@mozilla/firefox-mcp` with `--firefox-path` pointing at a native Firefox binary (when `/usr/bin/firefox` is unavailable/stubbed), an isolated `--profile-path`, and call `install_extension` (`type: "path"`, `path: "<repo>/extension"`).

## 6. Future Milestones (Post-S1)

Mobile-responsive PWA layout, Web Share API, opt-in `ALLOWED_HOSTS`/`ALLOWED_ORIGINS`, and `docker-compose.saas.yml` + `Caddyfile.example` (Milestone S1) are implemented. Planned next steps:
- **S2 — Multi-tenant Proxmox SaaS:** Replace SQLite single-user storage with PostgreSQL behind a `DraftStore`-compatible repository interface; store images in ZFS/MinIO keyed by `user_id/draft_id/`; add per-user auth (OIDC/OAuth + HTTP-only JWT), daily analysis quotas with free OpenRouter fallback chain, and automated ZFS/`pg_dump` backups.
- **S3 — Android App:** Package the PWA with Capacitor (or Bubblewrap TWA) for multi-photo camera capture with client-side EXIF stripping/1024 px resize, PKCE OAuth, and native `ACTION_SEND_MULTIPLE` share handoff to marketplace apps (no Accessibility-Service DOM injection into native Android apps).
