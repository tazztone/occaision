if (typeof document === "undefined") {
  // Support headless Node.js environments / automated tests
  global.document = {
    getElementById: () => null,
    createElement: () => ({ setAttribute: () => {}, appendChild: () => {}, style: {}, classList: { add: () => {}, remove: () => {} } }),
    addEventListener: () => {},
  };
}

const api = (typeof window !== "undefined" && window.api) ? window.api : (typeof require !== "undefined" ? require("./api.js") : {});

const _galleryExports = (typeof require === "function") ? require("./gallery.js") : {};

let currentDraft = null;
let drafts = [];
let settings = null;
const DEFAULT_OPENROUTER_MODEL = "deepseek/deepseek-flash-latest";
const platformLimits = {
  ricardo: { title: 60 },
  tutti: { title: 60, desc: 4000 },
  ebay_de: { title: 80 },
  kleinanzeigen: { title: 65 },
};

// DOM Elements
const draftListEl = document.getElementById("draft-list");
const btnNewDraft = document.getElementById("btn-new-draft");
const activeDraftTitleEl = document.getElementById("active-draft-title");
const draftStatusSelect = document.getElementById("draft-status-select");
const btnSaveDraft = document.getElementById("btn-save-draft");
const dropzoneEl = document.getElementById("dropzone");
const fileInputEl = document.getElementById("file-input");
const imageGalleryEl = document.getElementById("image-gallery");
const productNameEl = document.getElementById("product-name");
const userNotesEl = document.getElementById("user-notes");
const shippingPresetEl = document.getElementById("shipping-preset");
const deShippingPresetEl = document.getElementById("de-shipping-preset");
const offerTypeEl = document.getElementById("offer-type");
const btnScrapeExtension = document.getElementById("btn-scrape-extension");
const btnAnalyze = document.getElementById("btn-analyze");
const analyzeSpinner = document.getElementById("analyze-spinner");
const extensionScrapeStatus = document.getElementById("extension-scrape-status");

// Section 2: Analysis elements
const missingHintsBox = document.getElementById("missing-hints-box");
const missingHintsList = document.getElementById("missing-hints-list");
const priceEbayMedian = document.getElementById("price-ebay-median");
const priceEbayCount = document.getElementById("price-ebay-count");
const priceKleinanzeigenMedian = document.getElementById("price-kleinanzeigen-median");
const priceKleinanzeigenCount = document.getElementById("price-kleinanzeigen-count");
const priceIdealoMedian = document.getElementById("price-idealo-median");
const priceIdealoCount = document.getElementById("price-idealo-count");
const priceRicardoMedian = document.getElementById("price-ricardo-median");
const priceRicardoCount = document.getElementById("price-ricardo-count");
const priceToppreiseMedian = document.getElementById("price-toppreise-median");
const priceToppreiseCount = document.getElementById("price-toppreise-count");
const priceDigitecMedian = document.getElementById("price-digitec-median");
const priceDigitecCount = document.getElementById("price-digitec-count");
const priceTuttiMedian = document.getElementById("price-tutti-median");
const priceTuttiCount = document.getElementById("price-tutti-count");
const priceChNew = document.getElementById("price-ch-new");
const priceDeNew = document.getElementById("price-de-new");
const priceRecStart = document.getElementById("price-rec-start");
const priceRecBuyNow = document.getElementById("price-rec-buynow");
const priceRecTutti = document.getElementById("price-rec-tutti");
const priceRecEbayStart = document.getElementById("price-rec-ebay-start");
const priceRecEbayBuyNow = document.getElementById("price-rec-ebay-buynow");
const priceRecKleinanzeigen = document.getElementById("price-rec-kleinanzeigen");
const priceReasoningText = document.getElementById("price-reasoning-text");
const linkEbay = document.getElementById("link-ebay");
const linkKleinanzeigen = document.getElementById("link-kleinanzeigen");
const linkIdealo = document.getElementById("link-idealo");
const linkRicardo = document.getElementById("link-ricardo");
const linkToppreise = document.getElementById("link-toppreise");
const linkDigitec = document.getElementById("link-digitec");
const linkTutti = document.getElementById("link-tutti");

// Section 3: Platform elements
const ricardoTitle = document.getElementById("ricardo-title");
const ricardoTitleCount = document.getElementById("ricardo-title-count");
const ricardoCondition = document.getElementById("ricardo-condition");
const ricardoStartPrice = document.getElementById("ricardo-start-price");
const ricardoBuyNowPrice = document.getElementById("ricardo-buynow-price");
const ricardoDescription = document.getElementById("ricardo-description");

const tuttiTitle = document.getElementById("tutti-title");
const tuttiTitleCount = document.getElementById("tutti-title-count");
const tuttiCategory = document.getElementById("tutti-category");
const tuttiCondition = document.getElementById("tutti-condition");
const tuttiPrice = document.getElementById("tutti-price");
const tuttiDescription = document.getElementById("tutti-description");
const tuttiDescriptionCount = document.getElementById("tutti-description-count");

const ebayDeTitle = document.getElementById("ebay-de-title");
const ebayDeTitleCount = document.getElementById("ebay-de-title-count");
const ebayDeCategory = document.getElementById("ebay-de-category");
const ebayDeCondition = document.getElementById("ebay-de-condition");
const ebayDeOfferType = document.getElementById("ebay-de-offer-type");
const ebayDeStartPrice = document.getElementById("ebay-de-start-price");
const ebayDeBuyNowPrice = document.getElementById("ebay-de-buynow-price");
const ebayDeDescription = document.getElementById("ebay-de-description");

const kleinanzeigenTitle = document.getElementById("kleinanzeigen-title");
const kleinanzeigenTitleCount = document.getElementById("kleinanzeigen-title-count");
const kleinanzeigenCategory = document.getElementById("kleinanzeigen-category");
const kleinanzeigenCondition = document.getElementById("kleinanzeigen-condition");
const kleinanzeigenPrice = document.getElementById("kleinanzeigen-price");
const kleinanzeigenPriceType = document.getElementById("kleinanzeigen-price-type");
const kleinanzeigenDescription = document.getElementById("kleinanzeigen-description");

