// eBay.de 3-step wizard autofill helpers
if (typeof setNativeValue === "undefined" && typeof require === "function") {
  Object.assign(globalThis, require("./dom.js"), require("./platforms.js"));
}

// eBay.de Prelist, Condition Dialog & Listing Helpers
async function handleEbayPrelistStep1(draft, data, rootDoc) {
  const doc = rootDoc || (typeof document !== "undefined" ? document : null);
  if (!doc) return false;

  const keywordInput = doc.querySelector(
    'input[id*="search-textbox" i], input[id*="simplified-keyword" i], input.sell-search-simplified__textbox, input[name="keyword"], input.textbox__control[maxlength="80"]'
  );
  if (keywordInput && (!keywordInput.value || keywordInput.value.trim() === "")) {
    const textToFill = (data && data.title) || (draft && (draft.identified_product || draft.user_notes)) || "";
    if (textToFill) {
      setNativeValue(keywordInput, textToFill);

      // Dispatch Enter key to initiate search directly
      try {
        const enterEv = new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true
        });
        keywordInput.dispatchEvent(enterEv);
      } catch (_) {}

      const nextBtn = doc.querySelector(
        'button.sell-search-simplified__next-action, button[class*="sell-search-simplified"][class*="next-action"]'
      );
      if (nextBtn) {
        // Wait for React to process input event and remove disabled state
        let waitTicks = 0;
        while (waitTicks < 15 && (nextBtn.disabled || nextBtn.hasAttribute("disabled") || nextBtn.getAttribute("aria-disabled") === "true")) {
          await new Promise(r => setTimeout(r, 100));
          waitTicks++;
        }
        nextBtn.removeAttribute("disabled");
        nextBtn.disabled = false;
        try { nextBtn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); } catch (_) {}
        try { nextBtn.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true })); } catch (_) {}
        try {
          nextBtn.click();
        } catch (_) {}
      }
      return true;
    }
  }
  return false;
}

async function handleEbayConditionDialog(condition, rootDoc) {
  const doc = rootDoc || (typeof document !== "undefined" ? document : null);
  if (!doc) return false;

  const condVal = (condition || "gebraucht").toLowerCase();
  const isLikeNew = /wie[_ ]?neu|neuwertig|sonstige/i.test(condVal);
  const isNew = !isLikeNew && /\bneu\b/i.test(condVal);
  let targetCode = "3000"; // default: Gebraucht (3000)
  if (isNew) {
    targetCode = "1000";
  } else if (isLikeNew) {
    targetCode = "1500";
  } else if (condVal.includes("defekt") || condVal.includes("ersatzteil")) {
    targetCode = "7000";
  }

  const radio = doc.querySelector(
    `input[type="radio"][name="condition"][value="${targetCode}"], input[type="radio"][name="condition"][value*="${targetCode.slice(0, 2)}"]`
  ) || doc.querySelector('input[type="radio"][name="condition"][value="3000"]');

  if (radio) {
    radio.checked = true;
    try { radio.focus?.(); } catch (_) {}
    if (typeof radio.click === "function") radio.click();
    const label = (typeof radio.closest === "function" ? radio.closest("label") : null) || radio.parentElement;
    if (label && label !== radio) {
      try { label.click(); } catch (_) {}
    }
    radio.dispatchEvent(new Event("change", { bubbles: true }));
    radio.dispatchEvent(new Event("input", { bubbles: true }));

    const continueBtn = doc.querySelector(
      "button.condition-dialog-radix__continue-btn, button[class*='condition-dialog'][class*='continue']"
    );
    if (continueBtn) {
      // Wait for React to process state and remove disabled
      let waitTicks = 0;
      while (waitTicks < 20 && (continueBtn.disabled || continueBtn.hasAttribute("disabled") || continueBtn.getAttribute("aria-disabled") === "true")) {
        await new Promise(r => setTimeout(r, 100));
        waitTicks++;
      }
      continueBtn.removeAttribute("disabled");
      continueBtn.disabled = false;
      try { continueBtn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); } catch (_) {}
      try { continueBtn.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true })); } catch (_) {}
      try {
        continueBtn.click();
      } catch (_) {}
      return true;
    }
    return true;
  }
  return false;
}

