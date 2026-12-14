// Shared price parsing, verification link builders, and statistics helpers

function buildVerificationLinks(query) {
  const trimmed = (query || "").trim();
  const q = encodeURIComponent(trimmed).replace(/%20/g, "+");
  const qRaw = encodeURIComponent(trimmed);
  return {
    ebay_sold_url: `https://www.ebay.de/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1&LH_ItemCondition=3000`,
    kleinanzeigen_search_url: `https://www.kleinanzeigen.de/anbieter:privat/s-${q}/k0+global.zustand:alright%2Clike_new%2Cok`,
    idealo_url: `https://www.idealo.de/preisvergleich/MainSearchProductCategory.html?q=${q}`,
    ricardo_search_url: `https://www.ricardo.ch/de/s/${qRaw}/?item_condition=used&seller_type=individual`,
    toppreise_url: `https://www.toppreise.ch/produktsuche?q=${q}`,
    digitec_url: `https://www.galaxus.ch/de/search?q=${q}`,
    tutti_search_url: "https://www.tutti.ch/de",
  };
}

function parsePriceText(text) {
  if (!text || typeof text !== "string") return null;
  const lower = text.toLowerCase();
  if (lower.includes("bis") || lower.includes(" to ") || lower.includes(" - ")) {
    return null;
  }
  // Decode HTML entities for apostrophes, quotes, and non-breaking spaces
  let cleaned = text
    .replace(/&(?:#39|#039|#x27|#x0027|apos|rsquo|lsquo|#8217|#8216);/gi, "")
    .replace(/&(?:nbsp|#160|#xa0);/gi, " ")
    .replace(/['’‘ʼʻʽ‛′‵´`]/g, "")
    .replace(/\.–|\.-|--/g, ".00");

  // Normalize thousands separators formatted as spaces (e.g. 2 173.45, 2\u00a0173, 2\u202f173)
  while (/(\d)(?:[\s\u00a0\u202f]+)(\d{3})/i.test(cleaned)) {
    cleaned = cleaned.replace(/(\d)(?:[\s\u00a0\u202f]+)(\d{3})/gi, "$1$2");
  }

  const match = cleaned.match(/(\d+(?:[.,]\d+)*)/);
  if (!match) return null;

  let numStr = match[1];
  if (numStr.includes(",") && numStr.includes(".")) {
    if (numStr.lastIndexOf(",") > numStr.lastIndexOf(".")) {
      numStr = numStr.replace(/\./g, "").replace(",", ".");
    } else {
      numStr = numStr.replace(/,/g, "");
    }
  } else if (numStr.includes(",")) {
    numStr = numStr.replace(",", ".");
  }

  const val = parseFloat(numStr);
  if (isNaN(val) || val < 1.0 || val > 100000) return null;
  return Math.round(val * 100) / 100;
}

function extractJsonLdPrices(html) {
  const prices = [];
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      const data = JSON.parse(match[1].trim());
      const visit = obj => {
        if (!obj || typeof obj !== "object") return;
        if (Array.isArray(obj)) {
          obj.forEach(visit);
          return;
        }
        for (const key of ["price", "lowPrice", "highPrice"]) {
          if (obj[key] !== undefined && obj[key] !== null) {
            const p = parsePriceText(String(obj[key]));
            if (p !== null) prices.push(p);
          }
        }
        for (const v of Object.values(obj)) {
          if (v && typeof v === "object") visit(v);
        }
      };
      visit(data);
    } catch (_) {
      // ignore malformed JSON-LD blocks
    }
  }
  return prices;
}

function logExtractedItems(sourceKey, label, items, currency = "EUR", isSingleTop = false) {
  if (!items || items.length === 0) {
    console.log(`[OccAIsion] [${sourceKey}] Keine ${label} extrahiert (0 Treffer).`);
    return;
  }
  if (isSingleTop) {
    const top = items[0];
    console.group(`[OccAIsion] [${sourceKey}] ${label} (Bestpreis des ersten Produkts):`);
    console.log(`  Top-Treffer: ${top.price} ${currency} | Zustand: [${top.condition || "Neu"}] | Titel: "${top.title}"`);
    console.groupEnd();
    if (typeof console.table === "function") {
      try {
        console.table([{
          [`Preis (${currency})`]: top.price,
          "Zustand": top.condition || "Neu",
          "Produktname": top.title,
        }]);
      } catch (_) {}
    }
  } else {
    console.group(`[OccAIsion] [${sourceKey}] ${label} (${items.length} Treffer):`);
    items.forEach((it, idx) => {
      const extra = it.bidType ? ` | [${it.bidType}]` : (it.condition ? ` | Zustand: [${it.condition}]` : "");
      console.log(`  #${idx + 1}: ${it.price} ${currency}${extra} | Titel: "${it.title}"`);
    });
    console.groupEnd();
    if (typeof console.table === "function") {
      try {
        console.table(
          items.map((it, idx) => ({
            "#": idx + 1,
            [`Preis (${currency})`]: it.price,
            "Zustand": it.condition || it.bidType || "-",
            "Titel": it.title,
          }))
        );
      } catch (_) {}
    }
  }
}

function calculateTokenOverlap(query, candidateTitle) {
  if (!query || !candidateTitle) return 0.0;
  const tokenize = s => s.toLowerCase().replace(/[^a-z0-9äöüß]/gi, " ").split(/\s+/).filter(w => w.length > 1);
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return 1.0;
  const tTokens = new Set(tokenize(candidateTitle));
  let matchCount = 0;
  for (const t of qTokens) {
    if (tTokens.has(t)) matchCount++;
  }
  return Math.round((matchCount / qTokens.length) * 100) / 100;
}

function selectBestMatchingItem(items, query) {
  if (!Array.isArray(items) || items.length === 0) return null;
  if (!query || items.length === 1) return items[0];
  let bestItem = items[0];
  let bestScore = -1;
  for (const item of items) {
    const score = calculateTokenOverlap(query, item.title || "");
    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }
  return bestItem;
}

function computeSourceStats(
  sourceConfig,
  rawPrices,
  url,
  method,
  eurToChfRate = 0.94,
  extra = {}
) {
  const valid = (rawPrices || []).filter(p => typeof p === "number" && !isNaN(p) && p > 0);
  if (valid.length === 0) {
    return {
      source_id: sourceConfig.id,
      label: sourceConfig.label,
      currency: sourceConfig.currency,
      sample_count: 0,
      min_price: null,
      max_price: null,
      median_price: null,
      median_chf: null,
      url: url,
      method: method,
      login_required: Boolean(extra.login_required),
      error: extra.error || null,
    };
  }

  const sorted = [...valid].sort((a, b) => a - b);
  const minPrice = Math.round(sorted[0] * 100) / 100;
  const maxPrice = Math.round(sorted[sorted.length - 1] * 100) / 100;
  const sampleCount = sorted.length;

  let calc = sorted;
  if (sampleCount >= 4) {
    const trimK = Math.max(1, Math.floor(sampleCount * 0.1));
    if (calc.length - 2 * trimK >= 1) {
      calc = calc.slice(trimK, calc.length - trimK);
    }
  }

  const mid = Math.floor(calc.length / 2);
  const medianRaw =
    calc.length % 2 !== 0 ? calc[mid] : (calc[mid - 1] + calc[mid]) / 2.0;
  const medianPrice = Math.round(medianRaw * 100) / 100;
  const medianChf =
    sourceConfig.currency === "CHF"
      ? medianPrice
      : Math.round(medianPrice * eurToChfRate * 100) / 100;

  return {
    source_id: sourceConfig.id,
    label: sourceConfig.label,
    currency: sourceConfig.currency,
    sample_count: sampleCount,
    min_price: minPrice,
    max_price: maxPrice,
    median_price: medianPrice,
    median_chf: medianChf,
    url: url,
    method: method,
    login_required: Boolean(extra.login_required),
    error: extra.error || null,
    items: extra.items || null,
    captured_at: new Date().toISOString(),
    query: extra.query || "",
    confidence: extra.confidence !== undefined ? extra.confidence : 1.0,
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    buildVerificationLinks,
    parsePriceText,
    extractJsonLdPrices,
    logExtractedItems,
    calculateTokenOverlap,
    selectBestMatchingItem,
    computeSourceStats,
  };
}
