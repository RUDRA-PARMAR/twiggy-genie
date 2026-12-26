"""Bearer-token authentication middleware for the mounted /mcp ASGI app."""

from contextvars import ContextVar
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send
from app.db import SessionLocal
from app.security import get_user_from_token

current_mcp_user_id: ContextVar[str | None] = ContextVar("current_mcp_user_id", default=None)
current_chat_turn_id: ContextVar[str | None] = ContextVar("current_chat_turn_id", default=None)


class MCPBearerAuthMiddleware:
    """Authenticate every HTTP request to /mcp via Authorization: Bearer <token>."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        # Normalize trailing slash mismatches cleanly if mounted under /mcp.
        if scope.get("method") == "OPTIONS":
            await self.app(scope, receive, send)
            return

        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        auth_header = headers.get("authorization", "")
        if not auth_header.lower().startswith("bearer "):
            resp = JSONResponse(
                {"error": "unauthorized", "message": "Missing Authorization: Bearer <token> header."},
                status_code=401,
                headers={"WWW-Authenticate": "Bearer"},
            )
            await resp(scope, receive, send)
            return

        token = auth_header[7:].strip()
        try:
            with SessionLocal() as db:
                user = get_user_from_token(token, db)
                user_id = user.id
        except ValueError as exc:
            resp = JSONResponse(
                {"error": "unauthorized", "message": str(exc)},
                status_code=401,
                headers={"WWW-Authenticate": "Bearer"},
            )
            await resp(scope, receive, send)
            return

        ctx_token = current_mcp_user_id.set(user_id)
        try:
            await self.app(scope, receive, send)
        finally:
            current_mcp_user_id.reset(ctx_token)