async function fillEbayDEPricesAndFormat(draft, data, rootDoc) {
  const doc = rootDoc || (typeof document !== "undefined" ? document : null);
  if (!doc) return;

  const d = data || getPlatformData(draft, "ebay_de");
  const isFixedPrice = d.priceType === "fixed_price" || d.priceType === "fixed";

  // 1. Format
  const formatSelect = doc.querySelector('select[name="format"], select[id*="format" i]');
  if (formatSelect) {
    const targetVal = isFixedPrice ? "FixedPrice" : "ChineseAuction";
    formatSelect.value = targetVal;
    formatSelect.dispatchEvent(new Event("change", { bubbles: true }));

    const formatBtn = formatSelect.parentElement?.querySelector(".listbox-button__control, button");
    if (formatBtn) {
      formatBtn.textContent = isFixedPrice ? "Sofort-Kaufen" : "Auktion";
    }
  }

  // 2. Prices
  if (!isFixedPrice) {
    const startPriceInput = doc.querySelector(
      'input[name="startPrice"], input[name*="startPrice" i], input[id*="start-price" i], input[id*="start_price" i], input[aria-label*="Startpreis" i], input[data-testid*="start-price" i]'
    );
    if (startPriceInput && d.startPrice !== null && d.startPrice !== undefined) {
      setNativeValue(startPriceInput, String(d.startPrice).replace(".", ","));
    }
  }

  const buynowPriceInput = doc.querySelector(
    'input[name="price"], input[name*="buyNowPrice" i], input[name*="buyItNowPrice" i], input[id*="buy-now-price" i], input[id*="buy_now" i], input[aria-label*="Sofort-Kaufen" i], input[data-testid*="buy-now-price" i]'
  );
  if (buynowPriceInput && d.buyNowPrice !== null && d.buyNowPrice !== undefined) {
    setNativeValue(buynowPriceInput, String(d.buyNowPrice).replace(".", ","));
  }
}

async function fillEbayDEShipping(draft, rootDoc) {
  const doc = rootDoc || (typeof document !== "undefined" ? document : null);
  if (!doc) return;

  const presetId = draft?.ebay_de?.shipping_preset_id || "";
  const isPickupOnly = presetId === "pickup_only_de" || draft?.ricardo?.shipping_preset_id === "pickup_only";

  const buttons = Array.from(doc.querySelectorAll(".summary__shipping button, button[class*='toggle-button']"));
  if (isPickupOnly) {
    const pickupBtn = buttons.find(b => /nur abholung/i.test(b.textContent || ""));
    if (pickupBtn && pickupBtn.getAttribute("aria-pressed") !== "true") {
      pickupBtn.click();
    }
  } else {
    const shipBtn = buttons.find(b => /versand und abholung/i.test(b.textContent || "")) ||
                    buttons.find(b => /nur versand/i.test(b.textContent || ""));
    if (shipBtn && shipBtn.getAttribute("aria-pressed") !== "true") {
      shipBtn.click();
    }
  }
}

// eBay.de Multi-Step Prelist & Listing Functions
function selectEbayProductMatch(draft, data, rootDoc) {
  const doc = rootDoc || (typeof document !== "undefined" ? document : null);
  if (!doc) return null;

  const productButtons = Array.from(doc.querySelectorAll("button.product-button, button[class*='product-button']"));
  if (productButtons.length === 0) return null;

  const queryText = [
    (data && data.title) || "",
    (draft && draft.identified_product) || "",
    (draft && draft.ebay_de && draft.ebay_de.title) || "",
    (draft && draft.user_notes) || ""
  ].join(" ").toLowerCase();

  const numbersInQuery = queryText.match(/\b\d{3,}\b/g) || [];
  const stopWords = new Set(["der", "die", "das", "und", "für", "mit", "von", "ein", "eine", "einer", "the", "and", "for", "with"]);
  const wordsInQuery = queryText
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(w => w.length >= 3 && !stopWords.has(w));

  let bestMatch = null;
  let highestScore = -1;

  for (const btn of productButtons) {
    const btnText = (btn.textContent || "").toLowerCase();
    let score = 0;

    for (const num of numbersInQuery) {
      if (btnText.includes(num)) {
        score += 15;
      }
    }

    for (const w of wordsInQuery) {
      if (btnText.includes(w)) {
        score += 2;
      }
    }

    if (score > highestScore) {
      highestScore = score;
      bestMatch = btn;
    }
  }

  if (bestMatch && highestScore >= 6) {
    try {
      const img = bestMatch.querySelector?.('img[src*="i.ebayimg.com"]') || bestMatch.querySelector?.('img');
      const imgSrc = img?.getAttribute?.("src") || img?.src || "";
      if (imgSrc && imgSrc.includes("i.ebayimg.com") && typeof sessionStorage !== "undefined") {
        sessionStorage.setItem("ai_occaision_ebay_stock_img", imgSrc.replace(/\/s-l\d+\./i, "/s-l1600."));
      }
    } catch (_) {}
    return { button: bestMatch, score: highestScore, isMatch: true };
  }

  return { button: null, score: highestScore, isMatch: false };
}

