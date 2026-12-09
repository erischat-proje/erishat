import unittest
from unittest.mock import patch
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import room_camera_intents as intents
from app.room_camera_models import RoomCameraMediaIntent
from app.room_camera_sessions import CameraSessionError


class CameraIntentTests(unittest.TestCase):

    def setUp(self):
        self.engine = create_engine("sqlite://")
        RoomCameraMediaIntent.__table__.create(self.engine)
        self.Session = sessionmaker(bind=self.engine)

        self.patcher = patch.object(
            intents, "SessionLocal", self.Session
        )
        self.patcher.start()

    def tearDown(self):
        self.patcher.stop()
        self.engine.dispose()

    def test_duplicate_intent_denied(self):
        intents.begin_intent("room1", "guest", True)

        with self.assertRaises(CameraSessionError):
            intents.begin_intent("room1", "guest", False)

    def test_failed_transaction_retains_intent(self):
        attempt = intents.begin_intent(
            "room1", "guest", True
        )

        with self.Session() as db:
            intents.finish_intent(
                db, "room1", "guest", attempt
            )
            db.rollback()

        with self.Session() as db:
            self.assertTrue(
                intents.pending_intent(db, "room1", "guest")
            )

    def test_successful_transaction_clears_intent(self):
        attempt = intents.begin_intent(
            "room1", "guest", True
        )

        with self.Session() as db:
            intents.finish_intent(
                db, "room1", "guest", attempt
            )
            db.commit()

        with self.Session() as db:
            self.assertFalse(
                intents.pending_intent(db, "room1", "guest")
            )

    def test_wrong_attempt_cannot_clear_intent(self):
        intents.begin_intent("room1", "guest", True)

        with self.Session() as db:
            with self.assertRaises(CameraSessionError):
                intents.finish_intent(
                    db, "room1", "guest", "wrong"
                )

            db.rollback()

            self.assertTrue(
                intents.pending_intent(db, "room1", "guest")
            )
