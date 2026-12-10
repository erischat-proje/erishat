"""Controlled starting positions for isolated demo games."""

import time

from . import okey101_engine as okey
from . import uno_engine as uno
from . import ludo_engine as ludo


SCENARIOS = {
    "okey101": (
        "normal","okey_finish",
        "okey_open","okey_pairs",
        "okey_process","okey_replace",
        "okey_pair_process"
    ),
    "uno": ("normal", "uno_finish", "uno_draw4"),
    "ludo": ("normal", "ludo_finish", "ludo_capture")
}


def okey_groups():
    return [
        dict(
            kind="run",
            tiles=list(range(c*26+6,c*26+13)),
            faces=[[c,n] for n in range(7,14)]
        )
        for c in range(3)
    ]


def prepare_okey(s):

    s["indicator"]=103
    s["joker"]=[3,1]

    hand=[
        t for g in okey_groups()
        for t in g["tiles"]
    ]+[79]

    rest=[
        t for t in range(106)
        if t not in hand and t!=103
    ]

    s["players"][0]["hand"]=hand

    for p in s["players"][1:]:
        p["hand"]=rest[:21]
        del rest[:21]

    s["stock"]=rest

    s.update(
        turn=1,
        phase="discard",
        taken=None,
        deadline=time.time()+okey.TURN_SECONDS
    )

    okey.invariant(s)



# ADVANCED_OKEY_SCENARIOS_V28

def prepare_advanced_okey(s,scenario):

    s["indicator"]=103
    s["joker"]=[3,1]

    melds=[]
    opened=None

    if scenario=="okey_open":

        hand=[
            t
            for c in range(3)
            for t in range(c*26+6,c*26+10)
        ]+[0,13,1,14,2,15,3,16,4,17]

    elif scenario=="okey_pairs":

        hand=[
            0,13,1,14,2,15,3,16,4,17,
            26,27,28,29,30,31,
            32,33,34,35,36,37
        ]

    elif scenario in (
        "okey_process",
        "okey_pair_process"
    ):

        hand=[6,5,26]

        opened=(
            "pair"
            if scenario=="okey_pair_process"
            else "series"
        )

        melds=[
            dict(
                id="000000000001",
                owner=2,
                kind="run",
                tiles=[3,4,18],
                faces=[[0,4],[0,5],[0,6]]
            ),
            dict(
                id="000000000002",
                owner=3,
                kind="run",
                tiles=[7,8,9],
                faces=[[0,8],[0,9],[0,10]]
            )
        ]

        if opened=="pair":

            hand.append(10)

    elif scenario=="okey_replace":

        opened="series"
        hand=[30,26,50]

        melds=[
            dict(
                id="000000000001",
                owner=2,
                kind="run",
                tiles=[29,78,31],
                faces=[[1,4],[1,5],[1,6]]
            )
        ]

    else:

        raise ValueError("Unknown Okey scenario")

    for g in melds:

        checked=okey.meld(
            s,g["tiles"],g["kind"],g["faces"]
        )

        g.update(checked)

        g["tile_owners"]=[
            g["owner"]
        ]*len(g["tiles"])

    used=[s["indicator"],*hand]

    for g in melds:

        used.extend(g["tiles"])

    assert len(used)==len(set(used))

    rest=[
        t for t in range(106)
        if t not in used
    ]

    for p in s["players"]:

        p.update(
            opened=None,
            opened_turn=None,
            opening_points=0,
            penalty_points=0
        )

        if p["seat"]==1:

            p["hand"]=hand

            if opened:

                p.update(
                    opened=opened,
                    opened_turn=0,
                    opening_points=(
                        5 if opened=="pair" else 101
                    )
                )

        else:

            count=12 if opened else 21

            p["hand"]=rest[:count]

            del rest[:count]

            if any(
                g["owner"]==p["seat"]
                for g in melds
            ):

                p.update(
                    opened="series",
                    opened_turn=0,
                    opening_points=101
                )

    s.update(
        stock=rest,
        melds=melds,
        discards={
            str(n):[] for n in range(1,5)
        },
        turn=1,
        turn_seq=2,
        pair_laid=0,
        phase="discard",
        taken=None,
        threshold=102 if (
            opened and s["progressive"]
        ) else 101,
        pair_threshold=5,
        deadline=time.time()+okey.TURN_SECONDS
    )

    okey.invariant(s)


def prepare_uno(s,scenario):

    top=next(
        c["id"] for c in uno.CARDS
        if c["color"]=="red" and c["value"]=="0"
    )

    final=next(
        c["id"] for c in uno.CARDS
        if c["color"]=="red" and c["value"]=="5"
    )

    draw4=next(
        c["id"] for c in uno.CARDS
        if c["value"]=="draw4"
    )

    reserved={top,final,draw4}

    rest=[
        c["id"] for c in uno.CARDS
        if c["id"] not in reserved
    ]

    for p in s["players"]:

        p["hand"]=[]
        p["uno"]=False

        if p["seat"]==1:

            if scenario=="uno_finish":
                p["hand"]=[final]
                p["uno"]=True

            else:
                p["hand"]=rest[:7]
                del rest[:7]

        elif (
            p["seat"]==4
            and scenario=="uno_draw4"
        ):

            p["hand"]=[draw4,final]+rest[:5]
            del rest[:5]

        else:
            p["hand"]=rest[:7]
            del rest[:7]

    used={
        cid
        for p in s["players"]
        for cid in p["hand"]
    }|{top}

    s.update(
        stock=[
            c["id"] for c in uno.CARDS
            if c["id"] not in used
        ],
        discard=[top],
        active_color="red",
        direction=1,
        uno_vulnerable=None,
        uno_vulnerable_seats=[]
    )

    now=time.time()

    uno.advance(s,1,now)

    if scenario=="uno_draw4":

        uno.advance(s,4,now)

        uno.play(
            s,4,draw4,"blue",False,now
        )

        assert s["turn"]==1
        assert s["phase"]=="challenge"

    assert_uno_cards(s)


def assert_uno_cards(s):

    cards=s["stock"]+s["discard"]

    cards=cards+[
        cid
        for p in s["players"]
        for cid in p["hand"]
    ]

    assert sorted(cards)==list(
        range(len(uno.CARDS))
    )


def prepare_ludo(s,scenario):

    if scenario=="ludo_finish":

        s["players"][0]["tokens"]=[
            56,56,56,55
        ]

        if s["mode"]=="paired":
            s["players"][2]["tokens"]=[56]*4

        die=1

    else:

        s["players"][0]["tokens"]=[
            12,-1,-1,-1
        ]

        s["players"][1]["tokens"]=[
            2,-1,-1,-1
        ]

        die=3

    s.update(
        turn=1,
        dice=[die],
        pending_dice=[
            {"index":0,"value":die}
        ],
        die=die,
        roll_ready=False,
        consecutive_sixes=0,
        deadline=time.time()+ludo.TURN_SECONDS
    )


def apply_scenario(demo,scenario):

    game=demo["game"]

    if scenario not in SCENARIOS[game]:
        raise ValueError("Invalid demo scenario")

    demo["scenario"]=scenario

    if scenario=="normal":
        return

    s=demo["state"]

    if game=="okey101":
        if scenario=="okey_finish":
            prepare_okey(s)
        else:
            prepare_advanced_okey(s,scenario)

        okey.event(s,"demo_scenario",name=scenario)

    elif game=="uno":
        prepare_uno(s,scenario)
        uno.event(s,"demo_scenario",name=scenario)

    elif game=="ludo":
        prepare_ludo(s,scenario)
        ludo.event(s,"demo_scenario",name=scenario)
