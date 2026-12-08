"""Isolated real-browser regression, no production access."""

import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / "frontend"

HTML = """
<!doctype html>
<html data-theme="light">
<head>
<meta name="viewport"
content="width=device-width,initial-scale=1">
<style>
:root {
 --ui-panel:#fff3da;
 --ui-raised:#fff8e8;
 --ui-ink:#49351e;
 --ui-gold:#ae873e;
 --ui-line:#b99a60;
 --ui-muted:#786345;
}
html[data-theme="dark"] {
 --ui-panel:#34271c;
 --ui-raised:#453323;
 --ui-ink:#f5d48f;
 --ui-muted:#d0b17d;
}
body {margin:0;font:14px system-ui}
#erisLiveSeats {
 display:grid;
 grid-template-columns:repeat(4,minmax(0,1fr));
 gap:8px;padding:8px;
}
.eris-seat {height:65px;box-sizing:border-box}
</style>
</head>
<body>
<section id="erisRoomSurface"
 class="show room-layout-v6 room-screen-fit"
 style="position:relative;height:100dvh;
 --fit-header:72px;--fit-chat:150px">
<div class="eris-room-quick-actions"></div>
<div id="erisLiveSeats"></div>
<div class="eris-room-chat">Chat</div>
<div id="permissions"></div>
</section>
</body>
</html>
"""

SETUP = """
window.ErisCurrentRoomId='r1';
window.ErisCurrentUserId='a';
window.access='test-token';
window.lang='tr';
window.manager=true;
window.enabled=true;
window.battle=null;
window.calls=[];
window.confirm=()=>true;
window.LidyaI18n={language:()=>window.lang};

window.makeBattle=(status='running',incoming=false)=>({
 id:'battle-1',
 left_room_id:incoming?'r2':'r1',
 right_room_id:incoming?'r1':'r2',
 left_name:'Lidya',
 right_name:'Altin Hanedan',
 status,
 left_score:'9007199254740993',
 right_score:'500',
 duration_seconds:180,
 invite_expires_at:new Date(Date.now()+60000).toISOString(),
 starts_at:new Date(Date.now()-10000).toISOString(),
 ends_at:new Date(Date.now()+170000).toISOString(),
 result:null
});

window.ErisPlatform={
 getAccessToken:()=>window.access,
 api:async(path,opts)=>{
  window.calls.push([path,opts?.method||'GET']);

  if(path.includes('/candidates?')){
   return {
    rooms:[{
     room_id:'r2',public_id:'123456',
     name:'Altin Hanedan',seat_count:16,
     ready:true,member_count:8
    },{
     room_id:'r3',public_id:'123457',
     name:'Pasif Oda',seat_count:12,
     ready:false,member_count:3
    }],
    next_offset:null
   };
  }

  if(path.endsWith('/invite')){
   window.battle=makeBattle('pending');
   return battle;
  }

  if(path.endsWith('/decision')){
   window.battle.status=JSON.parse(opts.body).accept
      ?'running':'declined';
   return battle;
  }

  if(path.endsWith('/cancel')){
   window.battle.status='cancelled';
   return battle;
  }

  if(path.endsWith('/permissions')){
   return {permissions:{mod:false}};
  }

  if(path.endsWith('/permissions/mod')){
   return {
    user_id:'mod',
    enabled:JSON.parse(opts.body).enabled
   };
  }

  return {
   enabled:window.enabled,
   room_id:window.ErisCurrentRoomId,
   can_manage:window.manager,
   server_time:new Date().toISOString(),
   battle:window.battle
     ?JSON.parse(JSON.stringify(window.battle)):null
  };
 }
};

window.seats=n=>{
 const grid=document.querySelector('#erisLiveSeats');
 grid.replaceChildren();
 for(let i=0;i<n;i++){
  const seat=document.createElement('button');
  seat.className='eris-seat';
  seat.textContent='Seat '+i;
  grid.append(seat);
 }
};
"""


