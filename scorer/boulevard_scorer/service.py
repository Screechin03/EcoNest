"""
Long-running mode for a machine that has the model (a laptop, a GPU box).
Polls for new evidence and accepts /nudge so a new review is reflected within
seconds. Not deployed to Render: the API never depends on it.
"""
from __future__ import annotations

import logging
import threading

import uvicorn
from fastapi import FastAPI

from .pipeline import connect, run_once

log = logging.getLogger("scorer.service")


def serve(mongo: str, extractor, port: int, poll_seconds: int, batch: int) -> None:
    db = connect(mongo)
    wake = threading.Event()
    state = {"last": None, "runs": 0, "errors": 0}
    lock = threading.Lock()

    def loop():
        while True:
            try:
                with lock:
                    state["last"] = run_once(db, extractor, batch)
                    state["runs"] += 1
            except Exception as e:  # noqa: BLE001
                state["errors"] += 1
                log.exception("run failed: %s", e)
            wake.wait(poll_seconds)
            wake.clear()

    threading.Thread(target=loop, daemon=True, name="scorer-loop").start()
    app = FastAPI(title="Boulevard scorer")

    @app.get("/health")
    def health():
        return {"ok": True, "extractor": extractor.name, "runs": state["runs"], "errors": state["errors"]}

    @app.get("/metrics")
    def metrics():
        return {"last": state["last"], "llm": getattr(extractor, "stats", None)}

    @app.post("/nudge/{listing_id}")
    def nudge(listing_id: str):
        wake.set()
        return {"queued": True}

    uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")
