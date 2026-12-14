if (typeof parsePriceText === "undefined" && typeof require === "function") {
  Object.assign(globalThis, require("../lib/price_parser.js"));
}

function findIdealoProductsInNextData(obj) {
  const items = [];
  function walk(node, depth = 0) {
    if (!node || depth > 10 || items.length >= 30) return;
    if (typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const el of node) walk(el, depth + 1);
      return;
    }
    const title = node.title || node.name || node.productTitle || "";
    const rawPrice = node.price || node.minPrice || node.lowestPrice || node.bestPrice || (node.priceInfo && node.priceInfo.price);
    if (title && rawPrice) {
      const p = typeof rawPrice === "number" ? rawPrice : parsePriceText(String(rawPrice));
      if (p !== null && p > 0) {
        items.push({
          title: String(title).trim(),
          condition: items.length === 0 ? "Neu (Bestpreis)" : "Neu",
          price: p,
          rawPrice: `${p} €`,
        });
      }
    }
    for (const k of Object.keys(node)) {
      if (typeof node[k] === "object") {
        walk(node[k], depth + 1);
      }
    }
  }
  walk(obj);
  return items;
}

function extractIdealoItems(html, priceNodes = [], idealoCards = []) {
  const items = [];

  // 1. Live DOM-extracted first card from .sr-resultList_*
  if (Array.isArray(idealoCards) && idealoCards.length > 0) {
    const first = idealoCards[0];
    const p = parsePriceText(first.rawPrice);
    if (p !== null) {
      items.push({
        title: first.title || "Idealo Produkt",
        condition: "Neu (Bestpreis)",
        price: p,
        rawPrice: first.rawPrice,
      });
      return items;
    }
  }

  // 2. Extract from window.csr.initialData in HTML string
  if (html && typeof html === "string") {
    const csrMatch = html.match(/window\.csr\.initialData\[.searchResult.\]\s*=\s*[\x22\x27]([^\x22\x27]+)[\x22\x27]/);
    if (csrMatch) {
      try {
        let jsonStr = "";
        if (typeof Buffer !== "undefined") {
          jsonStr = Buffer.from(csrMatch[1], "base64").toString("utf-8");
        } else if (typeof atob === "function") {
          const binary = atob(csrMatch[1]);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          jsonStr = new TextDecoder("utf-8").decode(bytes);
        }
        if (jsonStr) {
          const data = JSON.parse(jsonStr);
          if (data && Array.isArray(data.items) && data.items.length > 0) {
            const first = data.items[0];
            const title = first.title || "Idealo Produkt";
            const price = typeof first.rawPrice === "number" ? first.rawPrice : parsePriceText(first.offerInfo && first.offerInfo.formattedPrice ? first.offerInfo.formattedPrice : "");
            const rawPrice = (first.offerInfo && first.offerInfo.formattedPrice) ? first.offerInfo.formattedPrice : (price ? `${price} €` : "");
            if (price !== null && price > 0) {
              items.push({
                title,
                condition: "Neu (Bestpreis)",
                price,
                rawPrice,
                url: first.href || "",
              });
              return items;
            }
          }
        }
      } catch (_) {}
    }

    // Extract first product summary title
    let title = "";
    const titleMatch = html.match(/class=["'][^"']*(?:productSummary__title|sr-productSummary__title)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|span|h2|h3|a)>/i);
    if (titleMatch) {
      title = titleMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    }

    // Extract first price in sr-detailedPriceInfo__price
    const priceMatch = html.match(/class=["'][^"']*sr-detailedPriceInfo__price[^"']*["'][\s\S]*?(\d{1,5}(?:[.,]\d{2}))\s*€/i);
    if (priceMatch) {
      const val = parsePriceText(priceMatch[1]);
      if (val !== null) {
        items.push({
          title: title || "Idealo Produkt",
          condition: "Neu (Bestpreis)",
          price: val,
          rawPrice: `${priceMatch[1]} €`,
        });
        return items;
      }
    }

    // Check __NEXT_DATA__
    if (html.includes("__NEXT_DATA__")) {
      const nextMatch = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
      if (nextMatch) {
        try {
          const nextData = JSON.parse(nextMatch[1]);
          const found = findIdealoProductsInNextData(nextData);
          if (found.length > 0) {
            return [found[0]];
          }
        } catch (_) {}
      }
    }
  }

  // 3. Fallback: priceNodes (first price only)
  if (Array.isArray(priceNodes) && priceNodes.length > 0) {
    const val = parsePriceText(priceNodes[0]);
    if (val !== null) {
      items.push({
        title: "Idealo Produkt",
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
  module.exports = { findIdealoProductsInNextData, extractIdealoItems };
}