// Settings Modal DOM Elements
const btnSettings = document.getElementById("btn-settings");
const extensionStatusPill = document.getElementById("extension-status-pill");
const onboardingBanner = document.getElementById("onboarding-banner");
const onboardingKeyInput = document.getElementById("onboarding-openrouter-key");
const btnOnboardingSave = document.getElementById("btn-onboarding-save");
const platformTabsEl = document.getElementById("platform-tabs");
const sectionPlatformsEl = document.getElementById("section-platforms");
const sidebarEl = document.getElementById("sidebar");
const sidebarBackdropEl = document.getElementById("sidebar-backdrop");
const btnMobileSidebar = document.getElementById("btn-mobile-sidebar");
const settingsModal = document.getElementById("settings-modal");
const btnCloseSettings = document.getElementById("btn-close-settings");
const btnCancelSettings = document.getElementById("btn-cancel-settings");
const btnSaveSettings = document.getElementById("btn-save-settings");
const modalBackdrop = document.getElementById("modal-backdrop");
const cfgAiProvider = document.getElementById("cfg-ai-provider");
const cfgOpenRouterSection = document.getElementById("cfg-openrouter-section");
const cfgGeminiSection = document.getElementById("cfg-gemini-section");
const cfgOpenRouterKey = document.getElementById("cfg-openrouter-key");
const btnToggleOpenRouterKey = document.getElementById("btn-toggle-openrouter-key");
const cfgOpenRouterModel = document.getElementById("cfg-openrouter-model");
const cfgOpenRouterModelsList = document.getElementById("cfg-openrouter-models-list");
const cfgOpenRouterKeyStatus = document.getElementById("cfg-openrouter-key-status");
const cfgGeminiKey = document.getElementById("cfg-gemini-key");
const btnToggleKey = document.getElementById("btn-toggle-key");
const cfgGeminiModel = document.getElementById("cfg-gemini-model");
const cfgSearchGrounding = document.getElementById("cfg-search-grounding");
const cfgEurRate = document.getElementById("cfg-eur-rate");
const cfgKeyStatus = document.getElementById("cfg-key-status");
const btnCreatePairingPin = document.getElementById("btn-create-pairing-pin");
const pairingPinDisplay = document.getElementById("pairing-pin-display");
const pairingPinHint = document.getElementById("pairing-pin-hint");
const btnExportBackup = document.getElementById("btn-export-backup");
const backupFileInput = document.getElementById("backup-file-input");
const toastContainer = document.getElementById("toast-container");

const showToast = (typeof window !== "undefined" && typeof window.showToast === "function")
  ? (...args) => window.showToast(...args)
  : (message, type = "info", options = {}) => {
      if (typeof require !== "undefined") {
        try {
          return require("./toast.js").showToast(message, type, options);
        } catch (_) {}
      }
      console.log(`[${type}] ${message}`);
      return null;
    };

let systemConfig = null;
let autoSaveTimer = null;
let isDirty = false;
let isSaving = false;
let isAnalyzing = false;

async function copyText(text) {
  if (!text) return false;
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {}
  }
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {}
    document.body.removeChild(ta);
    return ok;
  }
  return false;
}

function setSaveButtonState(state) {
  if (!btnSaveDraft) return;
  btnSaveDraft.classList.remove("btn-dirty", "btn-saved");
  if (state === "dirty") {
    btnSaveDraft.textContent = "● Ungespeichert";
    btnSaveDraft.classList.add("btn-dirty");
  } else if (state === "saving") {
    btnSaveDraft.textContent = "Speichert...";
  } else if (state === "saved") {
    btnSaveDraft.textContent = "✓ Gespeichert";
    btnSaveDraft.classList.add("btn-saved");
  } else {
    btnSaveDraft.textContent = "Änderungen speichern";
  }
}

function scheduleAutoSave() {
  if (!currentDraft || isAnalyzing) return;
  isDirty = true;
  setSaveButtonState("dirty");
  if (autoSaveTimer) clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => {
    autoSaveTimer = null;
    if (isDirty && !isAnalyzing) {
      saveDraft({ silent: true });
    }
  }, 1500);
}

async function saveDraft({ silent = false } = {}) {
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
  if (isSaving) return false;
  if (!currentDraft) {
    await ensureDraft();
  }
  if (!currentDraft) return false;
  syncDraftFromForm();
  isSaving = true;
  setSaveButtonState("saving");
  try {
    currentDraft = await api.updateDraft(currentDraft);
    isDirty = false;
    setSaveButtonState("saved");
    const idx = drafts.findIndex(d => d.id === currentDraft.id);
    if (idx >= 0) {
      drafts[idx] = currentDraft;
    } else {
      drafts.unshift(currentDraft);
    }
    renderDraftList();
    if (activeDraftTitleEl) {
      activeDraftTitleEl.textContent = currentDraft.identified_product || currentDraft.user_notes || (currentDraft.tutti && currentDraft.tutti.title) || "Entwurf bearbeiten";
    }
    if (!silent) {
      populateForm();
      showToast("Entwurf erfolgreich gespeichert!", "success");
    }
    return true;
  } catch (err) {
    setSaveButtonState("dirty");
    if (err.status === 409) {
      showToast(
        "Entwurf wurde anderweitig aktualisiert (Konflikt). Änderungen wurden nicht überschrieben.",
        "warning",
        {
          duration: 12000,
          actionText: "Neu laden",
          onAction: async () => {
            if (currentDraft && currentDraft.id) {
              await selectDraft(currentDraft.id);
              showToast("Entwurf neu geladen.", "info");
            }
          }
        }
      );
    } else if (!silent) {
      console.error("Failed to save draft", err);
      showToast(`Fehler beim Speichern: ${err.message}`, "error");
    }
    return false;
  } finally {
    isSaving = false;
  }
}

function applyPlatformTab(platform) {
  const valid = ["tutti", "ricardo", "ebay_de", "kleinanzeigen", "all"];
  const active = valid.includes(platform) ? platform : "tutti";
  if (typeof document.querySelectorAll === "function") {
    document.querySelectorAll(".platform-tab").forEach(tab => {
      tab.classList.toggle("active", tab.getAttribute("data-platform-tab") === active);
    });
    document.querySelectorAll(".platform-card[data-platform]").forEach(card => {
      const p = card.getAttribute("data-platform");
      card.classList.toggle("hidden", active !== "all" && p !== active);
    });
  }
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("occaision_platform_tab", active);
    }
  } catch (_) {}
}

function formatPlatformListing(platform) {
  if (platform === "tutti") {
    const title = tuttiTitle ? tuttiTitle.value.trim() : "";
    const price = tuttiPrice && tuttiPrice.value ? `CHF ${Math.round(parseFloat(tuttiPrice.value) || 0)}.-` : "";
    const desc = tuttiDescription ? tuttiDescription.value.trim() : "";
    return { title, text: [title, price, "", desc].filter((v, i) => i !== 2 || (title || price)).join("\n").trim() };
  }
  if (platform === "ricardo") {
    const title = ricardoTitle ? ricardoTitle.value.trim() : "";
    const start = ricardoStartPrice && ricardoStartPrice.value ? `Start: CHF ${ricardoStartPrice.value}` : "";
    const buy = ricardoBuyNowPrice && ricardoBuyNowPrice.value ? `Sofortkauf: CHF ${ricardoBuyNowPrice.value}` : "";
    const desc = ricardoDescription ? ricardoDescription.value.trim() : "";
    return { title, text: [title, [start, buy].filter(Boolean).join(" | "), "", desc].filter(Boolean).join("\n").trim() };
  }
  if (platform === "ebay_de") {
    const title = ebayDeTitle ? ebayDeTitle.value.trim() : "";
    const buy = ebayDeBuyNowPrice && ebayDeBuyNowPrice.value ? `EUR ${ebayDeBuyNowPrice.value}` : "";
    const desc = ebayDeDescription ? ebayDeDescription.value.trim() : "";
    return { title, text: [title, buy, "", desc].filter(Boolean).join("\n").trim() };
  }
  const title = kleinanzeigenTitle ? kleinanzeigenTitle.value.trim() : "";
  const price = kleinanzeigenPrice && kleinanzeigenPrice.value ? `EUR ${kleinanzeigenPrice.value}` : "";
  const desc = kleinanzeigenDescription ? kleinanzeigenDescription.value.trim() : "";
  return { title, text: [title, price, "", desc].filter(Boolean).join("\n").trim() };
}

