// Shared DOM, React/Next.js value-setter, file-injection, and MUI helpers

const browserApi = new Proxy({}, {
  get: (target, prop) => (typeof browser !== "undefined" ? browser : (typeof chrome !== "undefined" ? chrome : null))?.[prop]
});

// Helper: Convert Data URL to Uint8Array
function dataUrlToUint8Array(dataUrl) {
  const parts = dataUrl.split(",");
  const base64 = parts[1];
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

// React / Next.js Native Value Setter with Xray Vision unwrap
function setNativeValue(element, value) {
  if (!element) return;
  const target = element.wrappedJSObject || element;
  const win = typeof window !== "undefined" ? (window.wrappedJSObject || window) : null;

  let prototype = Object.getPrototypeOf(target);
  let descriptor = Object.getOwnPropertyDescriptor(prototype, "value");

  while (prototype && !descriptor) {
    prototype = Object.getPrototypeOf(prototype);
    if (prototype) {
      descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
    }
  }

  const strVal = value !== null && value !== undefined ? String(value) : "";

  try {
    target.dispatchEvent(new Event("focus", { bubbles: true }));
  } catch (e) {}

  if (target._valueTracker) {
    try {
      target._valueTracker.setValue(strVal === "" ? " " : "");
    } catch (_) {}
  }

  if (descriptor && descriptor.set) {
    descriptor.set.call(target, strVal);
  } else {
    target.value = strVal;
  }

  try {
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    if (element !== target) {
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    }
  } catch (e) {}

  try {
    target.dispatchEvent(new Event("blur", { bubbles: true }));
  } catch (e) {}
}

// Helper: Select an option in a Material-UI Select (combobox + popover)
async function fillMuiSelect(comboboxEl, matchFn) {
  if (!comboboxEl) return false;
  try {
    comboboxEl.focus();
    comboboxEl.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    comboboxEl.click();

    for (let attempt = 0; attempt < 15; attempt++) {
      await new Promise(r => setTimeout(r, 60));
      const options = Array.from(
        document.querySelectorAll(
          '[role="listbox"] [role="option"], .MuiPopover-root [role="option"], .MuiPopover-root li[role="menuitem"], .MuiMenu-list li, .MuiMenuItem-root'
        )
      );
      if (options.length > 0) {
        const match = options.find(matchFn);
        if (match) {
          match.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
          match.click();
          return true;
        }
      }
    }

    // Fallback: close popover if not selected
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
  } catch (e) {
    console.warn("[OccAIsion] Error in fillMuiSelect:", e);
  }
  return false;
}

// Firefox Xray-Safe File Injector for HTMLInputElement and react-dropzone
function injectFilesIntoInput(fileInput, imagePayloads) {
  if (!fileInput || !imagePayloads || imagePayloads.length === 0) return;

  try {
    const dt = typeof DataTransfer !== "undefined" ? new DataTransfer() : { items: { add: () => {} }, files: [] };

    for (const img of imagePayloads) {
      const bytes = dataUrlToUint8Array(img.dataUrl);
      const file = typeof File !== "undefined"
        ? new File([bytes], img.filename || "image.jpg", {
            type: img.mimeType || "image/jpeg",
            lastModified: Date.now()
          })
        : { name: img.filename || "image.jpg", type: img.mimeType || "image/jpeg" };
      dt.items.add(file);
    }

    const targetInput = fileInput.wrappedJSObject || fileInput;
    try {
      fileInput.files = dt.files;
    } catch (e1) {
      try {
        targetInput.files = dt.files;
      } catch (e2) {
        console.warn("[OccAIsion] Direct fileInput.files assignment failed:", e2);
      }
    }

    fileInput.dispatchEvent(new Event("input", { bubbles: true }));
    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    if (targetInput !== fileInput) {
      try {
        targetInput.dispatchEvent(new Event("input", { bubbles: true }));
        targetInput.dispatchEvent(new Event("change", { bubbles: true }));
      } catch (_) {}
    }

    // Also dispatch synthetic drop event on dropzone container if available
    const dropzone = fileInput.closest("[class*='dropzone'], [class*='upload'], [data-testid*='upload'], [role='presentation']") || fileInput.parentElement;
    if (dropzone && typeof DragEvent !== "undefined") {
      try {
        const dropEvent = new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: dt
        });
        dropzone.dispatchEvent(dropEvent);
      } catch (e) {
        console.warn("[OccAIsion] Drop event trigger warning:", e);
      }
    }
    console.log(`[OccAIsion] Injected ${imagePayloads.length} files successfully.`);
  } catch (err) {
    console.error("[OccAIsion] Error injecting files:", err);
  }
}