function extractEbayStockImageUrl(rootDoc) {
  const doc = rootDoc || (typeof document !== "undefined" ? document : null);
  if (!doc) return null;

  // 1. Check for thumbnail button or tag with Standardbild / pictureStock
  const candidates = [
    ...Array.from(doc.querySelectorAll('button.uploader-thumbnails-ux__image[aria-label*="Standardbild" i]')),
    ...Array.from(doc.querySelectorAll('button[_track*="pictureStock" i]')),
    ...Array.from(doc.querySelectorAll('.uploader-thumbnails-ux__tag')),
    ...Array.from(doc.querySelectorAll('button.uploader-thumbnails-ux__image')),
    ...Array.from(doc.querySelectorAll('.imageEditor__image[style*="background-image"]'))
  ];

  for (const el of candidates) {
    const target = (el.tagName !== "BUTTON" && typeof el.closest === "function" ? el.closest("button") : null) || el;
    const style = target.getAttribute?.("style") || target.style?.backgroundImage || "";
    const m = style.match(/url\(['"]?(https?:\/\/[^'")]+)['"]?\)/i);
    if (m && m[1] && m[1].includes("i.ebayimg.com")) {
      return m[1].replace(/\/s-l\d+\./i, "/s-l1600.");
    }
    const img = target.querySelector?.('img[src*="i.ebayimg.com"]') || (target.tagName === "IMG" ? target : null);
    if (img && img.src && img.src.includes("i.ebayimg.com")) {
      return img.src.replace(/\/s-l\d+\./i, "/s-l1600.");
    }
  }

  // 2. Check within uploader grid
  const uploaderGrid = doc.querySelector('.uploader-thumbnails-ux, .main-photo, [class*="uploader-thumbnails"]');
  if (uploaderGrid) {
    const styleEls = Array.from(uploaderGrid.querySelectorAll('[style*="background-image"]'));
    for (const el of styleEls) {
      const style = el.getAttribute?.("style") || el.style?.backgroundImage || "";
      const m = style.match(/url\(['"]?(https?:\/\/[^'")]+)['"]?\)/i);
      if (m && m[1] && m[1].includes("i.ebayimg.com")) {
        return m[1].replace(/\/s-l\d+\./i, "/s-l1600.");
      }
    }
  }

  // 3. Fallback to cached URL from Step 1
  if (typeof sessionStorage !== "undefined") {
    try {
      const cached = sessionStorage.getItem("ai_occaision_ebay_stock_img");
      if (cached) return cached;
    } catch (_) {}
  }

  return null;
}

const EBAY_AUTO_KEY = "ai_occaision_ebay_auto_step1";

async function executeEbayStep1(draft, rootDoc) {
  const doc = rootDoc || (typeof document !== "undefined" ? document : null);
  if (!doc) return { ok: false, message: "Kein Dokument gefunden" };

  const data = getPlatformData(draft, "ebay_de");
  const actions = [];

  // 1. Keyword search (Start page ebay-01)
  const prelistFilled = await handleEbayPrelistStep1(draft, data, doc);
  if (prelistFilled) {
    actions.push("Titel eingegeben & Weiter geklickt");
    let poll = 0;
    while (poll < 4000 && !doc.querySelector("button.product-button, button.prelist-radix__next-action, .condition-dialog-radix, input[name='condition']")) {
      await new Promise(r => setTimeout(r, 200));
      poll += 200;
    }
  }

  // 2. Product selection from catalog (ebay-02)
  const productButtons = doc.querySelectorAll("button.product-button, button[class*='product-button']");
  const fallbackBtn = doc.querySelector("button.prelist-radix__next-action, button[class*='prelist-radix'][class*='next-action']");
  if (productButtons.length > 0 || fallbackBtn) {
    const match = selectEbayProductMatch(draft, data, doc);
    if (match && match.isMatch && match.button) {
      try {
        match.button.removeAttribute?.("disabled");
        match.button.disabled = false;
        try { match.button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); } catch (_) {}
        try { match.button.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true })); } catch (_) {}
        if (typeof match.button.click === "function") match.button.click();
        actions.push("Produkt gewählt");
      } catch (_) {}
    } else if (fallbackBtn) {
      try {
        fallbackBtn.removeAttribute?.("disabled");
        fallbackBtn.disabled = false;
        try { fallbackBtn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); } catch (_) {}
        try { fallbackBtn.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true })); } catch (_) {}
        if (typeof fallbackBtn.click === "function") fallbackBtn.click();
        actions.push("Ohne passendes Produkt weiter");
      } catch (_) {}
    }
    let poll = 0;
    while (poll < 4000 && !doc.querySelector(".condition-dialog-radix, input[name='condition']")) {
      await new Promise(r => setTimeout(r, 200));
      poll += 200;
    }
  }

  // 3. Condition dialog (ebay-03 / ebay-03b)
  const conditionHandled = await handleEbayConditionDialog(data.condition, doc);
  if (conditionHandled) {
    actions.push("Zustand gewählt & Weiter zum Angebot");
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.removeItem(EBAY_AUTO_KEY);
      }
    } catch (_) {}
  }

  return {
    ok: actions.length > 0,
    actions,
    message: actions.length > 0 ? actions.join(" → ") : "Keine Schritt-1-Elemente gefunden"
  };
}

