// OccAIsion Frontend <-> Extension Price Scraper Bridge

function detectExtension(timeoutMs = 600) {
  if (typeof document !== "undefined" && document.documentElement && document.documentElement.dataset && document.documentElement.dataset.occaisionExtension === "installed") {
    return Promise.resolve(true);
  }
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let settled = false;
    function finish(found) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener("message", onPong);
      resolve(found);
    }
    function onPong(event) {
      if (!event || !event.data) return;
      let msg = event.data;
      if (typeof msg === "string") {
        try {
          msg = JSON.parse(msg);
        } catch (_) {
          return;
        }
      }
      if (msg && msg.type === "OCCAISION_PONG") {
        finish(true);
      }
    }
    const timer = setTimeout(() => finish(false), timeoutMs);
    window.addEventListener("message", onPong);
    try {
      const targetOrigin = (window.location && window.location.origin && window.location.origin !== "null")
        ? window.location.origin
        : "*";
      window.postMessage(JSON.stringify({ type: "OCCAISION_PING" }), targetOrigin);
    } catch (_) {
      finish(false);
    }
  });
}

async function scrapePricesViaExtension() {
  if (!currentDraft) {
    await ensureDraft();
  }
  if (!currentDraft) return;
  syncDraftFromForm();

  const query = (
    (productNameEl && productNameEl.value.trim()) ||
    currentDraft.identified_product ||
    userNotesEl.value.trim() ||
    ""
  ).trim();

  if (!query) {
    showToast("Bitte gib zuerst oben einen Produktnamen / Modell für die Preisrecherche ein.", "warning");
    if (productNameEl) productNameEl.focus();
    return;
  }

  const rate = (systemConfig && systemConfig.eur_to_chf_rate) || 0.94;
  const reqId = `scrape_${Date.now()}`;

  const enabledSources = getEnabledPriceSources();
  if (btnScrapeExtension) btnScrapeExtension.disabled = true;
  if (analyzeSpinner) {
    analyzeSpinner.textContent = `🔍 Frage ${enabledSources.length} Preisquellen über Firefox-Extension ab für '${query}'...`;
    analyzeSpinner.classList.remove("hidden");
  }

  try {
    const extResult = await new Promise((resolve, reject) => {
      let settled = false;

      function finish(ok, dataOrErr) {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        window.removeEventListener("message", onMsg);
        if (ok) resolve(dataOrErr);
        else reject(dataOrErr);
      }

      const timeout = setTimeout(() => {
        finish(
          false,
          new Error(
            "Keine Antwort von der OccAIsion Firefox-Extension erhalten. " +
              "Bitte stelle sicher, dass die Extension in Firefox geladen ist, klicke einmal auf das OccAIsion Icon in der Firefox-Toolbar (um die Berechtigungen freizugeben) und lade das Dashboard neu (F5)."
          )
        );
      }, 35000);

      function onMsg(event) {
        if (!event || !event.data) return;
        let msg = event.data;
        if (typeof msg === "string") {
          try {
            msg = JSON.parse(msg);
          } catch (_) {
            return;
          }
        }
        if (
          msg &&
          msg.type === "OCCAISION_SCRAPE_PRICES_RESULT" &&
          msg.requestId === reqId
        ) {
          if (msg.ok) {
            finish(true, msg);
          } else {
            finish(false, new Error(msg.error || "Extension-Fehler bei der Preisrecherche"));
          }
        }
      }

      const keepTabsOpen = Boolean(settings && settings.keep_tabs_open_after_search);
      const targetOrigin = (window.location && window.location.origin && window.location.origin !== "null")
        ? window.location.origin
        : "*";
      window.addEventListener("message", onMsg);
      window.postMessage(
        JSON.stringify({
          type: "OCCAISION_SCRAPE_PRICES",
          requestId: reqId,
          query: query,
          eurToChfRate: rate,
          enabledSources: enabledSources,
          keepTabsOpen: keepTabsOpen,
        }),
        targetOrigin
      );
    });

    if (!currentDraft.price_analysis) {
      currentDraft.price_analysis = {};
    }
    const sources = extResult.sources || {};
    currentDraft.price_analysis.market_sources = sources;
    currentDraft.price_analysis.prices_fetched_via_extension = true;

    if (sources.ebay_de_sold) {
      const eb = sources.ebay_de_sold;
      currentDraft.price_analysis.ebay_stats = {
        query: query,
        sample_count: eb.sample_count || 0,
        min_eur: eb.min_price ?? null,
        max_eur: eb.max_price ?? null,
        median_eur: eb.median_price ?? null,
        median_chf: eb.median_chf ?? null,
        exchange_rate: rate,
      };

      if (eb.items && eb.items.length > 0) {
        console.group(`[OccAIsion] [Dashboard] eBay DE extrahierte Artikel (${eb.items.length} Treffer):`);
        eb.items.forEach((it, idx) => {
          console.log(`  #${idx + 1}: ${it.price} € | [${it.condition}] | "${it.title}"`);
        });
        console.groupEnd();
        if (typeof console.table === "function") {
          try {
            console.table(
              eb.items.map((it, idx) => ({
                "#": idx + 1,
                "Preis (€)": it.price,
                "Zustand": it.condition,
                "Titel": it.title,
              }))
            );
          } catch (_) {}
        }
      }
    } else {
      currentDraft.price_analysis.ebay_stats = null;
    }

    if (sources.kleinanzeigen && sources.kleinanzeigen.items && sources.kleinanzeigen.items.length > 0) {
      const ka = sources.kleinanzeigen;
      console.group(`[OccAIsion] [Dashboard] Kleinanzeigen extrahierte Artikel (${ka.items.length} Treffer):`);
      ka.items.forEach((it, idx) => {
        console.log(`  #${idx + 1}: ${it.price} € | Zustand: [${it.condition || "Gebraucht"}] | "${it.title}"`);
      });
      console.groupEnd();
      if (typeof console.table === "function") {
        try {
          console.table(
            ka.items.map((it, idx) => ({
              "#": idx + 1,
              "Preis (€)": it.price,
              "Zustand": it.condition || "Gebraucht",
              "Titel": it.title,
            }))
          );
        } catch (_) {}
      }
    }

    if (sources.idealo && sources.idealo.items && sources.idealo.items.length > 0) {
      const idl = sources.idealo;
      console.group(`[OccAIsion] [Dashboard] Idealo extrahierte Neupreise (${idl.items.length} Treffer):`);
      idl.items.forEach((it, idx) => {
        console.log(`  #${idx + 1}: ${it.price} € | Zustand: [${it.condition || "Neu"}] | "${it.title}"`);
      });
      console.groupEnd();
      if (typeof console.table === "function") {
        try {
          console.table(
            idl.items.map((it, idx) => ({
              "#": idx + 1,
              "Preis (€)": it.price,
              "Zustand": it.condition || "Neu",
              "Titel": it.title,
            }))
          );
        } catch (_) {}
      }
    }

    if (sources.toppreise && sources.toppreise.items && sources.toppreise.items.length > 0) {
      const tp = sources.toppreise;
      console.group(`[OccAIsion] [Dashboard] Toppreise extrahierte Neupreise (${tp.items.length} Treffer):`);
      tp.items.forEach((it, idx) => {
        console.log(`  #${idx + 1}: ${it.price} CHF | Zustand: [${it.condition || "Neu"}] | "${it.title}"`);
      });
      console.groupEnd();
      if (typeof console.table === "function") {
        try {
          console.table(
            tp.items.map((it, idx) => ({
              "#": idx + 1,
              "Preis (CHF)": it.price,
              "Zustand": it.condition || "Neu",
              "Titel": it.title,
            }))
          );
        } catch (_) {}
      }
    }

    if (sources.digitec && sources.digitec.items && sources.digitec.items.length > 0) {
      const dg = sources.digitec;
      console.group(`[OccAIsion] [Dashboard] Galaxus/Digitec extrahierte Neupreise (${dg.items.length} Treffer):`);
      dg.items.forEach((it, idx) => {
        console.log(`  #${idx + 1}: ${it.price} CHF | Zustand: [${it.condition || "Neu"}] | "${it.title}"`);
      });
      console.groupEnd();
      if (typeof console.table === "function") {
        try {
          console.table(
            dg.items.map((it, idx) => ({
              "#": idx + 1,
              "Preis (CHF)": it.price,
              "Zustand": it.condition || "Neu",
              "Titel": it.title,
            }))
          );
        } catch (_) {}
      }
    }

    if (sources.tutti && sources.tutti.items && sources.tutti.items.length > 0) {
      const tut = sources.tutti;
      console.group(`[OccAIsion] [Dashboard] Tutti.ch extrahierte Inserate (${tut.items.length} Treffer):`);
      tut.items.forEach((it, idx) => {
        console.log(`  #${idx + 1}: ${it.price} CHF | "${it.title}"`);
      });
      console.groupEnd();
      if (typeof console.table === "function") {
        try {
          console.table(
            tut.items.map((it, idx) => ({
              "#": idx + 1,
              "Preis (CHF)": it.price,
              "Titel": it.title,
              "URL": it.url,
            }))
          );
        } catch (_) {}
      }
    }

    if (sources.toppreise && sources.toppreise.median_price) {
      currentDraft.price_analysis.ch_new_price_chf = sources.toppreise.median_price;
    } else if (sources.digitec && sources.digitec.median_price) {
      currentDraft.price_analysis.ch_new_price_chf = sources.digitec.median_price;
    }

    if (sources.idealo && sources.idealo.median_price) {
      currentDraft.price_analysis.de_new_price_eur = sources.idealo.median_price;
    }

    if (extResult.verification_links) {
      currentDraft.price_analysis.verification_links = extResult.verification_links;
    }

    currentDraft = await api.updateDraft(currentDraft);
    await loadDrafts();
    populateForm();
  } catch (err) {
    console.error("Extension price scrape failed", err);
    showToast(`Preisrecherche fehlgeschlagen: ${err.message}`, "error");
  } finally {
    if (btnScrapeExtension) btnScrapeExtension.disabled = false;
    if (analyzeSpinner) {
      analyzeSpinner.textContent = "Analysiere Bilder & Marktdaten...";
      analyzeSpinner.classList.add("hidden");
    }
  }
}