async function sharePlatformListing(platform) {
  const { title, text } = formatPlatformListing(platform);
  if (!text) {
    showToast("Noch kein Inserate-Text vorhanden.", "warning");
    return;
  }
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      const shareData = { title: title || "OccAIsion Inserat", text };
      if (currentDraft && Array.isArray(currentDraft.images) && currentDraft.images.length > 0 && typeof File !== "undefined") {
        const files = [];
        for (const img of currentDraft.images.slice(0, 5)) {
          try {
            const resp = await fetch(`/api/drafts/${encodeURIComponent(currentDraft.id)}/images/${encodeURIComponent(img.id)}/active`);
            if (resp.ok) {
              const blob = await resp.blob();
              files.push(new File([blob], `${img.id}.jpg`, { type: blob.type || "image/jpeg" }));
            }
          } catch (_) {}
        }
        if (files.length > 0 && typeof navigator.canShare === "function" && navigator.canShare({ files })) {
          shareData.files = files;
        }
      }
      await navigator.share(shareData);
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }
  const copied = await copyText(text);
  showToast(copied ? "Inserat in Zwischenablage kopiert." : "Teilen nicht verfügbar.", copied ? "info" : "warning");
}

function updateExtensionUI(installed) {
  if (extensionStatusPill) {
    extensionStatusPill.textContent = installed ? "✓ Extension aktiv" : "Standalone-Modus";
    extensionStatusPill.classList.toggle("status-pill-ok", installed);
    extensionStatusPill.classList.toggle("status-pill-muted", !installed);
  }
  if (btnScrapeExtension) {
    btnScrapeExtension.classList.toggle("hidden", !installed);
  }
}

async function init() {
  try {
    let pairData = await api.pairAuth().catch(() => null);
    if (!pairData || !pairData.token) {
      const codeResp = await api.createPairingCode().catch(() => null);
      if (codeResp && codeResp.pairing_code) {
        pairData = await api.pairAuth(codeResp.pairing_code).catch(() => null);
      }
    }
    if (pairData && pairData.token && typeof window !== "undefined") {
      window.postMessage(JSON.stringify({ type: "OCCAISION_SET_TOKEN", token: pairData.token }), window.location.origin);
    }
  } catch (_) {}
  await loadSettings();
  await loadPlatforms();
  await loadSystemConfig();
  await loadDrafts();
  setupEventListeners();

  let savedTab = "tutti";
  try {
    if (typeof localStorage !== "undefined") {
      savedTab = localStorage.getItem("occaision_platform_tab") || "tutti";
    }
  } catch (_) {}
  applyPlatformTab(savedTab);

  if (typeof navigator !== "undefined" && typeof navigator.share === "function" && typeof document.querySelectorAll === "function") {
    document.querySelectorAll(".btn-share-platform").forEach(btn => btn.classList.remove("hidden"));
  }

  if (typeof detectExtension === "function") {
    detectExtension(600).then(updateExtensionUI).catch(() => updateExtensionUI(false));
  }
}

async function loadSystemConfig() {
  try {
    systemConfig = await api.getConfig();
    
    if (cfgAiProvider && systemConfig.ai_provider) {
      cfgAiProvider.value = systemConfig.ai_provider;
    }
    if (cfgOpenRouterModelsList && Array.isArray(systemConfig.openrouter_models)) {
      cfgOpenRouterModelsList.replaceChildren();
      systemConfig.openrouter_models.forEach(m => {
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = m.label;
        cfgOpenRouterModelsList.appendChild(opt);
      });
    }
    if (cfgOpenRouterModel) {
      cfgOpenRouterModel.value = systemConfig.openrouter_model || DEFAULT_OPENROUTER_MODEL;
    }
    updateProviderVisibility();

    // Dynamically populate available models from server
    if (cfgGeminiModel && systemConfig.available_models && systemConfig.available_models.length > 0) {
        cfgGeminiModel.innerHTML = "";
        systemConfig.available_models.forEach(m => {
          const opt = document.createElement("option");
          opt.value = m.id;
          opt.textContent = m.label;
          cfgGeminiModel.appendChild(opt);
        });
      }
      
      if (cfgGeminiModel) {
        cfgGeminiModel.value = systemConfig.gemini_model || "gemini-3.8-flash";
      }
      if (cfgSearchGrounding) {
        cfgSearchGrounding.checked = systemConfig.enable_search_grounding !== false;
      }
      if (cfgEurRate && systemConfig.eur_to_chf_rate !== undefined) {
        cfgEurRate.value = systemConfig.eur_to_chf_rate;
      }
      updateKeyStatusUI();
  } catch (err) {
    console.error("Failed to load system config", err);
  }
}

function updateProviderVisibility() {
  const prov = (cfgAiProvider && cfgAiProvider.value) || (systemConfig && systemConfig.ai_provider) || "gemini";
  if (cfgOpenRouterSection) {
    cfgOpenRouterSection.classList.toggle("hidden", prov !== "openrouter");
  }
  if (cfgGeminiSection) {
    cfgGeminiSection.classList.toggle("hidden", prov === "openrouter");
  }
}

function updateKeyStatusUI() {
  if (cfgKeyStatus && systemConfig) {
    if (systemConfig.gemini_api_key_configured) {
      cfgKeyStatus.textContent = `✓ API-Key aktiv (${systemConfig.masked_key})`;
      cfgKeyStatus.className = "key-status-indicator ok";
    } else {
      cfgKeyStatus.textContent = "⚠️ Kein gültiger API-Key hinterlegt (KI-Analyse benötigt einen Key)";
      cfgKeyStatus.className = "key-status-indicator warn";
    }
  }
  if (cfgOpenRouterKeyStatus && systemConfig) {
    if (systemConfig.openrouter_api_key_configured) {
      cfgOpenRouterKeyStatus.textContent = `✓ OpenRouter API-Key aktiv (${systemConfig.masked_openrouter_key})`;
      cfgOpenRouterKeyStatus.className = "key-status-indicator ok";
    } else {
      cfgOpenRouterKeyStatus.textContent = "⚠️ Kein OpenRouter API-Key hinterlegt";
      cfgOpenRouterKeyStatus.className = "key-status-indicator warn";
    }
  }
  if (onboardingBanner && systemConfig) {
    const prov = (systemConfig.ai_provider || "gemini").toLowerCase();
    const activeConfigured = prov === "openrouter"
      ? Boolean(systemConfig.openrouter_api_key_configured)
      : Boolean(systemConfig.gemini_api_key_configured);
    onboardingBanner.classList.toggle("hidden", activeConfigured);
  }
}

const ALL_PRICE_SOURCES = [
  { id: "ebay_de_sold", boxId: "source-box-ebay_de_sold", linkId: "link-ebay" },
  { id: "kleinanzeigen", boxId: "source-box-kleinanzeigen", linkId: "link-kleinanzeigen" },
  { id: "idealo", boxId: "source-box-idealo", linkId: "link-idealo" },
  { id: "ricardo", boxId: "source-box-ricardo", linkId: "link-ricardo" },
  { id: "toppreise", boxId: "source-box-toppreise", linkId: "link-toppreise" },
  { id: "digitec", boxId: "source-box-digitec", linkId: "link-digitec" },
  { id: "tutti", boxId: "source-box-tutti", linkId: "link-tutti" },
];

