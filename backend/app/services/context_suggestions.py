"""Bonus: Time-of-day (IST) and live weather (Open-Meteo) dish suggestions.

All recommended dishes pass `guardrails.check_dish_orderable` so diet, allergens,
and closed-restaurant rules are never broken by suggestions.
"""

from datetime import datetime, timedelta, timezone
import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload
from app.guardrails import check_dish_orderable, compute_eta_minutes
from app.models import Restaurant, User
from app.schemas import ContextualSuggestionItem, ContextSuggestionsOut

IST = timezone(timedelta(hours=5, minutes=30))

# Simple cache to avoid hitting Open-Meteo on every chat message.
_WEATHER_CACHE: dict[str, tuple[float, dict]] = {}
_CACHE_TTL_SECONDS = 600.0

_RAIN_CODES = set(range(51, 68)) | set(range(80, 83)) | {95, 96, 99}

_TIME_KEYWORDS: dict[str, list[str]] = {
    "breakfast": ["dosa", "idli", "upma", "paratha", "vada", "chole"],
    "lunch": ["biryani", "thali", "rice", "dal", "khichdi", "paneer", "butter chicken", "curry", "rogan"],
    "snacks": ["chaat", "samosa", "pani puri", "bhel", "vada pav", "pav bhaji", "dabeli", "roll", "sprouts"],
    "dinner": ["biryani", "paneer", "butter chicken", "dal", "noodles", "manchurian", "dosa", "rogan", "chettinad", "fish"],
    "late_night": ["roll", "biryani", "fried rice", "brownie", "gulab", "noodles", "pav bhaji"],
}

_WEATHER_KEYWORDS: dict[str, list[str]] = {
    "rainy": ["sambar", "vada", "pav bhaji", "dabeli", "biryani", "paratha", "dal", "chettinad", "noodles", "masala"],
    "cool": ["biryani", "dal", "paratha", "rogan", "khichdi", "gulab", "butter chicken", "chettinad"],
    "hot": ["salad", "custard", "pani puri", "bhel", "lemon rice", "sprouts", "quinoa", "rasmalai"],
    "pleasant": ["dosa", "biryani", "paneer", "thali", "roll", "chaat"],
}


def get_ist_time_context(now_utc: datetime | None = None) -> tuple[str, str, str]:
    now_ist = (now_utc or datetime.now(timezone.utc)).astimezone(IST)
    hour = now_ist.hour
    hhmm = now_ist.strftime("%I:%M %p IST")
    if 6 <= hour < 11:
        return hhmm, "breakfast", "Breakfast"
    if 11 <= hour < 16:
        return hhmm, "lunch", "Lunch"
    if 16 <= hour < 19:
        return hhmm, "snacks", "Evening Snacks"
    if 19 <= hour < 23:
        return hhmm, "dinner", "Dinner"
    return hhmm, "late_night", "Late Night"


def _seasonal_fallback_weather(city: str, now_ist: datetime) -> dict:
    month = now_ist.month
    if month in (6, 7, 8, 9):
        return {"temp_c": 26.0, "label": "Monsoon showers likely", "condition": "rainy", "source": "seasonal_fallback"}
    if month in (11, 12, 1, 2):
        temp = 17.0 if city in ("Delhi", "Pune") else 23.0
        cond = "cool" if temp <= 20 else "pleasant"
        return {"temp_c": temp, "label": "Cool & breezy" if cond == "cool" else "Mild & pleasant", "condition": cond, "source": "seasonal_fallback"}
    if month in (3, 4, 5):
        return {"temp_c": 34.0, "label": "Warm afternoon", "condition": "hot", "source": "seasonal_fallback"}
    return {"temp_c": 27.0, "label": "Pleasant", "condition": "pleasant", "source": "seasonal_fallback"}


def _weather_from_wmo(code: int, temp_c: float) -> tuple[str, str]:
    if code in _RAIN_CODES:
        return "Rainy / Showers", "rainy"
    if temp_c >= 31:
        return "Hot & Sunny", "hot"
    if temp_c <= 21:
        return "Cool Weather", "cool"
    if code in (0, 1):
        return "Clear & Pleasant", "pleasant"
    if code in (2, 3):
        return "Partly Cloudy", "pleasant"
    if code in (45, 48):
        return "Misty / Cool", "cool"
    return "Pleasant", "pleasant"


