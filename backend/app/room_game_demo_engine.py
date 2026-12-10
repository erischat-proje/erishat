"""Isolated room game demo engine. No database or wallet access."""

from copy import deepcopy
from uuid import uuid4
import time

from . import okey101_engine as okey
from . import ludo_engine as ludo
from . import uno_engine as uno

GAMES = ("okey101", "uno", "ludo")


def create_demo(game, mode="solo", victory="quick",
                hand_count=3, progressive=False,
                penalties=True,scenario="normal"):

    if game not in GAMES:
        raise ValueError("Unsupported demo game")

    if mode not in ("solo", "paired"):
        raise ValueError("Invalid game mode")

    if victory not in ("quick", "points"):
        raise ValueError("Invalid victory mode")

    if hand_count not in (1, 3, 5, 7):
        raise ValueError("Invalid hand count")

    host = "demo-human-" + uuid4().hex
    now = time.time()

    if game == "uno":
        s = uno.new_game(host, mode, victory, now)
    else:
        s = dict(
            round_id=str(uuid4()),
            host=host,
            status="lobby",
            mode=mode,
            version=0,
            players=[],
            events=[],
            expires=now+600
        )

    s.update(
        stake=0,
        default_stake=0,
        pool=0,
        settled=False,
        refunded=False,
        payouts={}
    )

    for seat in range(1, 5):
        p = dict(
            seat=seat,
            user_id=host if seat == 1 else (
                "demo-bot-" + uuid4().hex
            ),
            name="DA Demo" if seat == 1 else (
                "Bot " + str(seat-1)
            ),
            avatar=None,
            stake=0,
            bot=seat != 1
        )

        if game == "okey101":
            p.update(
                hand=[],
                score=0,
                opened=None
            )

        elif game == "ludo":
            p.update(tokens=[-1]*4)

        else:
            p.update(
                hand=[],
                uno=False,
                disconnected_at=None,
                team=1 if seat in (1,3) else 2
            )

        s["players"].append(p)

    if game == "okey101":
        s.update(
            rules_version=2,
            hand_count=hand_count,
            progressive=bool(progressive),
            penalties=bool(penalties)
        )

        okey.event(s,"lobby")
        okey.begin(s)
        okey.invariant(s)

    elif game == "ludo":
        ludo.event(s,"lobby")
        ludo.begin(s,now)

    else:
        uno.event(s,"lobby")
        uno.start_hand(s,now)

    demo = dict(
        demo_id=uuid4().hex,
        game=game,
        human_id=host,
        created_at=now,
        state=s
    )

    # DEMO_SCENARIO_V19
    from .room_game_demo_scenarios import apply_scenario
    apply_scenario(demo,scenario)

    assert_isolated(demo)

    return demo


def assert_isolated(demo):
    s = demo["state"]

    if s.get("pool",0) != 0:
        raise ValueError("Demo pool must be zero")

    if s.get("stake",0) != 0:
        raise ValueError("Demo stake must be zero")

    if s.get("payouts"):
        raise ValueError("Demo payout forbidden")

    if len(s["players"]) != 4:
        raise ValueError("Demo requires four players")

    humans = 0

    for p in s["players"]:
        if not p["user_id"].startswith("demo-"):
            raise ValueError("Real user forbidden")

        if p.get("stake",0) != 0:
            raise ValueError("Real stake forbidden")

        if not p.get("bot"):
            humans += 1

            if p["user_id"] != demo["human_id"]:
                raise ValueError("Invalid demo player")

    if humans != 1:
        raise ValueError("Demo requires one human")


def bot_step(demo):
    assert_isolated(demo)

    trial = deepcopy(demo)
    s = trial["state"]
    game = trial["game"]

    if s["status"] != "playing":
        return False

    p = next(
        p for p in s["players"]
        if p["seat"] == s["turn"]
    )

    if not p.get("bot"):
        return False

    now = time.time()

    if game == "okey101":
        okey.bot_step(s,now)
        okey.invariant(s)

    elif game == "ludo":
        ludo.bot_step(s,now)

    elif game == "uno":
        uno.timeout(s,now,bot=True)

    else:
        raise ValueError("Unknown demo game")

    assert_isolated(trial)

    demo.clear()
    demo.update(trial)

    return True


def snapshot(demo):
    assert_isolated(demo)

    s = demo["state"]
    uid = demo["human_id"]
    game = demo["game"]

    if game == "okey101":
        safe = okey.public(s,uid)

    elif game == "uno":
        safe = uno.public_state(s,uid)

    elif game == "ludo":
        safe = deepcopy(s)

    else:
        raise ValueError("Unknown demo game")

    return dict(
        demo=True,
        scenario=demo.get("scenario","normal"),
        demo_id=demo["demo_id"],
        game=game,
        my_id=uid,
        state=safe,
        balance=0,
        can_manage=True,
        unlocked=True,
        server_time=time.time()
    )


# DEMO_ACTIONS_V13

ACTIONS = {
    "okey101": {
        "draw","return_discard","open",
        "preview_lay","auto_lay","lay",
        "replace","discard","next_hand"
    },
    "uno": {
        "play","draw","pass","color",
        "uno","catch","challenge",
        "accept4","next_hand"
    },
    "ludo": {"roll","move"}
}


