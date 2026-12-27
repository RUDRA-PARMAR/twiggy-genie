"""Twiggy Genie multi-turn agent using Gemini (google-genai) + the shared MCP tools.

Discovers tools directly from FastMCP (`mcp.list_tools()`) and invokes them through
`mcp.call_tool(...)`, guaranteeing a single tool contract and guardrail path across
external MCP clients (Claude Desktop, Cursor, MCP Inspector) and the web chat UI.
"""

from collections.abc import AsyncIterator
import asyncio
import json
import re
import secrets
import time
from typing import Any
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.agent.prompts import build_system_prompt
from app.config import get_settings
from app.db import SessionLocal
from app.mcp_server import mcp
from app.models import ChatMessage, OrderConfirmation, User
from app.services import commerce
from app.services.context_suggestions import get_contextual_suggestions
from app.services.mcp_auth import current_chat_turn_id, current_mcp_user_id
from app.services.preferences import format_preferences_for_prompt, get_user_preferences

# Published Gemini 3.5 Flash-Lite global tier pricing (USD per 1M tokens) for M6 eval reporting.
GEMINI_INPUT_USD_PER_M = 0.30
GEMINI_OUTPUT_USD_PER_M = 2.50
USD_TO_INR = 84.0
MAX_TOOL_ITERATIONS = 8
GEMINI_TIMEOUT_SECONDS = 45.0
GEMINI_MAX_RETRIES = 3

_AFFIRMATIVE_RE = re.compile(
    r"\b(yes|yeah|yep|yup|confirm|confirmed|go ahead|proceed|place it|place the order|place order|approve|approved|ok|okay|sure|haan|han|pakka|done hai|chalta hai|theek hai|thik hai|kar do|kardo|book it|do it)\b",
    re.I,
)
_NEGATIVE_RE = re.compile(r"\b(no|nahi|nah|not now|don't|dont|cancel|stop|wait|mat|ruko|instead|change|swap)\b", re.I)


def _strip_schema_for_gemini(schema: dict[str, Any]) -> dict[str, Any]:
    """Convert JSON Schema from FastMCP into the Gemini FunctionDeclaration subset."""
    if not isinstance(schema, dict):
        return {"type": "STRING"}

    defs = schema.get("$defs", {})

    def _clean(node: Any) -> dict[str, Any]:
        if not isinstance(node, dict):
            return {"type": "STRING"}
        if "$ref" in node:
            ref_name = node["$ref"].split("/")[-1]
            return _clean(defs.get(ref_name, {"type": "OBJECT"}))

        nullable = False
        if "anyOf" in node:
            non_null = []
            for branch in node["anyOf"]:
                if isinstance(branch, dict) and branch.get("type") == "null":
                    nullable = True
                else:
                    non_null.append(branch)
            if non_null:
                merged = _clean(non_null[0])
                if nullable:
                    merged["nullable"] = True
                if "description" in node and "description" not in merged:
                    merged["description"] = node["description"]
                return merged

        raw_type = node.get("type", "object")
        if isinstance(raw_type, list):
            if "null" in raw_type:
                nullable = True
            raw_type = next((t for t in raw_type if t != "null"), "string")

        type_map = {
            "string": "STRING",
            "integer": "INTEGER",
            "number": "NUMBER",
            "boolean": "BOOLEAN",
            "array": "ARRAY",
            "object": "OBJECT",
        }
        out: dict[str, Any] = {"type": type_map.get(str(raw_type).lower(), "STRING")}
        if nullable:
            out["nullable"] = True
        if "description" in node:
            out["description"] = str(node["description"])
        if "enum" in node:
            out["enum"] = list(node["enum"])
        if out["type"] == "OBJECT":
            props = node.get("properties", {})
            out["properties"] = {k: _clean(v) for k, v in props.items()}
            required = [r for r in node.get("required", []) if r in out["properties"]]
            if required:
                out["required"] = required
        elif out["type"] == "ARRAY":
            out["items"] = _clean(node.get("items", {"type": "string"}))
        return out

    return _clean(schema)


