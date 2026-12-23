from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.engine import Engine

from app.config import Settings, get_settings
from app.database import build_engine, build_session_factory
from app.errors import install_exception_handlers
from app.middleware import SecurityHeadersMiddleware
from app.routers import audit, auth, equipment, health, maintenance, reservations, users


def create_app(
    settings: Settings | None = None,
    engine: Engine | None = None,
) -> FastAPI:
    app_settings = settings or get_settings()
    app_engine = engine or build_engine(app_settings.database_url)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        app_engine.dispose()

    app = FastAPI(
        title=app_settings.app_name,
        version="1.0.0",
        description="Reservation and equipment operations API for shared campus equipment.",
        lifespan=lifespan,
        openapi_url="/api/v1/openapi.json",
        docs_url="/api/v1/docs",
        redoc_url="/api/v1/redoc",
    )
    app.state.settings = app_settings
    app.state.engine = app_engine
    app.state.session_factory = build_session_factory(app_engine)

    if app_settings.allowed_origin_list:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=app_settings.allowed_origin_list,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Content-Type", "X-CSRF-Token"],
        )

    app.add_middleware(SecurityHeadersMiddleware)
    install_exception_handlers(app)
    app.include_router(health.router)

    api = APIRouter(prefix="/api/v1")
    api.include_router(auth.router)
    api.include_router(users.router)
    api.include_router(equipment.router)
    api.include_router(maintenance.router)
    api.include_router(reservations.router)
    api.include_router(audit.router)
    app.include_router(api)

    @app.get("/", include_in_schema=False)
    def root() -> dict[str, str]:
        return {
            "name": app_settings.app_name,
            "docs": "/api/v1/docs",
            "health": "/health/ready",
        }

    return app


app = create_app()
