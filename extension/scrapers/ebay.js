if (typeof parsePriceText === "undefined" && typeof require === "function") {
  Object.assign(globalThis, require("../lib/price_parser.js"));
}

function isEbayLoginRequired(html, finalUrl = "") {
  const u = (finalUrl || "").toLowerCase();
  if (
    u.includes("signin.ebay.") ||
    u.includes("/signin") ||
    u.includes("ebayisapi.dll?signin")
  ) {
    return true;
  }
  if (!html || typeof html !== "string") return false;
  const lower = html.toLowerCase();
  if (
    lower.includes('id="signin-form"') ||
    lower.includes("id='signin-form'") ||
    lower.includes('name="signinform"') ||
    lower.includes('id="userid"') ||
    lower.includes("signin-intro") ||
    lower.includes("bitte einloggen") ||
    lower.includes("melden sie sich an, um") ||
    /<title[^>]*>[^<]*(?:einloggen|anmelden|sign in|sicherheitsma)/i.test(html)
  ) {
    return true;
  }
  return false;
}

function extractEbayItemsFromHtml(html) {
  if (!html || typeof html !== "string") return [];

  if (
    html.includes("splashui/challenge") ||
    html.includes("Pardon Our Interruption") ||
    html.includes("cf-chl-bypass") ||
    html.includes("captcha-delivery.com")
  ) {
    return [];
  }

  // Filter out everything from "Ergebnisse für weniger Suchbegriffe" / "Results matching fewer words" onwards
  const fewerWordsMatch = html.match(
    /(?:Ergebnisse für weniger Suchbegriffe|Ergebnisse für weniger Suchwörter|Results matching fewer words)/i
  );
  if (fewerWordsMatch && fewerWordsMatch.index !== undefined) {
    console.log(
      `[OccAIsion] [ebay_de_sold] 'Ergebnisse für weniger Suchbegriffe' an Position ${fewerWordsMatch.index} erkannt – filtere alle nachfolgenden ungenauen Treffer heraus.`
    );
    html = html.substring(0, fewerWordsMatch.index);
  }

  const items = [];
  const itemBlocks = html.split(/class=["'][^"']*s-(?:item|card)\b/i).slice(1);

  for (const block of itemBlocks) {
    if (block.includes("Shop on eBay")) continue;

    // 1. Price
    const priceMatch = block.match(
      /class=["'][^"']*s-(?:item|card)__price[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|div)>/i
    );
    if (!priceMatch) continue;
    const rawPrice = priceMatch[1].replace(/<[^>]+>/g, " ").trim();
    const price = parsePriceText(rawPrice);
    if (price === null) continue;

    // 2. Title
    let title = "Unbekannter Titel";
    const titleMatch = block.match(
      /class=["'][^"']*(?:s-item__title|s-card__title)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|h3|span)>/i
    );
    if (titleMatch) {
      title = titleMatch[1]
        .replace(/<span[^>]*class=["'][^"']*clipped[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    }
    if (!title || title.toLowerCase().includes("shop on ebay") || title === "Neues Angebot") {
      continue;
    }

    // 3. Condition (Zustand)
    let condition = "Gebraucht";
    const condMatch = block.match(
      /class=["'][^"']*(?:SECONDARY_INFO|s-item__subtitle|s-item__condition)[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|div)>/i
    );
    if (condMatch) {
      const parsedCond = condMatch[1]
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (parsedCond) {
        condition = parsedCond;
      }
    }

    items.push({
      title,
      condition,
      price,
      rawPrice,
    });
  }

  return items.slice(0, 30);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { isEbayLoginRequired, extractEbayItemsFromHtml };
}