async def _load_gemini_tools() -> types.Tool:
    mcp_tools = await mcp.list_tools()
    declarations: list[types.FunctionDeclaration] = []
    for tool in mcp_tools:
        raw_schema = getattr(tool, "input_schema", None) or getattr(tool, "inputSchema", None) or {"type": "object", "properties": {}}
        params = _strip_schema_for_gemini(raw_schema)
        declarations.append(
            types.FunctionDeclaration(
                name=tool.name,
                description=tool.description or tool.name,
                parameters=params,
            )
        )
    return types.Tool(function_declarations=declarations)


def _extract_mcp_result(raw_result: Any) -> dict[str, Any]:
    """MCPServer v2 call_tool returns CallToolResult(content, structured_content, is_error)."""
    structured = getattr(raw_result, "structured_content", None)
    if isinstance(structured, dict):
        return structured
    content = getattr(raw_result, "content", None)
    if isinstance(content, list) and content:
        text = getattr(content[0], "text", None)
        if isinstance(text, str):
            try:
                parsed = json.loads(text)
                if isinstance(parsed, dict):
                    return parsed
                return {"result": parsed}
            except json.JSONDecodeError:
                return {"ok": not bool(getattr(raw_result, "is_error", False)), "text": text}
    if isinstance(raw_result, dict):
        return raw_result
    return {"result": str(raw_result)}


def _get_latest_pending_confirmation(db: Session, user_id: str, cart) -> OrderConfirmation | None:
    """Return the latest unexpired, unused confirmation matching the current cart hash."""
    if not cart.items:
        return None
    expected_hash = commerce._compute_cart_hash(cart)
    candidates = list(
        db.scalars(
            select(OrderConfirmation)
            .where(OrderConfirmation.user_id == user_id, OrderConfirmation.used_at.is_(None))
            .order_by(OrderConfirmation.created_at.desc())
            .limit(5)
        ).all()
    )
    now = commerce._utcnow()
    for conf in candidates:
        exp = commerce._ensure_utc(conf.expires_at)
        if exp and now <= exp and conf.cart_hash == expected_hash:
            return conf
    return None


def _build_place_order_failure_reply(
    error_payload: dict[str, Any],
    last_preview: dict[str, Any] | None,
) -> str:
    """Deterministic reply when place_order fails — prevents the LLM from falsely claiming success."""
    code = error_payload.get("error_code", "")
    msg = error_payload.get("message") or "Order could not be placed."
    if code == "CONFIRMATION_REQUIRES_USER_TURN" and last_preview and last_preview.get("ok"):
        rest = last_preview.get("restaurant_name") or "the restaurant"
        total = last_preview.get("total", error_payload.get("total", 0))
        eta = last_preview.get("estimated_eta_minutes")
        addr = last_preview.get("delivery_address") or "your saved address"
        conf_id = last_preview.get("confirmation_id")
        hv = bool(last_preview.get("requires_high_value_confirm"))
        eta_str = f" · ETA ~{eta} mins" if eta else ""
        if hv:
            return (
                f"Your order has **not** been placed yet — I've prepared your order preview:\n"
                f"- **Restaurant:** {rest}\n"
                f"- **Total:** ₹{total}{eta_str}\n"
                f"- **Delivery Address:** {addr}\n"
                f"- **Confirmation ID:** `{conf_id}`\n\n"
                f"⚠️ This order is above **₹2,000**. Please reply **yes, confirm ₹{total}** to place it."
            )
        return (
            f"Your order has **not** been placed yet — I've prepared your order preview:\n"
            f"- **Restaurant:** {rest}\n"
            f"- **Total:** ₹{total}{eta_str}\n"
            f"- **Delivery Address:** {addr}\n"
            f"- **Confirmation ID:** `{conf_id}`\n\n"
            f"Please reply **yes** once more to confirm and place this order."
        )
    if code == "HIGH_VALUE_CONFIRMATION_REQUIRED":
        total = error_payload.get("total", 0)
        threshold = error_payload.get("high_value_threshold", 2000)
        return (
            f"Your order has **not** been placed yet because the total (**₹{total}**) "
            f"exceeds **₹{threshold:,}**. Please explicitly reply **yes, confirm ₹{total}** to proceed."
        )
    return f"Your order was **not** placed: {msg}"