def fetch_weather_sync(city: str, lat: float, lng: float) -> dict:
    now_ts = datetime.now(timezone.utc).timestamp()
    cached = _WEATHER_CACHE.get(city)
    if cached and (now_ts - cached[0]) < _CACHE_TTL_SECONDS:
        return cached[1]

    now_ist = datetime.now(IST)
    try:
        resp = httpx.get(
            "https://api.open-meteo.com/v1/forecast",
            params={
                "latitude": round(lat, 4),
                "longitude": round(lng, 4),
                "current": "temperature_2m,weather_code",
            },
            timeout=2.5,
        )
        resp.raise_for_status()
        current = resp.json().get("current", {})
        temp_c = float(current.get("temperature_2m", 26.0))
        code = int(current.get("weather_code", 0))
        label, condition = _weather_from_wmo(code, temp_c)
        data = {
            "temp_c": round(temp_c, 1),
            "label": label,
            "condition": condition,
            "source": "live_open_meteo",
        }
    except Exception:
        data = _seasonal_fallback_weather(city, now_ist)

    _WEATHER_CACHE[city] = (now_ts, data)
    return data


def get_contextual_suggestions(
    db: Session,
    user: User,
    *,
    limit: int = 4,
    use_live_weather: bool = True,
) -> ContextSuggestionsOut:
    now_utc = datetime.now(timezone.utc)
    local_time_ist, time_slot, time_label = get_ist_time_context(now_utc)
    weather = (
        fetch_weather_sync(user.city, user.lat, user.lng)
        if use_live_weather
        else _seasonal_fallback_weather(user.city, now_utc.astimezone(IST))
    )

    restaurants = list(
        db.scalars(
            select(Restaurant)
            .options(selectinload(Restaurant.dishes))
            .where(Restaurant.city == user.city, Restaurant.is_open.is_(True))
        ).all()
    )

    time_kws = _TIME_KEYWORDS.get(time_slot, [])
    weather_kws = _WEATHER_KEYWORDS.get(weather["condition"], [])
    scored: list[tuple[float, str, ContextualSuggestionItem]] = []
    seen_base_names: set[str] = set()

    for rest in restaurants:
        for dish in rest.dishes:
            safety = check_dish_orderable(
                user_diet=user.diet,
                user_allergens=user.allergens,
                restaurant_is_open=rest.is_open,
                restaurant_name=rest.name,
                dish_name=dish.name,
                dish_veg_type=dish.veg_type,
                dish_jain_friendly=dish.jain_friendly,
                dish_allergens=dish.allergens,
            )
            if not safety.allowed:
                continue

            name_low = dish.name.lower()
            score = dish.rating * 0.5
            reasons: list[str] = []

            if any(k in name_low for k in time_kws):
                score += 3.0
                reasons.append(f"great for {time_label.lower()}")
            if any(k in name_low for k in weather_kws):
                score += 2.5
                reasons.append(f"fits {weather['label'].lower()}")
            if weather["condition"] in ("rainy", "cool") and dish.spice_level >= 3:
                score += 1.0
            if weather["condition"] == "hot" and dish.spice_level <= 1:
                score += 1.0
            if dish.price <= user.default_budget:
                score += 1.0

            _, eta = compute_eta_minutes(user.lat, user.lng, rest.lat, rest.lng, dish.prep_minutes)
            if eta <= 30:
                score += 0.8

            reason = " · ".join(reasons).capitalize() if reasons else f"Top-rated safe pick in {user.city}"
            base = dish.name.split(" (")[0].strip().lower()
            item = ContextualSuggestionItem(
                dish_id=dish.id,
                dish_name=dish.name,
                restaurant_id=rest.id,
                restaurant_name=rest.name,
                cuisine=rest.cuisine,
                veg_type=dish.veg_type,
                jain_friendly=dish.jain_friendly,
                spice_level=dish.spice_level,
                price=dish.price,
                estimated_eta_minutes=eta,
                rating=dish.rating,
                reason=reason,
            )
            scored.append((score, base, item))

    scored.sort(key=lambda t: (-t[0], t[2].price, t[2].estimated_eta_minutes))
    picks: list[ContextualSuggestionItem] = []
    for _, base, item in scored:
        if base in seen_base_names:
            continue
        seen_base_names.add(base)
        picks.append(item)
        if len(picks) >= limit:
            break

    temp_txt = f"{weather['temp_c']}°C, " if weather.get("temp_c") is not None else ""
    headline = f"{time_label} picks for {temp_txt}{weather['label'].lower()} in {user.city}"

    return ContextSuggestionsOut(
        city=user.city,
        local_time_ist=local_time_ist,
        time_slot=time_slot,
        time_label=time_label,
        temperature_c=weather.get("temp_c"),
        weather_label=weather["label"],
        weather_condition=weather["condition"],
        weather_source=weather["source"],
        headline=headline,
        suggestions=picks,
    )
