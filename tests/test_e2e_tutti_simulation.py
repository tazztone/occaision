import base64
import io
import json
import subprocess
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backend.config import Settings
from backend.main import create_app
from backend.models import DraftStatus
from backend.services.ai_service import SWISS_LEGAL_DISCLAIMER, AIService
from backend.services.image_service import ImageService
from backend.storage import StorageService


def _create_jpeg_with_exif(width: int = 2400, height: int = 1800) -> bytes:
    img = Image.new("RGB", (width, height), color=(40, 120, 200))
    exif = Image.Exif()
    exif[271] = "TestPhone"       # Make
    exif[272] = "CameraPro 16"    # Model
    exif[34853] = {2: (47.0, 22.0, 0.0)}  # GPSInfo tag
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


@pytest.mark.asyncio
async def test_openrouter_provider_multimodal_payload_and_errors(tmp_path: Path):
    img_path = tmp_path / "sample_ai.jpg"
    img_path.write_bytes(_create_jpeg_with_exif(640, 480))

    svc = AIService(
        api_key="",
        provider="openrouter",
        openrouter_api_key="sk-or-v1-test-key-1234567890",
        openrouter_model="meta/muse-ember-1.1:free",
    )

    captured: dict = {}

    class DummyResp:
        status_code = 200
        text = ""

        def json(self):
            return {
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "identified_product": "Sony WH-1000XM4",
                                    "tutti_title": "Sony WH-1000XM4 Kopfhörer",
                                    "tutti_description": "Guter Zustand.",
                                    "tutti_condition": "wie_neu",
                                    "tutti_vhb_chf": 149.5,
                                }
                            )
                        }
                    }
                ]
            }

    async def fake_post(url, headers=None, json=None):
        captured["url"] = url
        captured["headers"] = headers
        captured["json"] = json
        return DummyResp()

    mock_client = MagicMock()
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    mock_client.post = AsyncMock(side_effect=fake_post)

    with patch("backend.services.ai_service.httpx.AsyncClient", return_value=mock_client):
        raw = await svc._call_openrouter("Analysiere dieses Bild", [img_path.read_bytes()])

    assert "Sony WH-1000XM4" in raw
    assert captured["url"] == "https://openrouter.ai/api/v1/chat/completions"
    assert captured["headers"]["Authorization"] == "Bearer sk-or-v1-test-key-1234567890"
    assert captured["headers"]["X-Title"] == "OccAIsion"
    assert captured["json"]["model"] == "meta/muse-ember-1.1:free"
    assert captured["json"]["provider"] == {"zdr": True}
    user_parts = captured["json"]["messages"][1]["content"]
    assert user_parts[0]["type"] == "text"
    assert user_parts[1]["type"] == "image_url"
    assert user_parts[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")

    svc_no_zdr = AIService(
        api_key="",
        provider="openrouter",
        openrouter_api_key="sk-or-v1-test-key-1234567890",
        openrouter_zdr=False,
    )
    captured.clear()
    with patch("backend.services.ai_service.httpx.AsyncClient", return_value=mock_client):
        await svc_no_zdr._call_openrouter("Analysiere dieses Bild", [img_path.read_bytes()])
    assert captured["json"]["model"] == "deepseek/deepseek-flash-latest"
    assert "provider" not in captured["json"]

    default_cfg = Settings(_env_file=None)
    assert default_cfg.ai_provider == "openrouter"
    assert default_cfg.openrouter_model == "deepseek/deepseek-flash-latest"
    assert default_cfg.openrouter_zdr is True


def test_openrouter_config_persistence_and_error_mapping(temp_data_dir: Path):
    test_settings = Settings(data_dir=temp_data_dir, require_auth=False)
    app = create_app(settings=test_settings)
    client = TestClient(app)

    res_cfg = client.post(
        "/api/config",
        json={
            "ai_provider": "openrouter",
            "openrouter_api_key": "sk-or-v1-valid-length-test-key-9999",
            "openrouter_model": "meta/muse-ember-1.1:free",
        },
    )
    assert res_cfg.status_code == 200
    cfg = res_cfg.json()
    assert cfg["ai_provider"] == "openrouter"
    assert cfg["openrouter_api_key_configured"] is True
    assert cfg["openrouter_model"] == "meta/muse-ember-1.1:free"
    assert cfg["masked_openrouter_key"].startswith("sk-or-")

    res_health = client.get("/api/health")
    assert res_health.status_code == 200
    health = res_health.json()
    assert health["provider"] == "openrouter"
    assert health["model"] == "meta/muse-ember-1.1:free"
    assert health["api_key_configured"] is True

    # Restart simulation: config persists from data/config.json
    app2 = create_app(settings=Settings(data_dir=temp_data_dir, require_auth=False))
    client2 = TestClient(app2)
    cfg2 = client2.get("/api/config").json()
    assert cfg2["ai_provider"] == "openrouter"
    assert cfg2["openrouter_model"] == "meta/muse-ember-1.1:free"

    # Error mapping for OpenRouter free-tier data policy 404 & 401
    draft_id = client2.post("/api/drafts", json={"user_notes": "Test"}).json()["id"]

    with patch(
        "backend.services.ai_service.AIService.analyze_draft",
        side_effect=RuntimeError("OpenRouter HTTP 404: No endpoints found matching your data policy (Free model publication)"),
    ):
        res_policy = client2.post(f"/api/drafts/{draft_id}/analyze")
        assert res_policy.status_code == 400
        assert "openrouter.ai/settings/privacy" in res_policy.json()["detail"]

    with patch(
        "backend.services.ai_service.AIService.analyze_draft",
        side_effect=RuntimeError("OpenRouter HTTP 401: Invalid credentials"),
    ):
        res_401 = client2.post(f"/api/drafts/{draft_id}/analyze")
        assert res_401.status_code == 400
        assert "API-Key" in res_401.json()["detail"]


def test_e2e_simulated_tutti_pipeline_backend_to_extension_dom(temp_data_dir: Path):
    """Full simulated E2E Tutti listing run:
    Auth pairing -> EXIF/GPS image upload -> Extension Tutti price scrape ->
    OpenRouter meta/muse-ember-1.1:free analysis -> Swiss safeguards ->
    Extension background.js <-> content.js Tutti Step 1 & Step 2 DOM automation.
    """
    test_settings = Settings(
        data_dir=temp_data_dir,
        require_auth=True,
        ai_provider="openrouter",
        openrouter_api_key="sk-or-v1-e2e-simulated-key-123456",
        openrouter_model="meta/muse-ember-1.1:free",
    )
    storage = StorageService(data_dir=temp_data_dir)
    image_service = ImageService(data_dir=temp_data_dir)
    app = create_app(
        settings=test_settings,
        storage_service=storage,
        image_service=image_service,
    )
    client = TestClient(app)

    # 1. Dashboard load issues session cookie; extension pairs via trusted origin
    res_home = client.get("/")
    assert res_home.status_code == 200
    assert "occaision_token" in res_home.cookies

    res_pair = client.post("/api/auth/pair", headers={"Origin": "http://127.0.0.1:8000"})
    assert res_pair.status_code == 200
    bearer_token = res_pair.json()["token"]
    auth_headers = {"Authorization": f"Bearer {bearer_token}"}

    # 2. Create draft containing both a purchase year (2023) and Swiss PLZ (8004 Zürich)
    res_create = client.post(
        "/api/drafts",
        headers=auth_headers,
        json={
            "identified_product": "Sony WH-1000XM4",
            "user_notes": "Gekauft 2023, kaum gebraucht, wie neu inkl. OVP. Abholung in 8004 Zürich oder Postversand.",
        },
    )
    assert res_create.status_code == 200
    draft = res_create.json()
    draft_id = draft["id"]
    assert draft["revision"] == 1

    # 3. Upload JPEG with EXIF/GPS metadata and verify stripping + <=1024px AI variant
    exif_jpeg = _create_jpeg_with_exif(2400, 1800)
    res_upload = client.post(
        f"/api/drafts/{draft_id}/images",
        headers=auth_headers,
        files=[("files", ("headphones_front.jpg", exif_jpeg, "image/jpeg"))],
    )
    assert res_upload.status_code == 200
    draft = res_upload.json()
    assert len(draft["images"]) == 1
    img_id = draft["images"][0]["id"]
    assert draft["images"][0]["exif_stripped"] is True

    res_active = client.get(f"/api/drafts/{draft_id}/images/{img_id}/active", headers=auth_headers)
    assert res_active.status_code == 200
    served_img_bytes = res_active.content
    with Image.open(io.BytesIO(served_img_bytes)) as served_pil:
        assert len(served_pil.getexif()) == 0, "EXIF/GPS metadata must be stripped"

    ai_img_path = temp_data_dir / "images" / draft_id / f"{img_id}_ai.jpg"
    with Image.open(ai_img_path) as ai_pil:
        assert max(ai_pil.width, ai_pil.height) <= 1024, "AI image must be clamped to <=1024px"

    # 4. Simulate Extension Tutti SRP price extraction and persist into draft
    tutti_srp_scrape = subprocess.run(
        [
            "node",
            "-e",
            """
            const bg = require('./extension/background.js');
            const html = `
              <div data-private-srp-listing-item-id="ric-1">
                <a href="https://www.ricardo.ch/de/a/999">Sponsored</a>
                <h2>Ricardo Ad</h2><span>80.–</span>
              </div>
              <div data-private-srp-listing-item-id="t-1">
                <a href="/vi/101">Link</a><h2>Sony WH-1000XM4 schwarz</h2><span>145.–</span>
              </div>
              <div data-private-srp-listing-item-id="t-2">
                <a href="/vi/102">Link</a><h2>Sony WH-1000XM4 mit OVP</h2><span>160.–</span>
              </div>
              <div data-private-srp-listing-item-id="t-3">
                <a href="/vi/103">Link</a><h2>Sony WH-1000XM4 Top</h2><span>155.–</span>
              </div>
            `;
            const items = bg.extractTuttiItems(html);
            const stats = bg.computeSourceStats(
              { id: 'tutti', label: 'Tutti.ch Suche', currency: 'CHF' },
              items.map(i => i.price),
              'https://www.tutti.ch/de/q/suche/Sony+WH-1000XM4',
              'tab',
              0.94,
              { items }
            );
            process.stdout.write(JSON.stringify(stats));
            """,
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    tutti_stats = json.loads(tutti_srp_scrape.stdout)
    assert tutti_stats["sample_count"] == 3
    assert tutti_stats["median_price"] == 155

    draft["price_analysis"]["prices_fetched_via_extension"] = True
    draft["price_analysis"]["market_sources"] = {"tutti": tutti_stats}
    res_put = client.put(f"/api/drafts/{draft_id}", headers=auth_headers, json=draft)
    assert res_put.status_code == 200
    draft = res_put.json()

    # Verify stale revision is rejected (409)
    stale_payload = dict(draft)
    stale_payload["revision"] = 1
    assert client.put(f"/api/drafts/{draft_id}", headers=auth_headers, json=stale_payload).status_code == 409

    # 5. Run /analyze with mocked OpenRouter returning dirty Swiss output + >4000-char desc with disclaimer (A13)
    oversized_body = ("Großartiger Kopfhörer in weiß mit ANC und OVP. " * 95).strip()
    dirty_openrouter_response = {
        "identified_product": "Sony WH-1000XM4",
        "missing_photo_hints": ["Bitte große Seriennummer fotografieren"],
        "ch_new_price_chf": 249.0,
        "ricardo_start_chf": 95.0,
        "ricardo_buynow_chf": 145.0,
        "tutti_vhb_chf": 149.5,
        "reasoning": "Basierend auf Tutti-Median 155 CHF.",
        "ricardo_title": "Sony WH-1000XM4 ANC Kopfhörer weiß Top",
        "ricardo_description": "Sehr guter Zustand.",
        "ricardo_condition": "wie_neu",
        "tutti_title": "Großartiger Sony WH-1000XM4 Over-Ear Bluetooth ANC Kopfhörer weiß inkl. OVP Top",
        "tutti_category": "Elektronik > Audio & TV",
        "tutti_description": f"{oversized_body}\n\n{SWISS_LEGAL_DISCLAIMER}",
        "tutti_condition": "wie_neu",
    }

    with patch(
        "backend.services.ai_service.AIService._call_openrouter",
        new_callable=AsyncMock,
        return_value=f"```json\n{json.dumps(dirty_openrouter_response)}\n```",
    ) as mock_or:
        res_analyze = client.post(f"/api/drafts/{draft_id}/analyze", headers=auth_headers)
        assert res_analyze.status_code == 200
        assert mock_or.await_count == 1
        prompt_arg, images_arg = mock_or.call_args.kwargs["prompt_text"], mock_or.call_args.kwargs["image_bytes_list"]
        assert "155.0 CHF" in prompt_arg
        assert len(images_arg) == 1

    analyzed = res_analyze.json()
    assert analyzed["status"] == DraftStatus.READY
    assert len(analyzed["tutti"]["title"]) <= 60
    assert len(analyzed["tutti"]["description"]) <= 4000
    assert "ß" not in analyzed["tutti"]["title"]
    assert "ß" not in analyzed["tutti"]["description"]
    assert SWISS_LEGAL_DISCLAIMER in analyzed["tutti"]["description"]
    assert analyzed["tutti"]["condition"] == "wie_neu"

    # 6. Simulate Extension background.js <-> content.js Tutti Step 1 & Step 2 DOM automation
    served_img_b64 = base64.b64encode(served_img_bytes).decode("ascii")
    payload_json = json.dumps({"draft": analyzed, "imgB64": served_img_b64})

    node_e2e_script = """
    const { draft, imgB64 } = JSON.parse(process.argv[1]);
    const imgBuf = Buffer.from(imgB64, 'base64');
    const imgArrayBuffer = imgBuf.buffer.slice(imgBuf.byteOffset, imgBuf.byteOffset + imgBuf.byteLength);

    // Wire background.js message listener against simulated authenticated backend responses
    let bgListener = null;
    global.fetch = async (url, opts = {}) => {
      if (!opts.headers || opts.headers.Authorization !== 'Bearer e2e-token') {
        return { ok: false, status: 401, json: async () => ({ detail: 'Unauthorized' }) };
      }
      if (url.endsWith('/api/drafts')) {
        return { ok: true, status: 200, json: async () => [draft] };
      }
      if (url.endsWith('/api/drafts/' + draft.id)) {
        return { ok: true, status: 200, json: async () => draft };
      }
      if (url.includes('/images/') && url.endsWith('/active')) {
        return { ok: true, status: 200, arrayBuffer: async () => imgArrayBuffer };
      }
      return { ok: false, status: 404 };
    };

    global.browser = {
      storage: { local: { get: async () => ({ occaision_auth_token: 'e2e-token' }), set: async () => {} } },
      runtime: {
        onMessage: { addListener: (fn) => { bgListener = fn; } },
        sendMessage: (msg, cb) => {
          if (bgListener) bgListener(msg, {}, cb);
        }
      }
    };

    require('./extension/background.js');
    const content = require('./extension/content.js');

    global.location = { hostname: 'www.tutti.ch', href: 'https://www.tutti.ch/de/listings/new' };
    global.Event = function(type) { this.type = type; };
    global.MouseEvent = function(type) { this.type = type; };
    global.KeyboardEvent = function(type, opts) { this.type = type; Object.assign(this, opts || {}); };

    (async () => {
      // A. Smart Panel on Tutti must hide Startpreis fallback row (A6)
      const appended = [];
      global.document = {
        getElementById: () => null,
        createElement: () => ({ id: '', className: '', innerHTML: '' }),
        body: { appendChild: (el) => appended.push(el) }
      };
      content.createSmartPanel();
      const panelHtml = appended[0].innerHTML;
      if (panelHtml.includes('ai-copy-start-btn')) {
        throw new Error('Tutti Smart-Panel must not show Startpreis copy button');
      }
      if (!panelHtml.includes('Preis (VHB/VB):')) {
        throw new Error('Tutti Smart-Panel missing classifieds price label');
      }

      // B. Simulated Tutti Step 1: file injection + 2-level MUI category popover
      let injectedFileCount = 0;
      const fileInput = {
        files: [],
        dispatchEvent: () => {},
        closest: () => null,
        parentElement: { dispatchEvent: () => {} }
      };
      Object.defineProperty(fileInput, 'files', {
        get: () => fileInput._files || [],
        set: (v) => { fileInput._files = v; injectedFileCount = v.length; }
      });
      global.DataTransfer = class {
        constructor() { this._items = []; this.items = { add: (f) => this._items.push(f) }; }
        get files() { return this._items; }
      };
      global.File = class {
        constructor(parts, name, opts) { this.name = name; this.type = opts?.type; this.size = parts[0].length; }
      };

      let popoverLevel = 0;
      const listingTypeInput = { value: '' };
      const catBtn = { textContent: 'Kategorie wählen', click: () => { popoverLevel = 1; } };
      const topItems = [
        { textContent: 'Elektronik', click: () => { popoverLevel = 2; } },
        { textContent: 'Fahrzeuge', click: () => {} },
        { textContent: 'Mode', click: () => {} }
      ];
      const subItems = [
        { textContent: 'Audio & TV', click: () => { listingTypeInput.value = 'audio_tv'; popoverLevel = 0; } },
        { textContent: 'Computer', click: () => {} }
      ];

      global.document = {
        querySelector: (sel) => {
          if (sel.includes('type="file"')) return fileInput;
          if (sel.includes('listingType')) return listingTypeInput;
          if (sel.includes('.MuiPopover-root')) return popoverLevel > 0 ? { id: 'popover' } : null;
          return null;
        },
        querySelectorAll: (sel) => {
          if (sel === 'button') return [catBtn];
          if (sel.includes('.MuiPopover-root')) {
            return popoverLevel === 1 ? topItems : (popoverLevel === 2 ? subItems : []);
          }
          return [];
        }
      };

      await content.executeStep1(draft);
      if (injectedFileCount !== 1) {
        throw new Error('Expected 1 image injected in Tutti Step 1, got: ' + injectedFileCount);
      }
      if (listingTypeInput.value !== 'audio_tv') {
        throw new Error('Expected Tutti category to resolve to audio_tv, got: ' + listingTypeInput.value);
      }

      // B2. Unmatched category keeps dropdown open (manual_selection_required)
      listingTypeInput.value = '';
      popoverLevel = 0;
      const unmatchedRes = await content.autoSelectTuttiCategory('Unbekannte Kategorie XYZ', 'Mystery Item');
      if (unmatchedRes.ok !== false || unmatchedRes.status !== 'manual_selection_required') {
        throw new Error('Expected manual_selection_required for unknown category, got: ' + JSON.stringify(unmatchedRes));
      }

      // C. Simulated Tutti Step 2: subject (overwriting stale title), body, integer price, wie_neu->Neuwertig, shipping, PLZ=8004
      const subjectInput = { value: 'Old Draft Title', dispatchEvent: () => {} };
      const bodyTextarea = { value: '', dispatchEvent: () => {} };
      const priceInput = { value: '', dispatchEvent: () => {} };
      const postalInput = { value: '', dispatchEvent: () => {} };

      let activeMenu = null;
      let selectedCondition = '';
      let selectedShipping = '';

      const condCombobox = {
        focus: () => {},
        dispatchEvent: () => {},
        click: () => { activeMenu = 'condition'; }
      };
      const shipCombobox = {
        focus: () => {},
        dispatchEvent: () => {},
        click: () => { activeMenu = 'shipping'; }
      };
      const condOptions = [
        { textContent: 'Neu', dispatchEvent: () => {}, click: () => { selectedCondition = 'Neu'; activeMenu = null; } },
        { textContent: 'Neuwertig', dispatchEvent: () => {}, click: () => { selectedCondition = 'Neuwertig'; activeMenu = null; } },
        { textContent: 'Gebraucht', dispatchEvent: () => {}, click: () => { selectedCondition = 'Gebraucht'; activeMenu = null; } },
        { textContent: 'Defekt', dispatchEvent: () => {}, click: () => { selectedCondition = 'Defekt'; activeMenu = null; } }
      ];
      const shipOptions = [
        { textContent: 'Ja', dispatchEvent: () => {}, click: () => { selectedShipping = 'Ja'; activeMenu = null; } },
        { textContent: 'Nein', dispatchEvent: () => {}, click: () => { selectedShipping = 'Nein'; activeMenu = null; } }
      ];

      global.document = {
        dispatchEvent: () => {},
        querySelector: (sel) => {
          if (sel.includes('type="file"')) return fileInput;
          if (sel.includes('name="subject"')) return subjectInput;
          if (sel.includes('field:itemCondition')) return { parentElement: { querySelector: () => condCombobox } };
          if (sel.includes('field:shippingAvailable')) return { parentElement: { querySelector: () => shipCombobox } };
          if (sel.includes('name="price"')) return priceInput;
          if (sel.includes('postalCode')) return postalInput;
          return null;
        },
        querySelectorAll: (sel) => {
          if (sel.includes('textarea[name="body"]')) return [bodyTextarea];
          if (sel.includes('[role="option"]')) {
            return activeMenu === 'condition' ? condOptions : (activeMenu === 'shipping' ? shipOptions : []);
          }
          return [];
        }
      };

      await content.executeStep2(draft);

      if (subjectInput.value !== draft.tutti.title) {
        throw new Error('Tutti Step 2 failed to overwrite title: ' + subjectInput.value);
      }
      if (!bodyTextarea.value.includes('Privatverkauf, ohne Gewährleistung/Garantie, keine Rücknahme.')) {
        throw new Error('Tutti Step 2 description missing Swiss legal disclaimer');
      }
      if (priceInput.value !== '150') {
        throw new Error('Expected rounded integer CHF price "150" from 149.5, got: ' + priceInput.value);
      }
      if (selectedCondition !== 'Neuwertig') {
        throw new Error('A1 regression: wie_neu must select Neuwertig, got: ' + selectedCondition);
      }
      if (selectedShipping !== 'Ja') {
        throw new Error('Expected shipping Ja for b_post_2kg, got: ' + selectedShipping);
      }
      if (postalInput.value !== '8004') {
        throw new Error('A2 regression: expected PLZ 8004 (not year 2023), got: ' + postalInput.value);
      }

      // D. Verify pickup_only selects shipping "Nein" and bare year note does NOT populate PLZ
      selectedShipping = '';
      postalInput.value = '';
      const pickupDraft = JSON.parse(JSON.stringify(draft));
      pickupDraft.ricardo.shipping_preset_id = 'pickup_only';
      pickupDraft.user_notes = 'Gekauft 2024, 1200 Watt, Modell 4302';
      await content.executeStep2(pickupDraft);
      if (selectedShipping !== 'Nein') {
        throw new Error('Expected shipping Nein for pickup_only, got: ' + selectedShipping);
      }
      if (postalInput.value !== '') {
        throw new Error('A2 regression: year/wattage must NOT be filled as PLZ, got: ' + postalInput.value);
      }
    })().catch(err => {
      console.error(err);
      process.exit(1);
    });
    """

    res_node = subprocess.run(
        ["node", "-e", node_e2e_script, payload_json],
        capture_output=True,
        text=True,
    )
    assert res_node.returncode == 0, f"Tutti E2E Node simulation failed:\nSTDOUT: {res_node.stdout}\nSTDERR: {res_node.stderr}"
