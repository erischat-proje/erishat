"""Isolated mobile rain touch regression."""

import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / "frontend"

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.getenv(
            "VERSUS_CHROMIUM_PATH"
        ),
        headless=True,
        args=["--no-sandbox"],
    )

    page = browser.new_page(
        viewport={"width":393,"height":873},
        is_mobile=True,
        has_touch=True,
        reduced_motion="reduce",
    )

    errors = []
    page.on("pageerror",
            lambda e: errors.append(str(e)))

    page.set_default_timeout(10000)

    # Serve an isolated page with real local rain assets.
    def serve(route):
        url = route.request.url

        if url == "https://rain.test/":
            route.fulfill(
                status=200,
                content_type="text/html",
                body="<html><body></body></html>",
            )
            return

        for name in ("coin.webp", "lidya-chest.webp"):
            if url == (
                "https://rain.test/assets/lidya-rain-v1/"
                + name
            ):
                route.fulfill(
                    status=200,
                    content_type="image/webp",
                    path=str(
                        root / "assets"
                        / "lidya-rain-v1" / name
                    ),
                )
                return

        route.abort()

    page.route("**/*", serve)
    page.goto("https://rain.test/")

    assert page.evaluate(
        "document.baseURI"
    ) == "https://rain.test/"

    page.set_content("""
    <meta name="viewport"
     content="width=device-width,initial-scale=1">
    <section id="erisRoomSurface" class="show"
     style="height:100dvh">
      <div class="eris-room-quick-actions">
        <button id="erisRoomGift">Gift</button>
      </div>
      <div id="erisLiveChat"></div>
    </section>
    """)

    page.evaluate("""
    window.ErisCurrentRoomId='r1';
    window.ErisCurrentUserId='u1';
    window.LidyaI18n={
      language:()=> 'tr'
    };

    window.rainKind='coin';
    window.rainId='rain-coin';
    window.joined=false;
    window.joinCalls=0;
    window.releaseJoin=null;

    window.ErisPlatform={
      api:async(path,options)=>{
        if(path.endsWith('/catalog')){
          return {enabled:true,market:[]};
        }

        if(path.endsWith('/active')){
          const now=Date.now();

          return {rain:{
            id:rainId,
            kind:rainKind,
            total:480,
            now_ms:now,
            starts_ms:now-100,
            ends_ms:now+14500,
            settled:false,
            joined:window.joined
          }};
        }

        if(path.endsWith('/join')){
          window.joinCalls++;

          return new Promise(resolve=>{
            window.releaseJoin=ok=>{
              window.joined=ok;
              resolve({joined:ok});
            };
          });
        }

        throw Error('Unexpected API');
      }
    };
    """)

    page.add_style_tag(
        path=str(root/"room-rain-v1.css")
    )

    page.add_script_tag(
        path=str(root/"room-rain-v1.js")
    )

    page.add_script_tag(
        path=str(root/"room-rain-live-v1.js")
    )

    assert not errors, errors

    page.wait_for_selector("#lrv-open")

    print("PASS: Rain module initialized")

    page.wait_for_selector(".lrv-rain-live")

    page.wait_for_function("""
      [...document.querySelectorAll('.lrv-drop img')]
      .some(img=>img.complete&&img.naturalWidth>0)
    """)

    print("PASS: Real local rain artwork loaded")

    # RAIN V2.12.6 modal isolation regression.
    page.evaluate("""
      window.backgroundClicks=0;

      const outside=document.createElement('button');
      outside.id='rain-background-test';
      outside.textContent='Background';
      outside.style.cssText=
        'position:fixed;top:8px;left:8px;'+
        'width:80px;height:36px;'+
        'z-index:2147483647';

      outside.onclick=()=>backgroundClicks++;
      document.body.append(outside);

      document.querySelector('#erisRoomGift')
        .addEventListener(
          'click',()=>backgroundClicks++
        );
    """)

    def assert_rain_lock(kind):
        assert page.evaluate("""
          document.querySelector(
            'dialog.lrv-rain-live'
          )?.matches(':modal')
        """)

        assert page.evaluate("""
          getComputedStyle(
            document.querySelector(
              'dialog.lrv-rain-live'
            ),
            '::backdrop'
          ).backdropFilter
        """) == "blur(3px)"

        page.touchscreen.tap(28, 25)

        box = page.locator(
            '#erisRoomGift'
        ).bounding_box()

        assert box is not None

        page.touchscreen.tap(
            box["x"]+box["width"]/2,
            box["y"]+box["height"]/2,
        )

        assert page.evaluate(
            "backgroundClicks"
        ) == 0

        assert page.evaluate(
            "joinCalls"
        ) in (0, 1)

        assert page.evaluate("""
          document.querySelector(
            '#rain-background-test'
          ).focus();

          document.activeElement.id
            !=='rain-background-test'
        """)

        page.keyboard.press("Escape")

        assert page.evaluate("""
          document.querySelector(
            'dialog.lrv-rain-live'
          )?.open===true
        """)

        print(
          "PASS:",kind,
          "blur and background isolation"
        )

    assert_rain_lock("Coin")

    def tap_drop():
        drop=page.locator(
            "button.lrv-drop"
        ).first

        drop.wait_for(state="visible")
        handle=drop.element_handle()
        assert handle is not None

        box=handle.bounding_box()
        assert box is not None

        page.touchscreen.tap(
            box["x"]+box["width"]/2,
            box["y"]+box["height"]/2,
        )

        assert handle.evaluate(
            "node=>!node.isConnected"
        )

    tap_drop()

    page.wait_for_function(
        "window.joinCalls===1"
    )

    assert page.locator(
        ".lrv-join-status"
    ).get_attribute("data-state")=="pending"

    tap_drop()

    assert page.evaluate("joinCalls")==1

    page.evaluate("releaseJoin(true)")

    page.wait_for_selector(
        '.lrv-join-status[data-state="joined"]'
    )

    tap_drop()

    assert page.evaluate("joinCalls")==1

    print("PASS: Mobile coin touch and single join")

    page.evaluate("""
      window.rainKind='gift';
      window.rainId='rain-gift';
      window.joined=false;
    """)

    page.wait_for_function("""
      document.querySelector('.lrv-demo strong')
        ?.textContent==='Hediye Yağmuru'
    """)

    assert_rain_lock("Gift chest")

    tap_drop()

    page.wait_for_function(
        "window.joinCalls===2"
    )

    page.evaluate("releaseJoin(false)")

    page.wait_for_selector(
        '.lrv-join-status[data-state="retry"]'
    )

    tap_drop()

    page.wait_for_function(
        "window.joinCalls===3"
    )

    page.evaluate("releaseJoin(true)")

    page.wait_for_selector(
        '.lrv-join-status[data-state="joined"]'
    )

    tap_drop()

    assert page.evaluate("joinCalls")==3

    print("PASS: Gift chest touch, retry and join")

    page.evaluate("""
      document.querySelector(
        '#erisRoomSurface'
      ).classList.remove('show');

      window.dispatchEvent(
        new Event('erischat:room-closed')
      );
    """)

    page.wait_for_selector(
        ".lrv-rain",state="detached"
    )

    assert not errors,errors

    assert page.evaluate("""
      !document.querySelector(
        'dialog.lrv-rain-live'
      )
    """)

    page.touchscreen.tap(28,25)

    assert page.evaluate(
        "backgroundClicks"
    ) == 1

    print("PASS: Background touch restored")

    # Prevent automatic rain polling during
    # the isolated timeout and auth tests.
    page.evaluate("""
      window.ErisPlatform.api=async path=>{
        if(path.endsWith('/catalog'))
          return {enabled:true,market:[]};

        return {rain:null};
      };

      document.querySelector(
        '#erisRoomSurface'
      ).classList.add('show');

      window.startTestRain=(remaining)=>{
        window.dispatchEvent(
          new CustomEvent('lidyachat:live-rain',{
            detail:{
              id:'lock-lifecycle',
              kind:'coin',
              total:480,
              remaining,
              join:async()=>({joined:true})
            }
          })
        );
      };
    """)

    page.evaluate("startTestRain(1200)")

    page.wait_for_selector(
        'dialog.lrv-rain-live[open]'
    )

    page.wait_for_selector(
        '.lrv-rain-live',state='detached'
    )

    page.touchscreen.tap(28,25)

    assert page.evaluate(
        "backgroundClicks"
    ) == 2

    print("PASS: Automatic timeout unlock")

    page.evaluate("startTestRain(15000)")

    page.wait_for_selector(
        'dialog.lrv-rain-live[open]'
    )

    page.evaluate("""
      window.dispatchEvent(
        new Event('erischat:auth')
      )
    """)

    page.wait_for_selector(
        '.lrv-rain-live',state='detached'
    )

    page.touchscreen.tap(28,25)

    assert page.evaluate(
        "backgroundClicks"
    ) == 3

    print("PASS: Account lifecycle unlock")

    assert not errors,errors

    print("PASS: Rain cleanup and no page errors")


    # V2.12.7: actual moving coin and chest tests.
    page.emulate_media(
        reduced_motion="no-preference"
    )

    page.evaluate("window.movingJoins=0")

    for kind in ("coin", "gift"):
        page.evaluate("""kind=>{
          window.dispatchEvent(
            new CustomEvent('lidyachat:live-rain',{
              detail:{
                id:'moving-'+kind,
                kind,
                total:480,
                remaining:15000,
                join:async()=>{
                  movingJoins++;
                  return {joined:true};
                }
              }
            })
          );
        }""", kind)

        point = page.wait_for_function("""()=>{
          const drop=document.querySelector(
            'dialog.lrv-rain-live button.lrv-drop'
          );

          if(!drop)return null;

          const art=drop.querySelector('img');

          if(!art?.complete||!art.naturalWidth)
            return null;

          const animation=drop.getAnimations()[0];

          if(!animation||
             animation.playState!=='running')
            return null;

          const r=drop.getBoundingClientRect();

          if(r.top<180||r.top>350)return null;

          window.movingTarget=drop;

          return {
            x:r.x+r.width/2,
            y:r.y+r.height/2
          };
        }""").json_value()

        assert page.evaluate("""
          getComputedStyle(movingTarget)
            .filter==='none'
        """)

        assert page.evaluate("""
          movingTarget.offsetWidth >=
          movingTarget.querySelector('img')
            .offsetWidth + 13
        """)

        page.touchscreen.tap(
            point["x"], point["y"]
        )

        assert page.evaluate(
            "!movingTarget.isConnected"
        )

        page.wait_for_selector(
            '.lrv-join-status[data-state="joined"]'
        )

        assert page.evaluate("movingJoins") == (
            1 if kind=="coin" else 2
        )

        assert page.evaluate(
            "backgroundClicks"
        ) == 3

        page.evaluate("""
          window.dispatchEvent(
            new Event('erischat:auth')
          )
        """)

        print(
            "PASS: Moving",kind,
            "first-touch capture"
        )

    assert not errors,errors

    browser.close()

print("=== RAIN TOUCH BROWSER TESTS PASSED ===")
