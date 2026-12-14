if (typeof parsePriceText === "undefined" && typeof require === "function") {
  Object.assign(globalThis, require("../lib/price_parser.js"));
}

function extractRicardoItems(html, priceNodes = [], ricardoCards = []) {
  const items = [];
  const seenUrls = new Set();

  // 1. Live DOM-extracted cards from background tab
  if (Array.isArray(ricardoCards) && ricardoCards.length > 0) {
    for (const card of ricardoCards) {
      if (card.url && seenUrls.has(card.url)) continue;
      if (card.url) seenUrls.add(card.url);

      const p = parsePriceText(card.rawPrice);
      if (p !== null && p > 0) {
        items.push({
          title: (card.title || "Ricardo Angebot").trim(),
          condition: "Gebraucht",
          bidType: card.bidType || "Angebot",
          price: p,
          rawPrice: card.rawPrice,
          url: card.url || "",
        });
      }
    }
    if (items.length > 0) return items.slice(0, 30);
  }

  // 2. HTML parsing from rendered HTML string (scoped to [data-testid="regular-results"] to exclude relaxed search keywords)
  if (html && typeof html === "string") {
    let scope = html;
    const regMatch = html.match(/data-testid=["']regular-results["'][\s\S]*/i);
    if (regMatch) {
      scope = regMatch[0];
      const divider = scope.match(/(?:<h[2-6][^>]*>[^<]*ergebnisse f[uü]r|<a[^>]*href=["'][^"']*\/de\/s\/[^"']+["'][^>]*>[^<]*Alle Ergebnisse anzeigen)/i);
      if (divider) {
        scope = scope.slice(0, divider.index);
      }
    } else {
      const divider = html.match(/(?:<h[2-6][^>]*>[^<]*ergebnisse f[uü]r|<a[^>]*href=["'][^"']*\/de\/s\/[^"']+["'][^>]*>[^<]*Alle Ergebnisse anzeigen)/i);
      if (divider) {
        scope = html.slice(0, divider.index);
      }
    }

    const aRegex = /<a[^>]+href=["']([^"']*(?:\/de)?\/a\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = aRegex.exec(scope)) !== null) {
      const url = m[1];
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);

      const content = m[2];
      const tMatch = content.match(/<span[^>]*class=["'][^"']*MuiTypography-body1[^"']*["'][^>]*>([^<]+)<\/span>/i);
      const altMatch = content.match(/<img[^>]*alt=["']([^"']+)["']/i);
      const title = (tMatch ? tMatch[1] : (altMatch ? altMatch[1] : "Ricardo Angebot")).trim();

      const clean = content.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      const sofortM = clean.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.\d{2})?)\s*(?:Sofort kaufen|Achat direct|Compra subito)/i);
      const gebotM = clean.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.\d{2})?)\s*\(\d+\s*(?:Gebot|offre|offerta)/i);

      let rawPrice = sofortM ? sofortM[1].trim() : (gebotM ? gebotM[1].trim() : null);
      if (!rawPrice) {
        const numM = clean.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*\.\d{2})/);
        if (numM) rawPrice = numM[1].trim();
      }

      if (rawPrice) {
        const p = parsePriceText(rawPrice);
        if (p !== null && p > 0) {
          items.push({
            title: title || "Ricardo Angebot",
            condition: "Gebraucht",
            bidType: sofortM ? "Sofortkauf" : "Auktion",
            price: p,
            rawPrice,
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
          title: "Ricardo Angebot",
          condition: "Gebraucht",
          bidType: "Angebot",
          price: p,
          rawPrice: raw,
        });
      }
    }
  }

  return items.slice(0, 30);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { extractRicardoItems };
}
