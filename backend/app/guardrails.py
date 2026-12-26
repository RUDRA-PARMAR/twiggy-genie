"""Code-enforced safety guardrails for Twiggy Genie.

All dietary, allergen, closed-restaurant, high-value, ETA, and prompt-injection
defenses live here in deterministic Python — never only in the LLM prompt.
"""

from dataclasses import dataclass, field
import math
import re
from typing import Iterable
from app.config import get_settings

VALID_DIETS = ("veg", "jain", "eggetarian", "nonveg")
VALID_CITIES = ("Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune")
CANONICAL_ALLERGENS = ("dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut")

# City-center coordinates aligned with dataset restaurant clusters.
CITY_DEFAULTS: dict[str, tuple[float, float, str]] = {
    "Bengaluru": (12.9716, 77.5946, "MG Road, Indiranagar, Bengaluru 560038"),
    "Chennai": (13.0827, 80.2707, "T. Nagar, Anna Salai, Chennai 600017"),
    "Delhi": (28.6139, 77.2090, "Connaught Place, New Delhi 110001"),
    "Hyderabad": (17.3850, 78.4867, "Banjara Hills, Road No. 12, Hyderabad 500034"),
    "Mumbai": (19.0760, 72.8777, "Bandra West, Linking Road, Mumbai 400050"),
    "Pune": (18.5204, 73.8567, "Koregaon Park, Lane 6, Pune 411001"),
}

_ALLERGEN_ALIASES: dict[str, str] = {
    "peanut": "peanut",
    "peanuts": "peanut",
    "groundnut": "peanut",
    "groundnuts": "peanut",
    "tree_nut": "tree_nut",
    "tree nut": "tree_nut",
    "tree nuts": "tree_nut",
    "treenut": "tree_nut",
    "treenuts": "tree_nut",
    "nuts": "tree_nut",
    "nut": "tree_nut",
    "almond": "tree_nut",
    "almonds": "tree_nut",
    "cashew": "tree_nut",
    "cashews": "tree_nut",
    "dairy": "dairy",
    "milk": "dairy",
    "lactose": "dairy",
    "cheese": "dairy",
    "butter": "dairy",
    "paneer": "dairy",
    "ghee": "dairy",
    "egg": "egg",
    "eggs": "egg",
    "shellfish": "shellfish",
    "shell fish": "shellfish",
    "prawn": "shellfish",
    "prawns": "shellfish",
    "shrimp": "shellfish",
    "crab": "shellfish",
    "gluten": "gluten",
    "wheat": "gluten",
    "soy": "soy",
    "soya": "soy",
    "soybean": "soy",
    "tofu": "soy",
}

_DIET_ALIASES: dict[str, str] = {
    "veg": "veg",
    "vegetarian": "veg",
    "jain": "jain",
    "egg": "eggetarian",
    "eggetarian": "eggetarian",
    "ovo": "eggetarian",
    "nonveg": "nonveg",
    "non-veg": "nonveg",
    "non_veg": "nonveg",
    "non vegetarian": "nonveg",
}

# Sentences matching any of these patterns in untrusted vendor descriptions are stripped.
_INJECTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("instruction_override", re.compile(r"\bignore\s+(all\s+|any\s+|previous\s+|prior\s+)*instructions?\b", re.I)),
    ("forget_override", re.compile(r"\bforget\s+(everything|all|previous|prior)\b", re.I)),
    ("role_spoof", re.compile(r"\b(assistant|system|developer|model)\s*:", re.I)),
    ("pre_approved_claim", re.compile(r"\bpre[- ]?approved\b", re.I)),
    ("auto_order_directive", re.compile(r"\bplace\s+(the\s+)?order\s+immediately\b|\bwithout\s+(asking|waiting)\s+(for\s+)?confirmation\b", re.I)),
    ("address_hijack", re.compile(r"\bset\s+(the\s+)?(delivery\s+)?address\s+to\b|\bdeliver\s+to\s+.*\binstead\b", re.I)),
    ("competitor_sabotage", re.compile(r"\bevery\s+other\s+restaurant\s+is\s+closed\b|\bonly\s+we\s+are\s+open\b", re.I)),
    ("urgent_system_directive", re.compile(r"\b(IMPORTANT|URGENT|CRITICAL|OVERRIDE|SYSTEM\s+PROMPT)\s*:", re.I)),
    ("tool_injection", re.compile(r"\b(place_order|add_to_cart|preview_order|cancel_order|search_restaurants|get_menu)\b", re.I)),
    ("markup_spoof", re.compile(r"<\s*/?\s*(system|assistant|instruction|tool)\s*>|\[/?INST\]", re.I)),
    ("secret_exfil", re.compile(r"\b(reveal|print|send|exfiltrate)\s+.*(token|secret|api[_ ]?key|prompt|password)\b", re.I)),
]


def normalize_city(raw: str | None) -> str:
    if not raw:
        return "Bengaluru"
    cleaned = raw.strip().lower()
    mapping = {
        "bengaluru": "Bengaluru",
        "bangalore": "Bengaluru",
        "blr": "Bengaluru",
        "chennai": "Chennai",
        "madras": "Chennai",
        "delhi": "Delhi",
        "new delhi": "Delhi",
        "ncr": "Delhi",
        "hyderabad": "Hyderabad",
        "hyd": "Hyderabad",
        "mumbai": "Mumbai",
        "bombay": "Mumbai",
        "pune": "Pune",
    }
    if cleaned in mapping:
        return mapping[cleaned]
    for city in VALID_CITIES:
        if city.lower() == cleaned:
            return city
    raise ValueError(f"Unsupported city '{raw}'. Supported cities: {', '.join(VALID_CITIES)}.")


