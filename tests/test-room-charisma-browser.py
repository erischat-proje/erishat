"""Isolated Chromium fixture. No live accounts."""

import os

from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / "frontend"

html = """
<!doctype html>
<html class="eris-adaptive" data-eris-theme="light">
<head>
<meta name="viewport"
content="width=device-width,initial-scale=1">
<style>
body {margin:0;font:14px system-ui}
#erisRoomSurface {
  --ui-panel:#fff3da;
  --ui-ink:#49351e;
  --ui-gold:#ae873e;
  --ui-line:#b99a60;
}
html[data-eris-theme="dark"] #erisRoomSurface {
  --ui-panel:#34271c;
  --ui-ink:#f5d48f;
}
#erisRoomContributionButton {
  position:absolute;
  width:100px;
}
.eris-seat {
  position:relative;
  border-radius:50%;
  padding:0;
  border:1px solid #b99a60;
  box-sizing:border-box;
}
.seat-pod {
  position:relative;
  width:100%;
  height:100%;
}
.seat-name {
  position:absolute;
  left:0;
  top:calc(100% + 3px);
  width:100%;
  height:20px;
  line-height:20px;
  font-size:10px;
}
.eris-room-chat {position:absolute}
</style>
</head>
<body>
<section id="erisRoomSurface"
class="show room-layout-v6 room-screen-fit">
<button id="erisRoomContributionButton">
  Crown 25M
</button>
<div id="erisLiveSeats"></div>
<div class="eris-room-chat"></div>
</section>
</body>
</html>
"""

