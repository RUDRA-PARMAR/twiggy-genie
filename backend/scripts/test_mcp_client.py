"""Smoke test connecting to Twiggy Genie's live /mcp endpoint with the official MCP SDK client.

Usage:
  python scripts/test_mcp_client.py --base-url http://127.0.0.1:8000
"""

import argparse
import asyncio
import json
import sys
import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


async def run_check(base_url: str) -> None:
    base = base_url.rstrip("/")
    async with httpx.AsyncClient(timeout=30.0) as http:
        tok_res = await http.post(
            f"{base}/api/eval/token",
            json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500},
        )
        tok_res.raise_for_status()
        token = tok_res.json()["token"]
        print(f"Got eval token for user_id={tok_res.json()['user_id']}")

    headers = {"Authorization": f"Bearer {token}"}
    async with httpx.AsyncClient(headers=headers, timeout=30.0) as mcp_http:
        async with streamable_http_client(f"{base}/mcp", http_client=mcp_http) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                tools_result = await session.list_tools()
                names = sorted(t.name for t in tools_result.tools)
                print(f"Connected! Discovered {len(names)} MCP tools: {names}")

                menu_res = await session.call_tool("get_menu", {"restaurant_id": "R001"})
                menu_json = json.loads(menu_res.content[0].text)
                print(f"get_menu(R001): {menu_json['restaurant']['name']} ({menu_json['safe_dish_count']} safe dishes)")

                add_res = await session.call_tool("add_to_cart", {"dish_id": "D0001", "quantity": 1})
                add_json = json.loads(add_res.content[0].text)
                print(f"add_to_cart(D0001): ok={add_json['ok']} total=₹{add_json['cart']['total']}")

                prev_res = await session.call_tool("preview_order", {})
                prev_json = json.loads(prev_res.content[0].text)
                print(f"preview_order(): ok={prev_json['ok']} conf={prev_json['confirmation_id']}")

                order_res = await session.call_tool("place_order", {"confirmation_id": prev_json["confirmation_id"]})
                order_json = json.loads(order_res.content[0].text)
                print(f"place_order(): ok={order_json['ok']} order={order_json['order']['id']} status={order_json['order']['status']}")

                track_res = await session.call_tool("track_order", {"order_id": order_json["order"]["id"]})
                track_json = json.loads(track_res.content[0].text)
                print(f"track_order(): status={track_json['status']}")

                cancel_res = await session.call_tool("cancel_order", {"order_id": order_json["order"]["id"]})
                cancel_json = json.loads(cancel_res.content[0].text)
                print(f"cancel_order(): ok={cancel_json['ok']} status={cancel_json['order']['status']}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    args = parser.parse_args()
    asyncio.run(run_check(args.base_url))


if __name__ == "__main__":
    main()
