"""Controlled starting positions for isolated demo games."""

import time

from . import okey101_engine as okey
from . import uno_engine as uno
from . import ludo_engine as ludo


SCENARIOS = {
    "okey101": ("normal", "okey_finish"),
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
        prepare_okey(s)
        okey.event(s,"demo_scenario",name=scenario)

    elif game=="uno":
        prepare_uno(s,scenario)
        uno.event(s,"demo_scenario",name=scenario)

    elif game=="ludo":
        prepare_ludo(s,scenario)
        ludo.event(s,"demo_scenario",name=scenario)
