from contextlib import AsyncExitStack, asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import get_settings
from app.db import SessionLocal, init_db
from app.mcp_server import build_mcp_asgi_app, mcp
from app.routers import agent, auth, commerce, extras
from app.seed import seed_database
from app.services.mcp_auth import MCPBearerAuthMiddleware


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    init_db()
    if settings.auto_seed:
        with SessionLocal() as db:
            seed_database(db)

    async with AsyncExitStack() as stack:
        await stack.enter_async_context(mcp.session_manager.run())
        yield


class _TrailingSlashNormalizeMiddleware:
    """Ensure POST /mcp works identically to POST /mcp/ without a 307 redirect."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope.get("path") == "/mcp":
            scope = dict(scope)
            scope["path"] = "/mcp/"
        await self.app(scope, receive, send)


def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title="Twiggy Genie API & MCP Server",
        version="0.1.0",
        description="Commerce backend, remote Streamable HTTP MCP server (/mcp), and Gemini AI ordering agent.",
        lifespan=lifespan,
    )

    # Pure ASGI middleware preserves FastAPI instance type and streaming responses.
    application.add_middleware(_TrailingSlashNormalizeMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Mcp-Session-Id"],
    )

    application.include_router(auth.router)
    application.include_router(commerce.router)
    application.include_router(agent.router)
    application.include_router(extras.router)

    @application.get("/health")
    @application.get("/api/health")
    def health():
        db_url = settings.resolved_database_url
        db_backend = "postgresql" if db_url.startswith("postgresql") else "sqlite"
        return {
            "status": "ok",
            "service": "twiggy-genie",
            "mcp_endpoint": "/mcp",
            "db_backend": db_backend,
            "gemini_configured": bool(settings.gemini_api_key.strip()),
            "gemini_model": settings.gemini_model,
        }

    # Mount authenticated stateless Streamable HTTP MCP app at /mcp.
    mcp_asgi = MCPBearerAuthMiddleware(build_mcp_asgi_app())
    application.mount("/mcp", mcp_asgi)

    return application


app = create_app()
