// Ricardo.ch price & shipping autofill helpers
if (typeof setNativeValue === "undefined" && typeof require === "function") {
  Object.assign(globalThis, require("./dom.js"), require("./platforms.js"));
}

// Helper: Fill Ricardo prices (Startpreis & Sofort-Kaufpreis)
async function fillRicardoPrices(draft, data) {
  function formatPrice(val) {
    if (val === null || val === undefined || val === "") return "";
    const n = Number(val);
    if (isNaN(n)) return String(val);
    return Number.isInteger(n) ? String(n) : n.toFixed(2);
  }

  // 1. Startpreis (Auktion)
  let startPriceInput = document.getElementById("SellingUI.start_price");
  if (!startPriceInput) {
    startPriceInput = document.querySelector(
      'input[id="SellingUI.start_price"], input[id*="start_price" i], input[id*="start-price" i], input[id*="startprice" i], input[name*="start_price" i], input[name*="startPrice" i], input[name*="start-price" i], input[aria-describedby*="start_price" i], input[aria-label*="Startpreis" i], input[data-testid*="start-price" i], input[data-testid*="start_price" i]'
    );
  }
  if (!startPriceInput) {
    const startLabel = Array.from(document.querySelectorAll("label")).find(l =>
      /startpreis|startgebot/i.test(l.textContent || "")
    );
    if (startLabel) {
      if (startLabel.htmlFor) startPriceInput = document.getElementById(startLabel.htmlFor);
      if (!startPriceInput) {
        startPriceInput = startLabel.closest(".MuiFormControl-root, .MuiTextField-root, div")?.querySelector('input[type="number"], input[type="text"]');
      }
    }
  }
  if (!startPriceInput) {
    const formControl = Array.from(document.querySelectorAll(".MuiFormControl-root, .MuiTextField-root")).find(fc =>
      /startpreis|startgebot/i.test(fc.textContent || "")
    );
    if (formControl) {
      startPriceInput = formControl.querySelector('input[type="number"], input[type="text"]');
    }
  }

  // Handle Ricardo Offer Type (auction vs fixed_price)
  if (data && data.priceType === "fixed_price") {
    const fixedPriceTab = Array.from(document.querySelectorAll('button[role="tab"], input[type="radio"], [role="radio"]')).find(el =>
      /fixpreis|sofort-?kauf/i.test(el.textContent || el.value || "")
    );
    if (fixedPriceTab && (!fixedPriceTab.checked && fixedPriceTab.getAttribute('aria-selected') !== 'true')) {
      fixedPriceTab.click();
      await new Promise(r => setTimeout(r, 150));
    }
  }

  if (startPriceInput && data.startPrice !== null && data.startPrice !== undefined && data.priceType !== "fixed_price") {
    setNativeValue(startPriceInput, formatPrice(data.startPrice));
  }

  // 2. Sofort-Kaufpreis (Fixed Price / Buy Now)
  // Check if Sofort-Kauf toggle is present
  const fixedPriceSwitch = document.querySelector('input[type="checkbox"][value="FixedPrice"]');
  const isSwitchChecked = Boolean(
    fixedPriceSwitch && (
      fixedPriceSwitch.checked ||
      (fixedPriceSwitch.closest && fixedPriceSwitch.closest('.MuiSwitch-switchBase')?.classList?.contains('Mui-checked')) ||
      fixedPriceSwitch.parentElement?.classList?.contains('Mui-checked')
    )
  );

  // If Sofort-Kauf is desired and switch is not checked, activate the toggle
  if (fixedPriceSwitch && !isSwitchChecked && data.buyNowPrice && Number(data.buyNowPrice) > 0) {
    fixedPriceSwitch.click();
    await new Promise(r => setTimeout(r, 200));
  }

  // Find Sofort-Kaufpreis input: on Ricardo this has id="price"
  let buynowPriceInput = document.getElementById("price")
    || document.querySelector('input[id="price"], input[aria-describedby*="price-helper-text"]')
    || document.getElementById("SellingUI.buy_now_price")
    || document.getElementById("SellingUI.fixed_price")
    || document.getElementById("SellingUI.buy_now")
    || document.getElementById("SellingUI.buynow_price")
    || document.getElementById("SellingUI.buyItNowPrice");

  if (!buynowPriceInput) {
    const buyNowLabel = Array.from(document.querySelectorAll("label")).find(l =>
      /sofort-?kauf/i.test(l.textContent || "")
    );
    if (buyNowLabel) {
      if (buyNowLabel.htmlFor) buynowPriceInput = document.getElementById(buyNowLabel.htmlFor);
      if (!buynowPriceInput) {
        buynowPriceInput = buyNowLabel.closest(".MuiFormControl-root, .MuiTextField-root, div")?.querySelector('input[type="number"], input[type="text"]');
      }
    }
  }

  if (!buynowPriceInput) {
    buynowPriceInput = document.querySelector(
      'input[id="SellingUI.buy_now_price"], input[id="SellingUI.fixed_price"], input[id*="buy_now" i], input[id*="buynow" i], input[id*="fixed_price" i], input[id*="buy-now" i], input[name*="buyNow" i], input[name*="buy_now" i], input[name*="fixed_price" i], input[name*="buyItNow" i], input[aria-describedby*="buy_now" i], input[aria-describedby*="fixed_price" i], input[aria-label*="sofort" i], input[data-testid*="buy-now" i], input[data-testid*="fixed-price" i]'
    );
  }

  if (buynowPriceInput && data.buyNowPrice !== null && data.buyNowPrice !== undefined) {
    setNativeValue(buynowPriceInput, formatPrice(data.buyNowPrice));
  }
}

