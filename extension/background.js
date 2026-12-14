// Background Service Worker for OccAIsion
// Bypasses CORS and CSP by executing HTTP calls and hybrid price scraping inside the WebExtension privileged context.

// Node.js test loader: load sibling modules when executed via require()
if (typeof parsePriceText === "undefined" && typeof require === "function") {
  Object.assign(
    globalThis,
    require("./lib/price_parser.js"),
    require("./scrapers/ebay.js"),
    require("./scrapers/kleinanzeigen.js"),
    require("./scrapers/ricardo.js"),
    require("./scrapers/tutti.js"),
    require("./scrapers/idealo.js"),
    require("./scrapers/toppreise.js"),
    require("./scrapers/digitec.js")
  );
}

function getBrowserApi() {
  if (typeof browser !== "undefined") return browser;
  if (typeof chrome !== "undefined") return chrome;
  return null;
}

const browserApi = getBrowserApi();
const DEFAULT_BACKEND_BASE = "http://127.0.0.1:8000";

let cachedAuthToken = null;
let cachedBackendBase = null;

async function getBackendBase() {
  if (cachedBackendBase) return cachedBackendBase;
  if (browserApi && browserApi.storage && browserApi.storage.local) {
    try {
      const data = await browserApi.storage.local.get(["occaision_backend_url"]);
      if (data && typeof data.occaision_backend_url === "string" && /^https?:\/\/[^/\s]+/i.test(data.occaision_backend_url.trim())) {
        cachedBackendBase = data.occaision_backend_url.trim().replace(/\/+$/, "");
        return cachedBackendBase;
      }
    } catch (_) {}
  }
  return DEFAULT_BACKEND_BASE;
}

function isDashboardSender(sender, backendBase = DEFAULT_BACKEND_BASE) {
  const rawUrl = (sender && (sender.url || sender.origin)) || "";
  if (!rawUrl || typeof rawUrl !== "string") return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = (parsed.hostname || "").toLowerCase();
    if (host === "127.0.0.1" || host === "localhost") return true;
    const configured = new URL(backendBase);
    return parsed.origin === configured.origin;
  } catch (_) {
    return false;
  }
}

const ALLOWED_EXTERNAL_IMAGE_HOSTS = [
  "ebayimg.com",
  "ricardostatic.ch",
  "kleinanzeigen.de",
  "tutti.ch",
];
const MAX_EXTERNAL_IMAGE_BYTES = 10 * 1024 * 1024;

function isAllowedExternalImageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = (parsed.hostname || "").toLowerCase();
    return ALLOWED_EXTERNAL_IMAGE_HOSTS.some(
      allowed => host === allowed || host.endsWith("." + allowed)
    );
  } catch (_) {
    return false;
  }
}

async function getAuthToken() {
  if (cachedAuthToken) return cachedAuthToken;
  if (browserApi && browserApi.storage && browserApi.storage.local) {
    try {
      const data = await browserApi.storage.local.get(["occaision_auth_token"]);
      if (data && data.occaision_auth_token) {
        cachedAuthToken = data.occaision_auth_token;
        return cachedAuthToken;
      }
    } catch (_) {}
  }
  return null;
}

async function getAuthHeaders() {
  const token = await getAuthToken();
  const headers = {};
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

const ALL_HOST_ORIGINS = [
  "http://127.0.0.1/*",
  "http://localhost/*",
  "*://*.ricardo.ch/*",
  "*://*.tutti.ch/*",
  "*://*.ebay.de/*",
  "*://*.kleinanzeigen.de/*",
  "*://*.idealo.de/*",
  "*://*.toppreise.ch/*",
  "*://*.digitec.ch/*",
  "*://*.galaxus.ch/*",
];

// Firefox MV3 Host Permissions prompt on action button click
if (browserApi && browserApi.action && browserApi.action.onClicked) {
  browserApi.action.onClicked.addListener(async () => {
    try {
      if (browserApi.permissions && browserApi.permissions.request) {
        await browserApi.permissions.request({
          origins: ALL_HOST_ORIGINS,
        });
      }
    } catch (err) {
      console.error("Permission request failed", err);
    }
  });
}

function arrayBufferToBase64DataUrl(buffer, mimeType = "image/jpeg") {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts = [];
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
  }
  const base64 = btoa(parts.join(""));
  return `data:${mimeType};base64,${base64}`;
}

