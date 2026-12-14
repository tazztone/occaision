if (typeof parsePriceText === "undefined" && typeof require === "function") {
  Object.assign(globalThis, require("../lib/price_parser.js"));
}

function extractToppreiseItems(html, priceNodes = [], toppreiseCards = []) {
  const items = [];

  // 1. Live DOM-extracted first card from browser tab
  if (Array.isArray(toppreiseCards) && toppreiseCards.length > 0) {
    const first = toppreiseCards[0];
    const p = parsePriceText(first.rawPrice);
    if (p !== null) {
      items.push({
        title: (first.title || "Toppreise Produkt").trim(),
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
            if (typeof offers.lowPrice !== "undefined") lowPrice = offers.lowPrice;
            else if (typeof offers.price !== "undefined") lowPrice = offers.price;
            else if (Array.isArray(offers) && offers[0] && offers[0].price) lowPrice = offers[0].price;
          }
          const p = parsePriceText(String(lowPrice || ""));
          if (p !== null) {
            items.push({
              title: String(data.name || "Toppreise Produkt").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
              condition: "Neu (Bestpreis)",
              price: p,
              rawPrice: `CHF ${p}`,
            });
            return items;
          }
        }
      } catch (_) {}
    }

    // 3. Search Results / Variant List: Restrict scope to <main> to ignore header history dropdowns
    const mainMatch = html.match(/<main[\s\S]*?<\/main>/i);
    const scope = mainMatch ? mainMatch[0] : html;

    // In Toppreise search results, each product entry has class Plugin_Product
    const prodBlockMatch = scope.match(/class=["'][^"']*\bPlugin_Product\b[^"']*["'][\s\S]*?(?:(?=class=["'][^"']*\bPlugin_Product\b)|<\/main>|$)/i);
    const targetBlock = prodBlockMatch ? prodBlockMatch[0] : scope;

    // Extract title: from a.bold or a[href*="/preisvergleich/"] or .product-name
    let title = "";
    const titleMatch = targetBlock.match(/<a[^>]*class=["'][^"']*\bbold\b[^"']*["'][^>]*href=["'][^"']*\/preisvergleich\/[^"']*["'][^>]*>([\s\S]*?)<\/a>/i) ||
                       targetBlock.match(/<a[^>]*href=["'][^"']*\/preisvergleich\/[^"']*["'][^>]*class=["'][^"']*\bbold\b[^"']*["'][^>]*>([\s\S]*?)<\/a>/i) ||
                       targetBlock.match(/class=["'][^"']*\bproduct-name\b[^"']*["'][\s\S]*?<a[^>]*href=["'][^"']*\/preisvergleich\/[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);
    if (titleMatch) {
      title = titleMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    }

    // Extract price from Plugin_Price inside targetBlock
    const priceMatch = targetBlock.match(/class=["'][^"']*\bPlugin_Price\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|span|p|a)>/i) ||
                       targetBlock.match(/(?:CHF|Fr\.)\s*(\d{1,5}(?:['’.,]\d{2,3})*)/i);
    if (priceMatch) {
      const p = parsePriceText(priceMatch[1]);
      if (p !== null) {
        items.push({
          title: title || "Toppreise Produkt",
          condition: "Neu (Bestpreis)",
          price: p,
          rawPrice: priceMatch[1].trim(),
        });
        return items;
      }
    }
  }

  // 4. Fallback: priceNodes (first price only)
  if (Array.isArray(priceNodes) && priceNodes.length > 0) {
    const val = parsePriceText(priceNodes[0]);
    if (val !== null) {
      items.push({
        title: "Toppreise Produkt",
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
  module.exports = { extractToppreiseItems };
}