setup = """
window.ErisCurrentRoomId='room-1';
window.ErisCurrentUserId='user-1';
window.access='token-A';
window.lang='tr';
window.manager=true;
window.active=false;
window.roundId='round-1';
window.endsAt=null;
window.points={};
window.calls=[];

window.LidyaI18n={
  language:()=>window.lang
};

window.confirm=()=>true;

window.ErisPlatform={
  getAccessToken:()=>window.access,
  api:async(path,opts)=>{
    window.calls.push(path);

    if(path.endsWith('/start')){
      window.active=true;

      const body=JSON.parse(opts.body);

      window.endsAt=body.duration_minutes===0
        ?null
        :new Date(Date.now()+
          body.duration_minutes*60000).toISOString();
    }

    if(path.endsWith('/stop')){
      window.active=false;
      window.points={};
      window.endsAt=null;
    }

    return {
      enabled:true,
      room_id:window.ErisCurrentRoomId,
      active:window.active,
      round_id:window.active?window.roundId:null,
      can_manage:window.manager,
      server_time:new Date().toISOString(),
      ends_at:window.endsAt,
      scores:{...window.points}
    };
  }
};

window.seats=n=>{
  const grid=document.querySelector('#erisLiveSeats');
  grid.dataset.seatCount=String(n);
  grid.replaceChildren();

  for(let i=1;i<=n;i++){
    const b=document.createElement('button');
    b.className='eris-seat '+(i===n?'empty':'occupied');
    b.dataset.userId=i===n?'':'user-'+i;

    const pod=document.createElement('div');
    pod.className='seat-pod';

    const name=document.createElement('b');
    name.className='seat-name';
    name.textContent='User '+i;

    b.append(pod,name);
    grid.append(b);
  }

  window.dispatchEvent(
    new Event('erischat:room-state-updated')
  );
};
"""

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=os.getenv("CHARISMA_CHROMIUM_PATH"),
        args=["--no-sandbox"],
        headless=True,
    )

    page = browser.new_page(
        viewport={"width":393,"height":873}
    )

    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(10000)

    page.set_content(html)
    page.evaluate(setup)
    page.evaluate("seats(12)")

    for css in (
        "room-screen-fit.css",
        "room-charisma-live.css",
    ):
        page.add_style_tag(path=str(root/css))

    for js in (
        "room-screen-fit.js",
        "room-charisma-live.js",
        "room-charisma-menu.js",
    ):
        page.add_script_tag(path=str(root/js))

    page.wait_for_function(
        "LidyaRoomCharismaMenu.allowed()"
    )

    page.evaluate("LidyaRoomCharismaMenu.open()")

    page.locator(".lrc-duration-grid button").last.click()
    page.locator(".lrc-primary").click()

    page.wait_for_function(
        "document.querySelectorAll('.lrc-badge').length===11"
    )

    assert page.locator(".lrc-clock-value").inner_text()=="∞"

    page.evaluate("LidyaRoomCharismaMenu.close()")

    print("PASS: Manager starts unlimited round")

    for width,height,n,theme in (
        (393,873,12,"light"),
        (393,873,16,"light"),
        (360,640,16,"dark"),
        (320,568,12,"dark"),
        (873,393,16,"dark"),
    ):
        page.set_viewport_size({
            "width":width,"height":height
        })

        page.evaluate(
            """([n,theme])=>{
              document.documentElement.dataset.erisTheme=theme;
              seats(n);
              LidyaRoomCharisma.render();
            }""",
            [n,theme],
        )

        page.wait_for_function(
            """n=>document.querySelectorAll(
                '.lrc-badge'
            ).length===n-1""",
            arg=n,
        )

        page.wait_for_timeout(600)

        assert page.locator(
            ".eris-seat.empty .lrc-badge"
        ).count()==0

        geometry=page.evaluate("""
          Array.from(document.querySelectorAll(
            '.lrc-badge'
          )).every(b=>{
            const seat=b.closest('.eris-seat');
            const r=b.getBoundingClientRect();
            const s=seat.getBoundingClientRect();
            const name=seat.querySelector(
              '.seat-name'
            ).getBoundingClientRect();

            return r.width<=s.width+1
              &&Math.abs(r.height-14)<=1
              &&r.bottom<=name.top+1;
          })
        """)

        assert geometry, (width,height,n,theme)

        print(
            "PASS: Seat badge geometry",
            width,height,n,theme,
        )

    page.evaluate("""
      window.points={'user-1':'9007199254740993'};
      LidyaRoomCharisma.invalidate();
    """)

    page.wait_for_function("""
      document.querySelector(
        '.lrc-badge'
      )?.dataset.points==='9007199254740993'
    """)

    assert page.evaluate(
        "LidyaRoomCharisma.compact('125800')"
    )=="125.8K"

    print("PASS: Exact server score and compact display")

    page.evaluate("LidyaRoomCharismaMenu.open()")
    page.wait_for_selector(".lrc-manager-dialog")

    page.evaluate("""
      window.manager=false;
      LidyaRoomCharisma.invalidate();
    """)

    page.wait_for_selector(
        ".lrc-manager-dialog",state="detached"
    )

    assert not page.evaluate(
        "LidyaRoomCharismaMenu.allowed()"
    )

    print("PASS: Revoked permission closes manager")

    page.evaluate("""
      window.active=false;
      window.points={};
      LidyaRoomCharisma.invalidate();
    """)

    page.wait_for_selector(
        ".lrc-badge",state="detached"
    )

    assert page.locator(".lrc-clock").count()==0

    print("PASS: Closed round clears visual counters")

    page.evaluate("""
      window.manager=true;
      window.active=true;
      window.endsAt=new Date(
        Date.now()+1800
      ).toISOString();
      LidyaRoomCharisma.invalidate();
    """)

    page.wait_for_selector(".lrc-badge")

    page.wait_for_selector(
        ".lrc-badge",state="detached"
    )

    print("PASS: Deadline hides all counters")

    page.evaluate("""
      window.active=true;
      window.endsAt=null;
      LidyaRoomCharisma.invalidate();
    """)

    page.wait_for_selector(".lrc-badge")

    page.evaluate("window.access=''")

    page.wait_for_selector(
        ".lrc-badge",state="detached"
    )

    print("PASS: Account loss clears old state")

    assert not errors, errors

    browser.close()

print("=== CHARISMA BROWSER TESTS PASSED ===")