function getEnabledPriceSources() {
  if (settings && Array.isArray(settings.enabled_price_sources)) {
    return settings.enabled_price_sources;
  }
  return ["ebay_de_sold", "kleinanzeigen", "idealo", "ricardo", "toppreise", "digitec", "tutti"];
}

function updatePriceSourcesVisibility() {
  const enabled = getEnabledPriceSources();
  ALL_PRICE_SOURCES.forEach(src => {
    const isEnabled = enabled.includes(src.id);
    const box = document.getElementById(src.boxId);
    if (box) {
      if (isEnabled) box.classList.remove("hidden");
      else box.classList.add("hidden");
    }
    const link = document.getElementById(src.linkId);
    if (link) {
      if (isEnabled) link.classList.remove("hidden");
      else link.classList.add("hidden");
    }
  });
}

function openSettingsModal() {
  if (!settingsModal) return;
  loadSystemConfig();
  if (cfgGeminiKey) cfgGeminiKey.value = "";
  if (cfgOpenRouterKey) cfgOpenRouterKey.value = "";
  const enabled = getEnabledPriceSources();
  ALL_PRICE_SOURCES.forEach(src => {
    const cb = document.getElementById(`cfg-src-${src.id}`);
    if (cb) {
      cb.checked = enabled.includes(src.id);
    }
  });
  const cfgKeepTabsOpen = document.getElementById("cfg-keep-tabs-open");
  if (cfgKeepTabsOpen) {
    cfgKeepTabsOpen.checked = Boolean(settings && settings.keep_tabs_open_after_search);
  }
  settingsModal.classList.remove("hidden");
}

function closeSettingsModal() {
  if (!settingsModal) return;
  settingsModal.classList.add("hidden");
}

async function saveSystemConfig() {
  const newKey = cfgGeminiKey ? cfgGeminiKey.value.trim() : "";
  const newModel = cfgGeminiModel ? cfgGeminiModel.value : "";
  const newOrKey = cfgOpenRouterKey ? cfgOpenRouterKey.value.trim() : "";
  const newOrModel = cfgOpenRouterModel ? cfgOpenRouterModel.value.trim() : "";

  const payload = {
    ai_provider: cfgAiProvider ? cfgAiProvider.value : "openrouter",
    gemini_model: newModel,
    openrouter_model: newOrModel || DEFAULT_OPENROUTER_MODEL,
    enable_search_grounding: cfgSearchGrounding ? cfgSearchGrounding.checked : true,
  };
  if (cfgEurRate) {
    const rateVal = parseFloat(cfgEurRate.value);
    if (!isNaN(rateVal) && rateVal > 0) {
      payload.eur_to_chf_rate = rateVal;
    }
  }
  if (newKey) {
    payload.gemini_api_key = newKey;
  }
  if (newOrKey) {
    payload.openrouter_api_key = newOrKey;
  }

  // Collect enabled sources from checkboxes
  const enabledSources = [];
  ALL_PRICE_SOURCES.forEach(src => {
    const cb = document.getElementById(`cfg-src-${src.id}`);
    if (cb && cb.checked) {
      enabledSources.push(src.id);
    }
  });

  const cfgKeepTabsOpen = document.getElementById("cfg-keep-tabs-open");
  const keepTabsOpen = cfgKeepTabsOpen ? cfgKeepTabsOpen.checked : false;

  try {
    btnSaveSettings.disabled = true;
    systemConfig = await api.updateConfig(payload);
    updateKeyStatusUI();

    // Also persist settings (enabled_price_sources, keep_tabs_open_after_search) in /api/settings
    if (settings) {
      const updatedSettings = Object.assign({}, settings, {
        enabled_price_sources: enabledSources,
        keep_tabs_open_after_search: keepTabsOpen,
      });
      settings = await api.updateSettings(updatedSettings);
    }
    updatePriceSourcesVisibility();

    closeSettingsModal();
    showToast("Einstellungen erfolgreich gespeichert!", "success");
  } catch (err) {
    showToast(`Fehler beim Speichern: ${err.message}`, "error");
  } finally {
    btnSaveSettings.disabled = false;
  }
}

async function loadPlatforms() {
  if (typeof api.getPlatforms !== "function") return;
  try {
    const specs = await api.getPlatforms();
    if (!specs || typeof specs !== "object") return;
    Object.entries(specs).forEach(([id, spec]) => {
      if (!spec || typeof spec !== "object") return;
      platformLimits[id] = {
        title: spec.title_max_len || (platformLimits[id] && platformLimits[id].title),
        desc: spec.desc_max_len || (platformLimits[id] && platformLimits[id].desc),
      };
    });
    if (ricardoTitle && platformLimits.ricardo.title) ricardoTitle.maxLength = platformLimits.ricardo.title;
    if (tuttiTitle && platformLimits.tutti.title) tuttiTitle.maxLength = platformLimits.tutti.title;
    if (tuttiDescription && platformLimits.tutti.desc) tuttiDescription.maxLength = platformLimits.tutti.desc;
    if (ebayDeTitle && platformLimits.ebay_de.title) ebayDeTitle.maxLength = platformLimits.ebay_de.title;
    if (kleinanzeigenTitle && platformLimits.kleinanzeigen.title) kleinanzeigenTitle.maxLength = platformLimits.kleinanzeigen.title;
  } catch (_) {}
}

async function loadSettings() {
  try {
    settings = await api.getSettings();
    updatePriceSourcesVisibility();
    shippingPresetEl.innerHTML = "";
    if (deShippingPresetEl) deShippingPresetEl.innerHTML = "";
    settings.shipping_presets.forEach(p => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.label;
      if (p.country === "DE") {
        if (deShippingPresetEl) deShippingPresetEl.appendChild(opt);
      } else {
        shippingPresetEl.appendChild(opt);
      }
    });
  } catch (err) {
    console.error("Failed to load settings", err);
  }
}

async function ensureDraft() {
  if (currentDraft) return currentDraft;
  try {
    currentDraft = await api.createDraft({ user_notes: "" });
    drafts = [currentDraft, ...drafts.filter(d => d.id !== currentDraft.id)];
    renderDraftList();
    populateForm();
    return currentDraft;
  } catch (err) {
    console.error("Failed to auto-create draft", err);
  }
  return null;
}

async function loadDrafts() {
  try {
    drafts = await api.listDrafts();
    renderDraftList();
    if (drafts.length > 0) {
      if (!currentDraft || !drafts.some(d => d.id === currentDraft.id)) {
        await selectDraft(drafts[0].id);
      }
    } else if (!currentDraft) {
      await ensureDraft();
    }
  } catch (err) {
    console.error("Failed to load drafts", err);
    if (err.data && err.data.error_code === "STORAGE_CORRUPTED") {
      showToast(
        "Datenbank-Datei beschädigt. Ein automatisches Backup wurde angelegt. Nutze die Wiederherstellung in den Einstellungen.",
        "error",
        {
          duration: 15000,
          actionText: "Einstellungen",
          onAction: openSettingsModal,
        }
      );
    }
  }
}

