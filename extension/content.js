// Content Script for OccAIsion Smart-Panel
// Injected into marketplace listing creation wizards and local dashboard.

// Node.js test loader: load sibling autofill modules when executed via require()
if (typeof setNativeValue === "undefined" && typeof require === "function") {
  Object.assign(
    globalThis,
    require("./autofill/dom.js"),
    require("./autofill/platforms.js"),
    require("./autofill/ricardo.js"),
    require("./autofill/tutti.js"),
    require("./autofill/ebay.js")
  );
}

let panelElement = null;
let currentDrafts = [];
let activeDraft = null;

function checkAndResumeEbayAutoStep1() {
  if (detectPlatform() !== "ebay_de") return;
  const raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(EBAY_AUTO_KEY) : null;
  if (!raw) return;

  try {
    const autoData = JSON.parse(raw);
    if (!autoData || !autoData.draftId || Date.now() - autoData.startedAt > 60000) {
      sessionStorage.removeItem(EBAY_AUTO_KEY);
      return;
    }

    // Check if we already reached ebay-04 (final editor page)
    const isEbay04 = document.querySelector(
      'input[type="file"]#fehelix-uploader, input[name="startPrice"], iframe#se-rte-frame__summary'
    );
    if (isEbay04) {
      sessionStorage.removeItem(EBAY_AUTO_KEY);
      const step1Btn = document.getElementById("ai-ext-step1-btn");
      if (step1Btn) step1Btn.textContent = "✓ Schritt 1 abgeschlossen";
      return;
    }

    const draft = (currentDrafts && currentDrafts.find(d => d.id === autoData.draftId)) || activeDraft;
    if (draft) {
      console.log("[OccAIsion] Setze eBay Schritt 1 automatisch fort...");
      const step1Btn = document.getElementById("ai-ext-step1-btn");
      if (step1Btn) {
        step1Btn.disabled = true;
        step1Btn.textContent = "⏳ Automatische Fortsetzung...";
      }
      setTimeout(async () => {
        try {
          const res = await executeEbayStep1(draft);
          if (step1Btn) {
            step1Btn.textContent = res && res.ok ? "✓ " + res.message : "✓ Schritt 1 ausgeführt";
          }
        } catch (e) {
          console.warn("[OccAIsion] Auto-resume error:", e);
        } finally {
          if (step1Btn) {
            step1Btn.disabled = false;
            setTimeout(() => {
              step1Btn.textContent = "▶ Schritt 1: Titel & Produkt-Auswahl";
            }, 4000);
          }
        }
      }, 400);
    }
  } catch (e) {
    try { sessionStorage.removeItem(EBAY_AUTO_KEY); } catch (_) {}
  }
}

let panelRoot = null;

function getPanelEl(id) {
  if (panelRoot && typeof panelRoot.getElementById === "function") {
    const found = panelRoot.getElementById(id);
    if (found) return found;
  }
  return typeof document !== "undefined" ? document.getElementById(id) : null;
}

