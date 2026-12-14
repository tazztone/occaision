import urllib.parse
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

SWISS_LEGAL_DISCLAIMER = "Privatverkauf, ohne Gewährleistung/Garantie, keine Rücknahme."
SWISS_LEGAL_MARKER = "Privatverkauf, ohne Gewährleistung/Garantie, keine Rücknahme"
GERMAN_LEGAL_DISCLAIMER = (
    "Der Verkauf erfolgt unter Ausschluss jeglicher Sachmängelhaftung. "
    "Keine Garantie oder Rücknahme, da Privatverkauf."
)
GERMAN_LEGAL_MARKER = "Ausschluss jeglicher Sachmängelhaftung"


@dataclass(frozen=True)
class PlatformSpec:
    id: str
    label: str
    country: str          # "CH" | "DE"
    currency: str         # "CHF" | "EUR"
    title_max_len: int
    desc_max_len: Optional[int]
    replace_eszett: bool
    legal_disclaimer: str
    disclaimer_marker: str
    prompt_rules: str
    json_schema_fields: Tuple[Tuple[str, str], ...]


PLATFORMS: Dict[str, PlatformSpec] = {
    "ricardo": PlatformSpec(
        id="ricardo",
        label="Ricardo.ch",
        country="CH",
        currency="CHF",
        title_max_len=60,
        desc_max_len=None,
        replace_eszett=True,
        legal_disclaimer=SWISS_LEGAL_DISCLAIMER,
        disclaimer_marker=SWISS_LEGAL_MARKER,
        prompt_rules=(
            '- Ricardo: Titel STRIKT maximal 60 Zeichen (Marke Modell Kern-Specs Zustand). '
            'Strukturierte Beschreibung (Zustand, Lieferumfang, Technische Daten, Versand/Abholung). '
            'Schweizer Hochdeutsch (IMMER \'ss\', NIEMALS \'ß\'!). '
            f'Pflichtklausel: "{SWISS_LEGAL_DISCLAIMER}"'
        ),
        json_schema_fields=(
            ("ricardo_start_chf", "float"),
            ("ricardo_buynow_chf", "float"),
            ("ricardo_title", '"string (max 60 Zeichen)"'),
            ("ricardo_description", '"string"'),
            ("ricardo_condition", '"neu" | "wie_neu" | "gebraucht" | "defekt"'),
        ),
    ),
    "tutti": PlatformSpec(
        id="tutti",
        label="Tutti.ch",
        country="CH",
        currency="CHF",
        title_max_len=60,
        desc_max_len=4000,
        replace_eszett=True,
        legal_disclaimer=SWISS_LEGAL_DISCLAIMER,
        disclaimer_marker=SWISS_LEGAL_MARKER,
        prompt_rules=(
            '- Tutti: Titel STRIKT maximal 60 Zeichen. Beschreibung maximal 4000 Zeichen. '
            'Passende Tutti-Kategorie. Freundlicher Kleinanzeigentext inkl. Abholung/Versand und TWINT. '
            'Schweizer Hochdeutsch (IMMER \'ss\', NIEMALS \'ß\'!). '
            f'Pflichtklausel: "{SWISS_LEGAL_DISCLAIMER}"'
        ),
        json_schema_fields=(
            ("tutti_vhb_chf", "float"),
            ("tutti_title", '"string (max 60 Zeichen)"'),
            ("tutti_category", '"string"'),
            ("tutti_description", '"string (max 4000 Zeichen)"'),
            ("tutti_condition", '"neu" | "wie_neu" | "gebraucht" | "defekt"'),
        ),
    ),
    "ebay_de": PlatformSpec(
        id="ebay_de",
        label="eBay.de",
        country="DE",
        currency="EUR",
        title_max_len=80,
        desc_max_len=None,
        replace_eszett=False,
        legal_disclaimer=GERMAN_LEGAL_DISCLAIMER,
        disclaimer_marker=GERMAN_LEGAL_MARKER,
        prompt_rules=(
            '- eBay.de: Titel STRIKT maximal 80 Zeichen (suchbegriffsoptimiert). '
            'Passende eBay-Kategorie. Strukturierter Text in Standard-Deutsch (inkl. \'ß\'). '
            f'Pflichtklausel: "{GERMAN_LEGAL_DISCLAIMER}"'
        ),
        json_schema_fields=(
            ("ebay_start_eur", "float"),
            ("ebay_buynow_eur", "float"),
            ("ebay_de_title", '"string (max 80 Zeichen, Standard-Deutsch)"'),
            ("ebay_de_category", '"string"'),
            ("ebay_de_description", '"string"'),
            ("ebay_de_condition", '"neu" | "wie_neu" | "gebraucht" | "defekt"'),
        ),
    ),
    "kleinanzeigen": PlatformSpec(
        id="kleinanzeigen",
        label="Kleinanzeigen.de",
        country="DE",
        currency="EUR",
        title_max_len=65,
        desc_max_len=None,
        replace_eszett=False,
        legal_disclaimer=GERMAN_LEGAL_DISCLAIMER,
        disclaimer_marker=GERMAN_LEGAL_MARKER,
        prompt_rules=(
            '- Kleinanzeigen.de: Titel STRIKT maximal 65 Zeichen. Passende Kleinanzeigen-Kategorie. '
            'Freundlicher Text in Standard-Deutsch (inkl. \'ß\') mit Hinweis auf Abholung/DHL/Direkt kaufen. '
            f'Pflichtklausel: "{GERMAN_LEGAL_DISCLAIMER}"'
        ),
        json_schema_fields=(
            ("kleinanzeigen_vb_eur", "float"),
            ("kleinanzeigen_title", '"string (max 65 Zeichen, Standard-Deutsch)"'),
            ("kleinanzeigen_category", '"string"'),
            ("kleinanzeigen_description", '"string"'),
            ("kleinanzeigen_condition", '"neu" | "wie_neu" | "gebraucht" | "defekt"'),
        ),
    ),
}