function setDescriptionValue(value, rootDoc) {
  if (typeof value !== "string") value = value || "";
  const doc = rootDoc || (typeof document !== "undefined" ? document : null);
  if (!doc) return false;

  let filled = false;

  // 1. Same-origin iframe search (e.g. eBay.de Rich-Text-Editor)
  const iframes = doc.querySelectorAll(
    'iframe#se-rte-frame__summary, iframe.ux-action-menu__iframe, iframe[id*="desc" i], iframe[title*="Beschreibung" i], iframe[title*="description" i]'
  );
  for (const iframe of iframes) {
    try {
      const iframeDoc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
      if (iframeDoc) {
        const editable = iframeDoc.querySelector('.editable-text-area, [contenteditable="true"], body');
        if (editable) {
          if (typeof editable.replaceChildren === "function") {
            editable.replaceChildren();
          } else {
            while (editable.firstChild) editable.removeChild(editable.firstChild);
          }
          const lines = String(value || "").split("\n");
          lines.forEach((line, idx) => {
            editable.appendChild(iframeDoc.createTextNode(line));
            if (idx < lines.length - 1) {
              editable.appendChild(iframeDoc.createElement("br"));
            }
          });
          editable.dispatchEvent(new Event("input", { bubbles: true }));
          editable.dispatchEvent(new Event("change", { bubbles: true }));
          editable.dispatchEvent(new Event("blur", { bubbles: true }));
          filled = true;
        }
      }
    } catch (e) {
      console.warn("Could not access description iframe", e);
    }
  }

  // 2. Textarea search (standard or raw editor sync)
  const textareas = doc.querySelectorAll(
    '#pstad-descrptn, #pstad-descr, textarea[name*="description" i], textarea[name="body"], textarea[id*="description" i], textarea[placeholder*="beschreibung" i], textarea[data-testid*="description" i]'
  );
  for (const textarea of textareas) {
    setNativeValue(textarea, value);
    filled = true;
  }

  // 3. Direct contenteditable editor in document
  if (!filled) {
    const contentEditable = doc.querySelector('[contenteditable="true"]');
    if (contentEditable) {
      contentEditable.textContent = value;
      contentEditable.dispatchEvent(new Event("input", { bubbles: true }));
      contentEditable.dispatchEvent(new Event("blur", { bubbles: true }));
      filled = true;
    }
  }

  return filled;
}

// Smart-Panel UI Creation & State

// Extract Swiss 4-digit PLZ only from explicit location/PLZ context (avoids matching years like 2024)
function extractSwissPostalCode(text) {
  if (!text || typeof text !== "string") return null;
  const explicitMatch = text.match(/(?:plz|postleitzahl|abholung(?:\s+in)?|standort|ort)\s*[:\-]?\s*([1-9]\d{3})\b/i);
  if (explicitMatch) return explicitMatch[1];
  const localityMatch = text.match(/(?:^|[\s,;(\-])([1-9]\d{3})\s+[A-ZÄÖÜ][a-zäöüéèà]{2,}/);
  if (localityMatch) return localityMatch[1];
  return null;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    browserApi,
    dataUrlToUint8Array,
    setNativeValue,
    fillMuiSelect,
    injectFilesIntoInput,
    setDescriptionValue,
    extractSwissPostalCode,
  };
}