function createSmartPanel() {
  if (!isRicardo() && !isTutti() && !isEbayDE() && !isKleinanzeigen()) return;
  if (document.getElementById("occaision-panel-host") || document.getElementById("ai-listing-smart-panel")) return;

  const platform = detectPlatform();
  let wizardActionsHtml = "";

  if (platform === "ebay_de") {
    wizardActionsHtml = `
      <div class="ai-wizard-actions">
        <button id="ai-ext-step1-btn" class="ai-btn ai-btn-primary" title="Titel suchen, Produkt im Katalog auswählen & Zustand bestätigen">
          ▶ Schritt 1: Titel & Produkt-Auswahl
        </button>
        <button id="ai-ext-step2-btn" class="ai-btn ai-btn-amber" title="Fotos hochladen (Maske passt sich an)">
          ▶ Schritt 2: Bilder hochladen
        </button>
        <button id="ai-ext-step3-btn" class="ai-btn ai-btn-secondary" title="Beschreibung, Preise und Versandoptionen einfügen">
          ▶ Schritt 3: Angaben einfügen
        </button>
      </div>
    `;
  } else {
    const step1BtnText = platform === "tutti"
      ? "▶ Schritt 1: Kategorie & Bilder"
      : "▶ Schritt 1: Bilder & Titel einfügen";
    const step2BtnText = platform === "tutti"
      ? "▶ Schritt 2: Alle Textfelder einfügen"
      : "▶ Schritt 2: Beschreibung, Zustand & Preis";

    wizardActionsHtml = `
      <div class="ai-wizard-actions">
        <button id="ai-ext-step1-btn" class="ai-btn ai-btn-primary">
          ${step1BtnText}
        </button>
        <button id="ai-ext-step2-btn" class="ai-btn ai-btn-secondary">
          ${step2BtnText}
        </button>
      </div>
    `;
  }

  panelElement = document.createElement("div");
  panelElement.id = "ai-listing-smart-panel";
  panelElement.className = "ai-smart-panel";

  const isClassifieds = platform === "tutti" || platform === "kleinanzeigen";
  const startPriceFallbackRow = isClassifieds
    ? ""
    : `
        <div class="ai-fallback-row">
          <span>Startpreis:</span>
          <button id="ai-copy-start-btn" class="ai-btn-copy">Kopieren</button>
        </div>`;
  const priceFallbackLabel = isClassifieds ? "Preis (VHB/VB):" : "Sofortkauf/VHB:";

  panelElement.innerHTML = `
    <div class="ai-panel-header">
      <span class="ai-panel-title">🤖 OccAIsion</span>
      <div class="ai-panel-header-buttons">
        <button id="ai-ext-collapse-btn" class="ai-btn-icon" title="Minimieren">_</button>
      </div>
    </div>
    <div id="ai-panel-body" class="ai-panel-body">
      <div class="ai-form-group">
        <label for="ai-ext-draft-select">Entwurf wählen:</label>
        <div class="ai-select-row">
          <select id="ai-ext-draft-select"><option value="">Lade Entwürfe...</option></select>
          <button id="ai-ext-refresh-btn" class="ai-btn-small" title="Aktualisieren">🔄</button>
        </div>
      </div>

      ${wizardActionsHtml}

      <div class="ai-copy-fallbacks">
        <span class="ai-fallback-title">📋 1-Klick-Kopieren (Fallback):</span>
        <div class="ai-fallback-row">
          <span>Kategorie:</span>
          <button id="ai-copy-cat-btn" class="ai-btn-copy">Kopieren</button>
        </div>
        <div class="ai-fallback-row">
          <span>Titel:</span>
          <button id="ai-copy-title-btn" class="ai-btn-copy">Kopieren</button>
        </div>
        <div class="ai-fallback-row">
          <span>Beschreibung:</span>
          <button id="ai-copy-desc-btn" class="ai-btn-copy">Kopieren</button>
        </div>${startPriceFallbackRow}
        <div class="ai-fallback-row">
          <span>${priceFallbackLabel}</span>
          <button id="ai-copy-buynow-btn" class="ai-btn-copy">Kopieren</button>
        </div>
      </div>
    </div>
  `;

  const hostEl = document.createElement("div");
  hostEl.id = "occaision-panel-host";
  if (typeof hostEl.attachShadow === "function") {
    panelRoot = hostEl.attachShadow({ mode: "open" });
    if (browserApi && browserApi.runtime && typeof browserApi.runtime.getURL === "function") {
      const styleLink = document.createElement("link");
      styleLink.rel = "stylesheet";
      styleLink.href = browserApi.runtime.getURL("panel.css");
      panelRoot.appendChild(styleLink);
    }
    panelRoot.appendChild(panelElement);
    document.body.appendChild(hostEl);
  } else {
    panelRoot = document;
    document.body.appendChild(panelElement);
  }
  bindPanelEvents();
  fetchDraftsList();
  checkAndResumeEbayAutoStep1();
}

