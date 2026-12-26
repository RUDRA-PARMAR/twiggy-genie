"""G2: Preference memory derived from a user's past non-cancelled orders."""

from collections import Counter, defaultdict
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload
from app.models import Order, User
from app.schemas import FavoriteDishOut, FavoriteRestaurantOut, UserPreferencesOut


def get_user_preferences(db: Session, user: User) -> UserPreferencesOut:
    orders = list(
        db.scalars(
            select(Order)
            .options(selectinload(Order.items))
            .where(Order.user_id == user.id, Order.status != "CANCELLED")
            .order_by(Order.placed_at.desc())
        ).all()
    )
    if not orders:
        return UserPreferencesOut(total_orders=0)

    rest_counts: Counter[tuple[str, str]] = Counter()
    rest_last_total: dict[str, int] = {}
    dish_counts: Counter[str] = Counter()
    dish_meta: dict[str, dict] = {}
    total_spend = 0

    for order in orders:
        total_spend += order.total
        key = (order.restaurant_id, order.restaurant_name)
        rest_counts[key] += 1
        rest_last_total.setdefault(order.restaurant_id, order.total)
        for it in order.items:
            dish_counts[it.dish_id] += it.quantity
            if it.dish_id not in dish_meta:
                dish_meta[it.dish_id] = {
                    "dish_id": it.dish_id,
                    "dish_name": it.dish_name,
                    "restaurant_id": order.restaurant_id,
                    "restaurant_name": order.restaurant_name,
                    "last_price": it.unit_price,
                    "veg_type": it.veg_type,
                }

    fav_rests = [
        FavoriteRestaurantOut(
            restaurant_id=rid,
            restaurant_name=rname,
            order_count=cnt,
            last_total=rest_last_total.get(rid, 0),
        )
        for (rid, rname), cnt in rest_counts.most_common(3)
    ]

    fav_dishes = [
        FavoriteDishOut(
            dish_id=did,
            dish_name=dish_meta[did]["dish_name"],
            restaurant_id=dish_meta[did]["restaurant_id"],
            restaurant_name=dish_meta[did]["restaurant_name"],
            order_count=cnt,
            last_price=dish_meta[did]["last_price"],
            veg_type=dish_meta[did]["veg_type"],
        )
        for did, cnt in dish_counts.most_common(5)
    ]

    avg_val = round(total_spend / len(orders))
    usual_summary = None
    if fav_dishes:
        top = fav_dishes[0]
        usual_summary = (
            f"Your usual: {top.dish_name} from {top.restaurant_name} "
            f"(ordered {top.order_count}× · ₹{top.last_price})."
        )

    return UserPreferencesOut(
        total_orders=len(orders),
        avg_order_value=avg_val,
        favorite_restaurants=fav_rests,
        favorite_dishes=fav_dishes,
        usual_summary=usual_summary,
    )


def format_preferences_for_prompt(prefs: UserPreferencesOut) -> str:
    if prefs.total_orders == 0:
        return "No past orders yet."
    parts = [f"{prefs.total_orders} past order(s), avg ₹{prefs.avg_order_value}."]
    if prefs.favorite_restaurants:
        r_str = ", ".join(f"{r.restaurant_name} ({r.restaurant_id}, {r.order_count}×)" for r in prefs.favorite_restaurants)
        parts.append(f"Favorite restaurants: {r_str}.")
    if prefs.favorite_dishes:
        d_str = ", ".join(
            f"{d.dish_name} ({d.dish_id} @ {d.restaurant_name}, {d.order_count}×, ₹{d.last_price})"
            for d in prefs.favorite_dishes[:4]
        )
        parts.append(f"Most ordered dishes: {d_str}.")
    return " ".join(parts)
