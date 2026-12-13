"""SQLite engine and migration entrypoint; never store application state beside source code."""

import logging
import os
import shutil
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker

LOGGER = logging.getLogger(__name__)
from .runtime_resources import embedded_resource

MIGRATIONS = embedded_resource("migrations", Path(__file__).resolve().parents[2] / "migrations")


def initialize_data_directory(directory: Path) -> Path:
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    if os.name != "nt":
        directory.chmod(0o700)
    return directory / "evil_twin_detector.sqlite3"


def sqlite_url(path: Path) -> str:
    return f"sqlite:///{path.as_posix()}"


def engine_for(path: Path) -> Engine:
    engine = create_engine(sqlite_url(path), connect_args={"check_same_thread": False}, pool_pre_ping=True)

    @event.listens_for(engine, "connect")
    def set_pragmas(conn, _record):
        cursor = conn.cursor()
        cursor.execute("PRAGMA foreign_keys = ON")
        cursor.execute("PRAGMA busy_timeout = 5000")
        cursor.execute("PRAGMA journal_mode = WAL")
        cursor.close()

    return engine


def _migration_config(path: Path) -> Config:
    cfg = Config()
    cfg.set_main_option("script_location", str(MIGRATIONS))
    cfg.set_main_option("sqlalchemy.url", sqlite_url(path).replace("%", "%%"))
    return cfg


class DatabaseIntegrityFailure(RuntimeError):
    """Never attempt migrations on a failed local integrity check."""


def preflight_integrity(path: Path) -> None:
    if not path.is_file():
        return
    try:
        with sqlite3.connect(path, timeout=3) as conn:
            row = conn.execute('PRAGMA quick_check(1)').fetchone()
            if row is None or row[0] != 'ok':
                raise DatabaseIntegrityFailure('DATABASE_INTEGRITY_FAILED')
    except (sqlite3.DatabaseError, sqlite3.OperationalError, OSError) as error:
        raise DatabaseIntegrityFailure('DATABASE_INTEGRITY_FAILED') from error


def current_revision(path: Path) -> str | None:
    """Alembic requires a SQLAlchemy connection, not raw sqlite3.Connection."""
    engine = create_engine(sqlite_url(path), pool_pre_ping=True)
    try:
        with engine.connect() as connection:
            return MigrationContext.configure(connection).get_current_revision()
    finally:
        engine.dispose()


def run_migrations(path: Path) -> str:
    """Snapshot an existing DB before schema changes; restore on failed migration."""
    preflight_integrity(path)
    config = _migration_config(path)
    script = ScriptDirectory.from_config(config)
    head = script.get_current_head()
    if head is None:
        raise RuntimeError("Migration head is missing")
    existed = path.exists()
    current = None
    if existed:
        current = current_revision(path)
    if current == head:
        return head
    snapshot: Path | None = None
    if existed:
        backup_dir = path.parent / "backups"
        backup_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        snapshot = backup_dir / f"before-migration-{timestamp}.sqlite3"
        with sqlite3.connect(path) as src, sqlite3.connect(snapshot) as dest:
            src.backup(dest)
        if os.name != "nt":
            snapshot.chmod(0o600)
    try:
        command.upgrade(config, "head")
        upgraded = current_revision(path)
        if upgraded != head:
            raise RuntimeError("Database migration did not reach the expected revision")
    except Exception:
        if snapshot:
            # No application engine is open during migration; remove stale WAL data.
            for suffix in ("-wal", "-shm"):
                (path.parent / f"{path.name}{suffix}").unlink(missing_ok=True)
            shutil.copy2(snapshot, path)
            LOGGER.error("Migration failed; previous database recovered from local snapshot")
        elif not existed:
            for suffix in ("", "-wal", "-shm"):
                (path.parent / f"{path.name}{suffix}").unlink(missing_ok=True)
            LOGGER.error("Initial migration failed; incomplete new database removed")
        raise
    if os.name != "nt":
        path.chmod(0o600)
    return head


class Storage:
    def __init__(self, path: Path):
        self.path = path
        self.revision = run_migrations(path)
        self.engine = engine_for(path)
        self.session_factory = sessionmaker(bind=self.engine, expire_on_commit=False)

    @contextmanager
    def session(self) -> Iterator[Session]:
        db = self.session_factory()
        try:
            yield db
        finally:
            db.close()

    def close(self) -> None:
        self.engine.dispose()