function bindPanelEvents() {
  const collapseBtn = getPanelEl("ai-ext-collapse-btn");
  const panelBody = getPanelEl("ai-panel-body");
  if (collapseBtn && panelBody) {
    collapseBtn.onclick = () => {
      panelBody.classList.toggle("ai-hidden");
      collapseBtn.textContent = panelBody.classList.contains("ai-hidden") ? "▲" : "_";
    };
  }

  const refreshBtn = getPanelEl("ai-ext-refresh-btn");
  if (refreshBtn) refreshBtn.onclick = fetchDraftsList;

  const draftSelect = getPanelEl("ai-ext-draft-select");
  if (draftSelect) {
    draftSelect.onchange = () => {
      const selectedId = draftSelect.value;
      activeDraft = currentDrafts.find(d => d.id === selectedId) || null;
    };
  }

  // Step 1: Category & Images (or Title & Prelist on eBay.de)
  const step1Btn = getPanelEl("ai-ext-step1-btn");
  if (step1Btn) {
    step1Btn.onclick = async () => {
      if (!activeDraft) {
        alert("Bitte wähle zuerst einen Entwurf aus oder öffne 127.0.0.1:8000 zur Kopplung.");
        return;
      }
      const platform = detectPlatform();
      step1Btn.disabled = true;

      if (platform === "ebay_de") {
        try {
          if (typeof sessionStorage !== "undefined") {
            sessionStorage.setItem(EBAY_AUTO_KEY, JSON.stringify({
              draftId: activeDraft.id,
              startedAt: Date.now()
            }));
          }
        } catch (_) {}
        step1Btn.textContent = "⏳ Führe alle 4 Schritte aus...";
        try {
          const res = await executeEbayStep1(activeDraft);
          if (res && res.message) {
            step1Btn.textContent = "✓ " + res.message;
          } else {
            step1Btn.textContent = "✓ Schritt 1 ausgeführt";
          }
        } catch (err) {
          console.warn("[OccAIsion] eBay Step 1 error:", err);
          step1Btn.textContent = "⚠ Fehler in Schritt 1";
        } finally {
          step1Btn.disabled = false;
          setTimeout(() => {
            step1Btn.textContent = "▶ Schritt 1: Titel & Produkt-Auswahl";
          }, 4000);
        }
        return;
      }

      step1Btn.textContent = platform === "tutti"
        ? "⏳ Wähle Kategorie & lade Bilder..."
        : "⏳ Lade Bilder & fülle Titel...";
      try {
        await executeStep1(activeDraft);
        if (platform === "tutti") {
          const listingTypeInput = document.querySelector('input[name="listingType"]');
          if (listingTypeInput && listingTypeInput.value && listingTypeInput.value.trim() !== "") {
            step1Btn.textContent = "✓ Kategorie & Bilder eingefügt";
          } else {
            step1Btn.textContent = "⚠ Bitte Kategorie manuell wählen";
          }
        } else {
          step1Btn.textContent = "✓ Bilder & Titel eingefügt";
        }
      } finally {
        step1Btn.disabled = false;
        setTimeout(() => {
          step1Btn.textContent = platform === "tutti"
            ? "▶ Schritt 1: Kategorie & Bilder"
            : "▶ Schritt 1: Bilder & Titel einfügen";
        }, 4000);
      }
    };
  }

  // Step 2: Description & Price & all other fields (or Photos on eBay.de)
  const step2Btn = getPanelEl("ai-ext-step2-btn");
  if (step2Btn) {
    step2Btn.onclick = async () => {
      if (!activeDraft) {
        alert("Bitte wähle zuerst einen Entwurf aus oder öffne 127.0.0.1:8000 zur Kopplung.");
        return;
      }
      const platform = detectPlatform();
      step2Btn.disabled = true;

      if (platform === "ebay_de") {
        step2Btn.textContent = "⏳ Lade Bilder hoch...";
        try {
          const res = await executeEbayStep2(activeDraft);
          if (res && res.ok && res.count) {
            step2Btn.textContent = `✓ ${res.count} Bilder hochgeladen`;
          } else if (res && res.message) {
            step2Btn.textContent = (res.ok ? "✓ " : "⚠ ") + res.message;
          } else {
            step2Btn.textContent = "✓ Bilder hochgeladen";
          }
        } catch (err) {
          console.warn("[OccAIsion] eBay Step 2 error:", err);
          step2Btn.textContent = "⚠ Fehler beim Bild-Upload";
        } finally {
          step2Btn.disabled = false;
          setTimeout(() => {
            step2Btn.textContent = "▶ Schritt 2: Bilder hochladen";
          }, 4000);
        }
        return;
      }

      step2Btn.textContent = "⏳ Fülle Textfelder aus...";
      try {
        await executeStep2(activeDraft);
        step2Btn.textContent = "✓ Textfelder eingefügt";
      } finally {
        step2Btn.disabled = false;
        setTimeout(() => {
          step2Btn.textContent = platform === "tutti"
            ? "▶ Schritt 2: Alle Textfelder einfügen"
            : "▶ Schritt 2: Beschreibung, Zustand & Preis";
        }, 4000);
      }
    };
  }

  // Step 3 (eBay.de): Form fields (Title, Description, Prices & Format, Shipping)
  const step3Btn = getPanelEl("ai-ext-step3-btn");
  if (step3Btn) {
    step3Btn.onclick = async () => {
      if (!activeDraft) {
        alert("Bitte wähle zuerst einen Entwurf aus oder öffne 127.0.0.1:8000 zur Kopplung.");
        return;
      }
      step3Btn.disabled = true;
      step3Btn.textContent = "⏳ Fülle restliche Angaben...";
      try {
        const res = await executeEbayStep3(activeDraft);
        if (res && res.message) {
          step3Btn.textContent = "✓ " + res.message;
        } else {
          step3Btn.textContent = "✓ Angaben eingefügt";
        }
      } catch (err) {
        console.warn("[OccAIsion] eBay Step 3 error:", err);
        step3Btn.textContent = "⚠ Fehler beim Einfügen";
      } finally {
        step3Btn.disabled = false;
        setTimeout(() => {
          step3Btn.textContent = "▶ Schritt 3: Angaben einfügen";
        }, 4000);
      }
    };
  }

  // 1-Click Copy fallbacks (navigator.clipboard)
  const copyCatBtn = getPanelEl("ai-copy-cat-btn");
  if (copyCatBtn) {
    copyCatBtn.onclick = () => {
      if (!activeDraft) return;
      const data = getPlatformData(activeDraft);
      navigator.clipboard.writeText(data.category || "");
    };
  }

  const copyTitleBtn = getPanelEl("ai-copy-title-btn");
  if (copyTitleBtn) {
    copyTitleBtn.onclick = () => {
      if (!activeDraft) return;
      const data = getPlatformData(activeDraft);
      navigator.clipboard.writeText(data.title || "");
    };
  }

  const copyDescBtn = getPanelEl("ai-copy-desc-btn");
  if (copyDescBtn) {
    copyDescBtn.onclick = () => {
      if (!activeDraft) return;
      const data = getPlatformData(activeDraft);
      navigator.clipboard.writeText(data.description || "");
    };
  }

  const copyStartBtn = getPanelEl("ai-copy-start-btn");
  if (copyStartBtn) {
    copyStartBtn.onclick = () => {
      if (!activeDraft) return;
      const data = getPlatformData(activeDraft);
      navigator.clipboard.writeText(String(data.startPrice || 1));
    };
  }

  const copyBuyNowBtn = getPanelEl("ai-copy-buynow-btn");
  if (copyBuyNowBtn) {
    copyBuyNowBtn.onclick = () => {
      if (!activeDraft) return;
      const data = getPlatformData(activeDraft);
      navigator.clipboard.writeText(String(data.buyNowPrice || 10));
    };
  }
}

