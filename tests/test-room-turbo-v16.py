import ast
import unittest

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

from sqlalchemy import (
    Column,
    Integer,
    String,
    Boolean,
    create_engine,
    select,
    event,
)
from sqlalchemy.orm import (
    declarative_base,
    Session,
)


SOURCE=Path(
    "backend/app/room_routes.py"
).read_text()

TREE=ast.parse(SOURCE)

Base=declarative_base()


class User(Base):
    __tablename__="turbo_test_users"

    id=Column(String,primary_key=True)


class RoomSeat(Base):
    __tablename__="turbo_test_seats"

    id=Column(Integer,primary_key=True)
    room_id=Column(String,nullable=False)
    seat_number=Column(Integer,nullable=False)
    user_id=Column(String,nullable=True)
    locked=Column(Boolean,default=False)
    muted=Column(Boolean,default=False)


def node(name):
    return next(
        n for n in TREE.body
        if isinstance(n,ast.FunctionDef)
        and n.name==name
    )


def source(name):
    return ast.get_source_segment(
        SOURCE,node(name)
    )


class TurboDatabaseTest(unittest.TestCase):

    def setUp(self):
        self.engine=create_engine(
            "sqlite:///:memory:"
        )

        Base.metadata.create_all(self.engine)

        self.db=Session(
            self.engine,
            expire_on_commit=False
        )

        self.db.add_all([
            User(id=f"user{i}")
            for i in range(17)
        ])

        self.db.add_all([
            RoomSeat(
                room_id="room1",
                seat_number=i,
                locked=False,
                muted=False
            )
            for i in range(1,13)
        ])

        self.db.commit()
        self.db.expunge_all()

        self.queries=[]

        @event.listens_for(
            self.engine,"before_cursor_execute"
        )
        def capture(
            conn,cursor,statement,
            parameters,context,executemany
        ):
            self.queries.append(statement)

        self.room=SimpleNamespace(
            id="room1",
            level=1,
            seat_count=12,
            seat_layout_version=3
        )

        self.lock=Mock(return_value=self.room)

        self.scope={
            "User":User,
            "RoomSeat":RoomSeat,
            "Room":object,
            "Session":Session,
            "select":select,
            "LEVELS":{
                1:{"seats":12}
            },
            "seat_workflow":SimpleNamespace(
                lock_room=self.lock
            )
        }

        module=ast.Module(
            body=[
                node("room_view_users"),
                node("ensure_seats")
            ],
            type_ignores=[]
        )

        exec(
            compile(module,"turbo-v16","exec"),
            self.scope
        )

        self.load=self.scope["room_view_users"]
        self.ensure=self.scope["ensure_seats"]

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_seventeen_users_one_query(self):
        seats=[
            SimpleNamespace(user_id=f"user{i}")
            for i in range(16)
        ]

        result=self.load(
            self.db,"user16",seats
        )

        self.assertEqual(len(result),17)
        self.assertEqual(len(self.queries),1)

    def test_duplicate_owner_and_occupant(self):
        seats=[
            SimpleNamespace(user_id="user0"),
            SimpleNamespace(user_id="user0")
        ]

        result=self.load(
            self.db,"user0",seats
        )

        self.assertEqual(set(result),{"user0"})
        self.assertEqual(len(self.queries),1)

    def test_missing_user_is_not_fabricated(self):
        result=self.load(
            self.db,"user0",[
                SimpleNamespace(
                    user_id="missing"
                )
            ]
        )

        self.assertEqual(set(result),{"user0"})

    def test_empty_ids_skip_query(self):
        result=self.load(
            self.db,None,[
                SimpleNamespace(user_id=None)
            ]
        )

        self.assertEqual(result,{})
        self.assertEqual(len(self.queries),0)

    def test_valid_layout_reuses_rows(self):
        rows=self.ensure(self.db,self.room)

        self.assertEqual(
            [r.seat_number for r in rows],
            list(range(1,13))
        )

        self.lock.assert_called_once_with(
            self.db,self.room
        )

        self.assertEqual(len(self.queries),1)

    def test_migration_requires_fresh_snapshot(self):
        self.db.add(RoomSeat(
            room_id="room1",
            seat_number=13,
            user_id="user0",
            muted=True,
            locked=False
        ))

        self.db.commit()

        self.room.seat_count=13
        self.room.seat_layout_version=2

        self.assertIsNone(
            self.ensure(self.db,self.room)
        )

        rows=list(self.db.scalars(
            select(RoomSeat).where(
                RoomSeat.room_id=="room1"
            ).order_by(RoomSeat.seat_number)
        ))

        self.assertEqual(len(rows),12)
        self.assertEqual(rows[0].user_id,"user0")
        self.assertTrue(rows[0].muted)
        self.assertEqual(
            self.room.seat_layout_version,3
        )

    def test_room_view_security_preserved(self):
        text=source("room_view")

        self.assertIn(
            "and is_member(db,room.id,user.id)",
            text
        )

        self.assertLess(
            text.index("and any(str(x)"),
            text.index("and is_member(")
        )

        self.assertIn(
            'if can_manage else {}',
            text
        )

        self.assertIn(
            "seat_workflow.enabled(db,room.id)",
            text
        )

        self.assertIn(
            "public_appearance(",
            text
        )

        self.assertIn(
            '_welcome_key(db, seat_user, "frame")',
            text
        )

        self.assertIn(
            "room_is_locked(room)",
            text
        )

        self.assertNotIn("db.get(User,",text)

    def test_room_view_snapshot_fallback(self):
        text=source("room_view")

        self.assertIn(
            "if validated_seats is not None:",
            text
        )

        self.assertIn(
            "seats = validated_seats",
            text
        )

        self.assertIn(
            "RoomSeat.seat_number <= room.seat_count",
            text
        )


if __name__=="__main__":
    unittest.main(verbosity=2)
