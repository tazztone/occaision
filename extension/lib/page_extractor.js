// Self-contained DOM extractor for marketplace/price-comparison tabs.
// MUST stay free of closure/module references because background.js serializes
// it via api.scripting.executeScript({ func: extractPageData }).
function extractPageData() {
  const html = document.documentElement ? document.documentElement.outerHTML : (document.body ? document.body.innerText : "");
  const currentUrl = location.href || "";

  const idealoCards = [];
  const firstPriceEl = document.querySelector('[class*="sr-detailedPriceInfo__price"]');
  if (firstPriceEl) {
    const firstTitleEl = document.querySelector('[class*="productSummary__title"], [class*="sr-productSummary__title"]');
    idealoCards.push({
      title: firstTitleEl ? firstTitleEl.textContent.trim() : "Idealo Top-Ergebnis",
      rawPrice: firstPriceEl.textContent.trim(),
    });
  }
  if (idealoCards.length === 0) {
    const scripts = document.querySelectorAll("script");
    for (const s of scripts) {
      const txt = s.textContent || "";
      if (txt.includes("window.csr") && txt.includes("searchResult")) {
        const m = txt.match(/window\.csr\.initialData\[.searchResult.\]\s*=\s*['"]([^'"]+)['"]/);
        if (m) {
          try {
            const binary = atob(m[1]);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            const jsonStr = new TextDecoder("utf-8").decode(bytes);
            const data = JSON.parse(jsonStr);
            if (data && Array.isArray(data.items) && data.items.length > 0) {
              const first = data.items[0];
              const title = first.title || "Idealo Produkt";
              const price = typeof first.rawPrice === "number" ? first.rawPrice : null;
              const rawPrice = first.offerInfo?.formattedPrice || (price ? `${price} €` : "");
              if (rawPrice) {
                idealoCards.push({
                  title,
                  rawPrice,
                  url: first.href || "",
                });
              }
            }
          } catch (_) {}
        }
        break;
      }
    }
  }

  const toppreiseCards = [];
  let tpSingleTitle = "";
  let tpSinglePrice = "";
  const jsonLdScripts = document.querySelectorAll('script[type="application/ld+json"]');
  for (const s of jsonLdScripts) {
    try {
      const d = JSON.parse(s.textContent || "");
      if (d && d["@type"] === "Product") {
        tpSingleTitle = d.name || "";
        if (d.offers) {
          tpSinglePrice = String(d.offers.lowPrice ?? d.offers.price ?? "");
        }
        break;
      }
    } catch (_) {}
  }
  if (!tpSingleTitle) {
    const h1 = document.querySelector("h1");
    if (h1 && (location.href.includes("/preisvergleich/") || location.href.includes("toppreise.ch"))) {
      tpSingleTitle = h1.textContent.trim();
    }
  }
  if (!tpSinglePrice && tpSingleTitle) {
    const pEl = document.querySelector(".Plugin_Price");
    if (pEl) tpSinglePrice = pEl.textContent.trim();
  }
  if (tpSingleTitle && tpSinglePrice) {
    toppreiseCards.push({
      title: tpSingleTitle,
      rawPrice: tpSinglePrice,
    });
  } else {
    const mainEl = document.querySelector("main") || document;
    const firstProdEl = mainEl.querySelector(".Plugin_Product");
    if (firstProdEl) {
      const titleEl = firstProdEl.querySelector('a.bold, a[href*="/preisvergleich/"], .product-name');
      const priceEl = firstProdEl.querySelector('.Plugin_Price');
      if (priceEl) {
        toppreiseCards.push({
          title: titleEl ? titleEl.textContent.trim() : "Toppreise Produkt",
          rawPrice: priceEl.textContent.trim(),
        });
      }
    }
  }

  const priceNodes = Array.from(
    document.querySelectorAll(
      '.s-item__price, .s-card__price, .aditem-main--middle--price-shipping--price, [class*="sr-detailedPriceInfo__price"], [class*="Plugin_Price"], [class*="price" i], [data-testid*="price" i]'
    )
  )
    .slice(0, 40)
    .map(el => (el.textContent || "").trim())
    .filter(Boolean);

  const digitecCards = [];
  let dgSingleTitle = "";
  let dgSinglePrice = "";
  const dgJsonLdScripts = document.querySelectorAll('script[type="application/ld+json"]');
  for (const s of dgJsonLdScripts) {
    try {
      const d = JSON.parse(s.textContent || "");
      if (d && d["@type"] === "Product") {
        dgSingleTitle = d.name || "";
        if (d.offers) {
          dgSinglePrice = String(d.offers.price ?? d.offers.lowPrice ?? "");
        }
        break;
      }
    } catch (_) {}
  }
  if (!dgSingleTitle) {
    const h1 = document.querySelector("h1");
    if (h1 && location.href.includes("/product/")) {
      dgSingleTitle = h1.textContent.trim();
    }
  }
  if (!dgSinglePrice && dgSingleTitle) {
    const pEl = document.querySelector('[data-test*="price" i], strong[class*="price" i], span[class*="price" i]');
    if (pEl) dgSinglePrice = pEl.textContent.trim();
  }
  if (dgSingleTitle && dgSinglePrice) {
    digitecCards.push({
      title: dgSingleTitle,
      rawPrice: dgSinglePrice,
    });
  } else {
    const firstArt = document.querySelector("article");
    if (firstArt) {
      let title = "";
      const titleLink = firstArt.querySelector('a[aria-label][href*="/product/"]');
      if (titleLink && titleLink.getAttribute("aria-label")) {
        title = titleLink.getAttribute("aria-label").trim();
      }
      if (!title) {
        const img = firstArt.querySelector('img[alt*="Produktbild"]');
        if (img && img.getAttribute("alt")) {
          title = img.getAttribute("alt").replace(/^Produktbild\s+/i, "").trim();
        }
      }
      if (!title) {
        const p = firstArt.querySelector("p");
        if (p) title = p.textContent.trim();
      }
      if (!title) title = "Galaxus Produkt";

      let rawPrice = "";
      for (const el of firstArt.querySelectorAll("span, div, p, strong")) {
        const t = el.textContent || "";
        if (t.includes(".–") || t.includes(".-") || t.includes("CHF")) {
          const m = t.match(/(?:CHF|Fr\.)?\s*(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--|,\d{2}|\.\d{2}))/i) ||
                    t.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--))/i);
          if (m) {
            rawPrice = m[1].trim();
            break;
          }
        }
      }
      if (!rawPrice) {
        const priceText = firstArt.textContent || "";
        const m = priceText.match(/(?:CHF|Fr\.)[\s\S]*?(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--|,\d{2}|\.\d{2}))/i) ||
                  priceText.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--))/i);
        if (m) rawPrice = m[1].trim();
      }
      if (rawPrice) {
        digitecCards.push({
          title: title.trim(),
          rawPrice: rawPrice.trim(),
        });
      }
    }
  }

  const ricardoCards = [];
  const regContainer = document.querySelector('[data-testid="regular-results"]');
  const ricardoScope = regContainer || document;
  const ricardoLinks = ricardoScope.querySelectorAll('a[href*="/de/a/"], a[href*="/a/"]');
  const seenRicardoUrls = new Set();
  for (const a of ricardoLinks) {
    if (!regContainer) {
      const prevText = a.parentElement ? a.parentElement.textContent : "";
      if (/ergebnisse f[uü]r/i.test(prevText)) break;
    }

    const href = a.getAttribute("href") || "";
    if (!href || seenRicardoUrls.has(href)) continue;
    seenRicardoUrls.add(href);

    const titleEl = a.querySelector('[class*="MuiTypography-body1"]');
    const imgEl = a.querySelector('img[alt]');
    const title = (titleEl ? titleEl.textContent : (imgEl ? imgEl.getAttribute("alt") : "Ricardo Angebot")).trim();

    const cardText = a.textContent || "";
    const sofortM = cardText.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.\d{2})?)\s*(?:Sofort kaufen|Achat direct|Compra subito)/i);
    const gebotM = cardText.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.\d{2})?)\s*\(\d+\s*(?:Gebot|offre|offerta)/i);

    const buyNowRaw = sofortM ? sofortM[1].trim() : null;
    const bidRaw = gebotM ? gebotM[1].trim() : null;
    let rawPrice = buyNowRaw || bidRaw;
    if (!rawPrice) {
      const numM = cardText.match(/(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*\.\d{2})/);
      if (numM) rawPrice = numM[1].trim();
    }

    if (rawPrice) {
      ricardoCards.push({
        title: title || "Ricardo Angebot",
        rawPrice,
        buyNowRaw,
        bidRaw,
        bidType: sofortM ? "Sofortkauf" : "Auktion",
        url: href,
      });
    }
  }

  const tuttiCards = [];
  const tuttiItems = document.querySelectorAll('[data-private-srp-listing-item-id]');
  for (const item of tuttiItems) {
    const link = item.querySelector('a[href*="/vi/"]');
    if (!link) continue;
    const href = link.href || link.getAttribute("href") || "";
    if (href.includes("ricardo.ch") || href.includes("utm_source=tutti-web")) continue;

    const h2 = item.querySelector("h2");
    const title = (h2 ? h2.textContent : "").trim() || "Tutti Inserat";

    let rawPrice = "";
    for (const el of item.querySelectorAll("span, p, div")) {
      if (el.children && el.children.length > 0) continue;
      const t = (el.textContent || "").trim();
      if (
        /^(?:CHF|Fr\.)?\s*(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--|,\d{2}|\.\d{2})?)\s*(?:CHF|Fr\.)?$/i.test(t) &&
        (/[.\-–]|CHF|Fr/i.test(t))
      ) {
        rawPrice = t;
        break;
      }
    }
    if (!rawPrice) {
      for (const el of item.querySelectorAll("span, p")) {
        const t = (el.textContent || "").trim();
        if (
          /^(?:CHF|Fr\.)?\s*(\d{1,5}(?:['’.,\s\u00a0\u202f]\d{2,3})*(?:\.–|\.-|--|,\d{2}|\.\d{2})?)\s*(?:CHF|Fr\.)?$/i.test(t) &&
          (/[.\-–]|CHF|Fr/i.test(t))
        ) {
          rawPrice = t;
          break;
        }
      }
    }
    if (!rawPrice) {
      const allText = item.textContent || "";
      const m = allText.match(/(\d+['’.,\s\u00a0\u202f\d]*(?:\.–|\.-|--))/);
      if (m) rawPrice = m[1].trim();
    }

    if (rawPrice) {
      tuttiCards.push({
        title,
        rawPrice,
        url: href,
      });
    }
  }

  return { html, currentUrl, priceNodes, idealoCards, toppreiseCards, digitecCards, ricardoCards, tuttiCards };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { extractPageData };
}