def _user_confirmed_high_value(user_message: str, prev_assistant_msg: str) -> bool:
    """Defense-in-depth: only allow high_value_confirmed=True after a warning turn + non-negated affirmative reply."""
    if _NEGATIVE_RE.search(user_message):
        return False
    if not _AFFIRMATIVE_RE.search(user_message):
        return False
    prev_low = prev_assistant_msg.lower()
    warned = any(tok in prev_low for tok in ("2,000", "2000", "high-value", "high value", "above ₹2"))
    return warned


def _is_transient_error(exc: Exception) -> bool:
    if isinstance(exc, (TimeoutError, asyncio.TimeoutError, ConnectionError, OSError)):
        return True
    if isinstance(exc, genai_errors.ServerError):
        return True
    msg = str(exc).lower()
    return any(
        tok in msg
        for tok in ("503", "429", "unavailable", "rate limit", "overloaded", "disconnected", "timeout", "timed out")
    )


async def _generate_with_retry(
    client: genai.Client,
    *,
    model: str,
    contents: list[types.Content],
    config: types.GenerateContentConfig,
):
    last_exc: Exception | None = None
    for attempt in range(GEMINI_MAX_RETRIES):
        try:
            return await asyncio.wait_for(
                client.aio.models.generate_content(model=model, contents=contents, config=config),
                timeout=GEMINI_TIMEOUT_SECONDS,
            )
        except Exception as exc:
            last_exc = exc
            if not _is_transient_error(exc) or attempt == GEMINI_MAX_RETRIES - 1:
                raise
            await asyncio.sleep(1.5 * (2**attempt))
    assert last_exc is not None
    raise last_exc


def _estimate_cost_usd(prompt_tokens: int, output_tokens: int) -> float:
    return round(
        (prompt_tokens / 1_000_000) * GEMINI_INPUT_USD_PER_M
        + (output_tokens / 1_000_000) * GEMINI_OUTPUT_USD_PER_M,
        6,
    )