with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=os.getenv("VERSUS_CHROMIUM_PATH"),
        args=["--no-sandbox"],
        headless=True,
    )

    page = browser.new_page(
        viewport={"width":393,"height":873}
    )

    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.set_default_timeout(10000)

    page.set_content(HTML)
    page.evaluate(SETUP)
    page.evaluate("seats(12)")

    page.add_style_tag(
        path=str(root/"room-versus.css")
    )

    for name in (
        "live","board","search",
        "invite","permissions","ui","panel",
    ):
        page.add_script_tag(
            path=str(root/f"room-versus-{name}.js")
        )

    page.wait_for_function(
        "LidyaRoomVersus.allowed()"
    )

    page.evaluate("LidyaRoomVersusUI.open()")

    page.get_by_text(
        "Altin Hanedan",exact=True
    ).wait_for()

    page.get_by_text(
        "Pasif Oda",exact=True
    ).wait_for()

    assert page.locator(
        ".lrv-rival button"
    ).nth(1).is_disabled()

    assert page.locator(
        ".lrv-rival button"
    ).first.is_enabled()

    assert page.locator(
        ".lrv-dialog select option"
    ).all_text_contents() == [
        "1,5 dakika", "3 dakika", "5 dakika"
    ]

    print("PASS: Ready and unavailable rival cards")

    page.locator(".lrv-list button").first.click()

    page.wait_for_function("""
      LidyaRoomVersus.snapshot()?.battle?.status
      ==='pending'
    """)

    page.get_by_text(
        "Daveti iptal et",exact=True
    ).click()

    page.wait_for_function("""
      LidyaRoomVersus.snapshot()?.battle?.status
      ==='cancelled'
    """)

    print("PASS: Rival discovery, invite and cancel")

    page.evaluate("""
      window.battle=makeBattle();
      LidyaRoomVersus.invalidate();
    """)

    page.wait_for_function("""
      LidyaRoomVersus.snapshot()?.battle?.status
      ==='running'
    """)

    page.wait_for_selector(".lrv-score")

    assert page.evaluate("""
      LidyaRoomVersus.points('9007199254740993')
      .toString()==='9007199254740993'
    """)

    assert page.locator(".lrv-score").first.get_attribute(
        "title"
    )=="9.007.199.254.740.993"

    print("PASS: Exact large integer score")

    page.wait_for_selector("#erisRoomVersusPanel")

    page.evaluate("LidyaRoomVersusUI.close()")

    assert page.locator(".lrv-dialog").count()==0

    assert page.locator(
        "#erisRoomVersusPanel"
    ).is_visible()

    assert page.locator(
        "#erisRoomVersusPanel .lrv-live-score"
    ).first.get_attribute("title")==(
        "9.007.199.254.740.993"
    )

    page.evaluate("""
      window.battle.left_score='9007199254741993';
      LidyaRoomVersus.invalidate();
    """)

    page.wait_for_function("""
      document.querySelector(
        '#erisRoomVersusPanel .lrv-live-score'
      )?.title==='9.007.199.254.741.993'
    """)

    print("PASS: Panel persists after dialog close")
    print("PASS: Live score continues updating")

    page.evaluate("""
      document.querySelector(
        '#erisRoomSurface'
      ).classList.add('lpk-active');
    """)

    page.wait_for_selector(
        "#erisRoomVersusPanel.lrv-live-compact"
    )

    page.evaluate("""
      document.querySelector(
        '#erisRoomSurface'
      ).classList.remove('lpk-active');
    """)

    page.wait_for_selector(
        "#erisRoomVersusPanel:not(.lrv-live-compact)"
    )

    print("PASS: Coexisting normal PK protection")

    page.locator("#erisRoomVersusPanel").click()

    page.wait_for_selector(".lrv-dialog")


    for width,height,n,theme in (
        (393,873,12,"light"),
        (393,873,16,"dark"),
        (360,640,16,"dark"),
        (320,568,12,"light"),
        (873,393,16,"dark"),
    ):
        page.set_viewport_size({
            "width":width,"height":height
        })

        page.evaluate("""
          ([n,theme])=>{
            seats(n);
            document.documentElement.dataset.theme=theme;
            LidyaRoomVersusUI.close();
          }
        """,[n,theme])

        # Wait for the responsive live panel to settle.
        expected_compact=height-72-150-58<200

        page.wait_for_function("""
          small=>{
            const root=document.querySelector(
              '#erisRoomSurface'
            );

            const panel=document.querySelector(
              '#erisRoomVersusPanel'
            );

            if(!root||!panel)return false;

            return panel.classList.contains(
              'lrv-live-compact'
            )===small
            &&root.classList.contains(
              'lrv-live-active'
            )===!small
            &&(
              small
                ?panel.parentElement.classList.contains(
                  'eris-room-quick-actions'
                )
                :panel.parentElement===root
            );
          }
        """,arg=expected_compact)

        page.evaluate("""
          () => new Promise(resolve =>
            requestAnimationFrame(() =>
              requestAnimationFrame(resolve)
            )
          )
        """)

        before=page.locator(
            "#erisLiveSeats"
        ).bounding_box()

        page.evaluate("LidyaRoomVersusUI.open()")

        assert page.locator(".eris-seat").count()==n

        page.evaluate("""
          () => new Promise(resolve =>
            requestAnimationFrame(() =>
              requestAnimationFrame(resolve)
            )
          )
        """)

        after=page.locator(
            "#erisLiveSeats"
        ).bounding_box()

        assert before==after,(before,after)

        box=page.locator(".lrv-dialog").bounding_box()

        assert box["x"]>=0
        assert box["y"]>=0
        assert box["x"]+box["width"]<=width+1
        assert box["y"]+box["height"]<=height+1

        print("PASS: Layout",width,height,n,theme)

    page.evaluate("""
      window.lang='az';
      LidyaRoomVersusUI.close();
      LidyaRoomVersusUI.open();
    """)

    page.get_by_text(
        "Otaqlar Arası PK",exact=True
    ).wait_for()

    print("PASS: Azerbaijani localization")

    page.evaluate("""
      LidyaRoomVersusUI.close();
      window.lang='tr';
      window.battle=makeBattle('pending',true);
      LidyaRoomVersus.invalidate();
    """)

    page.get_by_text(
        "Gelen PK daveti",exact=True
    ).wait_for()

    page.get_by_text(
        "Kabul et",exact=True
    ).click()

    page.wait_for_function("""
      LidyaRoomVersus.snapshot()?.battle?.status
      ==='running'
    """)

    print("PASS: Automatic invitation and acceptance")

    page.evaluate("""
      window.battle=makeBattle('pending',true);
      window.battle.invite_expires_at=
        new Date(Date.now()-1000).toISOString();
      LidyaRoomVersus.invalidate();
    """)

    page.wait_for_function("""
      document.querySelectorAll(
        '[data-versus-decision] button'
      ).length===2 &&
      [...document.querySelectorAll(
        '[data-versus-decision] button'
      )].every(b=>b.disabled)
    """)

    print("PASS: Expired invitation buttons disabled")

    page.evaluate("""
      window.manager=false;
      LidyaRoomVersus.invalidate();
    """)

    page.wait_for_selector(
        ".lrv-dialog",state="detached"
    )

    assert not page.evaluate(
        "LidyaRoomVersus.allowed()"
    )

    print("PASS: Revoked moderator access")

    page.evaluate("""
      window.battle=makeBattle();
      LidyaRoomVersus.invalidate();
    """)

    page.wait_for_function(
        "LidyaRoomVersus.allowed()"
    )

    page.evaluate("LidyaRoomVersusUI.open()")
    page.wait_for_selector(".lrv-dialog")

    assert page.locator(
        "[data-versus-decision]"
    ).count()==0

    print("PASS: Read-only spectator access")

    page.evaluate("LidyaRoomVersusUI.close()")

    page.wait_for_selector(
        "#erisRoomVersusPanel"
    )

    assert page.locator(
        "#erisRoomVersusPanel"
    ).is_visible()

    print("PASS: All room spectators see live PK")

    page.evaluate("""
      window.battle.status='finished';
      LidyaRoomVersus.invalidate();
    """)

    page.wait_for_selector(
        "#erisRoomVersusPanel",
        state="detached"
    )

    print("PASS: Finished battle clears live panel")

    page.evaluate("""
      window.battle=makeBattle();
      LidyaRoomVersus.invalidate();
    """)

    page.wait_for_selector("#erisRoomVersusPanel")


    page.evaluate("""
      window.access='';
      window.dispatchEvent(new Event('storage'));
    """)

    page.wait_for_selector(
        ".lrv-dialog",state="detached"
    )

    assert not page.evaluate(
        "LidyaRoomVersus.allowed()"
    )

    page.wait_for_selector(
        "#erisRoomVersusPanel",
        state="detached"
    )

    print("PASS: Account logout clears live panel")
    print("PASS: Account logout clears battle dialog")

    assert not errors,errors

    browser.close()

print("=== ROOM VERSUS BROWSER TESTS PASSED ===")
