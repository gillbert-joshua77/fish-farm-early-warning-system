from sqlalchemy import text

from app.db import check_database_connection, engine


def test_sqlite_connection_check_passes() -> None:
    assert check_database_connection() is True


def test_no_domain_tables_are_created_by_the_connection_check() -> None:
    with engine.connect() as connection:
        result = connection.execute(text("SELECT name FROM sqlite_master WHERE type='table'"))
        table_names = [row[0] for row in result]

    assert table_names == []
