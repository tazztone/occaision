if (typeof parsePriceText === "undefined" && typeof require === "function") {
  Object.assign(globalThis, require("../lib/price_parser.js"));
}

function extractKleinanzeigenItems(content) {
  if (!content) return [];

  let data = null;
  if (typeof content === "object") {
    data = content;
  } else if (typeof content === "string") {
    let trimmed = content.trim();
    if (trimmed.includes("<pre") && trimmed.includes("</pre>")) {
      const m = trimmed.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
      if (m) trimmed = m[1].trim();
    }
    if (trimmed.startsWith("{") || trimmed.includes('"resultList"')) {
      try {
        const start = trimmed.indexOf("{");
        const end = trimmed.lastIndexOf("}");
        if (start !== -1 && end > start) {
          data = JSON.parse(trimmed.slice(start, end + 1));
        } else {
          data = JSON.parse(trimmed);
        }
      } catch (_) {}
    }
  }

  // 1. Kleinanzeigen JSON API parsing
  if (data && data.result && Array.isArray(data.result.resultList)) {
    const items = [];
    for (const entry of data.result.resultList) {
      const ad = entry.organicAdPreview || entry.adPreview;
      if (!ad) continue;
      // Filter for private sellers only
      if (ad.posterType && ad.posterType !== "PRIVATE") continue;

      const rawPrice = (ad.price || "").trim();
      const price = parsePriceText(rawPrice);
      if (price === null) continue;

      let condition = "Gebraucht";
      if (ad.condition && typeof ad.condition === "string") {
        condition = ad.condition.trim();
      } else if (ad.attributes && Array.isArray(ad.attributes)) {
        const condAttr = ad.attributes.find(a =>
          typeof a === "string" && /neu|wie neu|sehr gut|gut|in ordnung|defekt/i.test(a)
        );
        if (condAttr) condition = condAttr.trim();
      }
      if (condition === "Gebraucht" && ad.description && typeof ad.description === "string") {
        const m = ad.description.match(/(?:Zustand|Condition)\s*[:\-]\s*([^\n.,;]+)/i);
        if (m && m[1]) {
          condition = m[1].trim();
        }
      }

      items.push({
        id: ad.id,
        title: (ad.title || "").trim(),
        condition,
        price,
        rawPrice,
        posterType: ad.posterType || "PRIVATE",
      });
    }
    return items.slice(0, 30);
  }

  // 2. Kleinanzeigen HTML fallback parsing
  if (typeof content === "string") {
    const items = [];
    const articleRegex = /<article[^>]*class=["'][^"']*aditem[^"']*["'][\s\S]*?<\/article>/gi;
    let m;
    while ((m = articleRegex.exec(content)) !== null) {
      const block = m[0];
      if (/class=["'][^"']*(?:badge-commercial|is-topad)[^"']*["']/i.test(block) && !block.includes("badge-private")) {
        continue;
      }
      let title = "";
      const titleMatch = block.match(/<a[^>]*class=["'][^"']*(?:ellipsis|text-module-begin)[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);
      if (titleMatch) {
        title = titleMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      }
      const priceMatch = block.match(/class=["'][^"']*aditem-main--middle--price-shipping--price[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
      if (!priceMatch) continue;
      const rawPrice = priceMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const price = parsePriceText(rawPrice);
      if (price === null) continue;

      let condition = "Gebraucht";
      const condMatch = block.match(/class=["'][^"']*(?:aditem-main--middle--attribute|condition)[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|div|p)>/i);
      if (condMatch) {
        condition = condMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      } else {
        const descMatch = block.match(/class=["'][^"']*aditem-main--middle--description[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
        if (descMatch) {
          const descText = descMatch[1].replace(/<[^>]+>/g, " ");
          const cm = descText.match(/(?:Zustand|Condition)\s*[:\-]\s*([^\n.,;]+)/i);
          if (cm && cm[1]) condition = cm[1].trim();
        }
      }

      items.push({
        title: title || "Kleinanzeigen Anzeige",
        condition,
        price,
        rawPrice,
        posterType: "PRIVATE",
      });
    }
    if (items.length > 0) {
      return items.slice(0, 30);
    }

    const kaRegex = /aditem-main--middle--price-shipping--price[^>]*>([\s\S]*?)<\/p>/gi;
    while ((m = kaRegex.exec(content)) !== null) {
      const rawText = m[1].replace(/<[^>]+>/g, " ").trim();
      const val = parsePriceText(rawText);
      if (val !== null) {
        items.push({
          title: "Kleinanzeigen Anzeige",
          condition: "Gebraucht",
          price: val,
          rawPrice: rawText,
          posterType: "PRIVATE",
        });
      }
    }
    return items.slice(0, 30);
  }

  return [];
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { extractKleinanzeigenItems };
}