function extractPricesFromHtml(sourceId, html) {
  if (!html || typeof html !== "string") return [];

  // Detect anti-bot challenge pages
  if (
    html.includes("splashui/challenge") ||
    html.includes("Pardon Our Interruption") ||
    html.includes("cf-chl-bypass") ||
    html.includes("captcha-delivery.com")
  ) {
    return [];
  }

  const prices = [];

  if (sourceId === "ebay_de_sold") {
    const items = extractEbayItemsFromHtml(html);
    return items.map(it => it.price);
  }

  if (sourceId === "kleinanzeigen") {
    const items = extractKleinanzeigenItems(html);
    return items.map(it => it.price);
  }

  if (sourceId === "idealo") {
    const items = extractIdealoItems(html);
    return items.map(it => it.price);
  }

  if (sourceId === "toppreise") {
    const items = extractToppreiseItems(html);
    return items.map(it => it.price);
  }

  if (sourceId === "digitec") {
    const items = extractDigitecItems(html);
    return items.map(it => it.price);
  }

  if (sourceId === "ricardo") {
    const items = extractRicardoItems(html);
    return items.map(it => it.price);
  }

  if (sourceId === "tutti") {
    const items = extractTuttiItems(html);
    return items.map(it => it.price);
  }

  // Try JSON-LD structured product/offer data first
  const ldPrices = extractJsonLdPrices(html);
  prices.push(...ldPrices);

  if (sourceId === "ricardo") {
    const ricJsonRegex = /"(?:buyNowPrice|currentPrice|startPrice)"\s*:\s*(\d+(?:\.\d+)?)/gi;
    let m;
    while ((m = ricJsonRegex.exec(html)) !== null) {
      const val = parsePriceText(m[1]);
      if (val !== null) prices.push(val);
    }
  } else if (sourceId === "toppreise") {
    const tpRegex = /(?:CHF|Fr\.)\s*(\d{1,5}(?:['’.,]\d{2,3})*)/gi;
    let m;
    while ((m = tpRegex.exec(html)) !== null) {
      const val = parsePriceText(m[1]);
      if (val !== null) prices.push(val);
    }
  } else if (sourceId === "digitec") {
    const digJsonRegex = /"amountIncl"\s*:\s*(\d+(?:\.\d+)?)/gi;
    let m;
    while ((m = digJsonRegex.exec(html)) !== null) {
      const val = parsePriceText(m[1]);
      if (val !== null) prices.push(val);
    }
    const digChfRegex = /(?:CHF|Fr\.)\s*(\d{1,5}(?:['’.,]\d{2}|['’.,]–|\.--)?)/gi;
    while ((m = digChfRegex.exec(html)) !== null) {
      const val = parsePriceText(m[1]);
      if (val !== null) prices.push(val);
    }
  }

  return prices.slice(0, 30);
}

async function scrapeViaBackgroundTab(url, sourceId, keepTabsOpen = false, query = "") {
  const api = getBrowserApi();
  if (!api || !api.tabs || !api.scripting) {
    return { prices: [], loginRequired: false };
  }
  let tab = null;
  try {
    tab = await api.tabs.create({ url: url, active: false });
    await new Promise(resolve => {
      const timeout = setTimeout(() => {
        api.tabs.onUpdated.removeListener(listener);
        resolve();
      }, 5000);
      function listener(tabId, info) {
        if (tabId === tab.id && info.status === "complete") {
          clearTimeout(timeout);
          api.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      }
      api.tabs.onUpdated.addListener(listener);
    });

    // Wait standard 1200ms for DOM ready / client hydration
    await new Promise(r => setTimeout(r, 1200));

    if (sourceId === "tutti" && query) {
      try {
        console.log(`[OccAIsion] [tutti] Fülle Suchmaske für '${query}' auf ${url} aus...`);
        const searchAction = await api.scripting.executeScript({
          target: { tabId: tab.id },
          args: [query],
          func: async (q) => {
            const curUrl = location.href || "";
            if (curUrl.includes("/q/") || curUrl.includes("/suche")) {
              return { status: "already_on_search_page", url: curUrl };
            }

            const input = document.querySelector(
              'input[data-testid="search-field"], input[data-e2e-testid="search-field"], input[placeholder*="suchst du"]'
            );
            if (!input) {
              return { status: "no_input_found", url: curUrl };
            }

            input.focus();
            const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
            if (nativeSetter) {
              nativeSetter.call(input, q);
            } else {
              input.value = q;
            }
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new Event("change", { bubbles: true }));

            // Wait 250ms for React/MUI Autocomplete state update
            await new Promise(r => setTimeout(r, 250));

            const form = input.closest("form") || input.form;
            const submitBtn = (form ? form.querySelector('button[type="submit"]') : null) ||
                              document.querySelector('form button[type="submit"], button[aria-label="Suchen"], button[type="submit"][aria-label="Suchen"]');
            if (submitBtn) {
              submitBtn.focus();
              submitBtn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
              submitBtn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
              submitBtn.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true }));
              submitBtn.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
              submitBtn.click();
            }

            // Also dispatch Enter on input
            input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
            input.dispatchEvent(new KeyboardEvent("keypress", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
            input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));

            if (form && typeof form.requestSubmit === "function") {
              try {
                form.requestSubmit(submitBtn || undefined);
              } catch (_) {
                try {
                  form.requestSubmit();
                } catch (_) {}
              }
            }

            return { status: "submitted", query: q, inputFound: true, buttonFound: Boolean(submitBtn) };
          },
        });

        console.log("[OccAIsion] [tutti] Suchmaske-Aktion Ergebnis:", searchAction?.[0]?.result);

        // Wait for results to render or navigate (poll up to 8s)
        const startWait = Date.now();
        let navigatedToSearch = false;
        while (Date.now() - startWait < 8000) {
          await new Promise(r => setTimeout(r, 600));
          try {
            const checkRes = await api.scripting.executeScript({
              target: { tabId: tab.id },
              func: () => {
                const cur = location.href || "";
                const isSearch = cur.includes("/q/") || cur.includes("/suche");
                const count = isSearch ? document.querySelectorAll('[data-private-srp-listing-item-id]').length : 0;
                const hasNoResults = isSearch && /keine inserate|keine treffer|0 inserate|keine ergebnisse/i.test(document.body ? document.body.innerText : "");
                return { isSearch, count, hasNoResults, url: cur };
              },
            });
            if (checkRes && checkRes[0] && checkRes[0].result) {
              const res = checkRes[0].result;
              if (res.isSearch) {
                console.log(`[OccAIsion] [tutti] Suchergebnisseite erfolgreich geladen: ${res.url} (${res.count} Treffer, keineTreffer=${res.hasNoResults})`);
                navigatedToSearch = true;
                if (res.count === 0 && !res.hasNoResults) {
                  await new Promise(r => setTimeout(r, 600));
                }
                break;
              }
            }
          } catch (_) {}
        }
        if (!navigatedToSearch) {
          console.warn("[OccAIsion] [tutti] Konnte Suchergebnisseite nach 8s nicht erreichen (Tab verbleibt möglicherweise auf Startseite).");
        }
      } catch (tuttiSearchErr) {
        console.warn("[OccAIsion] [tutti] Fehler beim Ausfüllen der Suchmaske:", tuttiSearchErr);
      }
    }

    let pageData = null;
    try {
      const results = await api.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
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
        },
      });

      if (results && results[0] && results[0].result) {
        pageData = results[0].result;
      }
    } catch (scriptErr) {
      console.warn(`[OccAIsion] Tab-Scripting fehlgeschlagen (${scriptErr.message}). Versuche content.js Message-Fallback...`);
      if (api.tabs && api.tabs.sendMessage) {
        try {
          pageData = await api.tabs.sendMessage(tab.id, { action: "EXTRACT_PAGE_DATA" });
        } catch (_) {}
      }
    }

    if (pageData) {
      const { html, currentUrl, priceNodes } = pageData;
      if (sourceId === "ebay_de_sold" && isEbayLoginRequired(html, currentUrl)) {
        return { prices: [], loginRequired: true };
      }
      if (sourceId === "ebay_de_sold") {
        const ebayItems = extractEbayItemsFromHtml(html);
        if (ebayItems.length > 0) {
          return { prices: ebayItems.map(it => it.price), ebayItems, loginRequired: false };
        }
      }
      if (sourceId === "kleinanzeigen") {
        const kaItems = extractKleinanzeigenItems(html);
        if (kaItems.length > 0) {
          return { prices: kaItems.map(it => it.price), kleinanzeigenItems: kaItems, loginRequired: false };
        }
      }
      if (sourceId === "idealo") {
        const idealoItems = extractIdealoItems(html, priceNodes, pageData.idealoCards || []);
        if (idealoItems.length > 0) {
          return { prices: [idealoItems[0].price], idealoItems, loginRequired: false };
        }
        if (priceNodes && priceNodes.length > 0) {
          const p = parsePriceText(priceNodes[0]);
          if (p !== null) {
            const fallbackItem = [{
              title: "Idealo Top-Ergebnis",
              condition: "Neu (Bestpreis)",
              price: p,
              rawPrice: priceNodes[0],
            }];
            return { prices: [p], idealoItems: fallbackItem, loginRequired: false };
          }
        }
        return { prices: [], idealoItems: [], loginRequired: false };
      }
      if (sourceId === "toppreise") {
        const toppreiseItems = extractToppreiseItems(html, priceNodes, pageData.toppreiseCards || []);
        if (toppreiseItems.length > 0) {
          return { prices: [toppreiseItems[0].price], toppreiseItems, loginRequired: false };
        }
        if (priceNodes && priceNodes.length > 0) {
          const p = parsePriceText(priceNodes[0]);
          if (p !== null) {
            const fallbackItem = [{
              title: "Toppreise Top-Ergebnis",
              condition: "Neu (Bestpreis)",
              price: p,
              rawPrice: priceNodes[0],
            }];
            return { prices: [p], toppreiseItems: fallbackItem, loginRequired: false };
          }
        }
        return { prices: [], toppreiseItems: [], loginRequired: false };
      }
      if (sourceId === "digitec") {
        const digitecItems = extractDigitecItems(html, priceNodes, pageData.digitecCards || []);
        if (digitecItems.length > 0) {
          return { prices: [digitecItems[0].price], digitecItems, loginRequired: false };
        }
        if (priceNodes && priceNodes.length > 0) {
          const p = parsePriceText(priceNodes[0]);
          if (p !== null) {
            const fallbackItem = [{
              title: "Galaxus Top-Ergebnis",
              condition: "Neu (Bestpreis)",
              price: p,
              rawPrice: priceNodes[0],
            }];
            return { prices: [p], digitecItems: fallbackItem, loginRequired: false };
          }
        }
        return { prices: [], digitecItems: [], loginRequired: false };
      }
      if (sourceId === "ricardo") {
        const ricardoItems = extractRicardoItems(html, priceNodes, pageData.ricardoCards || []);
        if (ricardoItems.length > 0) {
          return { prices: ricardoItems.map(it => it.price), ricardoItems, loginRequired: false };
        }
        if (priceNodes && priceNodes.length > 0) {
          const domPrices = [];
          for (const txt of priceNodes) {
            const p = parsePriceText(txt);
            if (p !== null && p > 0) domPrices.push(p);
          }
          if (domPrices.length > 0) {
            return { prices: domPrices.slice(0, 30), loginRequired: false };
          }
        }
        return { prices: [], ricardoItems: [], loginRequired: false };
      }
      if (sourceId === "tutti") {
        const isSearchPage = (currentUrl || "").includes("/q/") || (currentUrl || "").includes("/suche");
        if (!isSearchPage) {
          console.warn(`[OccAIsion] [tutti] Nicht auf Suchergebnisseite (${currentUrl}), ignoriere Startseiten-Karten.`);
          return { prices: [], tuttiItems: [], finalUrl: currentUrl, loginRequired: false };
        }
        const tuttiItems = extractTuttiItems(html, priceNodes, pageData.tuttiCards || []);
        if (tuttiItems.length > 0) {
          return { prices: tuttiItems.map(it => it.price), tuttiItems, finalUrl: currentUrl, loginRequired: false };
        }
        if (priceNodes && priceNodes.length > 0) {
          const domPrices = [];
          for (const txt of priceNodes) {
            const p = parsePriceText(txt);
            if (p !== null && p > 0) domPrices.push(p);
          }
          if (domPrices.length > 0) {
            return { prices: domPrices.slice(0, 30), finalUrl: currentUrl, loginRequired: false };
          }
        }
        return { prices: [], tuttiItems: [], finalUrl: currentUrl, loginRequired: false };
      }
      const extracted = extractPricesFromHtml(sourceId, html);
      if (extracted.length > 0) {
        return { prices: extracted, loginRequired: false };
      }
      const domPrices = [];
      for (const txt of priceNodes || []) {
        const p = parsePriceText(txt);
        if (p !== null) domPrices.push(p);
      }
      if (
        sourceId === "ebay_de_sold" &&
        domPrices.length === 0 &&
        html.includes("signin.ebay.de")
      ) {
        return { prices: [], loginRequired: true };
      }
      return { prices: domPrices.slice(0, 30), loginRequired: false };
    }
  } catch (err) {
    console.warn(`[OccAIsion] Tab fallback failed for ${sourceId}:`, err);
  } finally {
    if (!keepTabsOpen && tab && tab.id !== undefined) {
      try {
        await api.tabs.remove(tab.id);
      } catch (_) {}
    } else if (keepTabsOpen && tab && tab.id !== undefined) {
      console.log(`[OccAIsion] [Debug] Tab #${tab.id} für ${sourceId} bleibt geöffnet (${url})`);
    }
  }
  return { prices: [], loginRequired: false };
}