function fetchDraftsList() {
  const draftSelect = getPanelEl("ai-ext-draft-select");
  if (!draftSelect) return;
  draftSelect.innerHTML = '<option value="">Lade...</option>';

  browserApi.runtime.sendMessage({ action: "LIST_DRAFTS" }, response => {
    if (response && response.ok && response.drafts) {
      currentDrafts = response.drafts;
      draftSelect.innerHTML = "";
      if (currentDrafts.length === 0) {
        draftSelect.innerHTML = '<option value="">Keine Entwürfe vorhanden</option>';
        return;
      }
      currentDrafts.forEach(d => {
        const opt = document.createElement("option");
        opt.value = d.id;
        opt.textContent = `${d.identified_product || d.user_notes || d.id} (${d.status})`;
        draftSelect.appendChild(opt);
      });
      activeDraft = currentDrafts[0];
      checkAndResumeEbayAutoStep1();
    } else if (response && (response.unauthorized || (response.error && response.error.includes("401")))) {
      draftSelect.innerHTML = '<option value="">⚠️ Nicht gekoppelt: Einmalig 127.0.0.1:8000 im Browser öffnen</option>';
      activeDraft = null;
    } else {
      draftSelect.innerHTML = '<option value="">Fehler beim Laden (Backend online?)</option>';
      activeDraft = null;
    }
  });
}

async function executeStep1(draft) {
  const platform = detectPlatform();
  if (platform === "ebay_de") {
    return await executeEbayStep1(draft);
  }
  const data = getPlatformData(draft);

  // 1. Fetch images through background worker (bypassing CORS)
  try {
    const imagesResponse = await new Promise(resolve => {
      browserApi.runtime.sendMessage({ action: "FETCH_DRAFT_IMAGES", draftId: draft.id }, resolve);
    });

    if (imagesResponse && imagesResponse.ok && imagesResponse.images && imagesResponse.images.length > 0) {
      const fileInput = document.querySelector('input[type="file"]#fehelix-uploader, input[type="file"]');
      if (fileInput) {
        injectFilesIntoInput(fileInput, imagesResponse.images);
      }
    }
  } catch (err) {
    console.warn("[OccAIsion] Error fetching/injecting images in Step 1:", err);
  }

  // 2. Platform specific assistance in Step 1: Category on Tutti / Prelist & Condition on eBay DE
  if (platform === "tutti") {
    try {
      await autoSelectTuttiCategory(data.category, draft.identified_product || data.title);
    } catch (err) {
      console.warn("[OccAIsion] Tutti category selection error:", err);
    }
  } else if (platform === "ebay_de") {
    try {
      await handleEbayPrelistStep1(draft, data);
      await handleEbayConditionDialog(data.condition);
    } catch (err) {
      console.warn("[OccAIsion] eBay DE prelist/condition error:", err);
    }
  }

  // 3. Inject Title (if present in DOM)
  const titleInput = document.querySelector(
    'input[name="title"], input[name="subject"], #postad-title, #pstad-title, input[name="pstad-title"], input[name*="title" i], input[id*="title" i], input[aria-label*="Titel" i], input[placeholder*="titel" i], input[data-testid*="title" i]'
  );
  if (titleInput && data.title) {
    setNativeValue(titleInput, data.title);
  }

  // 4. On Ricardo & eBay DE, if price/shipping fields are already present in DOM during Step 1, fill them as well
  if (platform === "ricardo") {
    try {
      await fillRicardoPrices(draft, data);
      await fillRicardoShipping(draft);
    } catch (e) {
      console.warn("[OccAIsion] Step 1 Ricardo price/shipping fill warning:", e);
    }
  } else if (platform === "ebay_de") {
    try {
      await fillEbayDEPricesAndFormat(draft, data);
      await fillEbayDEShipping(draft);
    } catch (e) {
      console.warn("[OccAIsion] Step 1 eBay DE price/shipping fill warning:", e);
    }
  }
}

