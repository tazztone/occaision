# OccAIsion

Local-first AI resale listing assistant for Swiss (**Ricardo.ch**, **Tutti.ch**) and German (**eBay.de**, **Kleinanzeigen.de**) second-hand marketplaces.

- **Photo & privacy pipeline:** strips EXIF/GPS metadata, converts HEIC/HEIF to JPEG, downscales AI inputs to ≤ 1024×1024 px, and offers optional per-image background blur or cutout.
- **7-source hybrid price research:** Firefox MV3 extension queries eBay.de (used & sold), Kleinanzeigen.de, Idealo.de, Ricardo.ch, Toppreise.ch, Digitec/Galaxus, and Tutti.ch using your real browser session with 10%-trimmed medians.
- **Multimodal AI drafting:** uses **OpenRouter** or **Google Gemini** to identify items, flag missing detail photos, suggest CH/DE prices, and write platform-optimized copy with localized orthography (`ss` vs `ß`) and private-sale legal disclaimers.
- **1-click autofill & mobile handoff:** desktop Smart-Panel fills marketplace forms step by step (including image uploads and copy fallbacks); mobile PWA supports camera capture, copy buttons, and Web Share API.

## Workflow

```mermaid
flowchart TD
    A["1. Upload photos & add product notes"] --> B["2. Price research via Firefox extension (optional)"]
    B --> C["3. Run AI analysis (OpenRouter / Gemini)"]
    C --> D["4a. Desktop: open marketplace & autofill via Smart-Panel"]
    C --> E["4b. Mobile PWA: copy / Share API handoff"]
```

## AI Provider Setup

Configure a key in `.env` (copied automatically by `make run`), via the inline onboarding banner on first launch, or inside **⚙️ Settings**:

- **OpenRouter (default):**
  ```env
  AI_PROVIDER=openrouter
  OPENROUTER_API_KEY=sk-or-v1-...
  OPENROUTER_MODEL=deepseek/deepseek-flash-latest
  OPENROUTER_ZDR=true
  ```
  Get a key at [openrouter.ai/keys](https://openrouter.ai/keys). `OPENROUTER_ZDR=true` routes requests strictly through Zero Data Retention endpoints (set `false` if using models without ZDR endpoints, such as some `:free` variants, and enable free-model data policy at [openrouter.ai/settings/privacy](https://openrouter.ai/settings/privacy)).
- **Google Gemini:**
  ```env
  AI_PROVIDER=gemini
  GEMINI_API_KEY=AIzaSy...
  GEMINI_MODEL=gemini-3.8-flash
  ```
  Get a free-tier key at [aistudio.google.com](https://aistudio.google.com/).

## Quick Starts

### Local (Python 3.11+)
```bash
git clone <repo-url> && cd occaision
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
make run
```
`make run` creates `.env` from `.env.example` if missing, selects the next free port if `8000` is occupied, and serves the dashboard at [http://127.0.0.1:8000](http://127.0.0.1:8000).

### Docker Compose (loopback-only)
```bash
cp .env.example .env   # add your API key
docker compose up -d
```
Dashboard: [http://127.0.0.1:8000](http://127.0.0.1:8000).

### Prebuilt GitHub Release
Download `occaision.zip` and `occaision-docker.tar.gz` from GitHub Releases (or pull `ghcr.io/<owner>/occaision:latest`):
```bash
docker load -i occaision-docker.tar.gz
mkdir -p data && cp .env.example .env
docker run -d --name occaision \
  -p 127.0.0.1:8000:8000 \
  -v "$(pwd)/data:/app/data" \
  --env-file .env \
  --restart unless-stopped \
  occaision:latest
```

### Self-Hosted / Proxmox SaaS (HTTPS)
1. `cp Caddyfile.example Caddyfile`, set your domain, and replace the placeholder hash with `docker run --rm caddy:2-alpine caddy hash-password --plaintext 'your-password'`.
2. Set `OCCAISION_DOMAIN` and your AI key in `.env`.
3. `docker compose -f docker-compose.saas.yml up -d --build`.

> [!WARNING]
> OccAIsion auto-issues a session cookie on `GET /` for zero-friction local usage. Keep Caddy `basic_auth` enabled (or restrict access to a private Tailscale/WireGuard network) when exposing externally.

## Firefox Extension Setup

1. Open `about:debugging#/runtime/this-firefox` in Firefox.
2. Click **Load Temporary Add-on...** and select `dist/occaision.zip` (or `extension/manifest.json` while developing).
3. Click the OccAIsion toolbar icon once to confirm host permissions.
4. Open [http://127.0.0.1:8000](http://127.0.0.1:8000) to auto-pair the extension (or generate a pairing code in **⚙️ Settings**).
5. Open a supported listing-creation page to use the **Smart-Panel**: select a draft, run Step 1/2 (or Step 1–3 on eBay.de), review every field before publishing, and use 1-click copy buttons as fallbacks.

> Temporary add-ons unload when Firefox restarts; reload from `about:debugging` as needed.

## Supported Platforms

| Platform | Region | Currency | Limits | Highlights |
|---|---|---|---|---|
| **Ricardo.ch** | CH | CHF | Title ≤ 60 chars | Swiss `ss` orthography, auction/buy-now prices, shipping options, image upload |
| **Tutti.ch** | CH | CHF | Title ≤ 60, desc ≤ 4000 | Swiss `ss` orthography, category drilldown, VHB price, condition, shipping, postal code |
| **eBay.de** | DE | EUR | Title ≤ 80 chars | German `ß` + BGB disclaimer, multi-step catalog/condition/image/description flow |
| **Kleinanzeigen.de** | DE | EUR | Title ≤ 65 chars | German `ß` + BGB disclaimer, VB/fixed price, description, image upload |

## Privacy & Security

- All drafts, settings, and images stay local in `./data/` (SQLite `data/occaision.db` + `data/images/`).
- Camera EXIF and GPS tags are stripped irreversibly on upload.
- Images sent to AI providers are downscaled to ≤ 1024×1024 px.
- Default Docker Compose binds strictly to `127.0.0.1:8000`; no external database or telemetry.

## Documentation

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — system design, security model, dev/test commands, CI/CD, and post-S1 milestones.
- [`GLOSSARY.md`](GLOSSARY.md) — canonical domain vocabulary.
- [`AGENTS.md`](AGENTS.md) — invariants and boundaries for coding agents.
