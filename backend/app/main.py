from __future__ import annotations

import logging
import shutil
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .api.documents import router as documents_router
from .config import Settings, get_settings
from .db import Database
from .services.serializers import engine_label
from .services.worker import OcrWorker

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    app_settings = settings or get_settings()
    app_settings.ensure_dirs()
    database = Database(app_settings)
    worker = OcrWorker(database, app_settings)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        database.init()
        shutil.rmtree(app_settings.data_dir / "tmp", ignore_errors=True)
        (app_settings.data_dir / "tmp").mkdir(parents=True, exist_ok=True)
        worker.start()
        logger.info("Document Sorter backend started with data in %s", app_settings.data_dir)
        try:
            yield
        finally:
            worker.stop()

    app = FastAPI(title="Document Sorter", version="0.1.0", lifespan=lifespan)
    app.state.settings = app_settings
    app.state.database = database
    app.state.ocr_worker = worker

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    def health() -> dict:
        return {
            "status": "ok",
            "version": app.version,
            "engine": engine_label(app_settings),
            "device": app_settings.ocr_device,
        }

    @app.exception_handler(Exception)
    async def unhandled_exception(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled request error", exc_info=exc)
        return JSONResponse(status_code=500, content={"detail": "Internal server error."})

    app.include_router(documents_router)

    dist = Path(app_settings.frontend_dist)
    if (dist / "index.html").exists():
        assets = dist / "assets"
        if assets.exists():
            app.mount("/assets", StaticFiles(directory=assets), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def frontend(full_path: str) -> FileResponse:
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Not found")
            candidate = (dist / full_path).resolve()
            try:
                candidate.relative_to(dist.resolve())
            except ValueError as exc:
                raise HTTPException(status_code=404, detail="Not found") from exc
            if full_path and candidate.is_file():
                return FileResponse(candidate)
            return FileResponse(dist / "index.html")
    else:

        @app.get("/", include_in_schema=False)
        def root() -> dict:
            return {
                "name": "Document Sorter",
                "backend": "ok",
                "frontend": "Run the Vite dev server on http://localhost:5173",
            }

    return app


app = create_app()