function renderDraftList() {
  draftListEl.replaceChildren();
  drafts.forEach(d => {
    const item = document.createElement("div");
    item.className = `draft-item ${currentDraft && currentDraft.id === d.id ? "active" : ""}`;
    item.addEventListener("click", () => selectDraft(d.id));

    const title = d.identified_product || d.user_notes || (d.tutti && d.tutti.title) || d.ricardo.title || "Neuer Entwurf";
    const statusClass = `status-${d.status}`;
    const dateStr = new Date(d.updated_at).toLocaleDateString("de-CH", { hour: "2-digit", minute: "2-digit" });

    const header = document.createElement("div");
    header.className = "draft-item-header";

    const titleSpan = document.createElement("span");
    titleSpan.className = "draft-item-title";
    titleSpan.title = title;
    titleSpan.textContent = title;

    const statusBadge = document.createElement("span");
    statusBadge.className = `status-badge ${statusClass}`;
    statusBadge.textContent = d.status;

    header.appendChild(titleSpan);
    header.appendChild(statusBadge);

    const footer = document.createElement("div");
    footer.className = "draft-item-footer";

    const dateSpan = document.createElement("span");
    dateSpan.textContent = dateStr;

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "btn-delete-draft";
    deleteBtn.title = "Löschen";
    deleteBtn.textContent = "🗑️";
    deleteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteDraft(d.id);
    });

    footer.appendChild(dateSpan);
    footer.appendChild(deleteBtn);

    item.appendChild(header);
    item.appendChild(footer);
    draftListEl.appendChild(item);
  });
}

function setMobileSidebarOpen(open) {
  if (sidebarEl) sidebarEl.classList.toggle("mobile-open", open);
  if (sidebarBackdropEl) sidebarBackdropEl.classList.toggle("hidden", !open);
}

async function selectDraft(draftId) {
  setMobileSidebarOpen(false);
  if (isDirty && currentDraft && currentDraft.id !== draftId && !isAnalyzing) {
    await saveDraft({ silent: true });
  } else if (autoSaveTimer) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
  try {
    currentDraft = await api.getDraft(draftId);
    isDirty = false;
    setSaveButtonState("idle");
    populateForm();
    renderDraftList();
  } catch (err) {
    console.error("Failed to fetch draft", err);
  }
}

