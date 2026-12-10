"""Bounded, isolated and temporary demo sessions."""

import time
from copy import deepcopy
from threading import RLock

from .room_game_demo_engine import (
    create_demo,
    human_action,
    advance_bots,
    interface_snapshot
)


class DemoStore:

    def __init__(self, ttl=1800, capacity=128):
        self.ttl=ttl
        self.capacity=capacity
        self.sessions={}
        self.lock=RLock()

    def cleanup(self):
        now=time.monotonic()

        for owner,item in list(self.sessions.items()):
            if now-item["touched"]>=self.ttl:
                del self.sessions[owner]

    def require(self,owner,demo_id):
        self.cleanup()

        item=self.sessions.get(owner)

        if (
            item is None or
            item["demo"]["demo_id"]!=demo_id
        ):
            raise KeyError("Demo session not found")

        item["touched"]=time.monotonic()

        return item["demo"]

    def create(self,owner,game,**options):
        with self.lock:
            self.cleanup()

            if (
                owner not in self.sessions and
                len(self.sessions)>=self.capacity
            ):
                raise OverflowError("Demo capacity reached")

            demo=create_demo(game,**options)

            result=interface_snapshot(demo)

            self.sessions[owner]=dict(
                demo=demo,
                touched=time.monotonic()
            )

            return result

    def snapshot(self,owner,demo_id):
        with self.lock:
            return interface_snapshot(
                self.require(owner,demo_id)
            )

    # DEMO_ATOMIC_V14B

    def action(self,owner,demo_id,action,version,**data):
        with self.lock:

            original=self.require(owner,demo_id)
            trial=deepcopy(original)

            result=human_action(
                trial,action,version,**data
            )

            view=interface_snapshot(trial)

            if "processing_plan" in result:
                view["processing_plan"]=result[
                    "processing_plan"
                ]

            original.clear()
            original.update(trial)

            return view

    def bots(self,owner,demo_id,version,limit=1):
        with self.lock:

            original=self.require(owner,demo_id)

            if original["state"]["version"]!=version:
                raise ValueError("Stale demo version")

            trial=deepcopy(original)

            count=advance_bots(trial,limit)

            result=interface_snapshot(trial)
            result["bot_steps"]=count

            original.clear()
            original.update(trial)

            return result

    def close(self,owner,demo_id):
        with self.lock:
            self.require(owner,demo_id)
            del self.sessions[owner]

            return {"closed":True}

    def revoke(self,owner):
        with self.lock:
            self.sessions.pop(owner,None)


store=DemoStore()
