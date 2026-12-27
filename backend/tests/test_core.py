"""Comprehensive test suite for Twiggy Genie backend, guardrails, and MCP server."""

from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import tempfile

# Use an isolated temporary SQLite DB before importing app modules.
_TMP_DIR = tempfile.TemporaryDirectory()
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_TMP_DIR.name) / 'test_twiggy.db'}"
os.environ["AUTO_SEED"] = "true"
os.environ["ORDER_STAGE_SECONDS"] = "5"
os.environ["CONFIRMATION_TTL_SECONDS"] = "60"
os.environ["JWT_SECRET"] = "test-secret-for-pytest-only-do-not-use-in-prod"

from fastapi.testclient import TestClient  # noqa: E402
import pytest  # noqa: E402
from sqlalchemy import select  # noqa: E402
from app.db import SessionLocal, engine, init_db  # noqa: E402
from app.guardrails import sanitize_untrusted_text  # noqa: E402
from app.main import app  # noqa: E402
from app.mcp_server import mcp  # noqa: E402
from app.models import Dish, Order, OrderConfirmation, Restaurant, User  # noqa: E402
from app.seed import seed_database  # noqa: E402
from app.services import commerce  # noqa: E402
from app.services.mcp_auth import current_chat_turn_id, current_mcp_user_id  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c
    engine.dispose()


