"""Alembic environment for FINORA API.

Uses app settings/database URL by default. For migrations/tests, set
FISHFARM_DATABASE_URL to a disposable database path.
"""

from __future__ import annotations

import os
from logging.config import fileConfig

from sqlalchemy import engine_from_config, pool

from alembic import context
from app.config import get_settings
from app.db import assert_not_protected_a1_database, resolve_sqlite_target
from app.models import Base

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Import models so autogenerate sees metadata (not used for this hand-written migration,
# but keeps env aligned with the model registry).
target_metadata = Base.metadata


def get_database_url() -> str:
    # Environment override wins (used by tests/CI for disposable DBs).
    env_url = os.environ.get("FISHFARM_DATABASE_URL")
    if env_url:
        return env_url
    # Alembic config may be set programmatically by tests or explicitly by an operator.
    cfg_url = config.get_main_option("sqlalchemy.url")
    if cfg_url and cfg_url.strip():
        return cfg_url
    settings_url = get_settings().database_url
    if settings_url and settings_url.strip():
        return settings_url
    raise RuntimeError(
        "No database URL configured for Alembic. Provide FISHFARM_DATABASE_URL, "
        "an explicit sqlalchemy.url override, or app settings; no default target exists."
    )


def run_migrations_offline() -> None:
    url = get_database_url()
    assert_not_protected_a1_database(url)
    url = resolve_sqlite_target(url).url
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        render_as_batch=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    url = get_database_url()
    assert_not_protected_a1_database(url)
    url = resolve_sqlite_target(url).url
    configuration = config.get_section(config.config_ini_section, {})
    configuration["sqlalchemy.url"] = url
    connectable = engine_from_config(
        configuration,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        # Ensure FK enforcement for migration DDL/DML on SQLite.
        if connection.dialect.name == "sqlite":
            connection.exec_driver_sql("PRAGMA foreign_keys=ON")
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
            render_as_batch=True,
            transactional_ddl=False,
        )

        with context.begin_transaction():
            context.run_migrations()
        # SQLite DDL causes implicit commits; ensure version stamp is persisted.
        if connection.in_transaction():
            connection.commit()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
