from pathlib import Path
import secrets
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    database_url: str = "sqlite:///./twiggy_genie.db"
    jwt_secret: str = ""
    jwt_algorithm: str = "HS256"
    jwt_expire_hours: int = 720  # 30 days

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"

    high_value_threshold: int = 2000
    confirmation_ttl_seconds: int = 300
    order_stage_seconds: int = 20

    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    auto_seed: bool = True
    data_dir: str = ""

    @property
    def resolved_database_url(self) -> str:
        import os

        url = self.database_url.strip()
        # Support Vercel Marketplace prefixed Postgres env vars (e.g., *_DATABASE_URL / *_POSTGRES_URL).
        if url.startswith("sqlite:///./") and not os.environ.get("DATABASE_URL"):
            candidate = os.environ.get("POSTGRES_URL") or os.environ.get("DATABASE_URL_UNPOOLED")
            if not candidate:
                for key, val in sorted(os.environ.items()):
                    if key.endswith("_DATABASE_URL") and val.strip():
                        candidate = val.strip()
                        break
            if not candidate:
                for key, val in sorted(os.environ.items()):
                    if key.endswith("_POSTGRES_URL") and val.strip():
                        candidate = val.strip()
                        break
            if candidate:
                url = candidate.strip()

        if url.startswith("postgres://"):
            return url.replace("postgres://", "postgresql+psycopg://", 1)
        if url.startswith("postgresql://") and "+psycopg" not in url and "+asyncpg" not in url:
            return url.replace("postgresql://", "postgresql+psycopg://", 1)
        if url.startswith("sqlite:///./") and os.environ.get("VERCEL"):
            # Vercel's /var/task filesystem is read-only; fall back to /tmp until Postgres DATABASE_URL is attached.
            return "sqlite:////tmp/twiggy_genie.db"
        return url

    @property
    def resolved_jwt_secret(self) -> str:
        if self.jwt_secret.strip():
            return self.jwt_secret.strip()
        # Stable process-local fallback for dev/tests when JWT_SECRET is omitted.
        return _DEV_FALLBACK_SECRET

    @property
    def resolved_data_dir(self) -> Path:
        if self.data_dir.strip():
            return Path(self.data_dir).resolve()
        # Prefer bundled backend/data (standalone/Vercel Python), else repo_root/data.
        local_data = Path(__file__).resolve().parents[1] / "data"
        if local_data.exists():
            return local_data
        return Path(__file__).resolve().parents[2] / "data"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


_DEV_FALLBACK_SECRET = f"dev-{secrets.token_urlsafe(32)}"


@lru_cache
def get_settings() -> Settings:
    return Settings()