async def run_genie_stream(
    user_id: str,
    user_message: str,
    *,
    persist_history: bool = True,
    max_history_messages: int = 14,
) -> AsyncIterator[dict[str, Any]]:
    """Run one multi-turn Genie turn and yield structured SSE events.

    Events: `tool_call`, `tool_result`, `cart_update`, `text_delta`, `error`, `done`.
    """
    settings = get_settings()
    if not settings.gemini_api_key.strip():
        yield {
            "event": "error",
            "data": {
                "message": (
                    "GEMINI_API_KEY is not configured on the backend. "
                    "Add GEMINI_API_KEY to backend/.env (or deployment env vars) to enable Genie chat."
                )
            },
        }
        return

    started = time.perf_counter()
    turn_id = f"turn_{secrets.token_hex(8)}"

    with SessionLocal() as db:
        user = db.get(User, user_id)
        if user is None:
            yield {"event": "error", "data": {"message": "Authenticated user not found."}}
            return

        history_rows = list(
            db.scalars(
                select(ChatMessage)
                .where(ChatMessage.user_id == user.id)
                .order_by(ChatMessage.id.desc())
                .limit(max_history_messages)
            ).all()
        )
        history_rows.reverse()
        prev_assistant_msg = next(
            (m.content for m in reversed(history_rows) if m.role == "assistant"),
            "",
        )

        cart = commerce.view_cart(db, user)
        pending_conf = _get_latest_pending_confirmation(db, user.id, cart)
        prefs = get_user_preferences(db, user)
        prefs_text = format_preferences_for_prompt(prefs)
        try:
            ctx = get_contextual_suggestions(db, user, limit=3, use_live_weather=True)
            context_text = (
                f"{ctx.local_time_ist} ({ctx.time_label}) · {ctx.city} weather: "
                f"{ctx.temperature_c}°C, {ctx.weather_label} ({ctx.weather_source})."
            )
        except Exception:
            context_text = ""
        system_prompt = build_system_prompt(
            user,
            cart,
            pending_conf,
            preferences_text=prefs_text,
            context_text=context_text,
        )

        if persist_history:
            db.add(ChatMessage(user_id=user.id, role="user", content=user_message))
            db.commit()

    gemini_tool = await _load_gemini_tools()
    client = genai.Client(api_key=settings.gemini_api_key.strip())

    contents: list[types.Content] = []
    for msg in history_rows:
        gemini_role = "user" if msg.role == "user" else "model"
        contents.append(types.Content(role=gemini_role, parts=[types.Part.from_text(text=msg.content)]))
    contents.append(types.Content(role="user", parts=[types.Part.from_text(text=user_message)]))

    tool_trace: list[dict[str, Any]] = []
    final_text_parts: list[str] = []
    prompt_tokens = 0
    output_tokens = 0
    order_placed_this_turn = False
    last_place_order_error: dict[str, Any] | None = None
    last_preview_payload: dict[str, Any] | None = None

    user_ctx_tok = current_mcp_user_id.set(user_id)
    turn_ctx_tok = current_chat_turn_id.set(turn_id)

    try:
        for _step in range(MAX_TOOL_ITERATIONS):
            response = await _generate_with_retry(
                client,
                model=settings.gemini_model,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    tools=[gemini_tool],
                    temperature=0.2,
                    automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                ),
            )

            usage = getattr(response, "usage_metadata", None)
            if usage is not None:
                prompt_tokens += int(getattr(usage, "prompt_token_count", 0) or 0)
                cand_toks = int(getattr(usage, "candidates_token_count", 0) or 0)
                thought_toks = int(getattr(usage, "thoughts_token_count", 0) or 0)
                output_tokens += cand_toks + thought_toks

            candidates = response.candidates or []
            if not candidates or not candidates[0].content:
                break

            model_content = candidates[0].content
            fn_calls = list(response.function_calls or [])

            if not fn_calls:
                text_out = (response.text or "").strip()
                # Deterministic truth guard: never let the LLM claim an order was placed
                # if place_order failed and no order was actually created during this turn.
                if last_place_order_error is not None and not order_placed_this_turn:
                    text_out = _build_place_order_failure_reply(last_place_order_error, last_preview_payload)
                if text_out:
                    final_text_parts.append(text_out)
                    # Stream in crisp word chunks for a smooth, responsive chat UI.
                    tokens = re.findall(r"\S+\s*", text_out)
                    for i in range(0, len(tokens), 4):
                        yield {"event": "text_delta", "data": {"delta": "".join(tokens[i : i + 4])}}
                break

            # Preserve exact model Content (including any Gemini thought signatures).
            contents.append(model_content)
            fn_response_parts: list[types.Part] = []

            for call in fn_calls:
                tool_name = str(call.name)
                tool_args = dict(call.args or {})

                # Defense-in-depth: never let the model auto-set high_value_confirmed
                # unless the user actually replied affirmatively after a warning turn.
                if tool_name == "place_order" and tool_args.get("high_value_confirmed"):
                    if not _user_confirmed_high_value(user_message, prev_assistant_msg):
                        tool_args["high_value_confirmed"] = False

                yield {
                    "event": "tool_call",
                    "data": {"tool": tool_name, "args": tool_args},
                }

                t0 = time.perf_counter()
                is_error = False
                try:
                    raw = await mcp.call_tool(tool_name, tool_args)
                    result_payload = _extract_mcp_result(raw)
                    if bool(getattr(raw, "is_error", False)) or result_payload.get("ok") is False:
                        is_error = True
                except Exception as exc:
                    is_error = True
                    result_payload = {"ok": False, "error_code": "TOOL_ERROR", "message": str(exc)}
                duration_ms = int((time.perf_counter() - t0) * 1000)

                trace_entry = {
                    "tool": tool_name,
                    "args": tool_args,
                    "ok": not is_error,
                    "duration_ms": duration_ms,
                    "result": result_payload,
                }
                tool_trace.append(trace_entry)
                yield {"event": "tool_result", "data": trace_entry}

                if tool_name in ("add_to_cart", "view_cart", "place_order", "preview_order"):
                    with SessionLocal() as db:
                        u = db.get(User, user_id)
                        if u is not None:
                            updated_cart = commerce.view_cart(db, u)
                            yield {"event": "cart_update", "data": updated_cart.model_dump(mode="json")}

                if tool_name == "preview_order" and not is_error and result_payload.get("ok"):
                    last_preview_payload = result_payload

                if tool_name == "place_order":
                    if not is_error and result_payload.get("order"):
                        order_placed_this_turn = True
                        last_place_order_error = None
                        yield {"event": "order_placed", "data": result_payload["order"]}
                    elif is_error or result_payload.get("ok") is False:
                        last_place_order_error = result_payload

                fn_response_parts.append(
                    types.Part.from_function_response(
                        name=tool_name,
                        response=result_payload,
                    )
                )

            contents.append(types.Content(role="user", parts=fn_response_parts))
        else:
            fallback = (
                "I hit the tool-call step limit while processing your request. "
                "Please rephrase or narrow down what you'd like to order."
            )
            final_text_parts.append(fallback)
            yield {"event": "text_delta", "data": {"delta": fallback}}

    except Exception as exc:
        err_msg = f"Genie encountered an error: {exc}"
        yield {"event": "error", "data": {"message": err_msg}}
        return
    finally:
        current_mcp_user_id.reset(user_ctx_tok)
        current_chat_turn_id.reset(turn_ctx_tok)

    assistant_text = "\n".join(final_text_parts).strip() or "Done! Let me know what you'd like next."
    latency_ms = int((time.perf_counter() - started) * 1000)
    cost_usd = _estimate_cost_usd(prompt_tokens, output_tokens)

    with SessionLocal() as db:
        if persist_history:
            db.add(
                ChatMessage(
                    user_id=user_id,
                    role="assistant",
                    content=assistant_text,
                    tool_trace=tool_trace,
                )
            )
            db.commit()
        u = db.get(User, user_id)
        final_cart = commerce.view_cart(db, u).model_dump(mode="json") if u else None

    yield {
        "event": "done",
        "data": {
            "text": assistant_text,
            "tool_trace": tool_trace,
            "tool_calls_count": len(tool_trace),
            "latency_ms": latency_ms,
            "prompt_tokens": prompt_tokens,
            "output_tokens": output_tokens,
            "estimated_cost_usd": cost_usd,
            "estimated_cost_inr": round(cost_usd * USD_TO_INR, 4),
            "cart": final_cart,
        },
    }


async def run_genie_once(
    user_id: str,
    user_message: str,
    *,
    persist_history: bool = True,
) -> dict[str, Any]:
    """Non-streaming wrapper used by the automated eval runner."""
    final_data: dict[str, Any] = {}
    error_msg: str | None = None
    async for evt in run_genie_stream(user_id, user_message, persist_history=persist_history):
        if evt["event"] == "done":
            final_data = evt["data"]
        elif evt["event"] == "error":
            error_msg = evt["data"].get("message", "Unknown error")
    if error_msg and not final_data:
        raise RuntimeError(error_msg)
    return final_data