async function executeEbayStep2(draft, rootDoc) {
  const doc = rootDoc || (typeof document !== "undefined" ? document : null);
  if (!doc) return { ok: false, message: "Kein Dokument" };

  const fileInput = doc.querySelector('input[type="file"]#fehelix-uploader, input[type="file"]');
  if (!fileInput) {
    return { ok: false, message: "Kein Bild-Upload-Feld gefunden (erst nach Zustand-Auswahl)" };
  }

  try {
    // 1. Fetch user draft images from backend
    const imagesResponse = await new Promise(resolve => {
      browserApi.runtime.sendMessage({ action: "FETCH_DRAFT_IMAGES", draftId: draft.id }, resolve);
    });

    const userImages = (imagesResponse && imagesResponse.ok && imagesResponse.images) || [];
    const uploadQueue = [];
    let preservedStockImage = false;

    // 2. Check if there is an eBay Standardbild to preserve before uploading own images
    let stockImageUrl = extractEbayStockImageUrl(doc);
    if (!stockImageUrl && typeof sessionStorage !== "undefined") {
      try {
        stockImageUrl = sessionStorage.getItem("ai_occaision_ebay_stock_img");
      } catch (_) {}
    }

    if (stockImageUrl) {
      try {
        const stockRes = await new Promise(resolve => {
          browserApi.runtime.sendMessage(
            { action: "FETCH_EXTERNAL_IMAGE", url: stockImageUrl, filename: "standardbild_katalog.jpg" },
            resolve
          );
        });
        if (stockRes && stockRes.ok && stockRes.dataUrl) {
          uploadQueue.push({
            id: "ebay_stock_image",
            filename: stockRes.filename || "standardbild_katalog.jpg",
            mimeType: stockRes.mimeType || "image/jpeg",
            dataUrl: stockRes.dataUrl
          });
          preservedStockImage = true;
          console.log("[OccAIsion] Standardbild erfolgreich zwischengespeichert und für Upload vorbereitet.");
        }
      } catch (errStock) {
        console.warn("[OccAIsion] Standardbild konnte nicht abgerufen werden:", errStock);
      }
    }

    // 3. Append draft images
    for (const img of userImages) {
      uploadQueue.push(img);
    }

    if (uploadQueue.length > 0) {
      injectFilesIntoInput(fileInput, uploadQueue);
      const msg = preservedStockImage
        ? `Standardbild + ${userImages.length} eigene Bilder hochgeladen`
        : `${userImages.length} Bilder hochgeladen`;
      return {
        ok: true,
        count: uploadQueue.length,
        hasStockImage: preservedStockImage,
        message: msg
      };
    } else {
      return { ok: false, message: "Keine Bilder im Entwurf vorhanden" };
    }
  } catch (err) {
    console.warn("[OccAIsion] eBay Step 2 image upload error:", err);
    return { ok: false, error: String(err) };
  }
}

async function executeEbayStep3(draft, rootDoc) {
  const doc = rootDoc || (typeof document !== "undefined" ? document : null);
  if (!doc) return { ok: false, message: "Kein Dokument" };

  const data = getPlatformData(draft, "ebay_de");
  const actions = [];

  // 1. Title
  const titleInput = doc.querySelector(
    'input[name="title"], input[id*="TITLE" i], input[data-testid*="title" i], input.textbox__control[maxlength="80"]'
  );
  if (titleInput && data.title) {
    setNativeValue(titleInput, data.title);
    actions.push("Titel");
  }

  // 2. Description (RTE iframe & raw textarea)
  if (data.description) {
    const filled = setDescriptionValue(data.description, doc);
    if (filled) actions.push("Beschreibung");
  }

  // 3. Format & Prices
  await fillEbayDEPricesAndFormat(draft, data, doc);
  actions.push("Preis & Format");

  // 4. Shipping
  await fillEbayDEShipping(draft, doc);
  actions.push("Versand");

  return {
    ok: true,
    actions,
    message: actions.length > 0 ? `Eingefügt: ${actions.join(", ")}` : "Formular ausgefüllt"
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    EBAY_AUTO_KEY,
    handleEbayPrelistStep1,
    handleEbayConditionDialog,
    fillEbayDEPricesAndFormat,
    fillEbayDEShipping,
    selectEbayProductMatch,
    extractEbayStockImageUrl,
    executeEbayStep1,
    executeEbayStep2,
    executeEbayStep3,
  };
}
