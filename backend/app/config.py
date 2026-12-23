from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "Campus Equipment Booking"
    environment: Literal["development", "test", "production"] = "development"
    database_url: str = "sqlite+pysqlite:///./campus-booking.db"
    allowed_origins: str = "http://localhost:5173,http://localhost:8080"
    cookie_secure: bool = True
    session_cookie_name: str = "campus_session"
    csrf_cookie_name: str = "campus_csrf"
    session_ttl_hours: int = Field(default=12, ge=1, le=168)

    bootstrap_admin_email: str | None = None
    bootstrap_admin_password: str | None = None
    bootstrap_admin_name: str = "Campus Operations Admin"

    @property
    def allowed_origin_list(self) -> list[str]:
        return [
            origin.strip().rstrip("/")
            for origin in self.allowed_origins.split(",")
            if origin.strip()
        ]


@lru_cache
def get_settings() -> Settings:
    return Settings()