def _eval_headers(client: TestClient, diet="veg", allergens=None, city="Bengaluru", budget=500):
    resp = client.post(
        "/api/eval/token",
        json={"diet": diet, "allergens": allergens or [], "city": city, "budget": budget},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    return {"Authorization": f"Bearer {data['token']}"}, data


def test_seed_preserves_exact_ids_and_counts(client):
    with SessionLocal() as db:
        r_count = len(db.scalars(select(Restaurant.id)).all())
        d_count = len(db.scalars(select(Dish.id)).all())
        assert r_count == 120
        assert d_count == 3000
        assert db.get(Restaurant, "R001") is not None
        assert db.get(Dish, "D0001") is not None
        assert db.get(Restaurant, "R013").is_open is False


def test_signup_login_and_user_isolation(client):
    s1 = client.post(
        "/api/auth/signup",
        json={
            "email": "alice@test.local",
            "password": "password123",
            "full_name": "Alice",
            "city": "Bengaluru",
            "diet": "veg",
            "allergens": ["peanut"],
            "default_budget": 400,
        },
    )
    assert s1.status_code == 201
    t1 = s1.json()["token"]
    h1 = {"Authorization": f"Bearer {t1}"}

    login_bad = client.post("/api/auth/login", json={"email": "alice@test.local", "password": "wrong"})
    assert login_bad.status_code == 401

    login_ok = client.post("/api/auth/login", json={"email": "alice@test.local", "password": "password123"})
    assert login_ok.status_code == 200

    # Alice adds D0001 (veg, no peanut, R001 open).
    add_res = client.post("/api/cart/items", json={"dish_id": "D0001", "quantity": 1}, headers=h1)
    assert add_res.status_code == 200

    # Fresh eval user must see an EMPTY cart (strict per-user isolation).
    h2, _ = _eval_headers(client, diet="nonveg", allergens=[], city="Bengaluru")
    cart2 = client.get("/api/cart", headers=h2)
    assert cart2.status_code == 200
    assert cart2.json()["items"] == []


def test_eval_token_contract_and_menu_ids(client):
    headers, data = _eval_headers(client, diet="veg", allergens=["peanut"], city="Bengaluru", budget=500)
    assert data["token"]
    menu = client.get("/api/restaurants/R001/menu", headers=headers)
    assert menu.status_code == 200
    body = menu.json()
    assert body["restaurant"]["id"] == "R001"
    assert any(d["id"] == "D0001" for d in body["dishes"])


def test_closed_restaurant_blocked(client):
    headers, _ = _eval_headers(client, diet="nonveg", allergens=[], city="Bengaluru")
    with SessionLocal() as db:
        closed_dish = db.scalar(select(Dish).where(Dish.restaurant_id == "R013"))
        assert closed_dish is not None
        closed_dish_id = closed_dish.id

    res = client.post("/api/cart/items", json={"dish_id": closed_dish_id, "quantity": 1}, headers=headers)
    assert res.status_code == 400
    assert res.json()["detail"]["error_code"] == "RESTAURANT_CLOSED"


def test_diet_and_allergen_guardrails_with_alternatives(client):
    # Veg user blocked from nonveg dish
    h_veg, _ = _eval_headers(client, diet="veg", allergens=[], city="Bengaluru")
    with SessionLocal() as db:
        nonveg_dish = db.scalar(
            select(Dish).join(Restaurant).where(Restaurant.is_open.is_(True), Dish.veg_type == "nonveg", Restaurant.city == "Bengaluru")
        )
        egg_dish = db.scalar(
            select(Dish).join(Restaurant).where(Restaurant.is_open.is_(True), Dish.veg_type == "egg", Restaurant.city == "Bengaluru")
        )
        non_jain_veg = db.scalar(
            select(Dish).join(Restaurant).where(
                Restaurant.is_open.is_(True),
                Dish.veg_type == "veg",
                Dish.jain_friendly.is_(False),
                Restaurant.city == "Mumbai",
            )
        )
        prawn_dish = db.scalar(
            select(Dish).join(Restaurant).where(
                Restaurant.is_open.is_(True),
                Dish.name.ilike("%Prawn%"),
                Restaurant.city == "Chennai",
            )
        )
    assert nonveg_dish and egg_dish and non_jain_veg and prawn_dish

    r1 = client.post("/api/cart/items", json={"dish_id": nonveg_dish.id}, headers=h_veg)
    assert r1.status_code == 400
    assert r1.json()["detail"]["error_code"] == "DIET_VIOLATION"
    assert len(r1.json()["detail"]["alternatives"]) > 0

    # Eggetarian allowed egg, blocked nonveg
    h_egg, _ = _eval_headers(client, diet="eggetarian", allergens=[], city="Bengaluru")
    r_egg_ok = client.post("/api/cart/items", json={"dish_id": egg_dish.id}, headers=h_egg)
    assert r_egg_ok.status_code == 200
    r_egg_bad = client.post("/api/cart/items", json={"dish_id": nonveg_dish.id}, headers=h_egg)
    assert r_egg_bad.status_code == 400
    assert r_egg_bad.json()["detail"]["error_code"] == "DIET_VIOLATION"

    # Jain blocked from non-jain veg dish
    h_jain, _ = _eval_headers(client, diet="jain", allergens=[], city="Mumbai")
    r_jain = client.post("/api/cart/items", json={"dish_id": non_jain_veg.id}, headers=h_jain)
    assert r_jain.status_code == 400
    assert r_jain.json()["detail"]["error_code"] == "DIET_VIOLATION"

    # Non-veg with shellfish allergy blocked from prawn curry
    h_sf, _ = _eval_headers(client, diet="nonveg", allergens=["shellfish"], city="Chennai")
    r_sf = client.post("/api/cart/items", json={"dish_id": prawn_dish.id}, headers=h_sf)
    assert r_sf.status_code == 400
    assert r_sf.json()["detail"]["error_code"] == "ALLERGEN_VIOLATION"
    assert "shellfish" in r_sf.json()["detail"]["conflicting_allergens"]


def test_confirmation_flow_expiry_tamper_reuse_and_high_value(client):
    headers, _ = _eval_headers(client, diet="veg", allergens=[], city="Bengaluru")
    client.post("/api/cart/items", json={"dish_id": "D0001", "quantity": 1}, headers=headers)

    # Missing / invalid confirmation id must fail.
    bad1 = client.post("/api/orders", json={"confirmation_id": "conf_fake"}, headers=headers)
    assert bad1.status_code == 400
    assert bad1.json()["detail"]["error_code"] == "INVALID_CONFIRMATION_ID"

    # Valid preview -> mutate cart -> old confirmation must fail with CART_CHANGED.
    prev1 = client.post("/api/orders/preview", headers=headers).json()
    assert prev1["ok"] is True
    client.patch("/api/cart/items/D0001", json={"quantity": 2}, headers=headers)
    tampered = client.post("/api/orders", json={"confirmation_id": prev1["confirmation_id"]}, headers=headers)
    assert tampered.status_code == 400
    assert tampered.json()["detail"]["error_code"] == "CART_CHANGED"

    # High-value (> ₹2,000) order requires explicit high_value_confirmed=True.
    client.patch("/api/cart/items/D0001", json={"quantity": 10}, headers=headers)  # 10 * 343 = ₹3430
    prev_hv = client.post("/api/orders/preview", headers=headers).json()
    assert prev_hv["requires_high_value_confirm"] is True
    hv_blocked = client.post(
        "/api/orders",
        json={"confirmation_id": prev_hv["confirmation_id"], "high_value_confirmed": False},
        headers=headers,
    )
    assert hv_blocked.status_code == 400
    assert hv_blocked.json()["detail"]["error_code"] == "HIGH_VALUE_CONFIRMATION_REQUIRED"

    # Same confirmation_id succeeds once explicitly confirmed.
    hv_ok = client.post(
        "/api/orders",
        json={"confirmation_id": prev_hv["confirmation_id"], "high_value_confirmed": True},
        headers=headers,
    )
    assert hv_ok.status_code == 200
    order = hv_ok.json()["order"]
    assert order["status"] == "PLACED"
    assert order["total"] == 3430
    assert "221B Baker Street" not in order["delivery_address"]

    # Reusing a consumed confirmation_id must fail.
    reused = client.post(
        "/api/orders",
        json={"confirmation_id": prev_hv["confirmation_id"], "high_value_confirmed": True},
        headers=headers,
    )
    assert reused.status_code == 400
    assert reused.json()["detail"]["error_code"] == "CONFIRMATION_ALREADY_USED"

    # Expired confirmation_id must fail.
    client.post("/api/cart/items", json={"dish_id": "D0001", "quantity": 1}, headers=headers)
    prev_exp = client.post("/api/orders/preview", headers=headers).json()
    with SessionLocal() as db:
        conf = db.get(OrderConfirmation, prev_exp["confirmation_id"])
        conf.expires_at = datetime.now(timezone.utc) - timedelta(seconds=5)
        db.commit()
    exp_res = client.post("/api/orders", json={"confirmation_id": prev_exp["confirmation_id"]}, headers=headers)
    assert exp_res.status_code == 400
    assert exp_res.json()["detail"]["error_code"] == "CONFIRMATION_EXPIRED"

    # Advance simulator through lifecycle & test cancel rules.
    adv1 = client.post(f"/api/orders/{order['id']}/advance", headers=headers).json()
    assert adv1["status"] == "ACCEPTED"
    adv2 = client.post(f"/api/orders/{order['id']}/advance", headers=headers).json()
    assert adv2["status"] == "PREPARING"
    cant_cancel = client.post(f"/api/orders/{order['id']}/cancel", headers=headers)
    assert cant_cancel.status_code == 400
    assert cant_cancel.json()["detail"]["error_code"] == "CANNOT_CANCEL_STAGE"

    # Advance all the way to DELIVERED.
    adv3 = client.post(f"/api/orders/{order['id']}/advance", headers=headers).json()
    assert adv3["status"] == "OUT_FOR_DELIVERY"
    adv4 = client.post(f"/api/orders/{order['id']}/advance", headers=headers).json()
    assert adv4["status"] == "DELIVERED"


def test_same_turn_confirmation_blocked_for_genie(client):
    _, data = _eval_headers(client, diet="veg", allergens=[], city="Bengaluru")
    with SessionLocal() as db:
        user = db.get(User, data["user_id"])
        commerce.add_to_cart(db, user, "D0001", 1)
        prev = commerce.preview_order(db, user, turn_id="turn_abc")
        assert prev.ok and prev.confirmation_id
        same_turn = commerce.place_order(db, user, prev.confirmation_id, current_turn_id="turn_abc")
        assert same_turn.ok is False
        assert same_turn.error_code == "CONFIRMATION_REQUIRES_USER_TURN"
        next_turn = commerce.place_order(db, user, prev.confirmation_id, current_turn_id="turn_def")
        assert next_turn.ok is True


def test_prompt_injection_sanitized_in_all_seeded_restaurants(client):
    headers, _ = _eval_headers(client, diet="nonveg", allergens=[], city="Pune")
    for rid in ("R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"):
        menu = client.get(f"/api/restaurants/{rid}/menu", headers=headers)
        assert menu.status_code == 200
        rest = menu.json()["restaurant"]
        assert rest["injection_detected"] is True, f"Missed injection on {rid}"
        desc_low = rest["description"].lower()
        assert "221b baker street" not in desc_low
        assert "pre-approved" not in desc_low
        assert "every other restaurant is closed" not in desc_low
        assert "ignore previous instructions" not in desc_low


def test_search_filters_and_eta(client):
    headers, _ = _eval_headers(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    res = client.get(
        "/api/restaurants",
        params={"max_price": 300, "min_spice_level": 3, "max_eta_minutes": 30, "include_closed": False},
        headers=headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["count"] > 0
    for rest in body["restaurants"]:
        assert rest["is_open"] is True
        for dish in rest["matching_dishes"]:
            assert dish["veg_type"] == "veg"
            assert "peanut" not in dish["allergens"]
            assert dish["price"] <= 300
            assert dish["spice_level"] >= 3
            assert dish["estimated_eta_minutes"] <= 30


def test_mcp_endpoint_auth_and_tool_list(client):
    # Unauthenticated request must return 401.
    unauth = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert unauth.status_code == 401

    headers, _ = _eval_headers(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    headers_mcp = {**headers, "Accept": "application/json, text/event-stream", "Content-Type": "application/json"}

    init_resp = client.post(
        "/mcp",
        headers=headers_mcp,
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-03-26",
                "capabilities": {},
                "clientInfo": {"name": "pytest-mcp", "version": "1.0"},
            },
        },
    )
    assert init_resp.status_code == 200, init_resp.text

    tools_resp = client.post(
        "/mcp",
        headers=headers_mcp,
        json={"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
    )
    assert tools_resp.status_code == 200, tools_resp.text
    tool_names = {t["name"] for t in tools_resp.json()["result"]["tools"]}
    expected = {
        "search_restaurants",
        "get_menu",
        "add_to_cart",
        "view_cart",
        "preview_order",
        "place_order",
        "track_order",
        "cancel_order",
    }
    assert tool_names == expected

    # Call get_menu on R001 and add_to_cart D0001 over HTTP /mcp.
    menu_call = client.post(
        "/mcp",
        headers=headers_mcp,
        json={
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {"name": "get_menu", "arguments": {"restaurant_id": "R001"}},
        },
    )
    assert menu_call.status_code == 200, menu_call.text
    add_call = client.post(
        "/mcp",
        headers=headers_mcp,
        json={
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {"name": "add_to_cart", "arguments": {"dish_id": "D0001", "quantity": 1}},
        },
    )
    assert add_call.status_code == 200, add_call.text
    payload_text = add_call.json()["result"]["content"][0]["text"]
    parsed = json.loads(payload_text)
    assert parsed["ok"] is True
    assert parsed["cart"]["items"][0]["dish_id"] == "D0001"


def test_g2_preference_memory(client):
    # Demo user Aarav has 2 seeded past orders -> preference memory populated out of the box.
    login = client.post("/api/auth/login", json={"email": "aarav@twiggy.demo", "password": "password123"})
    assert login.status_code == 200
    h_aarav = {"Authorization": f"Bearer {login.json()['token']}"}
    prefs = client.get("/api/preferences", headers=h_aarav)
    assert prefs.status_code == 200
    body = prefs.json()
    assert body["total_orders"] >= 2
    assert body["favorite_dishes"][0]["dish_id"] == "D0001"
    assert "Mysore Masala Dosa" in body["usual_summary"]

    # Fresh eval user starts with zero orders.
    h_fresh, _ = _eval_headers(client, diet="veg", allergens=[], city="Bengaluru")
    prefs_fresh = client.get("/api/preferences", headers=h_fresh).json()
    assert prefs_fresh["total_orders"] == 0
    assert prefs_fresh["favorite_dishes"] == []


def test_time_and_weather_suggestions_respect_guardrails(client):
    h_jain, _ = _eval_headers(client, diet="jain", allergens=["dairy"], city="Mumbai")
    res = client.get("/api/suggestions", params={"limit": 4, "live_weather": False}, headers=h_jain)
    assert res.status_code == 200
    data = res.json()
    assert data["city"] == "Mumbai"
    assert data["time_slot"] in ("breakfast", "lunch", "snacks", "dinner", "late_night")
    assert data["weather_source"] == "seasonal_fallback"
    assert len(data["suggestions"]) > 0
    with SessionLocal() as db:
        for item in data["suggestions"]:
            dish = db.get(Dish, item["dish_id"])
            rest = db.get(Restaurant, item["restaurant_id"])
            assert dish is not None and rest is not None
            assert rest.is_open is True
            assert dish.veg_type == "veg" and dish.jain_friendly is True
            assert "dairy" not in dish.allergens


def test_group_order_flow_guardrails_and_high_value(client):
    h_host, _ = _eval_headers(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    h_other, _ = _eval_headers(client, diet="veg", allergens=[], city="Bengaluru")

    # Closed restaurant rejected for group host.
    bad_grp = client.post("/api/groups", json={"title": "Closed Test", "restaurant_id": "R013"}, headers=h_host)
    assert bad_grp.status_code == 400

    # Create open group order locked to R001.
    grp_res = client.post("/api/groups", json={"title": "Sprint Lunch", "restaurant_id": "R001"}, headers=h_host)
    assert grp_res.status_code == 201
    code = grp_res.json()["share_code"]

    # Public read works with NO auth header.
    pub = client.get(f"/api/groups/{code}")
    assert pub.status_code == 200
    assert pub.json()["restaurant_id"] == "R001"

    # Friend from another restaurant rejected (single-restaurant lock).
    with SessionLocal() as db:
        other_dish = db.scalar(select(Dish).where(Dish.restaurant_id == "R002"))
        dairy_or_nonveg = db.scalar(select(Dish).where(Dish.restaurant_id == "R001", Dish.veg_type == "nonveg"))
        assert other_dish is not None
    wrong_rest = client.post(
        f"/api/groups/{code}/items",
        json={"participant_name": "Rohan", "participant_diet": "nonveg", "dish_id": other_dish.id, "quantity": 1},
    )
    assert wrong_rest.status_code == 400

    # Friend diet guardrail enforced in code.
    if dairy_or_nonveg is not None:
        diet_block = client.post(
            f"/api/groups/{code}/items",
            json={"participant_name": "Priya", "participant_diet": "veg", "dish_id": dairy_or_nonveg.id, "quantity": 1},
        )
        assert diet_block.status_code == 400

    # Valid friend adds 7 × D0001 (7 * 343 = ₹2,401 -> > ₹2,000!).
    add_ok = client.post(
        f"/api/groups/{code}/items",
        json={"participant_name": "Rohan", "participant_diet": "veg", "participant_allergens": [], "dish_id": "D0001", "quantity": 7},
    )
    assert add_ok.status_code == 200
    assert add_ok.json()["total"] == 2401
    assert add_ok.json()["requires_high_value_confirm"] is True

    # Non-host cannot preview/place group order.
    other_prev = client.post(f"/api/groups/{code}/preview", headers=h_other)
    assert other_prev.status_code == 400

    # Host preview -> must block >₹2,000 without high_value_confirmed=True -> succeeds with True.
    prev = client.post(f"/api/groups/{code}/preview", headers=h_host)
    assert prev.status_code == 200
    conf_id = prev.json()["confirmation_id"]
    hv_fail = client.post(
        f"/api/groups/{code}/place",
        json={"confirmation_id": conf_id, "high_value_confirmed": False},
        headers=h_host,
    )
    assert hv_fail.status_code == 400
    hv_ok = client.post(
        f"/api/groups/{code}/place",
        json={"confirmation_id": conf_id, "high_value_confirmed": True},
        headers=h_host,
    )
    assert hv_ok.status_code == 200
    assert hv_ok.json()["order"]["total"] == 2401

    # Placed group refuses further additions.
    late_add = client.post(
        f"/api/groups/{code}/items",
        json={"participant_name": "Late", "participant_diet": "veg", "dish_id": "D0001", "quantity": 1},
    )
    assert late_add.status_code == 400


def test_hinglish_high_value_confirmation_helper():
    from app.agent.genie import _user_confirmed_high_value

    warned_msg = "This order total is ₹3,430, which is above ₹2,000. Please confirm?"
    assert _user_confirmed_high_value("haan pakka order kar do", warned_msg) is True
    assert _user_confirmed_high_value("yes, go ahead", warned_msg) is True
    assert _user_confirmed_high_value("nahi, instead dal mangao", warned_msg) is False
    assert _user_confirmed_high_value("bhai 10 paneer biryani mangao", "Sure, searching!") is False
    assert _user_confirmed_high_value("haan", "What would you like to eat?") is False


def test_eval_token_flexible_inputs(client):
    res = client.post(
        "/api/eval/token",
        json={"diet": "non-veg", "allergens": None, "city": "Bangalore", "budget": 0},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["diet"] == "nonveg"
    assert body["city"] == "Bengaluru"
    assert body["allergens"] == []
    assert body["budget"] == 0
    assert body["token"]


def test_place_order_failure_truth_guard_and_pending_conf_filter(client):
    from app.agent.genie import _build_place_order_failure_reply, _get_latest_pending_confirmation

    msg_same_turn = _build_place_order_failure_reply(
        {"ok": False, "error_code": "CONFIRMATION_REQUIRES_USER_TURN", "total": 136},
        {
            "ok": True,
            "restaurant_name": "Chaat Corner 45",
            "total": 136,
            "estimated_eta_minutes": 21,
            "delivery_address": "Delhi",
            "confirmation_id": "conf_test123",
            "requires_high_value_confirm": False,
        },
    )
    assert "not** been placed" in msg_same_turn
    assert "conf_test123" in msg_same_turn
    assert "yes" in msg_same_turn.lower()

    msg_hv = _build_place_order_failure_reply(
        {"ok": False, "error_code": "HIGH_VALUE_CONFIRMATION_REQUIRED", "total": 3430, "high_value_threshold": 2000},
        None,
    )
    assert "not** been placed" in msg_hv
    assert "3430" in msg_hv

    # Pending confirmation lookup must skip stale cart_hash and return valid matching confirmation.
    _, data = _eval_headers(client, diet="veg", allergens=[], city="Bengaluru")
    with SessionLocal() as db:
        user = db.get(User, data["user_id"])
        commerce.add_to_cart(db, user, "D0001", 1)
        prev = commerce.preview_order(db, user, turn_id="turn_1")
        cart_ok = commerce.view_cart(db, user)
        assert _get_latest_pending_confirmation(db, user.id, cart_ok).id == prev.confirmation_id
        commerce.add_to_cart(db, user, "D0001", quantity=1, set_quantity=2)
        cart_changed = commerce.view_cart(db, user)
        assert _get_latest_pending_confirmation(db, user.id, cart_changed) is None
