if (typeof parsePriceText === "undefined" && typeof require === "function") {
  Object.assign(globalThis, require("../lib/price_parser.js"));
}

function extractTuttiItems(html, priceNodes = [], tuttiCards = []) {
  const items = [];
  const seenUrls = new Set();

  // 1. Live DOM-extracted cards from background tab
  if (Array.isArray(tuttiCards) && tuttiCards.length > 0) {
    for (const card of tuttiCards) {
      if (card.url && seenUrls.has(card.url)) continue;
      if (card.url) seenUrls.add(card.url);

      const p = parsePriceText(card.rawPrice);
      if (p !== null && p > 0) {
        items.push({
          title: (card.title || "Tutti Inserat").trim(),
          condition: "Gebraucht",
          price: p,
          rawPrice: card.rawPrice,
          url: card.url || "",
        });
      }
    }
    if (items.length > 0) return items.slice(0, 30);
  }

  // 2. HTML parsing from rendered HTML string
  if (html && typeof html === "string") {
    const cardRegex = /<div[^>]*?data-private-srp-listing-item-id=\"([^\"]+)\"[\s\S]*?(?=<div[^>]*?data-private-srp-listing-item-id=|$)/gi;
    let match;
    while ((match = cardRegex.exec(html)) !== null) {
      const cardHtml = match[0];
      if (cardHtml.includes("ricardo.ch") || cardHtml.includes("utm_source=tutti-web")) continue;

      const hrefMatch = cardHtml.match(/href=\"([^\"]*\/vi\/[^\"]*)\"/i);
      const url = hrefMatch ? hrefMatch[1] : "";
      if (!url || seenUrls.has(url)) continue;
      seenUrls.add(url);

      const titleMatch = cardHtml.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
      const title = (titleMatch ? titleMatch[1].replace(/<[^>]+>/g, "").trim() : "Tutti Inserat");

      const priceMatch = cardHtml.match(/(\d+['’.,\s\u00a0\u202f\d]*(?:\.–|\.-|--))/);
      if (priceMatch) {
        const p = parsePriceText(priceMatch[1]);
        if (p !== null && p > 0) {
          items.push({
            title,
            condition: "Gebraucht",
            price: p,
            rawPrice: priceMatch[1].trim(),
            url,
          });
        }
      }
    }
    if (items.length > 0) return items.slice(0, 30);
  }

  // 3. Fallback: priceNodes
  if (Array.isArray(priceNodes) && priceNodes.length > 0) {
    for (const raw of priceNodes) {
      const p = parsePriceText(raw);
      if (p !== null && p > 0) {
        items.push({
          title: "Tutti Inserat",
          condition: "Gebraucht",
          price: p,
          rawPrice: raw,
          url: "",
        });
      }
    }
  }

  return items.slice(0, 30);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { extractTuttiItems };
}
