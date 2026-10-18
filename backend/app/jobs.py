"""Run scheduled jobs once: `python -m app.jobs` (for cron, Task Scheduler, or a worker)."""

import json
import logging

from .db import SessionLocal
from .services.jobs import run_all

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    with SessionLocal() as session:
        print(json.dumps(run_all(session)))
