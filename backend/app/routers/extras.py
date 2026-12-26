"""Endpoints for G2 preference memory, time/weather suggestions, and group orders."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload
from app.db import get_db
from app.guardrails import (
    check_dish_orderable,
    normalize_allergens,
    normalize_diet,
    sanitize_untrusted_text,
)
from app.models import GroupOrder, Restaurant, User
from app.schemas import (
    ContextSuggestionsOut,
    GroupOrderAddItemRequest,
    GroupOrderCreateRequest,
    GroupOrderOut,
    GroupOrderPlaceRequest,
    GroupOrderPreviewOut,
    PlaceOrderOutput,
    UserPreferencesOut,
)
from app.security import get_current_user
from app.services import group_orders
from app.services.context_suggestions import get_contextual_suggestions
from app.services.preferences import get_user_preferences

router = APIRouter(prefix="/api", tags=["extras"])


@router.get("/preferences", response_model=UserPreferencesOut)
def preferences_endpoint(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return get_user_preferences(db, user)


@router.get("/suggestions", response_model=ContextSuggestionsOut)
def suggestions_endpoint(
    limit: int = Query(default=4, ge=1, le=8),
    live_weather: bool = True,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_contextual_suggestions(db, user, limit=limit, use_live_weather=live_weather)


# --- Group Orders (host auth + public friend share links) ---
@router.post("/groups", response_model=GroupOrderOut, status_code=status.HTTP_201_CREATED)
def create_group_endpoint(
    payload: GroupOrderCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return group_orders.create_group_order(
            db, user, title=payload.title, restaurant_id=payload.restaurant_id
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/groups", response_model=list[GroupOrderOut])
def list_groups_endpoint(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return group_orders.list_host_groups(db, user)


@router.get("/groups/{share_code}", response_model=GroupOrderOut)
def get_group_public(share_code: str, db: Session = Depends(get_db)):
    try:
        return group_orders.get_group_by_code(db, share_code)
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/groups/{share_code}/catalog")
def get_group_catalog_public(
    share_code: str,
    restaurant_id: str | None = None,
    diet: str = "nonveg",
    allergens: str = "",
    db: Session = Depends(get_db),
):
    """Public catalog for friends on a shared group order link."""
    grp = db.scalar(select(GroupOrder).where(GroupOrder.share_code == share_code.strip()))
    if grp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group order link not found.")

    try:
        eff_diet = normalize_diet(diet)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    eff_allergens = normalize_allergens([a for a in allergens.split(",") if a.strip()])

    target_rid = (grp.restaurant_id or restaurant_id or "").strip().upper()
    if target_rid:
        rest = db.scalar(
            select(Restaurant)
            .options(selectinload(Restaurant.dishes))
            .where(Restaurant.id == target_rid, Restaurant.city == grp.city)
        )
        if rest is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Restaurant not found in group city.")
        clean_desc, _, _ = sanitize_untrusted_text(rest.description, fallback=f"{rest.cuisine} restaurant in {rest.city}.")
        dishes_out = []
        for d in sorted(rest.dishes, key=lambda x: (-x.rating, x.price)):
            safety = check_dish_orderable(
                user_diet=eff_diet,
                user_allergens=eff_allergens,
                restaurant_is_open=rest.is_open,
                restaurant_name=rest.name,
                dish_name=d.name,
                dish_veg_type=d.veg_type,
                dish_jain_friendly=d.jain_friendly,
                dish_allergens=d.allergens,
            )
            dishes_out.append(
                {
                    "id": d.id,
                    "name": d.name,
                    "veg_type": d.veg_type,
                    "jain_friendly": d.jain_friendly,
                    "spice_level": d.spice_level,
                    "allergens": list(d.allergens or []),
                    "price": d.price,
                    "rating": d.rating,
                    "safe_for_friend": safety.allowed,
                    "blocked_reason": safety.message if not safety.allowed else None,
                }
            )
        return {
            "mode": "menu",
            "locked": bool(grp.restaurant_id),
            "restaurant": {
                "id": rest.id,
                "name": rest.name,
                "cuisine": rest.cuisine,
                "description": clean_desc,
                "rating": rest.rating,
                "is_open": rest.is_open,
            },
            "dishes": dishes_out,
        }

    open_rests = list(
        db.scalars(
            select(Restaurant)
            .where(Restaurant.city == grp.city, Restaurant.is_open.is_(True))
            .order_by(Restaurant.rating.desc())
        ).all()
    )
    return {
        "mode": "restaurants",
        "locked": False,
        "restaurants": [
            {
                "id": r.id,
                "name": r.name,
                "cuisine": r.cuisine,
                "rating": r.rating,
                "price_band": r.price_band,
                "description": sanitize_untrusted_text(r.description, fallback=f"{r.cuisine} restaurant in {r.city}.")[0],
            }
            for r in open_rests
        ],
    }


@router.post("/groups/{share_code}/items", response_model=GroupOrderOut)
def add_group_item_public(
    share_code: str,
    payload: GroupOrderAddItemRequest,
    db: Session = Depends(get_db),
):
    try:
        return group_orders.add_friend_item(db, share_code, payload)
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.delete("/groups/{share_code}/items/{item_id}", response_model=GroupOrderOut)
def delete_group_item_public(share_code: str, item_id: int, db: Session = Depends(get_db)):
    try:
        return group_orders.remove_group_item(db, share_code, item_id)
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/groups/{share_code}/preview", response_model=GroupOrderPreviewOut)
def preview_group_endpoint(
    share_code: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = group_orders.preview_group_order(db, user, share_code)
    if not res.ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=res.model_dump(mode="json"))
    return res


@router.post("/groups/{share_code}/place", response_model=PlaceOrderOutput)
def place_group_endpoint(
    share_code: str,
    payload: GroupOrderPlaceRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = group_orders.place_group_order(
        db,
        user,
        share_code,
        confirmation_id=payload.confirmation_id,
        high_value_confirmed=payload.high_value_confirmed,
    )
    if not res.ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=res.model_dump(mode="json"))
    return res