// Helper: Configure Ricardo shipping options (Versand & Abholung)
async function fillRicardoShipping(draft) {
  function formatPrice(val) {
    if (val === null || val === undefined || val === "") return "";
    const n = Number(val);
    if (isNaN(n)) return String(val);
    return Number.isInteger(n) ? String(n) : n.toFixed(2);
  }

  const presetId = draft?.ricardo?.shipping_preset_id || "b_post_2kg";
  const isPickupOnly = presetId === "pickup_only";

  const shippingSwitch = document.querySelector('input[type="checkbox"][value="Shipping"]');
  const pickupSwitch = document.querySelector('input[type="checkbox"][value="Pickup"]');

  const isShippingChecked = () => Boolean(
    shippingSwitch && (
      shippingSwitch.checked ||
      (shippingSwitch.closest && shippingSwitch.closest('.MuiSwitch-switchBase')?.classList?.contains('Mui-checked')) ||
      shippingSwitch.parentElement?.classList?.contains('Mui-checked')
    )
  );

  const isPickupChecked = () => Boolean(
    pickupSwitch && (
      pickupSwitch.checked ||
      (pickupSwitch.closest && pickupSwitch.closest('.MuiSwitch-switchBase')?.classList?.contains('Mui-checked')) ||
      pickupSwitch.parentElement?.classList?.contains('Mui-checked')
    )
  );

  // 1. Handle Pickup Only
  if (isPickupOnly) {
    if (shippingSwitch && isShippingChecked()) {
      shippingSwitch.click();
      await new Promise(r => setTimeout(r, 150));
    }
    if (pickupSwitch && !isPickupChecked()) {
      pickupSwitch.click();
      await new Promise(r => setTimeout(r, 150));
    }
    return true;
  }

  // 2. Enable Shipping switch if not enabled
  if (shippingSwitch && !isShippingChecked()) {
    shippingSwitch.click();
    await new Promise(r => setTimeout(r, 250));
  }

  // Ensure Pickup matches pickupAllowed (defaults to true if unspecified)
  const pickupAllowed = draft?.ricardo?.pickup_allowed !== undefined
    ? draft.ricardo.pickup_allowed
    : (draft?.preset_settings?.pickup_allowed !== undefined ? draft.preset_settings.pickup_allowed : true);

  if (pickupSwitch) {
    if (pickupAllowed && !isPickupChecked()) {
      pickupSwitch.click();
      await new Promise(r => setTimeout(r, 100));
    } else if (!pickupAllowed && isPickupChecked()) {
      pickupSwitch.click();
      await new Promise(r => setTimeout(r, 100));
    }
  }

  // 3. Check if standard default (Paket bis 2kg, Economy, 9.00 CHF) is what we need
  const needsNonDefault = presetId !== "b_post_2kg";
  if (!needsNonDefault) {
    // Ricardo's default shipping package is already "Paket, 2kg, Economy, CHF 9.00"
    return true;
  }

  // 4. If we need a non-default preset (e.g. b_post_10kg, b_post_30kg, kleinsendung_100g, kleinsendung_500g):
  // Find and click the "Bearbeiten" button in the shipping section
  const deliverySection = (document.querySelector('.forBloomreach_DeliverySectionTitle')?.closest ? document.querySelector('.forBloomreach_DeliverySectionTitle').closest('.MuiBox-root') : null)
    || (shippingSwitch?.closest ? shippingSwitch.closest('.MuiBox-root')?.parentElement : null);

  const editBtn = Array.from((deliverySection || document).querySelectorAll("button")).find(b =>
    /bearbeiten/i.test(b.textContent || "")
  );

  if (!editBtn) {
    return false;
  }

  editBtn.click();
  await new Promise(r => setTimeout(r, 300));

  // 5. In Dialog 1 ("Versand"): choose "Brief" or "Paket"
  let dialog = document.querySelector('[role="dialog"]');
  if (!dialog) return false;

  const isBrief = presetId.includes("100g") || presetId.includes("500g") || presetId.includes("brief");

  const categoryBtn = Array.from(dialog.querySelectorAll('button[role="checkbox"], button')).find(b => {
    const txt = (b.textContent || "").toLowerCase();
    return isBrief ? txt.includes("brief") : txt.includes("paket");
  });

  if (categoryBtn) {
    categoryBtn.click();
    await new Promise(r => setTimeout(r, 300));
  }

  // 6. In Dialog 2 ("Paket" or "Brief"): choose weight chip & verify cost
  dialog = document.querySelector('[role="dialog"]');
  if (dialog) {
    let targetWeightRegex = null;
    let targetCost = null;

    if (presetId.includes("10kg")) {
      targetWeightRegex = /10\s*kg/i;
      targetCost = 12.00;
    } else if (presetId.includes("30kg")) {
      targetWeightRegex = /30\s*kg/i;
      targetCost = 21.00;
    } else if (presetId.includes("100g")) {
      targetWeightRegex = /100\s*g/i;
      targetCost = 3.00;
    } else if (presetId.includes("500g")) {
      targetWeightRegex = /500\s*g/i;
      targetCost = 3.40;
    } else {
      targetWeightRegex = /2\s*kg/i;
      targetCost = 9.00;
    }

    // Dynamic override from draft shipping presets if provided
    const draftCost = draft?.shipping_presets?.[presetId]?.cost_chf ?? draft?.ricardo?.shipping_cost_chf;
    if (draftCost !== undefined && draftCost !== null) {
      targetCost = Number(draftCost);
    }

    if (targetWeightRegex) {
      const weightChip = Array.from(dialog.querySelectorAll('[role="radio"], .MuiChip-root')).find(c =>
        targetWeightRegex.test(c.textContent || "")
      );
      if (weightChip) {
        weightChip.click();
        await new Promise(r => setTimeout(r, 150));
      }
    }

    // Ensure Economy is selected
    const economyChip = Array.from(dialog.querySelectorAll('[role="radio"], .MuiChip-root')).find(c =>
      /economy/i.test(c.textContent || "")
    );
    if (economyChip && economyChip.getAttribute('aria-checked') === 'false') {
      economyChip.click();
      await new Promise(r => setTimeout(r, 100));
    }

    // Set cost input if present
    const costInput = dialog.querySelector('input#shipping-cost-input, input[id*="shipping-cost" i]');
    if (costInput && targetCost !== null) {
      setNativeValue(costInput, formatPrice(targetCost));
    }

    // Click "Speichern" button
    const saveBtn = Array.from(dialog.querySelectorAll("button")).find(b =>
      /speichern/i.test(b.textContent || "") && !b.disabled
    );
    if (saveBtn) {
      saveBtn.click();
      await new Promise(r => setTimeout(r, 250));
    }
  }

  return true;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { fillRicardoPrices, fillRicardoShipping };
}