ALL_PLATFORM_IDS: Tuple[str, ...] = tuple(PLATFORMS.keys())


def normalize_target_platforms(target_platforms: Optional[List[str]]) -> List[str]:
    if not target_platforms:
        return list(ALL_PLATFORM_IDS)
    valid = [p for p in target_platforms if p in PLATFORMS]
    return valid or list(ALL_PLATFORM_IDS)


def build_verification_links_dict(query: str) -> Dict[str, str]:
    trimmed = (query or "").strip()
    q = urllib.parse.quote_plus(trimmed)
    q_raw = urllib.parse.quote(trimmed)
    return {
        "ebay_sold_url": f"https://www.ebay.de/sch/i.html?_nkw={q}&LH_Sold=1&LH_Complete=1&LH_ItemCondition=3000",
        "kleinanzeigen_search_url": f"https://www.kleinanzeigen.de/anbieter:privat/s-{q}/k0+global.zustand:alright%2Clike_new%2Cok",
        "idealo_url": f"https://www.idealo.de/preisvergleich/MainSearchProductCategory.html?q={q}",
        "ricardo_search_url": f"https://www.ricardo.ch/de/s/{q_raw}/?item_condition=used&seller_type=individual",
        "toppreise_url": f"https://www.toppreise.ch/produktsuche?q={q}",
        "digitec_url": f"https://www.galaxus.ch/de/search?q={q}",
        "tutti_search_url": "https://www.tutti.ch/de",
    }


def serialize_platform_specs() -> List[Dict[str, object]]:
    return [
        {
            "id": spec.id,
            "label": spec.label,
            "country": spec.country,
            "currency": spec.currency,
            "title_max_len": spec.title_max_len,
            "desc_max_len": spec.desc_max_len,
        }
        for spec in PLATFORMS.values()
    ]