async function executeStep2(draft) {
  const platform = detectPlatform();
  if (platform === "ebay_de") {
    return await executeEbayStep3(draft);
  }
  const data = getPlatformData(draft);

  // 1. Photos: If file input is present and has no files, inject images automatically
  const fileInput = document.querySelector('input[type="file"]#fehelix-uploader, input[type="file"]');
  if (fileInput && (!fileInput.files || fileInput.files.length === 0)) {
    try {
      const imagesResponse = await new Promise(resolve => {
        browserApi.runtime.sendMessage({ action: "FETCH_DRAFT_IMAGES", draftId: draft.id }, resolve);
      });
      if (imagesResponse && imagesResponse.ok && imagesResponse.images && imagesResponse.images.length > 0) {
        injectFilesIntoInput(fileInput, imagesResponse.images);
      }
    } catch (e) {
      console.warn("[OccAIsion] Step 2 image injection warning:", e);
    }
  }

  // 2. Title: Fill on Tutti unconditionally (revealed after category selection) or when empty on other platforms
  const titleInput = document.querySelector(
    'input[name="title"], input[name="subject"], #postad-title, #pstad-title, input[name="pstad-title"], input[name*="title" i], input[id*="title" i], input[aria-label*="Titel" i], input[placeholder*="titel" i], input[data-testid*="title" i]'
  );
  if (titleInput && data.title && (platform === "tutti" || !titleInput.value || titleInput.value.trim() === "")) {
    setNativeValue(titleInput, data.title);
  }

  // 3. Description
  if (data.description) {
    setDescriptionValue(data.description);
  }

  // 4. Condition (Zustand)
  if (platform === "tutti") {
    const condInput = document.querySelector('input[name="field:itemCondition"], input[name*="itemCondition" i]');
    let condCombobox = condInput ? (condInput.parentElement?.querySelector('[role="combobox"]') || condInput.previousElementSibling) : null;
    if (!condCombobox) {
      const condLabel = Array.from(document.querySelectorAll("label")).find(l => /zustand/i.test(l.textContent || ""));
      if (condLabel && condLabel.htmlFor) condCombobox = document.getElementById(condLabel.htmlFor);
      if (!condCombobox && condLabel) condCombobox = condLabel.closest(".MuiFormControl-root")?.querySelector('[role="combobox"]');
    }
    if (condCombobox) {
      const condVal = (data.condition || "gebraucht").toLowerCase();
      const isLikeNew = /wie[_ ]?neu|neuwertig|sonstige/i.test(condVal);
      const isNew = !isLikeNew && /\bneu\b/i.test(condVal);
      await fillMuiSelect(condCombobox, opt => {
        const txt = (opt.textContent || "").toLowerCase().trim();
        if (isNew) {
          return txt === "neu" || /^neu\b/i.test(txt);
        } else if (isLikeNew) {
          return /neuwertig|wie neu/i.test(txt);
        } else if (condVal.includes("defekt")) {
          return /defekt/i.test(txt);
        } else {
          return /gebraucht/i.test(txt);
        }
      });
      await new Promise(r => setTimeout(r, 120));
    }
  } else if (platform === "ebay_de") {
    try {
      await handleEbayConditionDialog(data.condition);
    } catch (e) {
      console.warn("[OccAIsion] eBay DE condition dialog warning:", e);
    }
  } else {
    const condEl = document.querySelector(
      'select[name*="condition" i], select[id*="condition" i], select[data-testid*="condition" i], input[name*="condition" i]'
    );
    if (condEl && data.condition) {
      setNativeValue(condEl, data.condition);
    }
  }

  // 5. Shipping (Versand)
  if (platform === "tutti") {
    const shipInput = document.querySelector('input[name="field:shippingAvailable"], input[name*="shipping" i]');
    let shipCombobox = shipInput ? (shipInput.parentElement?.querySelector('[role="combobox"]') || shipInput.previousElementSibling) : null;
    if (!shipCombobox) {
      const shipLabel = Array.from(document.querySelectorAll("label")).find(l => /versand/i.test(l.textContent || ""));
      if (shipLabel && shipLabel.htmlFor) shipCombobox = document.getElementById(shipLabel.htmlFor);
      if (!shipCombobox && shipLabel) shipCombobox = shipLabel.closest(".MuiFormControl-root")?.querySelector('[role="combobox"]');
    }
    if (shipCombobox) {
      const isPickupOnly = draft.ricardo?.shipping_preset_id === "pickup_only";
      await fillMuiSelect(shipCombobox, opt => {
        const txt = (opt.textContent || "").toLowerCase().trim();
        if (isPickupOnly) {
          return /^(nein|nur\s*abholung|abholung)$/i.test(txt) || /nein/i.test(txt);
        } else {
          return /^(ja|versand\s*möglich|versand)$/i.test(txt) || /ja/i.test(txt);
        }
      });
      await new Promise(r => setTimeout(r, 120));
    }
  } else if (platform === "ricardo") {
    try {
      await fillRicardoShipping(draft);
    } catch (e) {
      console.warn("[OccAIsion] Ricardo shipping config warning:", e);
    }
  } else if (platform === "ebay_de") {
    try {
      await fillEbayDEShipping(draft);
    } catch (e) {
      console.warn("[OccAIsion] eBay DE shipping config warning:", e);
    }
  }

  // 6. Prices
  if (platform === "ricardo") {
    await fillRicardoPrices(draft, data);
  } else if (platform === "ebay_de") {
    await fillEbayDEPricesAndFormat(draft, data);
  } else {
    // tutti or kleinanzeigen
    const priceInput = document.querySelector(
      '#pstad-price, input[name="price"], input[name*="price" i], input[id*="price" i], input[data-testid*="price" i]'
    );
    if (priceInput && data.buyNowPrice !== null && data.buyNowPrice !== undefined) {
      const priceVal = platform === "tutti" ? Math.round(Number(data.buyNowPrice)) : data.buyNowPrice;
      setNativeValue(priceInput, isNaN(priceVal) ? data.buyNowPrice : priceVal);
    }
    if (platform === "kleinanzeigen") {
      const priceTypeEl = document.querySelector('select[name="priceType"], input[name="priceType"], select[id*="price-type" i]');
      if (priceTypeEl && data.priceType) {
        setNativeValue(priceTypeEl, data.priceType);
      }
    }
  }

  // 7. Postal Code (PLZ) on Tutti if currently empty
  if (platform === "tutti") {
    const postalCodeInput = document.querySelector('input[name="postalCode"], input[id*="postalCode" i]');
    if (postalCodeInput && (!postalCodeInput.value || postalCodeInput.value.trim() === "")) {
      const plz = extractSwissPostalCode(draft.user_notes || "");
      if (plz) {
        setNativeValue(postalCodeInput, plz);
      }
    }
  }
}

