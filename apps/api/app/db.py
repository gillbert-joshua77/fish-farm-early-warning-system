import logging
from pathlib import Path

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

_url = make_url(settings.database_url)
if _url.drivername.startswith("sqlite") and _url.database and _url.database != ":memory:":
    Path(_url.database).expanduser().parent.mkdir(parents=True, exist_ok=True)

engine = create_engine(settings.database_url, pool_pre_ping=True)


def check_database_connection() -> bool:
    """Open a SQLite connection and run a harmless SELECT 1.

    No domain tables are created here. Schema work waits for explicit approval.
    """
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    return True
