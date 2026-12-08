import unittest
from types import SimpleNamespace
from unittest.mock import patch
from fastapi import HTTPException
from sqlalchemy import Column, Integer, MetaData, String, Table, create_engine, insert, delete
from sqlalchemy.orm import Session
from app import room_pk_api as api


class RoomPKStaffTests(unittest.TestCase):
    def setUp(self):
        m = MetaData()
        self.mods = Table('room_moderators', m, Column('id', Integer, primary_key=True),
                          Column('room_id', String), Column('user_id', String))
        self.engine = create_engine('sqlite://')
        m.create_all(self.engine)
        self.db = Session(self.engine)
        self.db.execute(insert(self.mods), [dict(room_id='r', user_id='mod'), dict(room_id='other', user_id='foreign')])
        self.db.commit()
        self.room = SimpleNamespace(id='r', owner_id='owner')
        self.routes = {r.endpoint.__name__: r.endpoint for r in api.register_auth(lambda: None).routes}

    def tearDown(self):
        self.db.close(); self.engine.dispose()

    def user(self, uid, active=True):
        return SimpleNamespace(id=uid, is_active=active, role='DA')

    def test_owner_and_local_moderator_only(self):
        for uid, allowed in [('owner', True), ('mod', True), ('foreign', False), ('ordinary', False)]:
            self.assertEqual(api.can_manage_pk(self.db, self.room, self.user(uid)), allowed)
        self.assertFalse(api.can_manage_pk(self.db, self.room, self.user('owner', False)))

    def test_revoked_moderator(self):
        self.assertTrue(api.can_manage_pk(self.db,self.room,self.user('mod')))
        self.db.execute(delete(self.mods).where(self.mods.c.user_id=='mod'))
        self.db.commit()
        self.assertFalse(api.can_manage_pk(self.db,self.room,self.user('mod')))

    def test_all_invite_and_rematch_entrypoints_deny_ordinary_user(self):
        cases = {
            'candidates': {}, 'pair_candidates': {},
            'invite': {'payload': api.Invite(rival_id='a',duration=90)},
            'pair_invite': {'payload': api.PairInvite(left_id='a',right_id='b',duration=90)},
            'rematch': {'battle_id':'battle','payload':api.Rematch(duration=90)},
            'pair_rematch': {'battle_id':'battle','payload':api.Rematch(duration=90)},
        }
        with patch.object(api,'room_for',return_value=self.room), patch.object(api,'call') as call:
            for name, args in cases.items():
                with self.subTest(route=name), self.assertRaises(HTTPException) as exc:
                    self.routes[name]('r',db=self.db,user=self.user('ordinary'),**args)
                self.assertEqual(exc.exception.status_code,403)
                self.assertEqual(exc.exception.detail,'pk_room_staff_required')
            call.assert_not_called()

    def test_viewer_state_not_staff_gated(self):
        with patch.object(api,'room_for',return_value=self.room), patch.object(api,'call',return_value={'battle':None}), patch.dict('os.environ',{'ROOM_PK_PAIR_ENABLED':'true'}):
            out=self.routes['state']('r',db=self.db,user=self.user('ordinary'))
            self.assertFalse(out['can_manage_pk']);self.assertTrue(out['pair_enabled'])
            self.assertTrue(self.routes['state']('r',db=self.db,user=self.user('mod'))['can_manage_pk'])

    def test_contestant_decision_not_staff_gated(self):
        row=SimpleNamespace(id='battle',left_id='a',right_id='ordinary')
        with patch.object(api,'room_for',return_value=self.room), patch.object(api.pair,'locked_battle',return_value=row), patch.object(api.pair,'invitation',return_value=object()), patch.object(api,'call',return_value={'battle':{}}) as call:
            self.routes['decision']('r','battle',api.Decision(accept=True),db=self.db,user=self.user('ordinary'))
            self.assertIs(call.call_args.args[1],api.pair.decide)
