"""Launch with `python -m etd_local_api`, using ephemeral startup credentials."""

import logging
import os
import sys
from logging.handlers import RotatingFileHandler

import uvicorn

from .api import create_app
from .settings import Settings


def main() -> int:
    try:
        settings = Settings.from_environment()
    except (ValueError, OSError) as error:
        print(f"Configuration failure: {error}", file=sys.stderr)
        return 2
    # Restrict logs to event classes and request IDs; never log tokens, payloads or SSIDs.
    log_directory = settings.data_dir / "logs"
    log_directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    if os.name != "nt":
        log_directory.chmod(0o700)
    log_file = log_directory / "local-api.log"
    handler = RotatingFileHandler(log_file, maxBytes=1_000_000, backupCount=2, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    logging.basicConfig(level=logging.WARNING, handlers=[handler], force=True)
    if os.name != "nt":
        log_file.chmod(0o600)
    uvicorn.run(create_app(settings), host=settings.host, port=settings.port,
                access_log=False, log_level="warning", server_header=False, proxy_headers=False)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
