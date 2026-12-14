if (typeof parsePriceText === "undefined" && typeof require === "function") {
  Object.assign(globalThis, require("../lib/price_parser.js"));
}

function extractDigitecItems(html, priceNodes = [], digitecCards = []) {
  const items = [];

  // 1. Live DOM-extracted first card from browser tab
  if (Array.isArray(digitecCards) && digitecCards.length > 0) {
    const first = digitecCards[0];
    const p = parsePriceText(first.rawPrice);
    if (p !== null) {
      items.push({
        title: (first.title || "Galaxus Produkt").trim(),
        condition: "Neu (Bestpreis)",
        price: p,
        rawPrice: first.rawPrice,
      });
      return items;
    }
  }

  if (html && typeof html === "string") {
    // 2. Check JSON-LD for single product page (@type: Product)
    const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let match;
    while ((match = scriptRegex.exec(html)) !== null) {
      try {
        const data = JSON.parse(match[1].trim());
        if (data && data["@type"] === "Product") {
          let lowPrice = null;
          if (data.offers) {
            const offers = data.offers;
            if (typeof offers.price !== "undefined") lowPrice = offers.price;
            else if (typeof offers.lowPrice !== "undefined") lowPrice = offers.lowPrice;
            else if (Array.isArray(offers) && offers[0] && offers[0].price) lowPrice = offers[0].price;
          }
          const p = parsePriceText(String(lowPrice || ""));
          if (p !== null) {
            items.push({
              title: String(data.name || "Galaxus Produkt").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
              condition: "Neu (Bestpreis)",
              price: p,
              rawPrice: `CHF ${p}`,
            });
            return items;
          }
        }
      } catch (_) {}
    }

    // 3. Search Results: Find first <article>
    const articleMatch = html.match(/<article[\s\S]*?<\/article>/i);
    if (articleMatch) {
      const artHtml = articleMatch[0];

      // Extract title: from a[aria-label] with /product/ href, alt="Produktbild...", or p strong+span
      let title = "";
      const ariaMatch = artHtml.match(/<a[^>]*aria-label=["']([^"']+)["'][^>]*href=["'][^"']*\/product\/[^"']*["']/i) ||
                        artHtml.match(/<a[^>]*href=["'][^"']*\/product\/[^"']*["'][^>]*aria-label=["']([^"']+)["']/i);
      if (ariaMatch) {
        title = ariaMatch[1].trim();
      } else {
        const altMatch = artHtml.match(/alt=["']Produktbild\s+([^"']+)["']/i);
        if (altMatch) {
          title = altMatch[1].trim();
        }
      }

      // Extract price from article
      const priceMatch = artHtml.match(/(?:CHF|Fr\.)[\s\S]*?(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--|,\d{2}|\.\d{2}))/i) ||
                         artHtml.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--))/i);
      if (priceMatch) {
        const p = parsePriceText(priceMatch[1]);
        if (p !== null) {
          items.push({
            title: title || "Galaxus Produkt",
            condition: "Neu (Bestpreis)",
            price: p,
            rawPrice: priceMatch[1].trim(),
          });
          return items;
        }
      }
    }
  }

  // 4. Fallback: priceNodes (first price only)
  if (Array.isArray(priceNodes) && priceNodes.length > 0) {
    const val = parsePriceText(priceNodes[0]);
    if (val !== null) {
      items.push({
        title: "Galaxus Produkt",
        condition: "Neu (Bestpreis)",
        price: val,
        rawPrice: priceNodes[0],
      });
      return items;
    }
  }

  return [];
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { extractDigitecItems };
}
