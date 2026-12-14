// Tutti.ch category selector autofill helper
if (typeof setNativeValue === "undefined" && typeof require === "function") {
  Object.assign(globalThis, require("./dom.js"), require("./platforms.js"));
}

// Helper: Navigate and auto-select category on Tutti if match exists, otherwise keep dropdown open for user
async function autoSelectTuttiCategory(suggestion, productTitle) {
  const listingTypeInput = document.querySelector('input[name="listingType"]');
  if (listingTypeInput && listingTypeInput.value && listingTypeInput.value.trim() !== "") {
    return { ok: true, status: "already_selected" };
  }

  // 1. Open category picker if not open
  let popover = document.querySelector('.MuiPopover-root:not(.MuiModal-hidden)');
  if (!popover) {
    const catBtn = Array.from(document.querySelectorAll("button")).find(b =>
      /kategorie\s*wählen/i.test(b.textContent || "")
    );
    if (!catBtn) return { ok: false, status: "button_not_found" };
    catBtn.click();
    await new Promise(r => setTimeout(r, 220));
    popover = document.querySelector('.MuiPopover-root');
  }

  if (!popover) return { ok: false, status: "popover_not_found" };

  const searchText = `${suggestion || ""} ${productTitle || ""}`.toLowerCase();

  function getMenuItems() {
    return Array.from(
      document.querySelectorAll(
        '.MuiPopover-root [role="menuitem"], .MuiPopover-root li, .MuiMenuItem-root'
      )
    ).filter(el => {
      const t = (el.textContent || "").trim();
      return t && t !== "Zurück";
    });
  }

  const TOP_CAT_KEYWORDS = [
    { name: "Elektronik", words: ["elektronik", "computer", "drucker", "scanner", "handy", "telefon", "tv", "audio", "hifi", "foto", "kamera", "tablet", "software", "laserjet"] },
    { name: "Fahrzeuge", words: ["fahrzeug", "auto", "motorrad", "roller", "nutzfahrzeug", "wohnmobil", "boot", "autozubehör", "pkw"] },
    { name: "Immobilien", words: ["immobilie", "wohnung", "haus", "grundstück", "wg", "parkplatz"] },
    { name: "Mode", words: ["mode", "kleidung", "damen", "herren", "schuhe", "uhr", "schmuck", "tasche"] },
    { name: "Zuhause", words: ["zuhause", "haushalt", "möbel", "beleuchtung", "lampe", "deko", "küche", "garten", "handwerk", "werkzeug", "baumaterial"] },
    { name: "Hobbys", words: ["hobby", "tier", "hund", "katze", "sport", "velo", "fahrrad", "ski", "buch", "spiel", "game", "konsole", "musik", "instrument", "film", "sammeln"] },
    { name: "Dienstleistungen", words: ["dienstleistung", "service", "reparatur", "unterricht", "reinigung", "umzug", "job", "stelle"] },
    { name: "Familie", words: ["familie", "baby", "kind", "kinderwagen", "kinderzimmer"] }
  ];

  for (let step = 0; step < 3; step++) {
    if (listingTypeInput && listingTypeInput.value && listingTypeInput.value.trim() !== "") {
      return { ok: true, status: "selected" };
    }

    const items = getMenuItems();
    if (items.length === 0) break;

    const itemTexts = items.map(i => (i.textContent || "").trim());
    const isTopLevel = itemTexts.includes("Elektronik") || itemTexts.includes("Fahrzeuge") || itemTexts.includes("Mode");

    let matchedItem = null;

    if (isTopLevel) {
      for (const cat of TOP_CAT_KEYWORDS) {
        if (cat.words.some(w => searchText.includes(w))) {
          matchedItem = items.find(i => (i.textContent || "").trim() === cat.name);
          if (matchedItem) break;
        }
      }
    } else {
      const parts = (suggestion || "")
        .split(/[>/,]/)
        .map(p => p.trim().toLowerCase())
        .filter(Boolean);

      for (const part of parts) {
        matchedItem = items.find(i => {
          const t = (i.textContent || "").trim().toLowerCase();
          return t === part || t.includes(part) || part.includes(t);
        });
        if (matchedItem) break;
      }

      if (!matchedItem) {
        if (/drucker|scanner|laserjet|toner|patrone|tintenstrahl/i.test(searchText)) {
          matchedItem = items.find(i => /komponenten|zubehör|drucker/i.test(i.textContent || ""));
        } else if (/computer|pc|laptop/i.test(searchText)) {
          matchedItem = items.find(i => /^computer$/i.test((i.textContent || "").trim()));
        }
      }
    }

    if (matchedItem) {
      console.log("[OccAIsion] Tutti Kategorie-Klick:", matchedItem.textContent.trim());
      matchedItem.click();
      await new Promise(r => setTimeout(r, 220));
    } else {
      // Recommended category does not exist at this level: keep dropdown open for user!
      console.log("[OccAIsion] Empfohlene Kategorie nicht gefunden, Dropdown bleibt offen für manuelle Auswahl.");
      return { ok: false, status: "manual_selection_required" };
    }
  }

  const finalCheck = listingTypeInput && listingTypeInput.value && listingTypeInput.value.trim() !== "";
  return { ok: finalCheck, status: finalCheck ? "selected" : "manual_selection_required" };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { autoSelectTuttiCategory };
}
