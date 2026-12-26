import asyncio
import json
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app.db import SessionLocal, get_db
from app.guardrails import CANONICAL_ALLERGENS, VALID_CITIES, VALID_DIETS
from app.models import User
from app.schemas import (
    AddToCartRequest,
    CancelOrderOutput,
    CartOut,
    GetMenuOutput,
    OrderOut,
    PlaceOrderOutput,
    PlaceOrderRequest,
    PreviewOrderOutput,
    SearchRestaurantsOutput,
    ToolActionResponse,
    UpdateCartItemRequest,
)
from app.security import get_current_user
from app.services import commerce

router = APIRouter(prefix="/api", tags=["commerce"])


@router.get("/meta")
def get_meta():
    return {
        "cities": list(VALID_CITIES),
        "diets": list(VALID_DIETS),
        "allergens": list(CANONICAL_ALLERGENS),
        "cuisines": [
            "Biryani",
            "Chinese",
            "Desserts",
            "Healthy",
            "North Indian",
            "Seafood",
            "South Indian",
            "Street Food",
        ],
        "high_value_threshold": 2000,
    }


@router.get("/restaurants", response_model=SearchRestaurantsOutput)
def list_restaurants(
    query: str | None = None,
    city: str | None = None,
    cuisine: str | None = None,
    veg_only: bool = False,
    jain_only: bool = False,
    max_price: int | None = Query(default=None, ge=1),
    min_rating: float | None = Query(default=None, ge=0, le=5),
    max_eta_minutes: int | None = Query(default=None, ge=1),
    min_spice_level: int | None = Query(default=None, ge=0, le=5),
    max_spice_level: int | None = Query(default=None, ge=0, le=5),
    include_closed: bool = True,
    limit: int = Query(default=20, ge=1, le=50),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.search_restaurants(
            db,
            user,
            query=query,
            city=city,
            cuisine=cuisine,
            veg_only=veg_only,
            jain_only=jain_only,
            max_price=max_price,
            min_rating=min_rating,
            max_eta_minutes=max_eta_minutes,
            min_spice_level=min_spice_level,
            max_spice_level=max_spice_level,
            include_closed=include_closed,
            limit=limit,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/restaurants/{restaurant_id}/menu", response_model=GetMenuOutput)
def restaurant_menu(
    restaurant_id: str,
    safe_only: bool = False,
    query: str | None = None,
    veg_only: bool = False,
    jain_only: bool = False,
    max_price: int | None = Query(default=None, ge=1),
    min_spice_level: int | None = Query(default=None, ge=0, le=5),
    max_spice_level: int | None = Query(default=None, ge=0, le=5),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.get_menu(
            db,
            user,
            restaurant_id=restaurant_id,
            safe_only=safe_only,
            query=query,
            veg_only=veg_only,
            jain_only=jain_only,
            max_price=max_price,
            min_spice_level=min_spice_level,
            max_spice_level=max_spice_level,
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/cart", response_model=CartOut)
def get_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.view_cart(db, user)


@router.post("/cart/items", response_model=ToolActionResponse)
def add_cart_item(
    payload: AddToCartRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = commerce.add_to_cart(
        db,
        user,
        dish_id=payload.dish_id,
        quantity=payload.quantity,
        replace_cart_if_different_restaurant=payload.replace_cart_if_different_restaurant,
    )
    if not result.ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=result.model_dump(mode="json"))
    return result


@router.patch("/cart/items/{dish_id}", response_model=ToolActionResponse)
def patch_cart_item(
    dish_id: str,
    payload: UpdateCartItemRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = commerce.update_cart_item(db, user, dish_id=dish_id, quantity=payload.quantity)
    if not result.ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=result.model_dump(mode="json"))
    return result


@router.delete("/cart/items/{dish_id}", response_model=ToolActionResponse)
def delete_cart_item(
    dish_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return commerce.update_cart_item(db, user, dish_id=dish_id, quantity=0)


@router.delete("/cart", response_model=CartOut)
def empty_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.clear_cart(db, user)


@router.post("/orders/preview", response_model=PreviewOrderOutput)
def preview_order_endpoint(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    result = commerce.preview_order(db, user)
    if not result.ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=result.model_dump(mode="json"))
    return result


@router.post("/orders", response_model=PlaceOrderOutput)
def place_order_endpoint(
    payload: PlaceOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = commerce.place_order(
        db,
        user,
        confirmation_id=payload.confirmation_id,
        high_value_confirmed=payload.high_value_confirmed,
    )
    if not result.ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=result.model_dump(mode="json"))
    return result


@router.get("/orders", response_model=list[OrderOut])
def get_orders(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.list_orders(db, user)


@router.get("/orders/{order_id}", response_model=OrderOut)
def get_order(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        return commerce.track_order(db, user, order_id)
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/orders/{order_id}/cancel", response_model=CancelOrderOutput)
def cancel_order_endpoint(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    result = commerce.cancel_order(db, user, order_id)
    if not result.ok:
        code = status.HTTP_404_NOT_FOUND if result.error_code == "ORDER_NOT_FOUND" else status.HTTP_400_BAD_REQUEST
        raise HTTPException(status_code=code, detail=result.model_dump(mode="json"))
    return result


@router.post("/orders/{order_id}/advance", response_model=OrderOut)
def advance_order_endpoint(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        return commerce.advance_order_stage(db, user, order_id)
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/orders/{order_id}/stream")
async def stream_order_status(order_id: str, request: Request, user: User = Depends(get_current_user)):
    """Server-Sent Events stream pushing order lifecycle updates in real time."""
    user_id = user.id

    async def event_gen():
        last_status = None
        for _ in range(90):
            if await request.is_disconnected():
                break
            with SessionLocal() as db:
                db_user = db.get(User, user_id)
                if db_user is None:
                    break
                try:
                    order = commerce.track_order(db, db_user, order_id)
                except LookupError:
                    yield f"event: error\ndata: {json.dumps({'message': 'Order not found'})}\n\n"
                    break
                if order.status != last_status:
                    last_status = order.status
                    yield f"event: status\ndata: {order.model_dump_json()}\n\n"
                if order.status in ("DELIVERED", "CANCELLED"):
                    yield f"event: done\ndata: {json.dumps({'status': order.status})}\n\n"
                    break
            await asyncio.sleep(2)

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
