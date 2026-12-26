"""Bonus: Group orders where friends add items from a shared link.

Design:
- Friends view the group and add items using the public `share_code` (no login needed).
- Each friend's item is strictly validated in code against THAT friend's declared diet &
  allergens, plus single-restaurant lock and closed-restaurant blocking.
- Only the authenticated host can preview and place the final group order, using a
  DB-backed single-use `OrderConfirmation` and explicit `high_value_confirmed=true`
  when total > ₹2,000. Host's personal cart & MCP guardrails are never bypassed.
"""

from datetime import datetime, timedelta, timezone
import hashlib
import json
import secrets
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload
from app.config import get_settings
from app.guardrails import (
    check_dish_orderable,
    compute_eta_minutes,
    normalize_allergens,
    normalize_diet,
    requires_high_value_confirm,
)
from app.models import (
    Dish,
    GroupOrder,
    GroupOrderItem,
    Order,
    OrderConfirmation,
    OrderItem,
    Restaurant,
    User,
)
from app.schemas import (
    GroupOrderAddItemRequest,
    GroupOrderItemOut,
    GroupOrderOut,
    GroupOrderPreviewOut,
    PlaceOrderOutput,
)
from app.services.commerce import _ensure_utc, _order_to_out, _utcnow


def _load_group(db: Session, share_code: str) -> GroupOrder | None:
    return db.scalar(
        select(GroupOrder)
        .options(selectinload(GroupOrder.items))
        .where(GroupOrder.share_code == share_code.strip())
        .execution_options(populate_existing=True)
    )


def _to_group_out(db: Session, grp: GroupOrder) -> GroupOrderOut:
    host = db.get(User, grp.host_user_id)
    rest = db.get(Restaurant, grp.restaurant_id) if grp.restaurant_id else None
    host_name = host.full_name.split(" ")[0] if host else "Host"

    participant_totals: dict[str, int] = {}
    items_out: list[GroupOrderItemOut] = []
    total = 0
    item_count = 0
    max_eta: int | None = None

    for it in sorted(grp.items, key=lambda x: x.id):
        total += it.line_total
        item_count += it.quantity
        participant_totals[it.participant_name] = participant_totals.get(it.participant_name, 0) + it.line_total
        items_out.append(
            GroupOrderItemOut(
                id=it.id,
                participant_name=it.participant_name,
                participant_diet=it.participant_diet,
                participant_allergens=list(it.participant_allergens or []),
                dish_id=it.dish_id,
                dish_name=it.dish_name,
                veg_type=it.veg_type,
                unit_price=it.unit_price,
                quantity=it.quantity,
                line_total=it.line_total,
            )
        )
        if host and rest:
            dish = db.get(Dish, it.dish_id)
            prep = dish.prep_minutes if dish else 20
            _, eta = compute_eta_minutes(host.lat, host.lng, rest.lat, rest.lng, prep)
            max_eta = eta if max_eta is None else max(max_eta, eta)

    return GroupOrderOut(
        id=grp.id,
        share_code=grp.share_code,
        title=grp.title,
        host_name=host_name,
        city=grp.city,
        restaurant_id=rest.id if rest else None,
        restaurant_name=rest.name if rest else None,
        restaurant_is_open=rest.is_open if rest else None,
        status=grp.status,
        created_order_id=grp.created_order_id,
        items=items_out,
        participant_totals=participant_totals,
        item_count=item_count,
        total=total,
        requires_high_value_confirm=requires_high_value_confirm(total),
        high_value_threshold=get_settings().high_value_threshold,
        estimated_eta_minutes=max_eta,
        created_at=_ensure_utc(grp.created_at) or _utcnow(),
    )


def create_group_order(
    db: Session,
    host: User,
    *,
    title: str,
    restaurant_id: str | None = None,
) -> GroupOrderOut:
    locked_rest_id: str | None = None
    if restaurant_id:
        rest = db.get(Restaurant, restaurant_id.strip().upper())
        if rest is None:
            raise LookupError(f"Restaurant '{restaurant_id}' not found.")
        if not rest.is_open:
            raise ValueError(f"{rest.name} is currently closed and cannot host a group order.")
        if rest.city != host.city:
            raise ValueError(f"{rest.name} is in {rest.city}, not your city ({host.city}).")
        locked_rest_id = rest.id

    grp = GroupOrder(
        id=f"GRP-{secrets.token_hex(3).upper()}",
        share_code=secrets.token_urlsafe(6).replace("_", "").replace("-", "").lower()[:10],
        host_user_id=host.id,
        title=title.strip(),
        city=host.city,
        restaurant_id=locked_rest_id,
        status="OPEN",
    )
    db.add(grp)
    db.commit()
    db.refresh(grp)
    loaded = _load_group(db, grp.share_code)
    assert loaded is not None
    return _to_group_out(db, loaded)


def list_host_groups(db: Session, host: User) -> list[GroupOrderOut]:
    groups = list(
        db.scalars(
            select(GroupOrder)
            .options(selectinload(GroupOrder.items))
            .where(GroupOrder.host_user_id == host.id)
            .order_by(GroupOrder.created_at.desc())
            .limit(20)
        ).all()
    )
    return [_to_group_out(db, g) for g in groups]


