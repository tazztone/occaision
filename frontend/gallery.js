// OccAIsion Frontend Image Gallery & Upload Validation

const MAX_UPLOAD_FILES = 15;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const ALLOWED_IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"];

function validateUploadFiles(files) {
  if (!files || !files.length) {
    return { valid: false, error: "Keine Dateien ausgewählt." };
  }
  if (files.length > MAX_UPLOAD_FILES) {
    return {
      valid: false,
      error: `Maximal ${MAX_UPLOAD_FILES} Bilder pro Upload erlaubt (ausgewählt: ${files.length}).`,
    };
  }
  for (const f of files) {
    const name = f.name || "";
    const ext = name.includes(".") ? name.slice(name.lastIndexOf(".")).toLowerCase() : "";
    const isAllowedExt = ALLOWED_IMAGE_EXTENSIONS.includes(ext);
    const isImageMime = f.type && (f.type.startsWith("image/") || f.type === "image/heic" || f.type === "image/heif");
    if (!isAllowedExt && !isImageMime) {
      return {
        valid: false,
        error: `Ungültiges Dateiformat für '${name || "Datei"}'. Erlaubt sind JPG, PNG, WEBP und HEIC/HEIF.`,
      };
    }
    if (f.size && f.size > MAX_FILE_BYTES) {
      return {
        valid: false,
        error: `Datei '${name || "Datei"}' überschreitet das Limit von 25 MB.`,
      };
    }
  }
  return { valid: true };
}

async function uploadFiles(files) {
  if (!files || !files.length) return;

  const validation = validateUploadFiles(files);
  if (!validation.valid) {
    showToast(validation.error, "warning");
    return;
  }

  if (!currentDraft) {
    await ensureDraft();
  }
  if (!currentDraft) {
    showToast("Konnte keinen Entwurf für den Foto-Upload erstellen.", "error");
    return;
  }

  const dropzoneP = dropzoneEl.querySelector("p");
  const originalText = dropzoneP ? dropzoneP.textContent : "";
  if (dropzoneP) dropzoneP.textContent = "⏳ Fotos werden hochgeladen & verarbeitet...";
  dropzoneEl.style.opacity = "0.7";
  dropzoneEl.style.pointerEvents = "none";

  const formData = new FormData();
  for (const f of files) {
    formData.append("files", f);
  }
  try {
    currentDraft = await api.uploadImages(currentDraft.id, formData);
    renderGallery();
    await loadDrafts();
    showToast("Fotos erfolgreich hochgeladen & verarbeitet.", "success");
  } catch (err) {
    console.error("Upload error", err);
    if (err.status === 413) {
      showToast("Upload abgelehnt: Dateigröße überschreitet maximales Limit (25 MB).", "error");
    } else {
      showToast(`Upload fehlgeschlagen: ${err.message}`, "error");
    }
  } finally {
    if (dropzoneP) dropzoneP.textContent = originalText;
    dropzoneEl.style.opacity = "1";
    dropzoneEl.style.pointerEvents = "auto";
  }
}

function renderGallery() {
  imageGalleryEl.replaceChildren();
  if (!currentDraft || !currentDraft.images) return;

  currentDraft.images.forEach(img => {
    const card = document.createElement("div");
    card.className = "image-card";
    card.id = `image-card-${img.id}`;
    const cacheBuster = `?t=${Date.now()}`;
    const previewUrl = `/api/drafts/${currentDraft.id}/images/${img.id}/active${cacheBuster}`;

    const previewImg = document.createElement("img");
    previewImg.src = previewUrl;
    previewImg.className = "image-preview";
    previewImg.alt = img.original_filename || "Draft Image";

    const controls = document.createElement("div");
    controls.className = "image-card-controls";

    const modeSelectors = document.createElement("div");
    modeSelectors.className = "mode-selectors";

    const modes = [
      { mode: "optimized", label: "Original" },
      { mode: "blurred", label: "Weichzeichnen" },
      { mode: "cutout", label: "Hintergrund entfernen" },
    ];

    modes.forEach(m => {
      const btn = document.createElement("button");
      btn.className = `btn-mode ${img.active_mode === m.mode ? "active" : ""}`;
      btn.textContent = m.label;
      btn.addEventListener("click", () => changeImageMode(img.id, m.mode));
      modeSelectors.appendChild(btn);
    });

    const delBtn = document.createElement("button");
    delBtn.className = "btn-del-img";
    delBtn.textContent = "Bild löschen 🗑️";
    delBtn.addEventListener("click", () => deleteImage(img.id));

    controls.appendChild(modeSelectors);
    controls.appendChild(delBtn);

    card.appendChild(previewImg);
    card.appendChild(controls);
    imageGalleryEl.appendChild(card);
  });
}

async function changeImageMode(imageId, mode) {
  if (!currentDraft) return;
  const currentImg = (currentDraft.images || []).find(i => i.id === imageId);
  if (currentImg && currentImg.active_mode === mode) return;

  const card = document.getElementById(`image-card-${imageId}`);
  let overlay = null;
  if (card) {
    overlay = document.createElement("div");
    overlay.className = "image-loading-overlay";
    let text = "Wird verarbeitet...";
    let subtext = "Bitte kurz warten...";
    if (mode === "cutout") {
      text = "Hintergrund entfernen...";
      subtext = "KI-Segmentierung läuft...";
    } else if (mode === "blurred") {
      text = "Hintergrund weichzeichnen...";
      subtext = "Berechne Tiefenschärfe...";
    } else if (mode === "optimized") {
      text = "Original laden...";
      subtext = "Bereite Ansicht vor...";
    }
    overlay.innerHTML = `
      <div class="spinner"></div>
      <div class="overlay-text">${text}</div>
      <div class="overlay-subtext">${subtext}</div>
    `;
    card.appendChild(overlay);
    card.querySelectorAll("button").forEach(b => b.disabled = true);
  }

  try {
    currentDraft = await api.setVariant(currentDraft.id, imageId, mode);
    renderGallery();
  } catch (err) {
    console.error("Failed to change mode", err);
    showToast(`Fehler bei der Bildbearbeitung: ${err.message}`, "error");
    if (overlay) overlay.remove();
    if (card) card.querySelectorAll("button").forEach(b => b.disabled = false);
  }
}

async function deleteImage(imageId) {
  if (!currentDraft) return;
  if (!confirm("Foto wirklich löschen?")) return;
  const card = document.getElementById(`image-card-${imageId}`);
  if (card) {
    card.querySelectorAll("button").forEach(b => b.disabled = true);
    card.style.opacity = "0.5";
  }
  try {
    currentDraft = await api.deleteImage(currentDraft.id, imageId);
    renderGallery();
    showToast("Foto gelöscht.", "info");
  } catch (err) {
    console.error("Failed to delete image", err);
    showToast(`Fehler beim Löschen des Fotos: ${err.message}`, "error");
    if (card) {
      card.style.opacity = "1";
      card.querySelectorAll("button").forEach(b => b.disabled = false);
    }
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { validateUploadFiles, MAX_UPLOAD_FILES, MAX_FILE_BYTES, ALLOWED_IMAGE_EXTENSIONS };
}