// Setup Dashboard Bridge on http://127.0.0.1:8000 / http://localhost:8000
function sendToPage(payloadObj) {
  if (typeof window === "undefined") return;
  try {
    // Target current dashboard origin to prevent token/message interception
    const targetOrigin = (window.location && window.location.origin && window.location.origin !== "null") ? window.location.origin : "*";
    window.postMessage(JSON.stringify(payloadObj), targetOrigin);
  } catch (e) {
    console.warn("[OccAIsion] postMessage warning:", e);
  }
}

function setupDashboardBridge() {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.occaisionExtension = "installed";
  }
  if (typeof window === "undefined") return;

  console.log("[OccAIsion] Dashboard Content-Script Bridge aktiv auf", location.href);

  window.addEventListener("message", event => {
    if (!event || !event.data) return;
    if (typeof window !== "undefined" && window.location && event.origin && event.origin !== window.location.origin) return;

    let msg = event.data;
    if (typeof msg === "string") {
      try {
        msg = JSON.parse(msg);
      } catch (_) {
        return;
      }
    }
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "OCCAISION_PING") {
      sendToPage({ type: "OCCAISION_PONG" });
      return;
    }

    if (msg.type === "OCCAISION_SET_TOKEN" && msg.token) {
      if (browserApi && browserApi.runtime && browserApi.runtime.sendMessage) {
        browserApi.runtime.sendMessage({ action: "SET_AUTH_TOKEN", token: msg.token });
      }
      return;
    }

    if (msg.type === "OCCAISION_SCRAPE_PRICES") {
      const reqId = msg.requestId;
      const query = msg.query || "";
      const eurToChfRate = msg.eurToChfRate || 0.94;
      const enabledSources = Array.isArray(msg.enabledSources) ? msg.enabledSources : null;
      const keepTabsOpen = Boolean(msg.keepTabsOpen);

      console.log(`[OccAIsion] Content-Script empfängt Scrape-Anfrage (${reqId}) für '${query}' (enabled: ${enabledSources ? enabledSources.join(',') : 'all'}, keepTabsOpen: ${keepTabsOpen})`);

      browserApi.runtime.sendMessage(
        {
          action: "SCRAPE_ALL_PRICE_SOURCES",
          requestId: reqId,
          query: query,
          eurToChfRate: eurToChfRate,
          enabledSources: enabledSources,
          keepTabsOpen: keepTabsOpen,
        },
        response => {
          const payload = Object.assign(
            {
              type: "OCCAISION_SCRAPE_PRICES_RESULT",
              requestId: reqId,
            },
            response || { ok: false, error: "Keine Antwort vom Extension Background-Worker" }
          );
          sendToPage(payload);
        }
      );
    }
  });
}