def get_group_by_code(db: Session, share_code: str) -> GroupOrderOut:
    grp = _load_group(db, share_code)
    if grp is None:
        raise LookupError("Group order link not found.")
    return _to_group_out(db, grp)


def add_friend_item(db: Session, share_code: str, req: GroupOrderAddItemRequest) -> GroupOrderOut:
    grp = _load_group(db, share_code)
    if grp is None:
        raise LookupError("Group order link not found.")
    if grp.status != "OPEN":
        raise ValueError(f"This group order is already {grp.status} and cannot accept new items.")

    dish = db.get(Dish, req.dish_id.strip().upper())
    if dish is None:
        raise LookupError(f"Dish '{req.dish_id}' not found.")
    rest = db.get(Restaurant, dish.restaurant_id)
    if rest is None:
        raise LookupError("Restaurant not found.")
    if rest.city != grp.city:
        raise ValueError(f"{rest.name} is in {rest.city}, not the group's city ({grp.city}).")

    if grp.restaurant_id and grp.restaurant_id != rest.id:
        locked = db.get(Restaurant, grp.restaurant_id)
        locked_name = locked.name if locked else grp.restaurant_id
        raise ValueError(
            f"This group order is locked to {locked_name}. Please pick a dish from that menu."
        )

    diet = normalize_diet(req.participant_diet)
    allergens = normalize_allergens(req.participant_allergens)

    safety = check_dish_orderable(
        user_diet=diet,
        user_allergens=allergens,
        restaurant_is_open=rest.is_open,
        restaurant_name=rest.name,
        dish_name=dish.name,
        dish_veg_type=dish.veg_type,
        dish_jain_friendly=dish.jain_friendly,
        dish_allergens=dish.allergens,
    )
    if not safety.allowed:
        raise ValueError(safety.message or "Dish blocked by safety guardrail.")

    if grp.restaurant_id is None:
        grp.restaurant_id = rest.id

    name = req.participant_name.strip()
    existing = next(
        (it for it in grp.items if it.participant_name.lower() == name.lower() and it.dish_id == dish.id),
        None,
    )
    if existing:
        existing.quantity = min(20, existing.quantity + req.quantity)
        existing.line_total = existing.unit_price * existing.quantity
    else:
        db.add(
            GroupOrderItem(
                group_order_id=grp.id,
                participant_name=name,
                participant_diet=diet,
                participant_allergens=allergens,
                dish_id=dish.id,
                dish_name=dish.name,
                veg_type=dish.veg_type,
                unit_price=dish.price,
                quantity=req.quantity,
                line_total=dish.price * req.quantity,
            )
        )
    grp.updated_at = _utcnow()
    db.commit()
    refreshed = _load_group(db, share_code)
    assert refreshed is not None
    return _to_group_out(db, refreshed)


def remove_group_item(db: Session, share_code: str, item_id: int) -> GroupOrderOut:
    grp = _load_group(db, share_code)
    if grp is None:
        raise LookupError("Group order link not found.")
    if grp.status != "OPEN":
        raise ValueError(f"This group order is {grp.status} and cannot be modified.")
    target = next((it for it in grp.items if it.id == item_id), None)
    if target is None:
        raise LookupError("Item not found in this group order.")
    db.delete(target)
    db.flush()
    remaining = [it for it in grp.items if it.id != item_id]
    if not remaining:
        grp.restaurant_id = None
    db.commit()
    refreshed = _load_group(db, share_code)
    assert refreshed is not None
    return _to_group_out(db, refreshed)


def _group_hash(grp: GroupOrderOut, host: User) -> str:
    canonical = {
        "group_id": grp.id,
        "host_id": host.id,
        "address": host.address,
        "restaurant_id": grp.restaurant_id,
        "items": sorted(
            [{"id": it.id, "dish_id": it.dish_id, "qty": it.quantity, "price": it.unit_price} for it in grp.items],
            key=lambda x: x["id"],
        ),
    }
    return hashlib.sha256(json.dumps(canonical, sort_keys=True).encode("utf-8")).hexdigest()


