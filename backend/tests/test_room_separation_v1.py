import ast
from pathlib import Path

import pytest
from sqlalchemy import (
    create_engine, select, String,
    ForeignKey,
)
from sqlalchemy.orm import (
    DeclarativeBase, Session,
    Mapped, mapped_column,
)

class Base(DeclarativeBase):
    pass

class Room(Base):
    __tablename__ = "rooms"

    id: Mapped[str] = mapped_column(
        String, primary_key=True
    )
    owner_id: Mapped[str] = mapped_column(String)

class CoupleRoom(Base):
    __tablename__ = "relationship_rooms"

    couple_id: Mapped[str] = mapped_column(
        String, primary_key=True
    )
    room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id"), unique=True
    )

tree = ast.parse(
    Path("backend/app/room_routes.py").read_text()
)

helper = next(
    n for n in tree.body
    if isinstance(n, ast.FunctionDef)
    and n.name == "personal_room_filter"
)

ns = dict(Room=Room, CoupleRoom=CoupleRoom, select=select)

exec(
    compile(
        ast.Module(body=[helper], type_ignores=[]),
        "production-room-filter",
        "exec",
    ),
    ns,
)

personal_room_filter = ns["personal_room_filter"]

@pytest.fixture
def db():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)

    with Session(engine) as session:
        yield session

    engine.dispose()

def add(db, rid, owner, couple=False):
    db.add(Room(id=rid, owner_id=owner))
    db.flush()

    if couple:
        db.add(CoupleRoom(
            couple_id="house_" + rid,
            room_id=rid,
        ))

    db.commit()

def personal(db, uid):
    return list(db.scalars(
        select(Room.id).where(
            Room.owner_id == uid,
            *personal_room_filter(),
        )
    ))

def test_couple_only(db):
    add(db, "couple_a", "male", True)
    assert personal(db, "male") == []

def test_female_partner(db):
    add(db, "couple_a", "male", True)
    assert personal(db, "female") == []

def test_both_room_types(db):
    add(db, "couple_a", "male", True)
    add(db, "room_a", "male")
    assert personal(db, "male") == ["room_a"]

def test_female_personal_room(db):
    add(db, "couple_a", "male", True)
    add(db, "room_b", "female")
    assert personal(db, "female") == ["room_b"]

def test_historical_couple(db):
    add(db, "couple_old", "male")
    assert personal(db, "male") == []

def test_legacy_linked_room(db):
    add(db, "legacy_shared", "male", True)
    assert personal(db, "male") == []

def test_other_owner(db):
    add(db, "room_other", "other")
    assert personal(db, "male") == []

def test_duplicate_personal_guard(db):
    add(db, "room_a", "male")
    assert bool(personal(db, "male"))

def test_multiple_historical_couples(db):
    add(db, "couple_1", "male")
    add(db, "couple_2", "male")
    add(db, "room_a", "male")
    assert personal(db, "male") == ["room_a"]

def test_literal_prefix(db):
    add(db, "coupleXnormal", "male")
    assert personal(db, "male") == ["coupleXnormal"]

def test_records_preserved(db):
    add(db, "couple_a", "male", True)
    add(db, "room_a", "male")
    personal(db, "male")

    assert len(list(db.scalars(select(Room)))) == 2
    assert len(list(db.scalars(select(CoupleRoom)))) == 1