// Support tab extraction message fallback for background scraping
if (typeof browserApi !== "undefined" && browserApi && browserApi.runtime && browserApi.runtime.onMessage) {
  browserApi.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.action === "EXTRACT_PAGE_DATA") {
      const html = document.documentElement ? document.documentElement.outerHTML : (document.body ? document.body.innerText : "");
      const currentUrl = location.href || "";

      const idealoCards = [];
      const firstPriceEl = document.querySelector('[class*="sr-detailedPriceInfo__price"]');
      if (firstPriceEl) {
        const firstTitleEl = document.querySelector('[class*="productSummary__title"], [class*="sr-productSummary__title"]');
        idealoCards.push({
          title: firstTitleEl ? firstTitleEl.textContent.trim() : "Idealo Top-Ergebnis",
          rawPrice: firstPriceEl.textContent.trim(),
        });
      }
      if (idealoCards.length === 0) {
        const scripts = document.querySelectorAll("script");
        for (const s of scripts) {
          const txt = s.textContent || "";
          if (txt.includes("window.csr") && txt.includes("searchResult")) {
            const m = txt.match(/window\.csr\.initialData\[.searchResult.\]\s*=\s*['"]([^'"]+)['"]/);
            if (m) {
              try {
                const binary = atob(m[1]);
                const bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
                const jsonStr = new TextDecoder("utf-8").decode(bytes);
                const data = JSON.parse(jsonStr);
                if (data && Array.isArray(data.items) && data.items.length > 0) {
                  const first = data.items[0];
                  const title = first.title || "Idealo Produkt";
                  const price = typeof first.rawPrice === "number" ? first.rawPrice : null;
                  const rawPrice = first.offerInfo?.formattedPrice || (price ? `${price} €` : "");
                  if (rawPrice) {
                    idealoCards.push({
                      title,
                      rawPrice,
                      url: first.href || "",
                    });
                  }
                }
              } catch (_) {}
            }
            break;
          }
        }
      }

      const toppreiseCards = [];
      let tpSingleTitle = "";
      let tpSinglePrice = "";
      const jsonLdScripts = document.querySelectorAll('script[type="application/ld+json"]');
      for (const s of jsonLdScripts) {
        try {
          const d = JSON.parse(s.textContent || "");
          if (d && d["@type"] === "Product") {
            tpSingleTitle = d.name || "";
            if (d.offers) {
              tpSinglePrice = String(d.offers.lowPrice ?? d.offers.price ?? "");
            }
            break;
          }
        } catch (_) {}
      }
      if (!tpSingleTitle) {
        const h1 = document.querySelector("h1");
        if (h1 && (location.href.includes("/preisvergleich/") || location.href.includes("toppreise.ch"))) {
          tpSingleTitle = h1.textContent.trim();
        }
      }
      if (!tpSinglePrice && tpSingleTitle) {
        const pEl = document.querySelector(".Plugin_Price");
        if (pEl) tpSinglePrice = pEl.textContent.trim();
      }
      if (tpSingleTitle && tpSinglePrice) {
        toppreiseCards.push({
          title: tpSingleTitle,
          rawPrice: tpSinglePrice,
        });
      } else {
        const mainEl = document.querySelector("main") || document;
        const firstProdEl = mainEl.querySelector(".Plugin_Product");
        if (firstProdEl) {
          const titleEl = firstProdEl.querySelector('a.bold, a[href*="/preisvergleich/"], .product-name');
          const priceEl = firstProdEl.querySelector('.Plugin_Price');
          if (priceEl) {
            toppreiseCards.push({
              title: titleEl ? titleEl.textContent.trim() : "Toppreise Produkt",
              rawPrice: priceEl.textContent.trim(),
            });
          }
        }
      }

      const priceNodes = Array.from(
        document.querySelectorAll(
          '.s-item__price, .s-card__price, .aditem-main--middle--price-shipping--price, [class*="sr-detailedPriceInfo__price"], [class*="Plugin_Price"], [class*="price" i], [data-testid*="price" i]'
        )
      )
        .slice(0, 40)
        .map(el => (el.textContent || "").trim())
        .filter(Boolean);

      const digitecCards = [];
      let dgSingleTitle = "";
      let dgSinglePrice = "";
      const dgJsonLdScripts = document.querySelectorAll('script[type="application/ld+json"]');
      for (const s of dgJsonLdScripts) {
        try {
          const d = JSON.parse(s.textContent || "");
          if (d && d["@type"] === "Product") {
            dgSingleTitle = d.name || "";
            if (d.offers) {
              dgSinglePrice = String(d.offers.price ?? d.offers.lowPrice ?? "");
            }
            break;
          }
        } catch (_) {}
      }
      if (!dgSingleTitle) {
        const h1 = document.querySelector("h1");
        if (h1 && location.href.includes("/product/")) {
          dgSingleTitle = h1.textContent.trim();
        }
      }
      if (!dgSinglePrice && dgSingleTitle) {
        const pEl = document.querySelector('[data-test*="price" i], strong[class*="price" i], span[class*="price" i]');
        if (pEl) dgSinglePrice = pEl.textContent.trim();
      }
      if (dgSingleTitle && dgSinglePrice) {
        digitecCards.push({
          title: dgSingleTitle,
          rawPrice: dgSinglePrice,
        });
      } else {
        const firstArt = document.querySelector("article");
        if (firstArt) {
          let title = "";
          const titleLink = firstArt.querySelector('a[aria-label][href*="/product/"]');
          if (titleLink && titleLink.getAttribute("aria-label")) {
            title = titleLink.getAttribute("aria-label").trim();
          }
          if (!title) {
            const img = firstArt.querySelector('img[alt*="Produktbild"]');
            if (img && img.getAttribute("alt")) {
              title = img.getAttribute("alt").replace(/^Produktbild\s+/i, "").trim();
            }
          }
          if (!title) {
            const p = firstArt.querySelector("p");
            if (p) title = p.textContent.trim();
          }
          if (!title) title = "Galaxus Produkt";

          let rawPrice = "";
          for (const el of firstArt.querySelectorAll("span, div, p, strong")) {
            const t = el.textContent || "";
            if (t.includes(".–") || t.includes(".-") || t.includes("CHF")) {
              const m = t.match(/(?:CHF|Fr\.)?\s*(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--|,\d{2}|\.\d{2}))/i) ||
                        t.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--))/i);
              if (m) {
                rawPrice = m[1].trim();
                break;
              }
            }
          }
          if (!rawPrice) {
            const priceText = firstArt.textContent || "";
            const m = priceText.match(/(?:CHF|Fr\.)[\s\S]*?(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--|,\d{2}|\.\d{2}))/i) ||
                      priceText.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--))/i);
            if (m) rawPrice = m[1].trim();
          }
          if (rawPrice) {
            digitecCards.push({
              title: title.trim(),
              rawPrice: rawPrice.trim(),
            });
          }
        }
      }

      const ricardoCards = [];
      const regContainer = document.querySelector('[data-testid="regular-results"]');
      const ricardoScope = regContainer || document;
      const ricardoLinks = ricardoScope.querySelectorAll('a[href*="/de/a/"], a[href*="/a/"]');
      const seenRicardoUrls = new Set();
      for (const a of ricardoLinks) {
        if (!regContainer) {
          const prevText = a.parentElement ? a.parentElement.textContent : "";
          if (/ergebnisse f[uü]r/i.test(prevText)) break;
        }

        const href = a.getAttribute("href") || "";
        if (!href || seenRicardoUrls.has(href)) continue;
        seenRicardoUrls.add(href);

        const titleEl = a.querySelector('[class*="MuiTypography-body1"]');
        const imgEl = a.querySelector('img[alt]');
        const title = (titleEl ? titleEl.textContent : (imgEl ? imgEl.getAttribute("alt") : "Ricardo Angebot")).trim();

        const cardText = a.textContent || "";
        const sofortM = cardText.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.\d{2})?)\s*(?:Sofort kaufen|Achat direct|Compra subito)/i);
        const gebotM = cardText.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.\d{2})?)\s*\(\d+\s*(?:Gebot|offre|offerta)/i);

        const buyNowRaw = sofortM ? sofortM[1].trim() : null;
        const bidRaw = gebotM ? gebotM[1].trim() : null;
        let rawPrice = buyNowRaw || bidRaw;
        if (!rawPrice) {
          const numM = cardText.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*\.\d{2})/);
          if (numM) rawPrice = numM[1].trim();
        }

        if (rawPrice) {
          ricardoCards.push({
            title: title || "Ricardo Angebot",
            rawPrice,
            buyNowRaw,
            bidRaw,
            bidType: sofortM ? "Sofortkauf" : "Auktion",
            url: href,
          });
        }
      }

      const tuttiCards = [];
      const tuttiItems = document.querySelectorAll('[data-private-srp-listing-item-id]');
      for (const item of tuttiItems) {
        const link = item.querySelector('a[href*="/vi/"]');
        if (!link) continue;
        const href = link.href || link.getAttribute("href") || "";
        if (href.includes("ricardo.ch") || href.includes("utm_source=tutti-web")) continue;

        const h2 = item.querySelector("h2");
        const title = (h2 ? h2.textContent : "").trim() || "Tutti Inserat";

        let rawPrice = "";
        for (const el of item.querySelectorAll("span, p, div")) {
          if (el.children && el.children.length > 0) continue;
          const t = (el.textContent || "").trim();
          if (
            /^(?:CHF|Fr\.)?\s*(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--|,\d{2}|\.\d{2})?)\s*(?:CHF|Fr\.)?$/i.test(t) &&
            (/[.\-–]|CHF|Fr/i.test(t))
          ) {
            rawPrice = t;
            break;
          }
        }
        if (!rawPrice) {
          for (const el of item.querySelectorAll("span, p")) {
            const t = (el.textContent || "").trim();
            if (
              /^(?:CHF|Fr\.)?\s*(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--|,\d{2}|\.\d{2})?)\s*(?:CHF|Fr\.)?$/i.test(t) &&
              (/[.\-–]|CHF|Fr/i.test(t))
            ) {
              rawPrice = t;
              break;
            }
          }
        }
        if (!rawPrice) {
          const allText = item.textContent || "";
          const m = allText.match(/(\d+['’.,\s\u00a0\u202f\d]*(?:\.–|\.-|--))/);
          if (m) rawPrice = m[1].trim();
        }

        if (rawPrice) {
          tuttiCards.push({
            title,
            rawPrice,
            url: href,
          });
        }
      }

      sendResponse({ html, currentUrl, priceNodes, idealoCards, toppreiseCards, digitecCards, ricardoCards, tuttiCards });
      return true;
    }
    return false;
  });
}

// Initialize on page ready
if (typeof document !== "undefined") {
  const initExt = () => {
    if (isLocalDashboard()) {
      setupDashboardBridge();
    } else {
      createSmartPanel();
    }
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initExt);
  } else {
    initExt();
  }
}

// Export for Node/test environment
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    setNativeValue,
    setDescriptionValue,
    injectFilesIntoInput,
    dataUrlToUint8Array,
    createSmartPanel,
    setupDashboardBridge,
    isRicardo,
    isTutti,
    isEbayDE,
    isKleinanzeigen,
    isLocalDashboard,
    detectPlatform,
    getPlatformData,
    fillRicardoPrices,
    fillRicardoShipping,
    fillMuiSelect,
    autoSelectTuttiCategory,
    extractSwissPostalCode,
    executeStep1,
    executeStep2,
    handleEbayPrelistStep1,
    handleEbayConditionDialog,
    selectEbayProductMatch,
    extractEbayStockImageUrl,
    executeEbayStep1,
    executeEbayStep2,
    executeEbayStep3,
    fillEbayDEPricesAndFormat,
    fillEbayDEShipping,
    fetchDraftsList,
    checkAndResumeEbayAutoStep1,
    EBAY_AUTO_KEY,
  };
}
