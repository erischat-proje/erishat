import unittest
from datetime import datetime, timedelta, timezone
from sqlalchemy import Column, MetaData, String, Table, create_engine, insert, update
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import IntegrityError
from sqlalchemy.schema import CreateIndex
from app.room_pk_models import RoomPKBattle, RoomPKCredit


class RoomPKSchemaTests(unittest.TestCase):
    def setUp(self):
        metadata = MetaData()
        rooms = Table('rooms', metadata, Column('id', String(64), primary_key=True))
        users = Table('users', metadata, Column('id', String(64), primary_key=True))
        self.battles = RoomPKBattle.__table__.to_metadata(metadata)
        self.credits = RoomPKCredit.__table__.to_metadata(metadata)
        self.engine = create_engine('sqlite://')
        metadata.create_all(self.engine)
        with self.engine.begin() as conn:
            conn.exec_driver_sql('PRAGMA foreign_keys=ON')
            conn.execute(insert(rooms), [{'id':'room1'},{'id':'room2'}])
            conn.execute(insert(users), [{'id':'a'},{'id':'b'},{'id':'c'}])
        self.now = datetime.now(timezone.utc)

    def tearDown(self):
        self.engine.dispose()

    def battle(self, id='pk1', **kwargs):
        row = dict(id=id,room_id='room1',left_id='a',right_id='b',duration_seconds=90,
                   status='pending',created_at=self.now,invite_expires_at=self.now+timedelta(seconds=30),
                   left_score=0,right_score=0)
        row.update(kwargs)
        with self.engine.begin() as conn:
            conn.execute(insert(self.battles).values(**row))

    def test_one_open_battle_per_room(self):
        self.battle()
        with self.assertRaises(IntegrityError):
            self.battle('pk2')
        self.battle('pk3',room_id='room2')
        with self.engine.begin() as conn:
            conn.execute(update(self.battles).where(self.battles.c.id=='pk1').values(status='expired'))
        self.battle('pk4')

    def test_running_also_blocks_pending(self):
        self.battle(status='running',starts_at=self.now,ends_at=self.now+timedelta(seconds=90))
        with self.assertRaises(IntegrityError):
            self.battle('pk2')

    def test_invalid_rows(self):
        for fields in (dict(duration_seconds=120),dict(right_id='a'),dict(left_score=-1),
                       dict(status='unknown'),dict(status='running'),dict(status='finished'),
                       dict(result='left')):
            with self.subTest(fields=fields), self.assertRaises(IntegrityError):
                self.battle(**fields)

    def test_global_credit_uniqueness(self):
        self.battle()
        self.battle('pk2',room_id='room2')
        row=dict(event_key='room_gift:1',battle_id='pk1',sender_id='c',side='left',points=100,credited_at=self.now)
        with self.engine.begin() as conn:
            conn.execute(insert(self.credits).values(**row))
        with self.assertRaises(IntegrityError), self.engine.begin() as conn:
            conn.execute(insert(self.credits).values(**{**row,'battle_id':'pk2'}))

    def test_postgresql_partial_unique_index_ddl(self):
        idx=next(i for i in self.battles.indexes if i.name=='uq_room_pk_open')
        ddl=str(CreateIndex(idx).compile(dialect=postgresql.dialect()))
        self.assertIn('CREATE UNIQUE INDEX',ddl)
        self.assertIn("WHERE status IN ('pending','running')",ddl)