function populateForm() {
  if (!currentDraft) return;

  activeDraftTitleEl.textContent = currentDraft.identified_product || currentDraft.user_notes || "Entwurf bearbeiten";
  draftStatusSelect.value = currentDraft.status;
  if (productNameEl) {
    productNameEl.value = currentDraft.identified_product || "";
  }
  userNotesEl.value = currentDraft.user_notes || "";
  offerTypeEl.value = currentDraft.ricardo.offer_type || "auction";
  shippingPresetEl.value = currentDraft.ricardo.shipping_preset_id || (settings ? settings.default_shipping_preset_id : "b_post_2kg");
  if (deShippingPresetEl) {
    deShippingPresetEl.value = (currentDraft.ebay_de && currentDraft.ebay_de.shipping_preset_id) || (settings ? settings.default_de_shipping_preset_id : "dhl_2kg");
  }

  // Photos
  renderGallery();

  // Analysis / hints
  if (currentDraft.missing_photo_hints && currentDraft.missing_photo_hints.length > 0) {
    missingHintsList.replaceChildren();
    currentDraft.missing_photo_hints.forEach(h => {
      const li = document.createElement("li");
      li.textContent = h;
      missingHintsList.appendChild(li);
    });
    missingHintsBox.classList.remove("hidden");
  } else {
    missingHintsList.replaceChildren();
    missingHintsBox.classList.add("hidden");
  }

  // Prices
  const pa = currentDraft.price_analysis || {};
  const ms = pa.market_sources || {};

  function renderSourceBox(srcKey, medianEl, countEl, fallbackStats) {
    if (!medianEl || !countEl) return;
    const src = ms[srcKey];
    medianEl.style.color = "";
    if (src && src.login_required) {
      medianEl.textContent = "🔒 Login nötig";
      medianEl.style.color = "var(--danger, #dc2626)";
      countEl.innerHTML = `<a href="https://signin.ebay.de" target="_blank" rel="noopener" style="color: var(--danger, #dc2626); text-decoration: underline;">Bitte in Firefox auf ebay.de einloggen ↗</a>`;
      return;
    }
    if (src && src.sample_count > 0 && src.median_price !== null && src.median_price !== undefined) {
      const unit = src.currency === "CHF" ? "CHF" : "€";
      const chfHint = src.currency !== "CHF" && src.median_chf ? ` (~${src.median_chf} CHF)` : "";
      medianEl.textContent = `${src.median_price} ${unit}${chfHint}`;
      if ((srcKey === "idealo" || srcKey === "toppreise" || srcKey === "digitec") && src.items && src.items[0] && src.items[0].title) {
        const prodTitle = src.items[0].title;
        countEl.textContent = prodTitle.length > 35 ? prodTitle.slice(0, 32) + "..." : prodTitle;
        countEl.title = prodTitle;
        countEl.style.cursor = "help";
      } else {
        const spanHint = src.min_price !== null && src.max_price !== null && src.min_price !== src.max_price
          ? ` (${src.min_price}–${src.max_price} ${unit})`
          : "";
        countEl.textContent = `${src.sample_count} Treffer${spanHint}`;
        countEl.title = "";
        countEl.style.cursor = "";
      }
    } else if (fallbackStats && fallbackStats.median_eur) {
      medianEl.textContent = `${fallbackStats.median_eur} € (~${fallbackStats.median_chf} CHF)`;
      countEl.textContent = `${fallbackStats.sample_count} verkaufte Artikel`;
    } else if (src && src.error) {
      medianEl.textContent = "⚠️ Fehler";
      countEl.textContent = src.error;
    } else {
      medianEl.textContent = "-";
      countEl.textContent = "Keine Daten";
    }
  }

  renderSourceBox("ebay_de_sold", priceEbayMedian, priceEbayCount, pa.ebay_stats);
  renderSourceBox("kleinanzeigen", priceKleinanzeigenMedian, priceKleinanzeigenCount, null);
  renderSourceBox("idealo", priceIdealoMedian, priceIdealoCount, null);
  renderSourceBox("ricardo", priceRicardoMedian, priceRicardoCount, null);
  renderSourceBox("toppreise", priceToppreiseMedian, priceToppreiseCount, null);
  renderSourceBox("digitec", priceDigitecMedian, priceDigitecCount, null);
  renderSourceBox("tutti", priceTuttiMedian, priceTuttiCount, null);
  updatePriceSourcesVisibility();

  if (extensionScrapeStatus) {
    if (pa.prices_fetched_via_extension) {
      const totalHits = Object.values(ms).reduce((acc, s) => acc + (s.sample_count || 0), 0);
      const ebayLoginNeeded = ms.ebay_de_sold && ms.ebay_de_sold.login_required;
      if (ebayLoginNeeded) {
        extensionScrapeStatus.innerHTML =
          `⚠️ <strong>eBay DE erfordert einen Login für verkaufte Artikel!</strong> Bitte in Firefox auf <a href="https://signin.ebay.de" target="_blank" rel="noopener">ebay.de einloggen</a> und die Preisrecherche erneut starten. (Übrige Quellen: ${totalHits} Treffer)`;
        extensionScrapeStatus.style.color = "var(--danger, #dc2626)";
      } else {
        extensionScrapeStatus.textContent = `✓ Extension-Preise aktiv (${totalHits} Treffer über ${Object.keys(ms).length} Quellen) – wird bei KI-Analyse direkt übergeben.`;
        extensionScrapeStatus.style.color = "";
      }
    } else {
      extensionScrapeStatus.textContent = "";
      extensionScrapeStatus.style.color = "";
    }
  }

  priceChNew.textContent = pa.ch_new_price_chf ? `${pa.ch_new_price_chf.toFixed(2)} CHF` : "-";
  if (priceDeNew) {
    priceDeNew.textContent = pa.de_new_price_eur ? `${pa.de_new_price_eur.toFixed(2)} €` : "-";
  }
  priceRecStart.textContent = `${pa.ricardo_start_chf || 1.0} CHF`;
  priceRecBuyNow.textContent = `${pa.ricardo_buynow_chf || 10.0} CHF`;
  priceRecTutti.textContent = `${pa.tutti_vhb_chf || 10.0} CHF`;
  if (priceRecEbayStart) {
    priceRecEbayStart.textContent = `${pa.ebay_start_eur || 1.0} €`;
  }
  if (priceRecEbayBuyNow) {
    priceRecEbayBuyNow.textContent = `${pa.ebay_buynow_eur || 10.0} €`;
  }
  if (priceRecKleinanzeigen) {
    priceRecKleinanzeigen.textContent = `${pa.kleinanzeigen_vb_eur || 10.0} €`;
  }
  priceReasoningText.textContent = pa.reasoning || "Noch keine Analyse.";

  // Verification links
  const vl = pa.verification_links;
  if (vl) {
    linkEbay.href = vl.ebay_sold_url || "#";
    if (linkKleinanzeigen) linkKleinanzeigen.href = vl.kleinanzeigen_search_url || "#";
    if (linkIdealo) linkIdealo.href = vl.idealo_url || "#";
    linkRicardo.href = vl.ricardo_search_url || "#";
    linkToppreise.href = vl.toppreise_url || "#";
    linkDigitec.href = vl.digitec_url || "#";
    if (linkTutti) linkTutti.href = vl.tutti_search_url || "#";
  }

  // Ricardo
  ricardoTitle.value = currentDraft.ricardo.title || "";
  updateCharCounter(ricardoTitle, ricardoTitleCount, platformLimits.ricardo.title);
  ricardoCondition.value = currentDraft.ricardo.condition || "gebraucht";
  ricardoStartPrice.value = currentDraft.ricardo.start_price_chf || 1.0;
  ricardoBuyNowPrice.value = currentDraft.ricardo.buynow_price_chf || 10.0;
  ricardoDescription.value = currentDraft.ricardo.description || "";

  // Tutti
  tuttiTitle.value = currentDraft.tutti.title || "";
  updateCharCounter(tuttiTitle, tuttiTitleCount, platformLimits.tutti.title);
  tuttiCategory.value = currentDraft.tutti.category_suggestion || "";
  tuttiCondition.value = currentDraft.tutti.condition || "gebraucht";
  tuttiPrice.value = currentDraft.tutti.price_vhb_chf || 10.0;
  tuttiDescription.value = currentDraft.tutti.description || "";
  if (tuttiDescriptionCount) {
    updateCharCounter(tuttiDescription, tuttiDescriptionCount, platformLimits.tutti.desc);
  }

  // eBay.de
  if (currentDraft.ebay_de && ebayDeTitle) {
    ebayDeTitle.value = currentDraft.ebay_de.title || "";
    updateCharCounter(ebayDeTitle, ebayDeTitleCount, platformLimits.ebay_de.title);
    ebayDeCategory.value = currentDraft.ebay_de.category_suggestion || "";
    ebayDeCondition.value = currentDraft.ebay_de.condition || "gebraucht";
    ebayDeOfferType.value = currentDraft.ebay_de.offer_type || "auction";
    ebayDeStartPrice.value = currentDraft.ebay_de.start_price_eur || 1.0;
    ebayDeBuyNowPrice.value = currentDraft.ebay_de.buynow_price_eur || 10.0;
    ebayDeDescription.value = currentDraft.ebay_de.description || "";
  }

  // Kleinanzeigen
  if (currentDraft.kleinanzeigen && kleinanzeigenTitle) {
    kleinanzeigenTitle.value = currentDraft.kleinanzeigen.title || "";
    updateCharCounter(kleinanzeigenTitle, kleinanzeigenTitleCount, platformLimits.kleinanzeigen.title);
    kleinanzeigenCategory.value = currentDraft.kleinanzeigen.category_suggestion || "";
    kleinanzeigenCondition.value = currentDraft.kleinanzeigen.condition || "gebraucht";
    kleinanzeigenPrice.value = currentDraft.kleinanzeigen.price_eur || 10.0;
    kleinanzeigenPriceType.value = currentDraft.kleinanzeigen.price_type || "vb";
    kleinanzeigenDescription.value = currentDraft.kleinanzeigen.description || "";
  }
}

function updateCharCounter(inputEl, counterEl, max) {
  const len = inputEl.value.length;
  counterEl.textContent = `${len}/${max}`;
  if (len > max) {
    counterEl.style.color = "var(--danger)";
  } else {
    counterEl.style.color = "var(--text-muted)";
  }
}

