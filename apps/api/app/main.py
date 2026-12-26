import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import api_router
from app.config import demo_mode_enabled, get_settings
from app.db import DatabaseTargetError, check_database_connection, dispose_engine
from app.evidence.body_limit import AttachmentUploadBodyLimitMiddleware
from app.live.stream import start_configured_demo_stream, stop_demo_stream
from app.logging_config import configure_logging

settings = get_settings()
configure_logging(settings.log_level)
logger = logging.getLogger(__name__)

DATABASE_UNAVAILABLE_DETAIL = (
    "Primary database is unavailable or not configured for this runtime."
)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    try:
        if demo_mode_enabled():
            logger.info(
                "Demo mode enabled. Primary database startup check skipped; "
                "isolated demo stores remain independent."
            )
        else:
            check_database_connection()
            logger.info("SQLite connection check passed.")
        logger.info("Starting %s v%s", settings.app_name, settings.app_version)
        start_configured_demo_stream()
        yield
    finally:
        stop_demo_stream()
        dispose_engine()
        logger.info("Application shutdown complete.")


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan,
)

app.add_middleware(AttachmentUploadBodyLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

app.include_router(api_router, prefix="/api/v1")


@app.exception_handler(DatabaseTargetError)
async def database_unavailable_handler(
    _request: Request, exc: DatabaseTargetError
) -> JSONResponse:
    """Return a stable 503 for DB-dependent routes when no safe DB is configured.

    The exception text is not returned, so protected paths are never exposed.
    """
    logger.warning(
        "Database-dependent request unavailable: %s", type(exc).__name__
    )
    return JSONResponse(
        status_code=503,
        content={"detail": DATABASE_UNAVAILABLE_DETAIL},
    )
