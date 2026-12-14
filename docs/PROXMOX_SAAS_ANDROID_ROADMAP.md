# OccAIsion Roadmap: Proxmox SaaS & Android App

Blueprint for evolving OccAIsion from a single-user local desktop tool into a multi-user **Proxmox-hosted SaaS** with **easy mobile/Android access**.

---

## 1. Target Architecture (Proxmox VE + Mobile PWA / Android App)

```mermaid
flowchart TD
    subgraph Clients ["End-User Clients"]
        PWA["Mobile PWA (Android Chrome)\nCamera + Web Share API"]
        APK["Android App (Capacitor / TWA)\nPlay Store or APK + ACTION_SEND_MULTIPLE"]
        DESK["Desktop Browser + Optional Firefox Extension"]
    end

    subgraph Proxmox ["Proxmox VE Host (Dedicated VM / LXC)"]
        PROXY["Caddy / Cloudflare Tunnel\nTLS 1.3 + Rate Limiting"]
        API["OccAIsion FastAPI\n(Multi-Tenant Auth + Quotas)"]
        PG[("PostgreSQL\nUsers, Drafts, Usage")]
        OBJ[("ZFS Volume / MinIO\nEXIF-Stripped Images")]
        PROXY --> API
        API --> PG
        API --> OBJ
    end

    subgraph AI_Layer ["AI & Pricing Layer"]
        OR["OpenRouter API\nPrimary: meta/muse-ember-1.1:free\n+ Free Vision Fallback Chain"]
        PRICE["Mobile Pricing Strategy\n1-Tap Market Check Links +\nOptional Paid Web-Search / Desktop Ext"]
    end

    PWA -->|HTTPS + JWT| PROXY
    APK -->|HTTPS + JWT| PROXY
    DESK -->|HTTPS + JWT| PROXY
    API --> OR
    API -.-> PRICE
    PWA -->|Web Share / 1-Tap Copy| TUTTI["Tutti.ch Android App"]
    APK -->|Share Intent + Clipboard| TUTTI
```

---

## 2. Platform Constraints to Respect

1. **No DOM injection into native Android marketplace apps:** Android sandboxes third-party apps; abusing Accessibility Services violates Google Play policy. Hand-off to the Tutti.ch Android app must use:
   - **Android Share Sheet** (`ACTION_SEND_MULTIPLE` for photos + copied title/description/price), or
   - **In-app WebView / Firefox for Android (Fenix)** if browser-based autofill on `tutti.ch/de/listings/new` is desired.
2. **Loopback invariants in local repo:** `tests/test_hardening_security.py` enforces loopback-only defaults in `docker-compose.yml` and `validate_host_header`. Keep local defaults untouched; enable SaaS hosting via opt-in env vars (`ALLOWED_HOSTS`, `ALLOWED_ORIGINS`) and a separate `docker-compose.saas.yml`.
3. **No desktop scraper on mobile:** Android users do not have the desktop Firefox extension scraping 7 sites. SaaS pricing combines:
   - 1-tap verification links (`tutti.ch`, `ricardo.ch`, `toppreise.ch`) + optional user-entered reference price,
   - AI estimation using `meta/muse-ember-1.1:free` (or paid search-grounded models for a Pro tier),
   - Optional pairing of the existing desktop Firefox extension against the Proxmox SaaS URL for power users.

---

## 3. Phased Rollout Plan

### Milestone S1: Mobile-Responsive PWA & Proxmox Reverse Proxy (1–2 days)
- **Networking/Security:** Add opt-in `ALLOWED_HOSTS` and `ALLOWED_ORIGINS` settings in `backend/config.py` and `backend/main.py` (defaulting strictly to loopback).
- **Deployment:** Add `docker-compose.saas.yml` + `Caddyfile` (or Cloudflare Tunnel config) for a Proxmox Docker VM/LXC with HTTPS.
- **Mobile UI:**
  - Collapsible drawer for `.sidebar` below `768px` in `frontend/styles.css` (unlocking `overflow: hidden` on mobile).
  - Add `frontend/manifest.webmanifest` + app icons for Android "Add to Home Screen".
  - Add `accept="image/*"` camera capture support on `#file-input`.
  - Add **1-Tap Copy** (title, price, description) + **Web Share API** (`navigator.share({ files, title, text })`) on the Tutti/Ricardo cards for direct handoff to the Tutti Android app.

### Milestone S2: Multi-Tenant SaaS Backend on Proxmox (1–2 weeks)
- **Storage migration:** Introduce a repository interface matching `DraftStore` and back it with **PostgreSQL** (`asyncpg` / SQLAlchemy) instead of `data/drafts.json`. Store images on a Proxmox ZFS-backed volume or MinIO bucket keyed by `user_id/draft_id/`.
- **User Auth & Isolation:** Replace single global `auth_token.txt` with per-user authentication (Authentik OIDC, Google OAuth, or Email Magic Link + HTTP-only JWT cookies / Bearer tokens). Scope every query, image route, and backup/export strictly by `user_id`.
- **AI Resilience & Quotas:**
  - Server-managed `OPENROUTER_API_KEY` with per-user daily quotas (e.g. 10 analyses/day free).
  - Automatic fallback chain (`meta/muse-ember-1.1:free` → secondary free vision models) when an upstream free provider returns `429` or `503`.
  - Optional per-user BYOK (encrypted at rest) for unlimited usage.
- **Operations:** Automated daily Proxmox ZFS snapshots + encrypted off-site `pg_dump` and image backups.

### Milestone S3: Dedicated Android App (1 week)
- **Packaging:** Wrap the responsive PWA using **Capacitor** (preferred for native Share Intent & Camera plugins) or **Bubblewrap TWA** (lightest Play Store wrapper).
- **Native Capabilities:**
  - Multi-photo camera burst with client-side EXIF strip + 1024px pre-resize before upload (fast on mobile data).
  - Native Android `ACTION_SEND_MULTIPLE` share directly to the Tutti.ch app + floating notification / quick clipboard buttons for Title, Description, and Price.
  - Deep-link authentication (PKCE OAuth) against the Proxmox SaaS backend.
