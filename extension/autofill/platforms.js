// Marketplace hostname detection and per-platform draft data adapter

// Platform detection
function isRicardo(hostname) {
  const h = (hostname || (typeof location !== "undefined" ? location.hostname : "")).toLowerCase();
  return h === "ricardo.ch" || h.endsWith(".ricardo.ch");
}

function isTutti(hostname) {
  const h = (hostname || (typeof location !== "undefined" ? location.hostname : "")).toLowerCase();
  return h === "tutti.ch" || h.endsWith(".tutti.ch");
}

function isEbayDE(hostname) {
  const h = (hostname || (typeof location !== "undefined" ? location.hostname : "")).toLowerCase();
  return h === "ebay.de" || h.endsWith(".ebay.de");
}

function isKleinanzeigen(hostname) {
  const h = (hostname || (typeof location !== "undefined" ? location.hostname : "")).toLowerCase();
  return h === "kleinanzeigen.de" || h.endsWith(".kleinanzeigen.de");
}

function isLocalDashboard(hostname) {
  const h = (hostname || (typeof location !== "undefined" ? location.hostname : "")).toLowerCase();
  return h === "127.0.0.1" || h === "localhost";
}

function detectPlatform(hostname) {
  if (isRicardo(hostname)) return "ricardo";
  if (isTutti(hostname)) return "tutti";
  if (isEbayDE(hostname)) return "ebay_de";
  if (isKleinanzeigen(hostname)) return "kleinanzeigen";
  if (isLocalDashboard(hostname)) return "dashboard";
  return "unknown";
}

function getPlatformData(draft, platform) {
  if (!draft) return {};
  const p = platform || detectPlatform();
  if (p === "ricardo") {
    return {
      title: draft.ricardo ? draft.ricardo.title : "",
      description: draft.ricardo ? draft.ricardo.description : "",
      condition: draft.ricardo ? draft.ricardo.condition : "",
      startPrice: draft.ricardo ? draft.ricardo.start_price_chf : 1.0,
      buyNowPrice: draft.ricardo ? draft.ricardo.buynow_price_chf : 10.0,
      currency: "CHF",
      priceType: draft.ricardo && draft.ricardo.offer_type ? draft.ricardo.offer_type : "auction"
    };
  } else if (p === "tutti") {
    return {
      title: draft.tutti ? draft.tutti.title : "",
      category: draft.tutti ? draft.tutti.category_suggestion : "",
      description: draft.tutti ? draft.tutti.description : "",
      condition: draft.tutti ? draft.tutti.condition : "gebraucht",
      startPrice: null,
      buyNowPrice: draft.tutti ? draft.tutti.price_vhb_chf : 10.0,
      currency: "CHF",
      priceType: "vb"
    };
  } else if (p === "ebay_de") {
    return {
      title: draft.ebay_de ? draft.ebay_de.title : "",
      category: draft.ebay_de ? draft.ebay_de.category_suggestion : "",
      description: draft.ebay_de ? draft.ebay_de.description : "",
      condition: draft.ebay_de ? draft.ebay_de.condition : "",
      startPrice: draft.ebay_de ? draft.ebay_de.start_price_eur : 1.0,
      buyNowPrice: draft.ebay_de ? draft.ebay_de.buynow_price_eur : 10.0,
      currency: "EUR",
      priceType: draft.ebay_de ? draft.ebay_de.offer_type : "auction",
      shippingPresetId: draft.ebay_de ? draft.ebay_de.shipping_preset_id : "dhl_2kg"
    };
  } else if (p === "kleinanzeigen") {
    return {
      title: draft.kleinanzeigen ? draft.kleinanzeigen.title : "",
      description: draft.kleinanzeigen ? draft.kleinanzeigen.description : "",
      condition: draft.kleinanzeigen ? draft.kleinanzeigen.condition : "",
      startPrice: null,
      buyNowPrice: draft.kleinanzeigen ? draft.kleinanzeigen.price_eur : 10.0,
      currency: "EUR",
      priceType: draft.kleinanzeigen ? draft.kleinanzeigen.price_type : "vb"
    };
  }
  return {
    title: "",
    description: "",
    condition: "",
    startPrice: 1.0,
    buyNowPrice: 10.0,
    currency: "CHF",
    priceType: "auction"
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    isRicardo,
    isTutti,
    isEbayDE,
    isKleinanzeigen,
    isLocalDashboard,
    detectPlatform,
    getPlatformData,
  };
}
