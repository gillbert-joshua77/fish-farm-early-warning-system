"""Persistence for the isolated live demo stream.

All reads and writes go through the dedicated live engine. The historical FWI
archive and the protected A1 database are never opened here.
"""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.live.db import get_live_session_factory
from app.live.models import LivePondReading
from app.live.validation import ValidatedReading


def _to_row(validated: ValidatedReading) -> LivePondReading:
    reading = validated.reading
    return LivePondReading(
        event_id=reading.event_id,
        pond_id=reading.pond_id,
        source=reading.source,
        source_mode=reading.source_mode,
        source_label=reading.source_label,
        is_simulated=True,
        observed_at=reading.observed_at,
        ingested_at=reading.ingested_at,
        dissolved_oxygen_mg_l=reading.dissolved_oxygen_mg_l,
        do_unit=validated.do_unit,
        do_quality=reading.do_quality,
        do_reason=reading.do_reason,
        ph=reading.ph,
        ph_unit=validated.ph_unit,
        ph_quality=reading.ph_quality,
        ph_reason=reading.ph_reason,
        temperature_c=reading.temperature_c,
        temperature_unit=validated.temperature_unit,
        temperature_quality=reading.temperature_quality,
        temperature_reason=reading.temperature_reason,
    )


def insert_reading(validated: ValidatedReading) -> bool:
    """Persist one reading. Return False when the event already exists."""
    factory = get_live_session_factory()
    with factory() as session:
        session.add(_to_row(validated))
        try:
            session.commit()
        except IntegrityError:
            session.rollback()
            return False
    return True


def latest_reading(pond_id: str) -> LivePondReading | None:
    factory = get_live_session_factory()
    with factory() as session:
        return session.scalars(
            select(LivePondReading)
            .where(LivePondReading.pond_id == pond_id)
            .order_by(LivePondReading.ingested_at.desc(), LivePondReading.event_id.desc())
            .limit(1)
        ).first()


def recent_readings(pond_id: str, limit: int = 30) -> list[LivePondReading]:
    factory = get_live_session_factory()
    with factory() as session:
        rows = session.scalars(
            select(LivePondReading)
            .where(LivePondReading.pond_id == pond_id)
            .order_by(LivePondReading.ingested_at.desc(), LivePondReading.event_id.desc())
            .limit(limit)
        ).all()
    return list(rows)


def last_ingested_at(pond_id: str) -> str | None:
    factory = get_live_session_factory()
    with factory() as session:
        return session.scalar(
            select(func.max(LivePondReading.ingested_at)).where(
                LivePondReading.pond_id == pond_id
            )
        )


def count_readings(pond_id: str) -> int:
    factory = get_live_session_factory()
    with factory() as session:
        return int(
            session.scalar(
                select(func.count())
                .select_from(LivePondReading)
                .where(LivePondReading.pond_id == pond_id)
            )
            or 0
        )


def reading_exists(event_id: str) -> bool:
    factory = get_live_session_factory()
    with factory() as session:
        return (
            session.scalar(
                select(LivePondReading.event_id).where(
                    LivePondReading.event_id == event_id
                )
            )
            is not None
        )


def distinct_pond_ids() -> list[str]:
    """Return pond IDs recorded in the live database. Used by isolation tests."""
    factory = get_live_session_factory()
    with factory() as session:
        return list(session.scalars(select(LivePondReading.pond_id).distinct()).all())