function setupEventListeners() {
  btnNewDraft.onclick = async () => {
    try {
      const newD = await api.createDraft({ user_notes: "" });
      currentDraft = newD;
      await loadDrafts();
      selectDraft(newD.id);
    } catch (err) {
      console.error("Failed to create draft", err);
    }
  };

  dropzoneEl.onclick = (e) => {
    if (e.target !== fileInputEl) {
      fileInputEl.click();
    }
  };

  fileInputEl.onchange = async () => {
    if (!fileInputEl.files || !fileInputEl.files.length) return;
    const files = Array.from(fileInputEl.files);
    fileInputEl.value = "";
    await uploadFiles(files);
  };

  dropzoneEl.addEventListener("dragover", e => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    dropzoneEl.style.borderColor = "var(--primary)";
    dropzoneEl.style.background = "#eff6ff";
  });

  dropzoneEl.addEventListener("dragleave", () => {
    dropzoneEl.style.borderColor = "";
    dropzoneEl.style.background = "";
  });

  dropzoneEl.addEventListener("drop", async e => {
    e.preventDefault();
    dropzoneEl.style.borderColor = "";
    dropzoneEl.style.background = "";
    if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
    await uploadFiles(e.dataTransfer.files);
  });

  window.addEventListener("dragover", e => e.preventDefault());
  window.addEventListener("drop", e => e.preventDefault());

  ricardoTitle.oninput = () => updateCharCounter(ricardoTitle, ricardoTitleCount, platformLimits.ricardo.title);
  tuttiTitle.oninput = () => updateCharCounter(tuttiTitle, tuttiTitleCount, platformLimits.tutti.title);
  if (tuttiDescription && tuttiDescriptionCount) {
    tuttiDescription.oninput = () => updateCharCounter(tuttiDescription, tuttiDescriptionCount, platformLimits.tutti.desc);
  }
  if (ebayDeTitle) {
    ebayDeTitle.oninput = () => updateCharCounter(ebayDeTitle, ebayDeTitleCount, platformLimits.ebay_de.title);
  }
  if (kleinanzeigenTitle) {
    kleinanzeigenTitle.oninput = () => updateCharCounter(kleinanzeigenTitle, kleinanzeigenTitleCount, platformLimits.kleinanzeigen.title);
  }

  if (btnMobileSidebar) {
    btnMobileSidebar.onclick = () => {
      const open = sidebarEl ? !sidebarEl.classList.contains("mobile-open") : false;
      setMobileSidebarOpen(open);
    };
  }
  if (sidebarBackdropEl) {
    sidebarBackdropEl.onclick = () => setMobileSidebarOpen(false);
  }

  btnSaveDraft.onclick = () => saveDraft({ silent: false });

  if (btnOnboardingSave && onboardingKeyInput) {
    btnOnboardingSave.onclick = async () => {
      const key = onboardingKeyInput.value.trim();
      if (!key) {
        showToast("Bitte zuerst deinen OpenRouter API-Key einfügen.", "warning");
        onboardingKeyInput.focus();
        return;
      }
      try {
        btnOnboardingSave.disabled = true;
        systemConfig = await api.updateConfig({
          ai_provider: "openrouter",
          openrouter_api_key: key,
          openrouter_model: (systemConfig && systemConfig.openrouter_model) || DEFAULT_OPENROUTER_MODEL,
        });
        onboardingKeyInput.value = "";
        if (cfgAiProvider) cfgAiProvider.value = systemConfig.ai_provider;
        updateProviderVisibility();
        updateKeyStatusUI();
        showToast("OpenRouter API-Key gespeichert! Bereit für KI-Analyse.", "success");
      } catch (err) {
        showToast(`Speichern fehlgeschlagen: ${err.message}`, "error");
      } finally {
        btnOnboardingSave.disabled = false;
      }
    };
  }

  if (platformTabsEl) {
    platformTabsEl.addEventListener("click", (e) => {
      const tab = e.target && typeof e.target.closest === "function" ? e.target.closest("[data-platform-tab]") : null;
      if (!tab) return;
      applyPlatformTab(tab.getAttribute("data-platform-tab"));
    });
  }

  const autoSaveFields = [
    draftStatusSelect, productNameEl, userNotesEl, shippingPresetEl, deShippingPresetEl, offerTypeEl,
    ricardoTitle, ricardoCondition, ricardoStartPrice, ricardoBuyNowPrice, ricardoDescription,
    tuttiTitle, tuttiCategory, tuttiCondition, tuttiPrice, tuttiDescription,
    ebayDeTitle, ebayDeCategory, ebayDeCondition, ebayDeOfferType, ebayDeStartPrice, ebayDeBuyNowPrice, ebayDeDescription,
    kleinanzeigenTitle, kleinanzeigenCategory, kleinanzeigenCondition, kleinanzeigenPrice, kleinanzeigenPriceType, kleinanzeigenDescription,
  ];
  autoSaveFields.forEach(el => {
    if (!el || typeof el.addEventListener !== "function") return;
    const evt = el.tagName === "SELECT" ? "change" : "input";
    el.addEventListener(evt, scheduleAutoSave);
  });

  if (btnScrapeExtension) {
    btnScrapeExtension.onclick = scrapePricesViaExtension;
  }

  if (typeof document.addEventListener === "function") {
    document.addEventListener("click", async (e) => {
      if (!e.target || typeof e.target.closest !== "function") return;
      const copyBtn = e.target.closest("[data-copy-target]");
      if (copyBtn) {
        const targetId = copyBtn.getAttribute("data-copy-target");
        const targetEl = targetId ? document.getElementById(targetId) : null;
        if (!targetEl || !targetEl.value) return;
        const ok = await copyText(targetEl.value);
        showToast(ok ? "In Zwischenablage kopiert." : "Kopieren fehlgeschlagen.", ok ? "info" : "error");
        return;
      }
      const copyAllBtn = e.target.closest("[data-copy-all]");
      if (copyAllBtn) {
        const { text } = formatPlatformListing(copyAllBtn.getAttribute("data-copy-all"));
        if (!text) {
          showToast("Noch kein Inserate-Text vorhanden.", "warning");
          return;
        }
        const ok = await copyText(text);
        showToast(ok ? "Komplettes Inserat kopiert." : "Kopieren fehlgeschlagen.", ok ? "info" : "error");
        return;
      }
      const shareBtn = e.target.closest("[data-share-platform]");
      if (shareBtn) {
        await sharePlatformListing(shareBtn.getAttribute("data-share-platform"));
      }
    });
  }

  btnAnalyze.onclick = async () => {
    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }
    if (!currentDraft) {
      await ensureDraft();
    }
    if (!currentDraft) return;
    syncDraftFromForm();
    isAnalyzing = true;
    // Save draft first and sync updated revision to prevent 409 on subsequent saves if analyze fails
    try {
      currentDraft = await api.updateDraft(currentDraft);
      isDirty = false;
      setSaveButtonState("saved");
    } catch (saveErr) {
      isAnalyzing = false;
      showToast(`Entwurf konnte vor der Analyse nicht gespeichert werden: ${saveErr.message}`, "error");
      return;
    }

    const selectedPlatforms = typeof document.querySelectorAll === "function"
      ? Array.from(document.querySelectorAll(".target-platform-cb:checked")).map(cb => cb.value)
      : [];
    const analyzePayload = selectedPlatforms.length > 0 ? { target_platforms: selectedPlatforms } : null;

    btnAnalyze.disabled = true;
    analyzeSpinner.classList.remove("hidden");
    try {
      currentDraft = await api.analyzeDraft(currentDraft.id, analyzePayload);
      await loadDrafts();
      populateForm();
      setSaveButtonState("saved");
      showToast("KI-Analyse abgeschlossen!", "success");
      if (sectionPlatformsEl && typeof sectionPlatformsEl.scrollIntoView === "function") {
        sectionPlatformsEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    } catch (err) {
      console.error("Analysis error", err);
      showToast(`Analyse fehlgeschlagen: ${err.message}`, "error");
      if (err.message && (err.message.includes("API-Key") || err.message.includes("Gemini"))) {
        openSettingsModal();
      }
    } finally {
      isAnalyzing = false;
      btnAnalyze.disabled = false;
      analyzeSpinner.classList.add("hidden");
    }
  };

  if (btnSettings) btnSettings.onclick = openSettingsModal;
  if (btnCloseSettings) btnCloseSettings.onclick = closeSettingsModal;
  if (btnCancelSettings) btnCancelSettings.onclick = closeSettingsModal;
  if (modalBackdrop) modalBackdrop.onclick = closeSettingsModal;
  if (btnSaveSettings) btnSaveSettings.onclick = saveSystemConfig;
  if (btnToggleKey) {
    btnToggleKey.onclick = () => {
      cfgGeminiKey.type = cfgGeminiKey.type === "password" ? "text" : "password";
    };
  }
  if (btnToggleOpenRouterKey && cfgOpenRouterKey) {
    btnToggleOpenRouterKey.onclick = () => {
      cfgOpenRouterKey.type = cfgOpenRouterKey.type === "password" ? "text" : "password";
    };
  }
  if (cfgAiProvider) {
    cfgAiProvider.onchange = updateProviderVisibility;
  }

  if (btnCreatePairingPin) {
    btnCreatePairingPin.onclick = async () => {
      try {
        btnCreatePairingPin.disabled = true;
        const res = await api.createPairingCode();
        if (res && res.pairing_code) {
          if (pairingPinDisplay) {
            pairingPinDisplay.textContent = `PIN: ${res.pairing_code}`;
            pairingPinDisplay.style.display = "inline-block";
          }
          if (pairingPinHint) {
            pairingPinHint.textContent = `PIN ${res.pairing_code} aktiv (gültig 60s). Autorisierung wird an Extension übertragen...`;
          }
          const pairRes = await api.pairAuth(res.pairing_code).catch(() => null);
          if (pairRes && pairRes.token && typeof window !== "undefined") {
            window.postMessage(JSON.stringify({ type: "OCCAISION_SET_TOKEN", token: pairRes.token }), window.location.origin);
            showToast("Extension erfolgreich autorisiert!", "success");
            if (pairingPinHint) {
              pairingPinHint.textContent = "Browser-Extension erfolgreich autorisiert.";
            }
          } else {
            showToast(`PIN ${res.pairing_code} generiert.`, "info");
          }
        }
      } catch (err) {
        showToast(`Kopplung fehlgeschlagen: ${err.message}`, "error");
      } finally {
        btnCreatePairingPin.disabled = false;
      }
    };
  }

  if (btnExportBackup) {
    btnExportBackup.onclick = async () => {
      try {
        const res = await api.exportBackup();
        if (!res.ok) throw new Error(`Export fehlgeschlagen (${res.status})`);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        const disp = res.headers.get("content-disposition") || "";
        const match = disp.match(/filename="?([^"]+)"?/);
        a.download = match ? match[1] : `occaision_backup_${Date.now()}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast("Vollständiges Backup (.zip) erfolgreich heruntergeladen.", "success");
      } catch (err) {
        showToast(`Export fehlgeschlagen: ${err.message}`, "error");
      }
    };
  }

  if (backupFileInput) {
    backupFileInput.onchange = async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const isZip = file.name.toLowerCase().endsWith(".zip");
      const formData = new FormData();
      formData.append("file", file);
      try {
        const result = isZip ? await api.restoreBackup(formData) : await api.importDrafts(formData);
        await loadDrafts();
        await loadSettings();
        const count = result.restored_drafts ?? result.imported_count ?? 0;
        showToast(`Backup erfolgreich wiederhergestellt (${count} Entwürfe geladen).`, "success");
      } catch (err) {
        showToast(`Wiederherstellung fehlgeschlagen: ${err.message}`, "error");
      } finally {
        backupFileInput.value = "";
      }
    };
  }
}

function syncDraftFromForm() {
  if (!currentDraft) return;
  currentDraft.status = draftStatusSelect.value;
  if (productNameEl) {
    currentDraft.identified_product = productNameEl.value.trim();
  }
  currentDraft.user_notes = userNotesEl.value;

  currentDraft.ricardo.offer_type = offerTypeEl.value;
  currentDraft.ricardo.shipping_preset_id = shippingPresetEl.value;
  currentDraft.ricardo.title = ricardoTitle.value;
  currentDraft.ricardo.condition = ricardoCondition.value;
  currentDraft.ricardo.start_price_chf = parseFloat(ricardoStartPrice.value) || 1.0;
  currentDraft.ricardo.buynow_price_chf = parseFloat(ricardoBuyNowPrice.value) || 10.0;
  currentDraft.ricardo.description = ricardoDescription.value;

  currentDraft.tutti.title = tuttiTitle.value;
  currentDraft.tutti.category_suggestion = tuttiCategory.value;
  currentDraft.tutti.condition = tuttiCondition.value;
  currentDraft.tutti.price_vhb_chf = parseFloat(tuttiPrice.value) || 10.0;
  currentDraft.tutti.description = tuttiDescription.value;

  if (!currentDraft.ebay_de) currentDraft.ebay_de = {};
  if (ebayDeTitle) currentDraft.ebay_de.title = ebayDeTitle.value;
  if (ebayDeCategory) currentDraft.ebay_de.category_suggestion = ebayDeCategory.value;
  if (ebayDeCondition) currentDraft.ebay_de.condition = ebayDeCondition.value;
  if (ebayDeOfferType) currentDraft.ebay_de.offer_type = ebayDeOfferType.value;
  if (ebayDeStartPrice) currentDraft.ebay_de.start_price_eur = parseFloat(ebayDeStartPrice.value) || 1.0;
  if (ebayDeBuyNowPrice) currentDraft.ebay_de.buynow_price_eur = parseFloat(ebayDeBuyNowPrice.value) || 10.0;
  if (ebayDeDescription) currentDraft.ebay_de.description = ebayDeDescription.value;
  if (deShippingPresetEl) currentDraft.ebay_de.shipping_preset_id = deShippingPresetEl.value;

  if (!currentDraft.kleinanzeigen) currentDraft.kleinanzeigen = {};
  if (kleinanzeigenTitle) currentDraft.kleinanzeigen.title = kleinanzeigenTitle.value;
  if (kleinanzeigenCategory) currentDraft.kleinanzeigen.category_suggestion = kleinanzeigenCategory.value;
  if (kleinanzeigenCondition) currentDraft.kleinanzeigen.condition = kleinanzeigenCondition.value;
  if (kleinanzeigenPrice) currentDraft.kleinanzeigen.price_eur = parseFloat(kleinanzeigenPrice.value) || 10.0;
  if (kleinanzeigenPriceType) currentDraft.kleinanzeigen.price_type = kleinanzeigenPriceType.value;
  if (kleinanzeigenDescription) currentDraft.kleinanzeigen.description = kleinanzeigenDescription.value;
  if (deShippingPresetEl) currentDraft.kleinanzeigen.shipping_preset_id = deShippingPresetEl.value;
}

async function deleteDraft(draftId) {
  if (!confirm("Entwurf wirklich löschen?")) return;
  try {
    await api.deleteDraft(draftId);
    if (currentDraft && currentDraft.id === draftId) {
      currentDraft = null;
    }
    await loadDrafts();
    if (!currentDraft && drafts.length > 0) {
      selectDraft(drafts[0].id);
    } else if (drafts.length === 0) {
      await ensureDraft();
    }
  } catch (err) {
    console.error("Delete draft error", err);
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", init);
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    validateUploadFiles: _galleryExports.validateUploadFiles,
    MAX_UPLOAD_FILES: _galleryExports.MAX_UPLOAD_FILES,
    MAX_FILE_BYTES: _galleryExports.MAX_FILE_BYTES,
    ALLOWED_IMAGE_EXTENSIONS: _galleryExports.ALLOWED_IMAGE_EXTENSIONS,
  };
}