async function scrapeSourceHybrid(sourceConfig, query, eurToChfRate = 0.94, keepTabsOpen = false) {
  let url = sourceConfig.url;
  let prices = [];
  let method = "fetch";
  let loginRequired = false;
  let ebayItems = [];
  let kleinanzeigenItems = [];
  let idealoItems = [];
  let toppreiseItems = [];
  let digitecItems = [];
  let ricardoItems = [];
  let tuttiItems = [];

  const TAB_ONLY_SOURCES = new Set(["digitec", "ricardo", "tutti"]);
  console.log(`[OccAIsion] [${sourceConfig.id}] Starte Abfrage: ${url}`);

  // Step 1: Fast background fetch() with 5s timeout (skipped for client-rendered SPA sources like Idealo)
  if (!TAB_ONLY_SOURCES.has(sourceConfig.id)) {
    try {
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
      try {
        const resp = await fetch(url, {
          credentials: "include",
          signal: controller ? controller.signal : undefined,
          headers: {
            "Accept-Language": "de-DE,de;q=0.9,en-US;q=0.8",
          },
        });
        if (resp.ok) {
          const html = await resp.text();
          if (sourceConfig.id === "ebay_de_sold" && isEbayLoginRequired(html, resp.url)) {
            loginRequired = true;
            console.warn(
              `[OccAIsion] [${sourceConfig.id}] fetch() wurde auf eBay-Login umgeleitet (${resp.url}). Prüfe Tab-Fallback...`
            );
          } else {
            if (sourceConfig.id === "ebay_de_sold") {
              ebayItems = extractEbayItemsFromHtml(html);
              prices = ebayItems.map(it => it.price);
            } else if (sourceConfig.id === "kleinanzeigen") {
              kleinanzeigenItems = extractKleinanzeigenItems(html);
              prices = kleinanzeigenItems.map(it => it.price);
            } else if (sourceConfig.id === "idealo") {
              idealoItems = extractIdealoItems(html);
              prices = idealoItems.map(it => it.price);
            } else if (sourceConfig.id === "toppreise") {
              toppreiseItems = extractToppreiseItems(html);
              prices = toppreiseItems.map(it => it.price);
            } else {
              prices = extractPricesFromHtml(sourceConfig.id, html);
            }
            console.log(
              `[OccAIsion] [${sourceConfig.id}] fetch() HTTP ${resp.status} (${html.length} Zeichen) -> ${prices.length} Preise extrahiert`
            );
          }
        } else {
          console.warn(`[OccAIsion] [${sourceConfig.id}] fetch() lieferte HTTP ${resp.status}`);
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch (err) {
      console.warn(`[OccAIsion] [${sourceConfig.id}] Direct fetch fehlgeschlagen (${err.message}), nutze Tab-Fallback...`);
    }
  } else {
    console.log(`[OccAIsion] [${sourceConfig.id}] Überspringe fetch() (Client-SPA / Tab-Only Modus) -> nutze Browser-Tab...`);
  }

  // Step 2: Fallback to inactive background tab if fetch returned 0 prices (or for tab-only sources)
  if (prices.length === 0) {
    method = "tab";
    console.log(`[OccAIsion] [${sourceConfig.id}] Starte Hintergrund-Tab Fallback...`);
    const tabRes = await scrapeViaBackgroundTab(url, sourceConfig.id, keepTabsOpen, query);
    prices = tabRes.prices || [];
    if (tabRes.ebayItems && tabRes.ebayItems.length > 0) {
      ebayItems = tabRes.ebayItems;
    }
    if (tabRes.kleinanzeigenItems && tabRes.kleinanzeigenItems.length > 0) {
      kleinanzeigenItems = tabRes.kleinanzeigenItems;
    }
    if (tabRes.idealoItems && tabRes.idealoItems.length > 0) {
      idealoItems = tabRes.idealoItems;
    }
    if (tabRes.toppreiseItems && tabRes.toppreiseItems.length > 0) {
      toppreiseItems = tabRes.toppreiseItems;
    }
    if (tabRes.digitecItems && tabRes.digitecItems.length > 0) {
      digitecItems = tabRes.digitecItems;
    }
    if (tabRes.ricardoItems && tabRes.ricardoItems.length > 0) {
      ricardoItems = tabRes.ricardoItems;
    }
    if (tabRes.tuttiItems && tabRes.tuttiItems.length > 0) {
      tuttiItems = tabRes.tuttiItems;
    }
    if (tabRes.finalUrl && (tabRes.finalUrl.includes("/q/") || tabRes.finalUrl.includes("tutti.ch"))) {
      url = tabRes.finalUrl;
    }
    if (tabRes.loginRequired) {
      loginRequired = true;
    }
    console.log(`[OccAIsion] [${sourceConfig.id}] Hintergrund-Tab Ergebnis -> ${prices.length} Preise extrahiert (loginRequired=${loginRequired})`);
  } else if (keepTabsOpen) {
    // If keepTabsOpen is active and fetch succeeded, open the tab for inspection
    const api = getBrowserApi();
    if (api && api.tabs && api.tabs.create) {
      try {
        const tab = await api.tabs.create({ url, active: false });
        console.log(`[OccAIsion] [Debug] Tab #${tab.id} für ${sourceConfig.id} geöffnet zur Inspektion (${url})`);
      } catch (e) {
        console.warn(`[OccAIsion] Konnte Debug-Tab für ${sourceConfig.id} nicht öffnen:`, e);
      }
    }
  }

  const extra = {};
  if (prices.length === 0 && loginRequired) {
    extra.login_required = true;
    extra.error = "Login auf ebay.de erforderlich (bitte in Firefox auf ebay.de einloggen)";
    console.warn(
      `⚠️ [OccAIsion] [${sourceConfig.id}] eBay erfordert einen Login für verkaufte Artikel! Bitte in Firefox auf https://www.ebay.de einloggen.`
    );
  }

  if (sourceConfig.id === "ebay_de_sold") {
    if (ebayItems && ebayItems.length > 0) {
      extra.items = ebayItems;
      logExtractedItems("ebay_de_sold", "verkaufte Artikel", ebayItems, "€");
    }
  } else if (sourceConfig.id === "kleinanzeigen") {
    if (kleinanzeigenItems && kleinanzeigenItems.length > 0) {
      extra.items = kleinanzeigenItems;
      logExtractedItems("kleinanzeigen", "Kleinanzeigen-Artikel", kleinanzeigenItems, "€");
    }
    extra.query = query || "";
  } else if (sourceConfig.id === "idealo") {
    if (idealoItems && idealoItems.length > 0) {
      extra.items = idealoItems;
      logExtractedItems("idealo", "Idealo Neupreis", idealoItems, "€", true);
      const matched = selectBestMatchingItem(idealoItems, query);
      extra.confidence = matched ? calculateTokenOverlap(query, matched.title || "") : 1.0;
      prices = matched ? [matched.price] : [idealoItems[0].price];
    }
  } else if (sourceConfig.id === "toppreise") {
    if (toppreiseItems && toppreiseItems.length > 0) {
      extra.items = toppreiseItems;
      logExtractedItems("toppreise", "Toppreise Neupreis", toppreiseItems, "CHF", true);
      const matched = selectBestMatchingItem(toppreiseItems, query);
      extra.confidence = matched ? calculateTokenOverlap(query, matched.title || "") : 1.0;
      prices = matched ? [matched.price] : [toppreiseItems[0].price];
    }
  } else if (sourceConfig.id === "digitec") {
    if (digitecItems && digitecItems.length > 0) {
      extra.items = digitecItems;
      logExtractedItems("digitec", "Galaxus/Digitec Neupreis", digitecItems, "CHF", true);
      const matched = selectBestMatchingItem(digitecItems, query);
      extra.confidence = matched ? calculateTokenOverlap(query, matched.title || "") : 1.0;
      prices = matched ? [matched.price] : [digitecItems[0].price];
    }
  } else if (sourceConfig.id === "ricardo") {
    if (ricardoItems && ricardoItems.length > 0) {
      extra.items = ricardoItems;
      logExtractedItems("ricardo", "Ricardo-Angebote", ricardoItems, "CHF");
    }
  } else if (sourceConfig.id === "tutti") {
    if (tuttiItems && tuttiItems.length > 0) {
      extra.items = tuttiItems;
      logExtractedItems("tutti", "Tutti.ch Inserate", tuttiItems, "CHF");
    }
  }

  const stats = computeSourceStats(sourceConfig, prices, url, method, eurToChfRate, extra);
  console.log(
    `[OccAIsion] [${sourceConfig.id}] Fertig (${method}): ${stats.sample_count} Treffer, Median=${stats.median_price} ${stats.currency}` +
      (stats.login_required ? " [LOGIN ERFORDERLICH]" : "")
  );
  return stats;
}

const activeScrapePromises = new Map();

async function runDeduplicatedScrape(requestId, query, eurToChfRate = 0.94, enabledSources = null, keepTabsOpen = false) {
  const sourcesKey = Array.isArray(enabledSources) ? enabledSources.slice().sort().join(",") : "all";
  const key = requestId ? `${requestId}_${sourcesKey}_keep_${keepTabsOpen}` : `q_${query}_${sourcesKey}_keep_${keepTabsOpen}`;
  if (activeScrapePromises.has(key)) {
    return activeScrapePromises.get(key);
  }

  const p = (async () => {
    console.log(`[OccAIsion] === Starte Preisrecherche (${key}) für '${query}' (enabled: ${sourcesKey}, keepTabs: ${keepTabsOpen}) ===`);
    const result = await scrapeAllPriceSources(query, eurToChfRate, enabledSources, keepTabsOpen);
    console.log(`[OccAIsion] === Preisrecherche abgeschlossen (${key}) ===`, result);
    return result;
  })();

  activeScrapePromises.set(key, p);
  try {
    return await p;
  } finally {
    setTimeout(() => activeScrapePromises.delete(key), 15000);
  }
}

async function scrapeAllPriceSources(query, eurToChfRate = 0.94, enabledSources = null, keepTabsOpen = false) {
  const links = buildVerificationLinks(query);
  let sourceConfigs = [
    {
      id: "ebay_de_sold",
      label: "eBay DE (Gebraucht & Beendet)",
      currency: "EUR",
      url: links.ebay_sold_url,
    },
    {
      id: "kleinanzeigen",
      label: "Kleinanzeigen.de Suche",
      currency: "EUR",
      url: links.kleinanzeigen_search_url,
    },
    {
      id: "idealo",
      label: "Idealo.de Neupreis",
      currency: "EUR",
      url: links.idealo_url,
    },
    {
      id: "ricardo",
      label: "Ricardo.ch Suche",
      currency: "CHF",
      url: links.ricardo_search_url,
    },
    {
      id: "toppreise",
      label: "Toppreise.ch Neupreis",
      currency: "CHF",
      url: links.toppreise_url,
    },
    {
      id: "digitec",
      label: "Digitec/Galaxus Suche",
      currency: "CHF",
      url: links.digitec_url,
    },
    {
      id: "tutti",
      label: "Tutti.ch Suche",
      currency: "CHF",
      url: links.tutti_search_url || "https://www.tutti.ch/de",
    },
  ];

  if (Array.isArray(enabledSources)) {
    sourceConfigs = sourceConfigs.filter(cfg => enabledSources.includes(cfg.id));
  }

  const settled = await Promise.allSettled(
    sourceConfigs.map(cfg => scrapeSourceHybrid(cfg, query, eurToChfRate, keepTabsOpen))
  );

  const sourcesMap = {};
  for (let i = 0; i < sourceConfigs.length; i++) {
    const cfg = sourceConfigs[i];
    const outcome = settled[i];
    if (outcome.status === "fulfilled") {
      const r = outcome.value;
      sourcesMap[r.source_id || cfg.id] = r;
    } else {
      console.warn(`[OccAIsion] [${cfg.id}] Scraping fehlgeschlagen:`, outcome.reason);
      const errMsg =
        outcome.reason && outcome.reason.message
          ? outcome.reason.message
          : String(outcome.reason || "Unbekannter Fehler");
      sourcesMap[cfg.id] = {
        source_id: cfg.id,
        label: cfg.label,
        currency: cfg.currency,
        url: cfg.url,
        prices_raw: [],
        prices_chf: [],
        count: 0,
        stats: null,
        method: "error",
        error: errMsg,
      };
    }
  }

  if (sourcesMap.tutti && sourcesMap.tutti.url) {
    links.tutti_search_url = sourcesMap.tutti.url;
  }

  return {
    ok: true,
    query: query,
    sources: sourcesMap,
    verification_links: links,
  };
}

if (browserApi && browserApi.runtime && browserApi.runtime.onMessage) {
  browserApi.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "SET_AUTH_TOKEN") {
      getBackendBase().then(backendBase => {
        if (!isDashboardSender(sender, backendBase)) {
          sendResponse({ ok: false, error: "Forbidden sender origin" });
          return;
        }
        cachedAuthToken = request.token || null;
        if (browserApi && browserApi.storage && browserApi.storage.local && request.token) {
          browserApi.storage.local.set({ occaision_auth_token: request.token });
        }
        sendResponse({ ok: true });
      });
      return true;
    }

    if (request.action === "LIST_DRAFTS") {
      Promise.all([getBackendBase(), getAuthHeaders()]).then(([backendBase, headers]) => {
        fetch(`${backendBase}/api/drafts`, { headers })
          .then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
          })
          .then(drafts => sendResponse({ ok: true, drafts }))
          .catch(err => {
            const isAuth = String(err.message).includes("401");
            sendResponse({ ok: false, error: err.message, unauthorized: isAuth });
          });
      });
      return true;
    }

    if (request.action === "GET_DRAFT") {
      Promise.all([getBackendBase(), getAuthHeaders()]).then(([backendBase, headers]) => {
        fetch(`${backendBase}/api/drafts/${encodeURIComponent(request.draftId)}`, { headers })
          .then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
          })
          .then(draft => sendResponse({ ok: true, draft }))
          .catch(err => {
            const isAuth = String(err.message).includes("401");
            sendResponse({ ok: false, error: err.message, unauthorized: isAuth });
          });
      });
      return true;
    }

    if (request.action === "FETCH_DRAFT_IMAGES") {
      Promise.all([getBackendBase(), getAuthHeaders()]).then(([backendBase, headers]) => {
        fetch(`${backendBase}/api/drafts/${encodeURIComponent(request.draftId)}`, { headers })
          .then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
          })
          .then(async draft => {
            const imagePayloads = [];
            for (const img of draft.images || []) {
              const imgUrl = `${backendBase}/api/drafts/${encodeURIComponent(draft.id)}/images/${encodeURIComponent(img.id)}/active`;
              const imgRes = await fetch(imgUrl, { headers });
              if (!imgRes.ok) continue;
              const buf = await imgRes.arrayBuffer();
              const dataUrl = arrayBufferToBase64DataUrl(buf, "image/jpeg");
              imagePayloads.push({
                id: img.id,
                filename: `${img.id}_${img.active_mode}.jpg`,
                mimeType: "image/jpeg",
                dataUrl: dataUrl,
              });
            }
            sendResponse({ ok: true, images: imagePayloads });
          })
          .catch(err => sendResponse({ ok: false, error: err.message }));
      });
      return true;
    }

    if (request.action === "FETCH_EXTERNAL_IMAGE") {
      const url = request.url;
      if (!isAllowedExternalImageUrl(url)) {
        sendResponse({ ok: false, error: "External image URL not allowlisted" });
        return true;
      }
      fetch(url)
        .then(async res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const contentType = (res.headers.get("content-type") || "").toLowerCase();
          if (!contentType.startsWith("image/")) {
            throw new Error(`Unexpected content-type: ${contentType || "unknown"}`);
          }
          const buf = await res.arrayBuffer();
          if (buf.byteLength > MAX_EXTERNAL_IMAGE_BYTES) {
            throw new Error("External image exceeds maximum allowed size");
          }
          const dataUrl = arrayBufferToBase64DataUrl(buf, contentType.split(";")[0]);
          sendResponse({
            ok: true,
            dataUrl,
            mimeType: contentType.split(";")[0],
            filename: request.filename || "standardbild_katalog.jpg"
          });
        })
        .catch(err => {
          console.warn("[OccAIsion] Error fetching external image:", err);
          sendResponse({ ok: false, error: err.message });
        });
      return true;
    }

    if (request.action === "SCRAPE_ALL_PRICE_SOURCES") {
      getBackendBase().then(backendBase => {
        if (!isDashboardSender(sender, backendBase)) {
          sendResponse({ ok: false, error: "Forbidden sender origin" });
          return;
        }
        runDeduplicatedScrape(
          request.requestId || "",
          request.query || "",
          request.eurToChfRate || 0.94,
          request.enabledSources || null,
          Boolean(request.keepTabsOpen)
        )
          .then(res => sendResponse(res))
          .catch(err => sendResponse({ ok: false, error: err.message }));
      });
      return true;
    }

    return false;
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    getBackendBase,
    isDashboardSender,
    isAllowedExternalImageUrl,
    arrayBufferToBase64DataUrl,
    buildVerificationLinks,
    parsePriceText,
    isEbayLoginRequired,
    extractPricesFromHtml,
    extractEbayItemsFromHtml,
    extractKleinanzeigenItems,
    extractIdealoItems,
    extractToppreiseItems,
    extractDigitecItems,
    extractRicardoItems,
    extractTuttiItems,
    logExtractedItems,
    calculateTokenOverlap,
    selectBestMatchingItem,
    computeSourceStats,
    scrapeViaBackgroundTab,
    scrapeSourceHybrid,
    scrapeAllPriceSources,
  };
}
