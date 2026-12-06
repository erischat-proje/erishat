import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch

os.environ["DATABASE_URL"] = "sqlite://"

from fastapi import HTTPException, Response
from sqlalchemy import create_engine, select, func
from sqlalchemy.orm import Session

from app.db import Base
from app.models import User
from app.room_models import Room
from app.admin_models import AdminRole, AdminAuditLog
from app.social_safety_review import (
    SocialSafetyReview,
    register_auth,
    check_public_media,
    AppealInput,
    DecisionInput,
)


class ReviewTests(unittest.TestCase):

    def setUp(self):
        target = os.getenv(
            "SOCIAL_SAFETY_TEST_DATABASE", "sqlite://"
        )

        assert target in {
            "sqlite://",
            "postgresql+psycopg://safety_test:test_only@localhost:5432/safety_test"
        }, "Unsafe test database"

        self.engine = create_engine(
            os.getenv(
                "SOCIAL_SAFETY_TEST_DATABASE", "sqlite://"
            )
        )

        self.tables = [
            User.__table__,
            Room.__table__,
            AdminRole.__table__,
            AdminAuditLog.__table__,
            SocialSafetyReview.__table__,
        ]

        Base.metadata.create_all(
            self.engine,
            tables=self.tables
        )

        self.db = Session(
            self.engine, expire_on_commit=False
        )

        for i, name in enumerate(
            ["owner", "other", "fa", "da", "ua", "sa"]
        ):
            self.db.add(User(
                id=name,
                public_id=str(1000000000+i),
                _nickname=name,
                is_active=True
            ))

        self.db.flush()

        for role in ("FA", "DA", "UA", "SA"):
            self.db.add(AdminRole(
                user_id=role.lower(), role=role
            ))

        self.db.commit()

        self.routes = {
            route.endpoint.__name__: route.endpoint
            for route in register_auth(lambda: None).routes
        }

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(
            self.engine, tables=self.tables
        )
        self.engine.dispose()

    def user(self, name):
        return self.db.get(User, name)

    def reject(self, owner="owner"):
        with patch(
            "app.social_safety_review.require_public_media",
            side_effect=HTTPException(422, "blocked")
        ):
            with self.assertRaises(HTTPException) as error:
                check_public_media(
                    self.db, owner, "post",
                    b"test-image", "image/png"
                )

            self.assertEqual(
                error.exception.status_code, 422
            )

        return self.db.scalar(
            select(SocialSafetyReview).where(
                SocialSafetyReview.user_id == owner
            )
        ).id

    def test_duplicate(self):
        self.assertEqual(
            self.reject(), self.reject()
        )

        self.assertEqual(
            self.db.scalar(
                select(func.count())
                .select_from(SocialSafetyReview)
            ), 1
        )

    def test_owner_history(self):
        self.reject()

        mine = self.routes["mine"]

        self.assertEqual(len(mine(
            Response(), 50, 2147483647,
            self.db, self.user("owner")
        )), 1)

        self.assertEqual(mine(
            Response(), 50, 2147483647,
            self.db, self.user("other")
        ), [])

    def test_role_policy(self):
        self.reject()

        queue = self.routes["queue"]

        for name in ("fa", "da"):
            self.assertEqual(len(queue(
                Response(), 50, 2147483647,
                self.db, self.user(name)
            )), 1)

        for name in ("owner", "ua", "sa"):
            with self.assertRaises(HTTPException) as e:
                queue(
                    Response(), 50, 2147483647,
                    self.db, self.user(name)
                )

            self.assertEqual(e.exception.status_code, 403)

    def test_appeal_and_decision(self):
        rid = self.reject()

        appeal = self.routes["appeal"]
        decide = self.routes["decide"]

        payload = AppealInput(
            explanation="Incorrect classification"
        )

        with self.assertRaises(HTTPException) as e:
            appeal(
                rid, payload,
                self.db, self.user("other")
            )

        self.assertEqual(e.exception.status_code, 404)

        result = appeal(
            rid, payload,
            self.db, self.user("owner")
        )

        self.assertEqual(result["status"], "appealed")

        with self.assertRaises(HTTPException) as e:
            appeal(
                rid, payload,
                self.db, self.user("owner")
            )

        self.assertEqual(e.exception.status_code, 409)

        result = decide(
            rid,
            DecisionInput(
                decision="dismissed",
                reason="Review completed"
            ),
            self.db, self.user("fa")
        )

        self.assertEqual(result["status"], "dismissed")

        self.assertEqual(
            self.db.scalar(
                select(func.count())
                .select_from(AdminAuditLog)
            ), 1
        )

    def test_rollback(self):
        self.user("owner").bio = "Uncommitted change"

        self.reject()

        self.assertIsNone(self.user("owner").bio)


    @unittest.skipUnless(
        os.getenv("SOCIAL_SAFETY_TEST_DATABASE"),
        "PostgreSQL CI only"
    )
    def test_concurrent_duplicate(self):

        self.assertEqual(
            self.engine.dialect.name, "postgresql"
        )

        barrier = Barrier(4)

        def request(index):

            with Session(self.engine) as db:

                barrier.wait(timeout=10)

                try:
                    check_public_media(
                        db, "owner", "post",
                        b"concurrent-image", "image/png"
                    )
                except HTTPException as error:
                    return error.status_code

                return 200

        with patch(
            "app.social_safety_review.require_public_media",
            side_effect=HTTPException(422, "blocked")
        ):
            with ThreadPoolExecutor(4) as pool:
                results = list(pool.map(request, range(4)))

        self.assertEqual(results, [422] * 4)

        self.assertEqual(
            self.db.scalar(
                select(func.count())
                .select_from(SocialSafetyReview)
            ), 1
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