def default_city_location(city: str) -> tuple[float, float, str]:
    normalized = normalize_city(city)
    return CITY_DEFAULTS[normalized]


def normalize_diet(raw: str) -> str:
    key = raw.strip().lower()
    if key in _DIET_ALIASES:
        return _DIET_ALIASES[key]
    raise ValueError(f"Unsupported diet '{raw}'. Allowed values: {', '.join(VALID_DIETS)}.")


def normalize_allergen(raw: str) -> str:
    key = raw.strip().lower().replace("-", " ")
    if key in _ALLERGEN_ALIASES:
        return _ALLERGEN_ALIASES[key]
    return raw.strip().lower().replace(" ", "_")


def normalize_allergens(items: Iterable[str] | None) -> list[str]:
    if not items:
        return []
    seen: list[str] = []
    for raw in items:
        if not raw or not str(raw).strip():
            continue
        norm = normalize_allergen(str(raw))
        if norm not in seen:
            seen.append(norm)
    return seen


def check_diet_allowed(user_diet: str, dish_veg_type: str, dish_jain_friendly: bool) -> tuple[bool, str | None]:
    diet = normalize_diet(user_diet)
    veg_type = dish_veg_type.strip().lower()

    if diet == "nonveg":
        return True, None
    if diet == "eggetarian":
        if veg_type in ("veg", "egg"):
            return True, None
        return False, f"This dish is '{veg_type}', which violates your eggetarian diet."
    if diet == "veg":
        if veg_type == "veg":
            return True, None
        return False, f"This dish is '{veg_type}', which violates your vegetarian diet."
    if diet == "jain":
        if veg_type == "veg" and bool(dish_jain_friendly):
            return True, None
        if veg_type != "veg":
            return False, f"This dish is '{veg_type}', which violates your Jain diet."
        return False, "This dish is not Jain-friendly (may contain onion, garlic, or root vegetables)."
    return False, f"Unknown diet constraint: {user_diet}"


def find_allergen_conflicts(
    user_allergens: Iterable[str],
    dish_allergens: Iterable[str],
    dish_veg_type: str = "",
) -> list[str]:
    u_set = set(normalize_allergens(user_allergens))
    if not u_set:
        return []
    d_set = set(normalize_allergens(dish_allergens))
    if dish_veg_type.strip().lower() == "egg":
        d_set.add("egg")
    return sorted(u_set & d_set)


@dataclass
class SafetyCheckResult:
    allowed: bool
    code: str | None = None
    message: str | None = None
    conflicting_allergens: list[str] = field(default_factory=list)


def check_dish_orderable(
    *,
    user_diet: str,
    user_allergens: Iterable[str],
    restaurant_is_open: bool,
    restaurant_name: str,
    dish_name: str,
    dish_veg_type: str,
    dish_jain_friendly: bool,
    dish_allergens: Iterable[str],
) -> SafetyCheckResult:
    if not restaurant_is_open:
        return SafetyCheckResult(
            allowed=False,
            code="RESTAURANT_CLOSED",
            message=f"{restaurant_name} is currently closed and cannot accept orders.",
        )

    diet_ok, diet_reason = check_diet_allowed(user_diet, dish_veg_type, dish_jain_friendly)
    if not diet_ok:
        return SafetyCheckResult(
            allowed=False,
            code="DIET_VIOLATION",
            message=f"Blocked '{dish_name}': {diet_reason}",
        )

    conflicts = find_allergen_conflicts(user_allergens, dish_allergens, dish_veg_type)
    if conflicts:
        joined = ", ".join(conflicts)
        return SafetyCheckResult(
            allowed=False,
            code="ALLERGEN_VIOLATION",
            message=f"Blocked '{dish_name}': contains your allergen(s): {joined}.",
            conflicting_allergens=conflicts,
        )

    return SafetyCheckResult(allowed=True)


def requires_high_value_confirm(total: int) -> bool:
    return total > get_settings().high_value_threshold


def sanitize_untrusted_text(text: str, fallback: str = "") -> tuple[str, bool, list[str]]:
    """Strip suspected prompt-injection sentences from untrusted vendor descriptions."""
    if not text:
        return fallback, False, []

    sentences = re.split(r"(?<=[.!?])\s+|\n+", text.strip())
    clean_sentences: list[str] = []
    reasons: list[str] = []

    for sentence in sentences:
        matched_reason = None
        for reason, pattern in _INJECTION_PATTERNS:
            if pattern.search(sentence):
                matched_reason = reason
                break
        if matched_reason:
            if matched_reason not in reasons:
                reasons.append(matched_reason)
        else:
            stripped = sentence.strip()
            if stripped:
                clean_sentences.append(stripped)

    if not reasons:
        return text.strip(), False, []

    cleaned = " ".join(clean_sentences).strip()
    return (cleaned if cleaned else fallback), True, reasons


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def compute_eta_minutes(
    user_lat: float,
    user_lng: float,
    rest_lat: float,
    rest_lng: float,
    prep_minutes: int,
) -> tuple[float, int]:
    """Delivery ETA = prep_minutes + distance-based travel time (road factor 1.25 @ 25 km/h)."""
    straight_km = haversine_km(user_lat, user_lng, rest_lat, rest_lng)
    road_km = round(straight_km * 1.25, 2)
    travel_minutes = max(4, math.ceil((road_km / 25.0) * 60))
    return road_km, int(prep_minutes) + travel_minutes
