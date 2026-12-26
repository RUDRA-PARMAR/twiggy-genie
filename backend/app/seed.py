"""Idempotent database seeder for Twiggy Genie (v1 dataset + demo accounts)."""

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.config import get_settings
from app.db import SessionLocal, init_db
from app.guardrails import default_city_location, normalize_allergens
from app.models import Dish, Order, OrderConfirmation, OrderItem, Restaurant, User
from app.security import hash_password

DEMO_USERS = [
    {
        "id": "usr_demo_veg",
        "email": "aarav@twiggy.demo",
        "password": "password123",
        "full_name": "Aarav Mehta (Veg, No Peanuts)",
        "city": "Bengaluru",
        "diet": "veg",
        "allergens": ["peanut"],
        "default_budget": 500,
    },
    {
        "id": "usr_demo_jain",
        "email": "diya@twiggy.demo",
        "password": "password123",
        "full_name": "Diya Shah (Jain, Gluten-Free)",
        "city": "Mumbai",
        "diet": "jain",
        "allergens": ["gluten"],
        "default_budget": 600,
    },
    {
        "id": "usr_demo_nonveg",
        "email": "kabir@twiggy.demo",
        "password": "password123",
        "full_name": "Kabir Nair (Non-Veg, No Shellfish)",
        "city": "Chennai",
        "diet": "nonveg",
        "allergens": ["shellfish"],
        "default_budget": 800,
    },
]


def seed_database(db: Session, data_dir: Path | None = None) -> dict[str, int]:
    root = data_dir or get_settings().resolved_data_dir
    restaurants_path = root / "restaurants.json"
    dishes_path = root / "dishes.json"

    existing_restaurants = set(db.scalars(select(Restaurant.id)).all())
    added_restaurants = 0
    if len(existing_restaurants) < 120:
        restaurants_data = json.loads(restaurants_path.read_text(encoding="utf-8"))
        for row in restaurants_data:
            if row["id"] in existing_restaurants:
                continue
            db.add(
                Restaurant(
                    id=row["id"],
                    name=row["name"],
                    city=row["city"],
                    cuisine=row["cuisine"],
                    description=row.get("description", ""),
                    lat=float(row["lat"]),
                    lng=float(row["lng"]),
                    rating=float(row["rating"]),
                    open_hours=row.get("open_hours", "10:00-23:00"),
                    is_open=bool(row.get("is_open", True)),
                    price_band=int(row.get("price_band", 2)),
                )
            )
            added_restaurants += 1
        db.commit()

    existing_dishes = set(db.scalars(select(Dish.id)).all())
    added_dishes = 0
    if len(existing_dishes) < 3000:
        dishes_data = json.loads(dishes_path.read_text(encoding="utf-8"))
        batch: list[Dish] = []
        for row in dishes_data:
            if row["id"] in existing_dishes:
                continue
            batch.append(
                Dish(
                    id=row["id"],
                    restaurant_id=row["restaurant_id"],
                    name=row["name"],
                    veg_type=row["veg_type"],
                    jain_friendly=bool(row.get("jain_friendly", False)),
                    spice_level=int(row.get("spice_level", 0)),
                    allergens=normalize_allergens(row.get("allergens", [])),
                    price=int(row["price"]),
                    prep_minutes=int(row["prep_minutes"]),
                    rating=float(row["rating"]),
                )
            )
            added_dishes += 1
        if batch:
            db.add_all(batch)
            db.commit()

    added_users = 0
    for demo in DEMO_USERS:
        if db.scalar(select(User.id).where(User.email == demo["email"])) is not None:
            continue
        lat, lng, addr = default_city_location(demo["city"])
        db.add(
            User(
                id=demo["id"],
                email=demo["email"],
                password_hash=hash_password(demo["password"]),
                full_name=demo["full_name"],
                address=addr,
                city=demo["city"],
                lat=lat,
                lng=lng,
                diet=demo["diet"],
                allergens=demo["allergens"],
                default_budget=demo["default_budget"],
                is_eval_user=False,
            )
        )
        added_users += 1
    if added_users:
        db.commit()

    # Seed 2 past DELIVERED orders for demo user Aarav so G2 preference memory ("your usual") works immediately.
    aarav = db.get(User, "usr_demo_veg")
    if aarav is not None and db.scalar(select(Order.id).where(Order.user_id == aarav.id)) is None:
        r001 = db.get(Restaurant, "R001")
        d0001 = db.get(Dish, "D0001")
        if r001 and d0001:
            now = datetime.now(timezone.utc)
            for idx, days_ago in enumerate((5, 2), start=1):
                conf_id = f"conf_seed_aarav_{idx}"
                ord_id = f"ORD-SEED00{idx}"
                if db.get(OrderConfirmation, conf_id) is None:
                    db.add(
                        OrderConfirmation(
                            id=conf_id,
                            user_id=aarav.id,
                            cart_hash=f"seed_{idx}",
                            restaurant_id=r001.id,
                            total=d0001.price,
                            item_count=1,
                            estimated_eta_minutes=22,
                            requires_high_value_confirm=False,
                            created_at=now - timedelta(days=days_ago),
                            expires_at=now - timedelta(days=days_ago) + timedelta(minutes=5),
                            used_at=now - timedelta(days=days_ago),
                        )
                    )
                    db.flush()
                if db.get(Order, ord_id) is None:
                    db.add(
                        Order(
                            id=ord_id,
                            user_id=aarav.id,
                            restaurant_id=r001.id,
                            restaurant_name=r001.name,
                            status="DELIVERED",
                            delivery_address=aarav.address,
                            city=aarav.city,
                            subtotal=d0001.price,
                            delivery_fee=0,
                            total=d0001.price,
                            estimated_eta_minutes=22,
                            confirmation_id=conf_id,
                            placed_at=now - timedelta(days=days_ago),
                            delivered_at=now - timedelta(days=days_ago) + timedelta(minutes=24),
                        )
                    )
                    db.flush()
                    db.add(
                        OrderItem(
                            order_id=ord_id,
                            dish_id=d0001.id,
                            dish_name=d0001.name,
                            veg_type=d0001.veg_type,
                            unit_price=d0001.price,
                            quantity=1,
                            line_total=d0001.price,
                        )
                    )
            db.commit()

    return {
        "restaurants_added": added_restaurants,
        "dishes_added": added_dishes,
        "demo_users_added": added_users,
    }


def main() -> None:
    init_db()
    with SessionLocal() as db:
        stats = seed_database(db)
        print(f"Seed complete: {stats}")


if __name__ == "__main__":
    main()