def preview_group_order(db: Session, host: User, share_code: str) -> GroupOrderPreviewOut:
    settings = get_settings()
    grp = _load_group(db, share_code)
    if grp is None or grp.host_user_id != host.id:
        return GroupOrderPreviewOut(ok=False, error_code="GROUP_NOT_FOUND", message="Group order not found for your account.")
    if grp.status != "OPEN":
        return GroupOrderPreviewOut(ok=False, error_code="GROUP_CLOSED", message=f"Group order is already {grp.status}.")
    if not grp.items or not grp.restaurant_id:
        return GroupOrderPreviewOut(ok=False, error_code="EMPTY_GROUP", message="No items have been added to this group order yet.")
    rest = db.get(Restaurant, grp.restaurant_id)
    if rest is None or not rest.is_open:
        return GroupOrderPreviewOut(ok=False, error_code="RESTAURANT_CLOSED", message="Selected restaurant is currently closed.")

    out = _to_group_out(db, grp)
    now = _utcnow()
    conf_id = f"gconf_{secrets.token_urlsafe(12)}"
    conf = OrderConfirmation(
        id=conf_id,
        user_id=host.id,
        cart_hash=_group_hash(out, host),
        restaurant_id=out.restaurant_id or "",
        total=out.total,
        item_count=out.item_count,
        estimated_eta_minutes=out.estimated_eta_minutes or 25,
        requires_high_value_confirm=out.requires_high_value_confirm,
        created_at=now,
        expires_at=now + timedelta(seconds=settings.confirmation_ttl_seconds),
    )
    db.add(conf)
    db.commit()
    return GroupOrderPreviewOut(
        ok=True,
        confirmation_id=conf_id,
        expires_in_seconds=settings.confirmation_ttl_seconds,
        group=out,
        requires_high_value_confirm=out.requires_high_value_confirm,
        high_value_threshold=settings.high_value_threshold,
        delivery_address=host.address,
        message=f"Group order preview ready: {out.item_count} item(s), ₹{out.total}.",
    )


def place_group_order(
    db: Session,
    host: User,
    share_code: str,
    confirmation_id: str,
    high_value_confirmed: bool = False,
) -> PlaceOrderOutput:
    settings = get_settings()
    grp = _load_group(db, share_code)
    if grp is None or grp.host_user_id != host.id:
        return PlaceOrderOutput(ok=False, error_code="GROUP_NOT_FOUND", message="Group order not found for your account.")
    if grp.status != "OPEN":
        return PlaceOrderOutput(ok=False, error_code="GROUP_CLOSED", message=f"Group order is already {grp.status}.")
    conf = db.get(OrderConfirmation, confirmation_id.strip())
    if conf is None or conf.user_id != host.id:
        return PlaceOrderOutput(ok=False, error_code="INVALID_CONFIRMATION_ID", message="Invalid confirmation_id.")
    if conf.used_at is not None:
        return PlaceOrderOutput(ok=False, error_code="CONFIRMATION_ALREADY_USED", message="confirmation_id already used.")
    expires_at = _ensure_utc(conf.expires_at)
    if expires_at is None or _utcnow() > expires_at:
        return PlaceOrderOutput(ok=False, error_code="CONFIRMATION_EXPIRED", message="confirmation_id expired. Preview again.")

    rest = db.get(Restaurant, grp.restaurant_id) if grp.restaurant_id else None
    if rest is None or not rest.is_open:
        return PlaceOrderOutput(ok=False, error_code="RESTAURANT_CLOSED", message="Restaurant is closed.")

    out = _to_group_out(db, grp)
    if _group_hash(out, host) != conf.cart_hash:
        return PlaceOrderOutput(ok=False, error_code="CART_CHANGED", message="Group items changed after preview. Preview again.")
    if out.requires_high_value_confirm and not high_value_confirmed:
        return PlaceOrderOutput(
            ok=False,
            error_code="HIGH_VALUE_CONFIRMATION_REQUIRED",
            requires_high_value_confirm=True,
            total=out.total,
            high_value_threshold=settings.high_value_threshold,
            message=f"Group total ₹{out.total} exceeds ₹{settings.high_value_threshold}. Explicit confirmation required.",
        )

    # Combine identical dishes for the OrderItem snapshot.
    merged: dict[str, dict] = {}
    for it in grp.items:
        if it.dish_id in merged:
            merged[it.dish_id]["quantity"] += it.quantity
            merged[it.dish_id]["line_total"] += it.line_total
        else:
            merged[it.dish_id] = {
                "dish_id": it.dish_id,
                "dish_name": it.dish_name,
                "veg_type": it.veg_type,
                "unit_price": it.unit_price,
                "quantity": it.quantity,
                "line_total": it.line_total,
            }

    now = _utcnow()
    conf.used_at = now
    order_id = f"ORD-{secrets.token_hex(4).upper()}"
    order = Order(
        id=order_id,
        user_id=host.id,
        restaurant_id=rest.id,
        restaurant_name=rest.name,
        status="PLACED",
        delivery_address=host.address,
        city=host.city,
        subtotal=out.total,
        delivery_fee=0,
        total=out.total,
        estimated_eta_minutes=out.estimated_eta_minutes or 25,
        confirmation_id=conf.id,
        stage_offset_seconds=0,
        placed_at=now,
    )
    db.add(order)
    db.flush()
    for row in merged.values():
        db.add(OrderItem(order_id=order.id, **row))

    grp.status = "ORDERED"
    grp.created_order_id = order.id
    grp.updated_at = now
    db.commit()

    loaded_order = db.scalar(select(Order).options(selectinload(Order.items)).where(Order.id == order.id))
    assert loaded_order is not None
    return PlaceOrderOutput(
        ok=True,
        order=_order_to_out(loaded_order),
        total=loaded_order.total,
        high_value_threshold=settings.high_value_threshold,
        message=f"Group order {grp.title} placed as {loaded_order.id} (₹{loaded_order.total})!",
    )