def human_action(demo, action, version, **data):
    assert_isolated(demo)

    game = demo["game"]

    if action not in ACTIONS[game]:
        raise ValueError("Unsupported demo action")

    if type(version) is not int:
        raise ValueError("Invalid version")

    if version != demo["state"]["version"]:
        raise ValueError("Stale demo version")

    trial = deepcopy(demo)
    s = trial["state"]

    p = next(
        p for p in s["players"]
        if p["user_id"] == trial["human_id"]
    )

    seat = p["seat"]
    now = time.time()

    if action == "next_hand":

        if s["status"] != "hand_finished":
            raise ValueError("Hand not finished")

        if game == "okey101":
            okey.advance(s)
            okey.invariant(s)

        elif game == "uno":
            uno.start_hand(s,now)

    else:

        if s["status"] != "playing":
            raise ValueError("Demo is not playing")

        if action not in ("uno","catch"):
            if s["turn"] != seat:
                raise ValueError("Not your turn")

        if game == "okey101":

            if action == "draw":
                okey.draw(
                    s,seat,
                    data.get("source","stock")
                )

            elif action == "return_discard":
                okey.return_discard(s,seat)

            elif action == "open":
                okey.declare_open(
                    s,seat,
                    data.get("groups",[]),
                    data.get("finish_tile")
                )

            elif action == "preview_lay":
                okey.check_turn(s,seat)

                return {
                    **snapshot(demo),
                    "processing_plan":okey.auto_plan(
                        s,seat,data.get("tiles")
                    )
                }

            elif action == "auto_lay":
                okey.auto_lay(
                    s,seat,
                    data.get("tiles"),
                    data.get("plan")
                )

            elif action == "lay":
                okey.lay(
                    s,seat,
                    data["tile"],
                    data["meld_id"],
                    data.get("end","right"),
                    data.get("face")
                )

            elif action == "replace":
                okey.replace(
                    s,seat,
                    data["tile"],
                    data["meld_id"],
                    data["index"]
                )

            elif action == "discard":
                okey.discard(
                    s,seat,data["tile"]
                )

            okey.invariant(s)

        elif game == "uno":

            if action == "play":
                uno.play(
                    s,seat,
                    data["card"],
                    data.get("color"),
                    data.get("call_uno",False),
                    now,
                    swap_target=data.get("target")
                )

            elif action == "draw":
                uno.draw(s,seat,now)

            elif action == "pass":
                uno.pass_turn(s,seat,now)

            elif action == "color":
                uno.choose_color(
                    s,seat,data["color"],now
                )

            elif action == "uno":
                uno.call(s,seat)

            elif action == "catch":
                uno.catch(s,seat)

            elif action in ("challenge","accept4"):
                uno.answer_draw4(
                    s,seat,
                    action == "challenge",
                    now
                )

        elif game == "ludo":

            if action == "roll":
                ludo.roll(s,now=now)

            elif action == "move":
                ludo.move(
                    s,data["token"],
                    die=data.get("die"),
                    now=now
                )

    assert_isolated(trial)

    demo.clear()
    demo.update(trial)

    return snapshot(demo)


def advance_bots(demo, limit=1):
    if type(limit) is not int or not 1 <= limit <= 32:
        raise ValueError("Invalid bot step limit")

    count = 0

    for _ in range(limit):
        if not bot_step(demo):
            break

        count += 1

    return count


def interface_snapshot(demo):
    v = snapshot(demo)

    s = demo["state"]

    game = demo["game"]

    p = next(
        p for p in s["players"]
        if p["user_id"] == demo["human_id"]
    )

    seat = p["seat"]

    v["seats"] = [
        {
            "seat":q["seat"],
            "user_id":q["user_id"],
            "name":q["name"],
            "avatar":q.get("avatar")
        }
        for q in s["players"]
    ]

    v["blocked_by"] = None
    v["stakes"] = []
    v["suggestions"] = []
    v["pair_suggestions"] = []
    v["lay_options"] = []
    v["replace_options"] = []
    v["can_return_discard"] = False
    v["taken_tile"] = None
    v["legal"] = []
    v["moves"] = []

    if s["status"] != "playing":
        return v

    if game == "okey101":

        v["suggestions"] = okey.candidate_groups(
            s,p["hand"]
        )

        v["pair_suggestions"] = okey.candidate_groups(
            s,p["hand"],True
        )

        if s["turn"] == seat and s["phase"] == "discard":

            v["lay_options"] = okey.legal_lays(
                s,seat
            )

            v["replace_options"] = okey.replacement_options(
                s,seat
            )

            v["can_return_discard"] = (
                s.get("taken") in p["hand"]
            )

            if v["can_return_discard"]:
                v["taken_tile"] = s.get("taken")

    elif game == "ludo":

        if s["turn"] == seat and not s.get("roll_ready"):

            for d in s.get("pending_dice",[]):
                die = d["value"]

                for token in ludo.legal(s,seat,die):
                    v["moves"].append({
                        "die":die,
                        "token":token
                    })

            v["legal"] = sorted({
                m["token"] for m in v["moves"]
            })

    elif game == "uno":
        v["legal"] = v["state"].get("legal",[])

    return v
