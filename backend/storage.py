import hashlib
import json
import shutil
import sqlite3
import stat
import tempfile
import threading
import uuid
import zipfile
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Tuple

from backend import __version__
from backend.config import get_logger
from backend.models import (
    Draft,
    DraftImage,
    ImageVariantMode,
    PresetSettings,
    UpdateDraftRequest,
    validate_identifier,
)
from backend.path_utils import PathTraversalError, resolve_safe_path

logger = get_logger("occaision.storage")

MAX_FILE_SIZE = 25 * 1024 * 1024  # 25 MB
MAX_FILES_PER_BATCH = 15
MAX_BACKUP_UNCOMPRESSED_SIZE = 1024 * 1024 * 1024  # 1 GB
MAX_BACKUP_ENTRIES = 10_000


class StorageError(Exception):
    pass


class StorageCorruptedError(StorageError):
    pass


class DraftNotFoundError(StorageError):
    pass


class RevisionConflictError(StorageError):
    pass


class FileTooLargeError(StorageError):
    pass


class BatchLimitExceededError(StorageError):
    pass


class DraftStore:
    def __init__(self, data_dir: Path, image_service: Optional[Any] = None):
        self.data_dir = Path(data_dir)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.images_dir = self.data_dir / "images"
        self.images_dir.mkdir(parents=True, exist_ok=True)

        self.db_file = self.data_dir / "occaision.db"
        self.drafts_file = self.data_dir / "drafts.json"
        self.settings_file = self.data_dir / "settings.json"
        self._lock = threading.RLock()

        if image_service is not None:
            self.image_service = image_service
        else:
            from backend.services.image_service import ImageService
            self.image_service = ImageService(data_dir=self.data_dir)

        db_existed = self.db_file.exists() and self.db_file.stat().st_size > 0
        self._init_schema()
        if not db_existed:
            self._migrate_legacy_json()

    def _backup_corrupt_file(self, file_path: Path, err: Exception) -> None:
        now_str = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
        backup_path = self.data_dir / f"{file_path.name}.corrupt.{now_str}"
        try:
            if file_path.exists():
                shutil.copy2(file_path, backup_path)
                logger.error(f"[Storage] Corrupt {file_path.name} backed up to {backup_path}: {err}")
        except Exception as copy_err:
            logger.error(f"[Storage] Failed to back up corrupt {file_path.name}: {copy_err}")

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn: Optional[sqlite3.Connection] = None
        try:
            conn = sqlite3.connect(str(self.db_file), timeout=5.0)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA busy_timeout=5000")
            yield conn
            conn.commit()
        except sqlite3.DatabaseError as e:
            if conn is not None:
                try:
                    conn.rollback()
                except Exception:
                    pass
            self._backup_corrupt_file(self.db_file, e)
            raise StorageCorruptedError(f"Corrupted database {self.db_file.name}: {e}") from e
        except Exception:
            if conn is not None:
                try:
                    conn.rollback()
                except Exception:
                    pass
            raise
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass

    def _init_schema(self) -> None:
        with self._lock:
            with self._connect() as conn:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS drafts (
                        id TEXT PRIMARY KEY,
                        status TEXT NOT NULL,
                        revision INTEGER NOT NULL DEFAULT 1,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        payload_json TEXT NOT NULL
                    )
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS kv_store (
                        key TEXT PRIMARY KEY,
                        value_json TEXT NOT NULL
                    )
                    """
                )
                row = conn.execute("SELECT value_json FROM kv_store WHERE key = 'settings'").fetchone()
                if row is None:
                    default_settings = PresetSettings()
                    conn.execute(
                        "INSERT INTO kv_store (key, value_json) VALUES ('settings', ?)",
                        (json.dumps(default_settings.model_dump(), ensure_ascii=False),),
                    )

    def _migrate_legacy_json(self) -> None:
        """One-time automatic migration from legacy drafts.json & settings.json into SQLite."""
        with self._lock:
            if self.drafts_file.exists():
                try:
                    raw_drafts = json.loads(self.drafts_file.read_text(encoding="utf-8"))
                except json.JSONDecodeError as e:
                    self._backup_corrupt_file(self.drafts_file, e)
                    raise StorageCorruptedError(f"Corrupted legacy drafts.json: {e}") from e

                if isinstance(raw_drafts, list):
                    with self._connect() as conn:
                        for item in raw_drafts:
                            draft = Draft.model_validate(item)
                            conn.execute(
                                """
                                INSERT OR REPLACE INTO drafts
                                (id, status, revision, created_at, updated_at, payload_json)
                                VALUES (?, ?, ?, ?, ?, ?)
                                """,
                                (
                                    draft.id,
                                    draft.status.value,
                                    draft.revision,
                                    draft.created_at,
                                    draft.updated_at,
                                    json.dumps(draft.model_dump(), ensure_ascii=False),
                                ),
                            )
                try:
                    self.drafts_file.replace(self.data_dir / "drafts.json.migrated.bak")
                except OSError:
                    pass

            if self.settings_file.exists():
                try:
                    raw_settings = json.loads(self.settings_file.read_text(encoding="utf-8"))
                    valid_settings = PresetSettings.model_validate(raw_settings)
                    with self._connect() as conn:
                        conn.execute(
                            "INSERT OR REPLACE INTO kv_store (key, value_json) VALUES ('settings', ?)",
                            (json.dumps(valid_settings.model_dump(), ensure_ascii=False),),
                        )
                    self.settings_file.replace(self.data_dir / "settings.json.migrated.bak")
                except Exception as e:
                    logger.warning(f"[Storage] Skipping invalid legacy settings.json during migration: {e}")

    def get_settings(self) -> PresetSettings:
        with self._lock:
            with self._connect() as conn:
                row = conn.execute("SELECT value_json FROM kv_store WHERE key = 'settings'").fetchone()
                if row is None:
                    settings = PresetSettings()
                    conn.execute(
                        "INSERT OR REPLACE INTO kv_store (key, value_json) VALUES ('settings', ?)",
                        (json.dumps(settings.model_dump(), ensure_ascii=False),),
                    )
                    return settings
                return PresetSettings.model_validate(json.loads(row["value_json"]))

    def update_settings(self, settings: PresetSettings) -> PresetSettings:
        with self._lock:
            with self._connect() as conn:
                conn.execute(
                    "INSERT OR REPLACE INTO kv_store (key, value_json) VALUES ('settings', ?)",
                    (json.dumps(settings.model_dump(), ensure_ascii=False),),
                )
            return settings

    def _load_drafts_raw(self) -> List[Dict]:
        with self._connect() as conn:
            rows = conn.execute("SELECT payload_json FROM drafts ORDER BY updated_at DESC").fetchall()
            result = []
            for row in rows:
                try:
                    result.append(json.loads(row["payload_json"]))
                except json.JSONDecodeError as e:
                    self._backup_corrupt_file(self.db_file, e)
                    raise StorageCorruptedError(f"Corrupted draft JSON payload: {e}") from e
            return result

    def list_drafts(self) -> List[Draft]:
        with self._lock:
            raw_list = self._load_drafts_raw()
            drafts = [Draft.model_validate(d) for d in raw_list]
            drafts.sort(key=lambda d: d.updated_at, reverse=True)
            return drafts

    def get_draft(self, draft_id: str) -> Optional[Draft]:
        validate_identifier(draft_id, "draft_id")
        with self._lock:
            with self._connect() as conn:
                row = conn.execute("SELECT payload_json FROM drafts WHERE id = ?", (draft_id,)).fetchone()
                if row is None:
                    return None
                return Draft.model_validate(json.loads(row["payload_json"]))

    def create_draft(self, user_notes: str = "", identified_product: str = "") -> Draft:
        settings = self.get_settings()
        now_iso = datetime.now(timezone.utc).isoformat()
        draft_id = f"draft_{uuid.uuid4().hex[:12]}"

        draft = Draft(
            id=draft_id,
            created_at=now_iso,
            updated_at=now_iso,
            user_notes=user_notes,
            identified_product=identified_product,
        )
        draft.ricardo.offer_type = settings.default_offer_type
        draft.ricardo.shipping_preset_id = settings.default_shipping_preset_id
        draft.ebay_de.offer_type = settings.default_offer_type
        draft.ebay_de.shipping_preset_id = settings.default_de_shipping_preset_id
        draft.kleinanzeigen.shipping_preset_id = settings.default_de_shipping_preset_id

        with self._lock:
            with self._connect() as conn:
                conn.execute(
                    """
                    INSERT INTO drafts (id, status, revision, created_at, updated_at, payload_json)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        draft.id,
                        draft.status.value,
                        draft.revision,
                        draft.created_at,
                        draft.updated_at,
                        json.dumps(draft.model_dump(), ensure_ascii=False),
                    ),
                )
        return draft

    def update_draft(self, draft: Draft) -> Draft:
        validate_identifier(draft.id, "draft_id")
        draft.updated_at = datetime.now(timezone.utc).isoformat()

        with self._lock:
            with self._connect() as conn:
                row = conn.execute("SELECT revision FROM drafts WHERE id = ?", (draft.id,)).fetchone()
                if row is None:
                    raise DraftNotFoundError(f"Draft {draft.id} does not exist (cannot update)")

                existing_rev = int(row["revision"])
                if draft.revision != existing_rev:
                    raise RevisionConflictError(
                        f"Conflict updating draft {draft.id}: expected revision {existing_rev}, got {draft.revision}"
                    )

                draft.revision = existing_rev + 1
                payload_str = json.dumps(draft.model_dump(), ensure_ascii=False)
                cur = conn.execute(
                    """
                    UPDATE drafts
                    SET status = ?, revision = ?, updated_at = ?, payload_json = ?
                    WHERE id = ? AND revision = ?
                    """,
                    (
                        draft.status.value,
                        draft.revision,
                        draft.updated_at,
                        payload_str,
                        draft.id,
                        existing_rev,
                    ),
                )
                if cur.rowcount == 0:
                    raise RevisionConflictError(f"Concurrent revision conflict updating draft {draft.id}")
        return draft

    def update_draft_fields(self, draft_id: str, updates: UpdateDraftRequest) -> Draft:
        validate_identifier(draft_id, "draft_id")
        with self._lock:
            with self._connect() as conn:
                row = conn.execute("SELECT revision, payload_json FROM drafts WHERE id = ?", (draft_id,)).fetchone()
                if row is None:
                    raise DraftNotFoundError(f"Draft {draft_id} does not exist (cannot update)")

                current_draft = Draft.model_validate(json.loads(row["payload_json"]))
                existing_rev = int(row["revision"])
                if updates.revision is not None and updates.revision != existing_rev:
                    raise RevisionConflictError(
                        f"Conflict updating draft {draft_id}: expected revision {existing_rev}, got {updates.revision}"
                    )

                if updates.user_notes is not None:
                    current_draft.user_notes = updates.user_notes
                if updates.identified_product is not None:
                    current_draft.identified_product = updates.identified_product
                if updates.status is not None:
                    current_draft.status = updates.status
                if updates.missing_photo_hints is not None:
                    current_draft.missing_photo_hints = updates.missing_photo_hints
                if updates.price_analysis is not None:
                    current_draft.price_analysis = updates.price_analysis
                if updates.ricardo is not None:
                    current_draft.ricardo = updates.ricardo
                if updates.tutti is not None:
                    current_draft.tutti = updates.tutti
                if updates.ebay_de is not None:
                    current_draft.ebay_de = updates.ebay_de
                if updates.kleinanzeigen is not None:
                    current_draft.kleinanzeigen = updates.kleinanzeigen

                current_draft.updated_at = datetime.now(timezone.utc).isoformat()
                current_draft.revision = existing_rev + 1
                payload_str = json.dumps(current_draft.model_dump(), ensure_ascii=False)
                conn.execute(
                    """
                    UPDATE drafts
                    SET status = ?, revision = ?, updated_at = ?, payload_json = ?
                    WHERE id = ? AND revision = ?
                    """,
                    (
                        current_draft.status.value,
                        current_draft.revision,
                        current_draft.updated_at,
                        payload_str,
                        draft_id,
                        existing_rev,
                    ),
                )
        return current_draft

    def delete_draft(self, draft_id: str) -> bool:
        validate_identifier(draft_id, "draft_id")
        with self._lock:
            with self._connect() as conn:
                cur = conn.execute("DELETE FROM drafts WHERE id = ?", (draft_id,))
                if cur.rowcount == 0:
                    return False

        draft_img_dir = resolve_safe_path(self.images_dir, draft_id)
        if draft_img_dir.exists() and draft_img_dir.is_dir() and not draft_img_dir.is_symlink():
            shutil.rmtree(draft_img_dir, ignore_errors=True)

        return True

    def add_images(self, draft_id: str, files: List[Tuple[str, bytes]]) -> Draft:
        """Process and append image uploads to a draft with batch limits and atomic rollback."""
        if len(files) > MAX_FILES_PER_BATCH:
            raise BatchLimitExceededError(
                f"Maximal {MAX_FILES_PER_BATCH} Bilder pro Upload erlaubt (erhalten: {len(files)})."
            )

        with self._lock:
            draft = self.get_draft(draft_id)
            if not draft:
                raise DraftNotFoundError(f"Draft {draft_id} not found")

        processed_images: List[DraftImage] = []
        try:
            for filename, content in files:
                if len(content) > MAX_FILE_SIZE:
                    raise FileTooLargeError(
                        f"Datei '{filename}' überschreitet das Limit von 25 MB."
                    )
                draft_image = self.image_service.process_upload(
                    draft_id=draft_id,
                    raw_bytes=content,
                    original_filename=filename or "upload.jpg",
                )
                processed_images.append(draft_image)
        except Exception as e:
            for img in processed_images:
                try:
                    self.image_service.delete_image(draft_id, img.id)
                except Exception:
                    pass
            raise e

        with self._lock:
            current_draft = self.get_draft(draft_id)
            if not current_draft:
                for img in processed_images:
                    try:
                        self.image_service.delete_image(draft_id, img.id)
                    except Exception:
                        pass
                raise DraftNotFoundError("Draft was deleted during upload")

            current_draft.images.extend(processed_images)
            return self.update_draft(current_draft)

    def delete_image(self, draft_id: str, image_id: str) -> Draft:
        """Remove image from draft and delete underlying files."""
        with self._lock:
            draft = self.get_draft(draft_id)
            if not draft:
                raise DraftNotFoundError(f"Draft {draft_id} not found")

            initial_len = len(draft.images)
            draft.images = [img for img in draft.images if img.id != image_id]
            if len(draft.images) == initial_len:
                raise FileNotFoundError(f"Image {image_id} not found in draft {draft_id}")

            self.image_service.delete_image(draft_id=draft_id, image_id=image_id)
            return self.update_draft(draft)

    def set_image_mode(self, draft_id: str, image_id: str, mode: ImageVariantMode) -> Draft:
        """Switch active image mode, pre-generating cutout or blurred variant if needed."""
        with self._lock:
            draft = self.get_draft(draft_id)
            if not draft:
                raise DraftNotFoundError(f"Draft {draft_id} not found")
            target_img = next((img for img in draft.images if img.id == image_id), None)
            if not target_img:
                raise FileNotFoundError(f"Image {image_id} not found in draft {draft_id}")

        variant_url = None
        if mode == ImageVariantMode.CUTOUT:
            self.image_service.get_or_create_cutout(draft_id=draft_id, image_id=image_id)
            variant_url = f"/api/drafts/{draft_id}/images/{image_id}/cutout"
        elif mode == ImageVariantMode.BLURRED:
            self.image_service.get_or_create_blurred(draft_id=draft_id, image_id=image_id)
            variant_url = f"/api/drafts/{draft_id}/images/{image_id}/blurred"

        with self._lock:
            current_draft = self.get_draft(draft_id)
            if not current_draft:
                raise DraftNotFoundError(f"Draft {draft_id} not found")
            target_img = next((img for img in current_draft.images if img.id == image_id), None)
            if not target_img:
                raise FileNotFoundError(f"Image {image_id} not found in draft {draft_id}")

            if variant_url and mode in (ImageVariantMode.CUTOUT, ImageVariantMode.BLURRED):
                target_img.variants[mode] = variant_url

            target_img.active_mode = mode
            return self.update_draft(current_draft)

    def get_image_file_path(self, draft_id: str, image_id: str, variant: str) -> Path:
        """Resolve variant file path, lazily generating cached cutout/blur if missing."""
        validate_identifier(draft_id, "draft_id")
        validate_identifier(image_id, "image_id")

        allowed_variants = {m.value for m in ImageVariantMode} | {"active", "ai"}
        if variant not in allowed_variants:
            raise ValueError(f"Invalid image variant: {variant!r}. Allowed: {sorted(allowed_variants)}")

        with self._lock:
            draft = self.get_draft(draft_id)
            if not draft:
                raise DraftNotFoundError(f"Draft {draft_id} not found")
            target_img = next((img for img in draft.images if img.id == image_id), None)
            if not target_img:
                raise FileNotFoundError(f"Image {image_id} not found in draft {draft_id}")
            active_mode = target_img.active_mode.value

        var_mode = active_mode if variant == "active" else variant
        img_dir = resolve_safe_path(self.images_dir, draft_id)
        file_path = resolve_safe_path(img_dir, f"{image_id}_{var_mode}.jpg")

        if not file_path.exists():
            if var_mode == ImageVariantMode.CUTOUT.value:
                file_path = self.image_service.get_or_create_cutout(draft_id=draft_id, image_id=image_id)
            elif var_mode == ImageVariantMode.BLURRED.value:
                file_path = self.image_service.get_or_create_blurred(draft_id=draft_id, image_id=image_id)
            elif var_mode == "ai":
                file_path = resolve_safe_path(img_dir, f"{image_id}_ai.jpg")

        if not file_path.exists():
            raise FileNotFoundError(f"Image variant '{variant}' not found for image {image_id}")

        return file_path

    def get_ai_image_paths(self, draft_id: str) -> List[Path]:
        """Return file paths for AI-downscaled image variants for the draft."""
        validate_identifier(draft_id, "draft_id")
        with self._lock:
            draft = self.get_draft(draft_id)
            if not draft:
                raise DraftNotFoundError(f"Draft {draft_id} not found")
            images = list(draft.images)

        img_dir = resolve_safe_path(self.images_dir, draft_id)
        paths = []
        for img in images:
            validate_identifier(img.id, "image_id")
            paths.append(resolve_safe_path(img_dir, f"{img.id}_ai.jpg"))
        return paths

    def export_drafts_data(self) -> Dict[str, Any]:
        """Export all drafts and settings into a serializable backup payload."""
        with self._lock:
            raw_drafts = self._load_drafts_raw()
            settings = self.get_settings()
            return {
                "version": 1,
                "exported_at": datetime.now(timezone.utc).isoformat(),
                "drafts": raw_drafts,
                "settings": settings.model_dump(),
            }

    def import_drafts_data(self, data: Dict[str, Any], overwrite: bool = False) -> Dict[str, int]:
        """Validate and import drafts and settings from a backup payload."""
        if not isinstance(data, dict):
            raise ValueError("Ungültiges Import-Format: JSON-Objekt erwartet.")

        raw_imported_drafts = data.get("drafts", [])
        if not isinstance(raw_imported_drafts, list):
            raise ValueError("Ungültiges Format: 'drafts' muss eine Liste sein.")

        validated_drafts: List[Draft] = []
        seen_draft_ids = set()
        for item in raw_imported_drafts:
            try:
                draft = Draft.model_validate(item)
            except Exception as e:
                raise ValueError(f"Ungültiger Entwurf im Import: {e}") from e

            if draft.id in seen_draft_ids:
                raise ValueError(f"Doppelte Draft-ID im Import gefunden: {draft.id}")
            seen_draft_ids.add(draft.id)

            seen_img_ids = set()
            for img in draft.images:
                if img.id in seen_img_ids:
                    raise ValueError(f"Doppelte Bild-ID '{img.id}' in Entwurf {draft.id} gefunden.")
                seen_img_ids.add(img.id)

            validated_drafts.append(draft)

        imported_settings_data = data.get("settings")
        with self._lock:
            with self._connect() as conn:
                if imported_settings_data and isinstance(imported_settings_data, dict):
                    try:
                        valid_settings = PresetSettings.model_validate(imported_settings_data)
                        conn.execute(
                            "INSERT OR REPLACE INTO kv_store (key, value_json) VALUES ('settings', ?)",
                            (json.dumps(valid_settings.model_dump(), ensure_ascii=False),),
                        )
                    except Exception:
                        pass

                if overwrite:
                    conn.execute("DELETE FROM drafts")

                for d in validated_drafts:
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO drafts
                        (id, status, revision, created_at, updated_at, payload_json)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (
                            d.id,
                            d.status.value,
                            d.revision,
                            d.created_at,
                            d.updated_at,
                            json.dumps(d.model_dump(), ensure_ascii=False),
                        ),
                    )
                total_count = int(conn.execute("SELECT COUNT(*) FROM drafts").fetchone()[0])
            return {"imported_count": len(validated_drafts), "total_count": total_count}

    def _hash_file_streaming(self, file_path: Path, chunk_size: int = 65536) -> str:
        h = hashlib.sha256()
        with open(file_path, "rb") as f:
            while True:
                chunk = f.read(chunk_size)
                if not chunk:
                    break
                h.update(chunk)
        return h.hexdigest()

    def create_backup_archive(self, target_path: Optional[Path] = None) -> Path:
        """Create a complete, photo-inclusive ZIP backup archive containing drafts, settings, images, and manifest with checksums."""
        now_str = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        dest = self.data_dir / f"occaision_backup_{now_str}.zip" if target_path is None else Path(target_path)

        with self._lock:
            drafts_raw = self._load_drafts_raw()
            settings = self.get_settings()

            drafts_bytes = json.dumps(drafts_raw, indent=2, ensure_ascii=False).encode("utf-8")
            settings_bytes = json.dumps(settings.model_dump(), indent=2, ensure_ascii=False).encode("utf-8")

            checksums: Dict[str, str] = {
                "drafts.json": hashlib.sha256(drafts_bytes).hexdigest(),
                "settings.json": hashlib.sha256(settings_bytes).hexdigest(),
            }

            image_entries: List[Tuple[str, Path]] = []
            if self.images_dir.exists():
                for draft_folder in self.images_dir.iterdir():
                    if draft_folder.is_dir() and not draft_folder.is_symlink():
                        try:
                            validate_identifier(draft_folder.name, "draft_id")
                        except ValueError:
                            continue
                        for img_file in draft_folder.iterdir():
                            if img_file.is_file() and not img_file.is_symlink():
                                rel_path = f"images/{draft_folder.name}/{img_file.name}"
                                checksums[rel_path] = self._hash_file_streaming(img_file)
                                image_entries.append((rel_path, img_file))

            manifest = {
                "format": "occaision_backup_v1",
                "version": 1,
                "app_version": __version__,
                "exported_at": datetime.now(timezone.utc).isoformat(),
                "files": checksums,
            }
            manifest_bytes = json.dumps(manifest, indent=2, ensure_ascii=False).encode("utf-8")

            dest.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile("wb", dir=str(dest.parent), delete=False, suffix=".zip") as tf:
                temp_zip_path = Path(tf.name)
                with zipfile.ZipFile(tf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
                    zf.writestr("manifest.json", manifest_bytes)
                    zf.writestr("drafts.json", drafts_bytes)
                    zf.writestr("settings.json", settings_bytes)
                    for rel_path, img_file in image_entries:
                        zf.write(img_file, arcname=rel_path)

            temp_zip_path.replace(dest)
            return dest

    def restore_backup_archive(self, archive_path: Path) -> Dict[str, Any]:
        """Validate and restore drafts, settings, and photos from a ZIP backup archive with atomic rollback."""
        archive_path = Path(archive_path)
        if not archive_path.exists() or not zipfile.is_zipfile(archive_path):
            raise ValueError("Ungültige Backup-Datei: Kein gültiges ZIP-Archiv.")

        staging_dir = self.data_dir / ".restore_staging"
        if staging_dir.exists():
            shutil.rmtree(staging_dir, ignore_errors=True)
        staging_dir.mkdir(parents=True, exist_ok=True)

        try:
            staging_root = staging_dir.resolve()
            with zipfile.ZipFile(archive_path, "r") as zf:
                infos = zf.infolist()
                if len(infos) > MAX_BACKUP_ENTRIES:
                    raise ValueError(
                        f"Backup-Archiv enthält zu viele Einträge ({len(infos)} > {MAX_BACKUP_ENTRIES})."
                    )
                total_extracted = 0
                for info in infos:
                    name = info.filename
                    if name.startswith("/") or "\\" in name or ".." in name.split("/"):
                        raise PathTraversalError(f"Gefährlicher Pfad im Backup-Archiv gefunden: {name!r}")
                    if not (
                        name == "manifest.json"
                        or name == "drafts.json"
                        or name == "settings.json"
                        or name.startswith("images/")
                    ):
                        raise ValueError(f"Unerwarteter Dateipfad im Archiv: {name}")
                    if stat.S_ISLNK(info.external_attr >> 16):
                        raise ValueError(f"Symlink im Backup-Archiv nicht erlaubt: {name!r}")
                    if info.is_dir():
                        continue

                    dest_file = (staging_dir / name).resolve()
                    if not dest_file.is_relative_to(staging_root):
                        raise PathTraversalError(f"Gefährlicher Pfad im Backup-Archiv gefunden: {name!r}")
                    dest_file.parent.mkdir(parents=True, exist_ok=True)
                    with zf.open(info, "r") as src, open(dest_file, "wb") as dst:
                        while True:
                            chunk = src.read(64 * 1024)
                            if not chunk:
                                break
                            total_extracted += len(chunk)
                            if total_extracted > MAX_BACKUP_UNCOMPRESSED_SIZE:
                                raise ValueError("Entpacktes Backup-Archiv überschreitet das Sicherheitslimit.")
                            dst.write(chunk)

            manifest_file = staging_dir / "manifest.json"
            if not manifest_file.exists():
                raise ValueError("Ungültiges Archiv: 'manifest.json' fehlt.")

            try:
                manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
            except Exception as e:
                raise ValueError(f"Korrupte manifest.json: {e}") from e

            if manifest.get("format") != "occaision_backup_v1":
                raise ValueError(f"Nicht unterstütztes Backup-Format: {manifest.get('format')}")

            for rel_path, expected_hash in manifest.get("files", {}).items():
                if rel_path.startswith("/") or "\\" in rel_path or ".." in rel_path.split("/"):
                    raise PathTraversalError(f"Gefährlicher Pfad im Backup-Manifest: {rel_path!r}")
                target_file = (staging_dir / rel_path).resolve()
                if not target_file.is_relative_to(staging_root):
                    raise PathTraversalError(f"Gefährlicher Pfad im Backup-Manifest: {rel_path!r}")
                if not target_file.exists():
                    raise ValueError(f"Datei '{rel_path}' aus Manifest nicht im Archiv gefunden.")
                computed_hash = self._hash_file_streaming(target_file)
                if computed_hash != expected_hash:
                    raise ValueError(f"Prüfsummenfehler für '{rel_path}': Archiv beschädigt oder manipuliert.")

            drafts_file = staging_dir / "drafts.json"
            if not drafts_file.exists():
                raise ValueError("drafts.json fehlt im Archiv.")
            try:
                raw_drafts = json.loads(drafts_file.read_text(encoding="utf-8"))
            except Exception as e:
                raise ValueError(f"Ungültiges JSON in drafts.json: {e}") from e

            validated_drafts: List[Draft] = []
            seen_draft_ids = set()
            for d in raw_drafts:
                vd = Draft.model_validate(d)
                if vd.id in seen_draft_ids:
                    raise ValueError(f"Doppelte Draft-ID {vd.id} im Backup gefunden.")
                seen_draft_ids.add(vd.id)
                validated_drafts.append(vd)

            settings_file = staging_dir / "settings.json"
            validated_settings: Optional[PresetSettings] = None
            if settings_file.exists():
                try:
                    validated_settings = PresetSettings.model_validate(
                        json.loads(settings_file.read_text(encoding="utf-8"))
                    )
                except Exception as e:
                    raise ValueError(f"Ungültige Einstellungen im Backup: {e}") from e

            with self._lock:
                pre_restore = self.data_dir / ".pre_restore_backup"
                if pre_restore.exists():
                    shutil.rmtree(pre_restore, ignore_errors=True)
                pre_restore.mkdir(parents=True, exist_ok=True)
                if self.images_dir.exists():
                    shutil.copytree(self.images_dir, pre_restore / "images", dirs_exist_ok=True)

                try:
                    with self._connect() as conn:
                        conn.execute("DELETE FROM drafts")
                        for vd in validated_drafts:
                            conn.execute(
                                """
                                INSERT INTO drafts (id, status, revision, created_at, updated_at, payload_json)
                                VALUES (?, ?, ?, ?, ?, ?)
                                """,
                                (
                                    vd.id,
                                    vd.status.value,
                                    vd.revision,
                                    vd.created_at,
                                    vd.updated_at,
                                    json.dumps(vd.model_dump(), ensure_ascii=False),
                                ),
                            )
                        if validated_settings is not None:
                            conn.execute(
                                "INSERT OR REPLACE INTO kv_store (key, value_json) VALUES ('settings', ?)",
                                (json.dumps(validated_settings.model_dump(), ensure_ascii=False),),
                            )

                    staged_images = staging_dir / "images"
                    self.images_dir.mkdir(parents=True, exist_ok=True)
                    for existing_dir in list(self.images_dir.iterdir()):
                        if existing_dir.is_dir() and not existing_dir.is_symlink() and existing_dir.name not in seen_draft_ids:
                            shutil.rmtree(existing_dir, ignore_errors=True)
                    if staged_images.exists():
                        for d_dir in staged_images.iterdir():
                            if d_dir.is_dir():
                                dest_d = resolve_safe_path(self.images_dir, d_dir.name)
                                if dest_d.exists():
                                    shutil.rmtree(dest_d, ignore_errors=True)
                                shutil.copytree(d_dir, dest_d)

                    shutil.rmtree(pre_restore, ignore_errors=True)
                except Exception as commit_err:
                    logger.error(f"[Storage] Fehler beim Anwenden des Backups, führe Rollback durch: {commit_err}")
                    if (pre_restore / "images").exists():
                        shutil.rmtree(self.images_dir, ignore_errors=True)
                        shutil.copytree(pre_restore / "images", self.images_dir)
                    shutil.rmtree(pre_restore, ignore_errors=True)
                    raise commit_err

            total_images = sum(len(d.images) for d in validated_drafts)
            return {
                "ok": True,
                "restored_drafts": len(validated_drafts),
                "restored_images": total_images,
            }
        finally:
            shutil.rmtree(staging_dir, ignore_errors=True)

    def cleanup_orphaned_images(self, quarantine: bool = True) -> int:
        """Scan self.images_dir and move any folder whose draft ID no longer exists to quarantine."""
        with self._lock:
            existing_ids = {d.id for d in self.list_drafts()}
        cleaned_count = 0
        if not self.images_dir.exists():
            return 0

        quarantine_dir = self.data_dir / "quarantine"
        if quarantine:
            quarantine_dir.mkdir(parents=True, exist_ok=True)

        try:
            for entry in list(self.images_dir.iterdir()):
                if entry.is_dir() and not entry.is_symlink() and entry.name not in existing_ids:
                    try:
                        validate_identifier(entry.name, "draft_id")
                        safe_entry = resolve_safe_path(self.images_dir, entry.name)
                        if quarantine:
                            dest_q = quarantine_dir / entry.name
                            if dest_q.exists():
                                now_tag = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
                                dest_q = quarantine_dir / f"{entry.name}_{now_tag}"
                            shutil.move(str(safe_entry), str(dest_q))
                            logger.info(f"[Storage] Moved orphaned image directory to quarantine: {entry.name} -> {dest_q.name}")
                        else:
                            shutil.rmtree(safe_entry, ignore_errors=True)
                            logger.info(f"[Storage] Cleaned up orphaned image directory: {entry.name}")
                        cleaned_count += 1
                    except Exception as err:
                        logger.warning(f"[Storage] Skipping unsafe or invalid orphaned folder {entry.name}: {err}")
        except Exception as e:
            logger.warning(f"[Storage] Error during orphan image cleanup: {e}")
        return cleaned_count


# Backwards compatibility alias
StorageService = DraftStore
