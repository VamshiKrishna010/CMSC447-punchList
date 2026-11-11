"""PunchList API (FastAPI). Interactive OpenAPI docs at /api/docs (SRS 7.3.1, 8.10.3)."""

import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session, sessionmaker

from .config import get_settings
from .db import SessionLocal
from .errors import install_error_handlers
from .routers import auth, drawings, exports, files, items, me, notifications, projects, users
from .services.jobs import run_all
from .services.notify import deliver_pending_emails

logger = logging.getLogger("punchlist")


async def _every(seconds: int, task, session_factory) -> None:
    while True:
        await asyncio.sleep(seconds)
        try:
            await asyncio.to_thread(_run, task, session_factory)
        except Exception:  # noqa: BLE001 - keep the scheduler alive
            logger.exception("Scheduled task %s failed", task.__name__)


def _run(task, session_factory) -> None:
    with session_factory() as db:
        task(db)


def create_app(session_factory: sessionmaker[Session] = SessionLocal) -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        tasks = []
        if settings.enable_scheduler:
            tasks = [
                asyncio.create_task(_every(settings.email_interval_seconds, deliver_pending_emails, session_factory)),
                asyncio.create_task(_every(settings.scheduler_interval_seconds, run_all, session_factory)),
            ]
        yield
        for task in tasks:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task

    app = FastAPI(
        title="PunchList API",
        version="1.0.0",
        description="REST API for the UMBC PunchList application (SRS v1.0).",
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
        lifespan=lifespan,
    )
    app.state.session_factory = session_factory
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    install_error_handlers(app)

    api = APIRouter(prefix="/api")
    for module in (auth, me, users, projects, drawings, items, notifications, exports, files):
        api.include_router(module.router)

    @api.get("/health", tags=["health"])
    def health():
        return {"status": "ok"}

    app.include_router(api)
    return app


app = create_app()
