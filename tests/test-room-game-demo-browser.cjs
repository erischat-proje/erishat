const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const readline=require('node:readline');

(async()=>{

  const server=spawn(
    'python',
    ['tests/room-game-demo-browser-server.py'],
    {stdio:['ignore','pipe','inherit']}
  );

  let browser;

  try{

    const port=await new Promise((resolve,reject)=>{
      const timer=setTimeout(
        ()=>reject(Error('Fixture startup timeout')),
        10000
      );

      server.once('error',reject);

      const lines=readline.createInterface({
        input:server.stdout
      });

      lines.once('line',line=>{
        clearTimeout(timer);
        resolve(Number(line));
      });
    });

    browser=await chromium.launch({
      headless:true,
      args:['--no-sandbox']
    });

    for(const [width,height] of [[393,800],[360,740],[320,640]]){

      const page=await browser.newPage({
        viewport:{width,height},
        isMobile:true,
        hasTouch:true,
        reducedMotion:'reduce'
      });

      const errors=[];

      page.on('pageerror',e=>{
        errors.push(e.message);
      });

      const origin='http://127.0.0.1:'+port;

      await page.goto(origin);

      await page.evaluate(()=>{

        window.calls=[];
        window.authorized=true;
        window.accountAlive=true;

        window.demoRequest=async(path,method,body)=>{

          if(!path.startsWith('/v1/admin/game-demo/')){
            throw Error('Real endpoint attempted');
          }

          window.calls.push({path,method,body});

          const response=await fetch(path,{
            method,
            headers:{
              Authorization:window.authorized
                ?'Bearer fixture-da'
                :'Bearer revoked',
              'Content-Type':'application/json'
            },
            ...(body?{body:JSON.stringify(body)}:{})
          });

          const data=await response.json();

          if(!response.ok){
            throw Object.assign(
              Error(data.detail),
              {status:response.status}
            );
          }

          return data;
        };

        window.mountDemo=async(game,scenario)=>{

          await window.mounted?.dispose();

          window.mounted=await window.LidyaGameDemoBridge.mountGame(
            document.getElementById('demo'),
            window.demoRequest,
            {
              game,
              scenario,
              hand_count:1,
              onDenied:()=>window.denied=true
            },
            ()=>window.accountAlive
          );
        };
      });


      await page.evaluate(()=>{

        const host=document.getElementById('demo');

        host.style.width='calc(100vw - 24px)';
        host.style.height='clamp(380px,76dvh,900px)';
        host.style.margin='0 auto';

      });

      async function assertFullFit(frame,label){

        const fit=await frame.locator(
          '.o101-root'
        ).evaluate(root=>{

          const r=root.getBoundingClientRect();

          const selectors=[
            '.o101-premium-table',
            '.o101-table-melds',
            '.o101-table-players article',
            '.o101-discards>div',
            '.o101-stock-count',
            '.o101-rack',
            '.o101-rack-slot',
            '.o101-opening-meter',
            '.o101-quick-tools',
            '.o101-quick-tools button'
          ];

          const nodes=selectors.flatMap(
            selector=>[
              ...root.querySelectorAll(selector)
            ]
          );

          const outside=nodes.filter(n=>{

            const a=n.getBoundingClientRect();

            return a.width<=0 ||
              a.height<=0 ||
              a.top<r.top-1 ||
              a.bottom>r.bottom+1 ||
              a.left<r.left-1 ||
              a.right>r.right+1 ||
              a.bottom>innerHeight+1;

          }).map(n=>({
            class:n.className,
            position:n.dataset.position,
            slot:n.dataset.slot
          }));

          const board=root.querySelector(
            '.o101-premium-table'
          );

          const game=root.querySelector(
            '.o101-table-v26'
          );

          const clippedPockets=[
            ...root.querySelectorAll(
              '.o101-discards>div'
            )
          ].filter(n=>{

            const a=n.getBoundingClientRect();

            const hit=document.elementFromPoint(
              a.x+a.width/2,a.y+a.height/2
            );

            return !hit||!n.contains(hit);

          }).length;

          return {
            outside,
            clippedPockets,
            players:root.querySelectorAll(
              '.o101-table-players article'
            ).length,
            pockets:root.querySelectorAll(
              '.o101-discards>div'
            ).length,
            slots:root.querySelectorAll(
              '.o101-rack-slot'
            ).length,
            gameOverflow:
              game.scrollHeight>game.clientHeight+2,
            boardOverflow:
              board.scrollHeight>board.clientHeight+2
          };
        });

        console.log(
          'OKEY FULL FIT V212:',
          width,height,label,JSON.stringify(fit)
        );

        assert.equal(fit.players,4);
        assert.equal(fit.pockets,4);
        assert.equal(fit.slots,30);

        assert.deepEqual(fit.outside,[]);
        assert.equal(fit.clippedPockets,0);

        assert.equal(fit.gameOverflow,false);
        assert.equal(fit.boardOverflow,false);
      }

      // 101 Okey: original rack and rules.


      await page.evaluate(
        ()=>window.mountDemo('okey101','okey_finish')
      );

      let frame=page.frameLocator(
        '.lidya-game-demo-frame'
      );

      await frame.locator('.o101-root').waitFor();

      assert.equal(
        await frame.locator(
          '.o101-rack [data-tile]'
        ).count(),22
      );

      await frame.locator(
        '[data-action="rules"]'
      ).first().tap();

      await frame.locator(
        '.o101-rule-overlay'
      ).waitFor();

      await frame.locator(
        '[data-action="close-rules"]'
      ).first().tap();

      await frame.locator(
        '.o101-rack [data-tile="79"]'
      ).tap();


      await frame.locator(
        '[data-action="discard"]'
      ).first().tap();

      await page.waitForFunction(
        ()=>calls.some(
          c=>c.body?.action==='discard'
        )
      );

      console.log(
        'PASS: Okey original touch action',width
      );


      // OKEY_BROWSER_V29

      async function mountOkey(scenario){

        await page.evaluate(
          scenario=>window.mountDemo(
            'okey101',scenario
          ),
          scenario
        );

        const f=page.frameLocator(
          '.lidya-game-demo-frame'
        );

        await f.locator('.o101-rack').waitFor();

        return f;
      }

      frame=await mountOkey('okey_open');

      // Verify actual rendered theme variables.

      for(const [theme,color] of [
        ['light','#faf5e9'],
        ['dark','#062c23']
      ]){

        await page.evaluate(theme=>{
          document.documentElement.setAttribute(
            'data-eris-theme',theme
          );
        },theme);

        await frame.locator(
          'html[data-eris-theme="'+theme+'"]'
        ).waitFor({state:'attached'});

        const actual=await frame.locator(
          '.o101-root'
        ).evaluate(n=>
          getComputedStyle(n)
            .getPropertyValue('--o101-bg').trim()
        );

        assert.equal(actual,color);

        console.log(
          'PASS: Rendered Okey theme',
          width,theme
        );

        require('node:fs').mkdirSync(
          'artifacts/okey-v29',
          {recursive:true}
        );

        await page.screenshot({
          path:'artifacts/okey-v29/'+
            width+'-'+theme+'.png'
        });
      }


      // EXPAND / COLLAPSE V212

      const toggle=page.locator(
        '.lidya-okey-window-toggle'
      );

      await assertFullFit(frame,'compact');

      const compactHeight=await page.locator(
        '.lidya-game-demo-frame'
      ).evaluate(n=>n.clientHeight);

      await page.evaluate(()=>{
        window.originalOkeyFrame=window.mounted.frame;
      });

      const rackBeforeToggle=await frame.locator(
        '.o101-rack [data-tile]'
      ).evaluateAll(nodes=>nodes.map(
        n=>n.dataset.tile
      ));

      await toggle.tap();

      assert.equal(
        await toggle.getAttribute('aria-pressed'),
        'true'
      );

      const expandedHeight=await page.locator(
        '.lidya-game-demo-frame'
      ).evaluate(n=>n.clientHeight);

      assert.ok(
        expandedHeight>compactHeight
      );

      assert.ok(await page.evaluate(()=>
        window.originalOkeyFrame===window.mounted.frame
      ));

      assert.deepEqual(
        await frame.locator(
          '.o101-rack [data-tile]'
        ).evaluateAll(nodes=>nodes.map(
          n=>n.dataset.tile
        )),
        rackBeforeToggle
      );

      await assertFullFit(frame,'expanded');

      assert.equal(await page.evaluate(()=>
        localStorage.getItem(
          'lidya.okey.demo.expanded.v212'
        )
      ),'true');

      // Remount with saved preference.
      frame=await mountOkey('okey_open');

      assert.equal(
        await toggle.getAttribute('aria-pressed'),
        'true'
      );

      await assertFullFit(frame,'restored expanded');

      await toggle.tap();

      assert.equal(
        await toggle.getAttribute('aria-pressed'),
        'false'
      );

      await assertFullFit(frame,'restored compact');

      console.log(
        'PASS: Expand collapse and persisted preference'
      );

      // Stable board and rack geometry.


      const board=frame.locator(
        '.o101-premium-table'
      );

      const rack=frame.locator(
        '.o101-rack'
      );

      const before=await board.boundingBox();
      const rackBox=await rack.boundingBox();

      assert.ok(before.height>=176);
      assert.ok(rackBox.width<=width+1);

      assert.ok(
        before.y+before.height<=rackBox.y+1
      );

      assert.equal(
        await rack.locator('[data-slot]').count(),
        30
      );

      assert.equal(
        await rack.locator('[data-tile]').count(),
        22
      );

      assert.equal(
        await frame.locator(
          '.o101-tools,.o101-extra-menu'
        ).count(),0
      );

      const geometry=await board.evaluate(n=>{
        const rect=e=>e.getBoundingClientRect();

        const source=n.querySelector(
          '[data-source="discard"]'
        );

        const destination=n.querySelector(
          '[data-drop="discard"]'
        );

        const rack=document.querySelector('.o101-rack');

        const a=rect(source);
        const b=rect(destination);
        const r=rect(rack);

        return {
          pockets:n.querySelectorAll(
            '.o101-discards>div'
          ).length,
          source:source.dataset.position,
          destination:destination.dataset.position,
          sourceLeft:a.right<=r.left+r.width/2,
          destinationRight:b.left>=r.left+r.width/2,
          overlap:Math.max(
            0,rect(n).bottom-r.top
          ),
          slots:rack.querySelectorAll(
            '[data-slot]'
          ).length
        };
      });

      assert.equal(geometry.pockets,4);
      assert.equal(geometry.source,'left');
      assert.equal(geometry.destination,'bottom');
      assert.ok(geometry.sourceLeft);
      assert.ok(geometry.destinationRight);
      assert.ok(geometry.overlap<=1);
      assert.equal(geometry.slots,30);

      console.log(
        'PASS: Four independent discard pockets',
        JSON.stringify(geometry)
      );

      console.log(
        'PASS: Stable board and rack layout',width
      );

      // Real Chromium touch dragging.

      const source=rack.locator(
        '[data-tile]'
      ).first();

      const id=await source.getAttribute(
        'data-tile'
      );

      const destination=rack.locator(
        '[data-slot]:not(:has([data-tile]))'
      ).first();

      const slot=await destination.getAttribute(
        'data-slot'
      );

      await source.scrollIntoViewIfNeeded();
      await destination.scrollIntoViewIfNeeded();

      const a=await source.boundingBox();
      const b=await destination.boundingBox();

      const cdp=await page.context()
        .newCDPSession(page);

      const start={
        x:a.x+a.width/2,
        y:a.y+a.height/2
      };

      const end={
        x:b.x+b.width/2,
        y:b.y+b.height/2
      };

      const actionCount=await page.evaluate(
        ()=>calls.filter(
          c=>c.body?.action
        ).length
      );

      try{

        await cdp.send(
          'Input.dispatchTouchEvent',{
            type:'touchStart',
            touchPoints:[start]
          }
        );

        for(let i=1;i<=12;i++){

          await cdp.send(
            'Input.dispatchTouchEvent',{
              type:'touchMove',
              touchPoints:[{
                x:start.x+(end.x-start.x)*i/12,
                y:start.y+(end.y-start.y)*i/12
              }]
            }
          );
        }

        await cdp.send(
          'Input.dispatchTouchEvent',{
            type:'touchEnd',
            touchPoints:[]
          }
        );

      }finally{

        await cdp.detach();
      }

      await rack.locator(
        '[data-slot="'+slot+'"] '+
        '[data-tile="'+id+'"]'
      ).waitFor({timeout:5000});

      assert.equal(
        await rack.locator('[data-tile]').count(),
        22
      );

      assert.equal(
        await page.evaluate(
          ()=>calls.filter(c=>c.body?.action).length
        ),
        actionCount
      );

      console.log(
        'PASS: Native touch rack movement',width
      );


      // TOUCH_SORT_DIAGNOSTIC_V210C3

      await frame.locator(
        '.o101-root'
      ).evaluate(root=>{

        window.okeySortEvents=[];

        for(const type of [
          'pointerdown',
          'pointerup',
          'pointercancel',
          'click'
        ]){

          root.addEventListener(type,e=>{

            const b=e.target.closest(
              '[data-action]'
            );

            if(b){

              window.okeySortEvents.push({
                type,
                action:b.dataset.action,
                pointer:e.pointerType||null
              });
            }
          },true);
        }
      });

      async function sortDiagnostic(){

        return frame.locator(
          '.o101-root'
        ).evaluate(root=>({

          meter:root.querySelector(
            '.o101-opening-meter'
          )?.textContent,

          turn:root.querySelector(
            '.o101-turn-status'
          )?.textContent,

          busy:root.getAttribute('aria-busy'),

          slots:[...root.querySelectorAll(
            '.o101-rack [data-slot]'
          )].map(n=>(
            n.querySelector('[data-tile]')
              ?.dataset.tile??null
          )),

          buttons:[...root.querySelectorAll(
            '.o101-quick-tools button'
          )].map(b=>({
            action:b.dataset.action,
            disabled:b.disabled
          })),

          events:window.okeySortEvents

        }));
      }

      // Direct series opening.

      await frame.locator(
        '.o101-quick-tools [data-action="sort"]'
      ).tap();

      console.log(
        'SERIES SORT DIAGNOSTIC:',
        JSON.stringify(await sortDiagnostic())
      );

      await page.screenshot({
        path:'artifacts/okey-v29/'+
          width+'-after-series-sort.png'
      });

      await frame.locator(
        '[data-action="rack-open-series"]:enabled'
      ).tap({timeout:10000});

      await frame.locator(
        '.o101-opening-meter .opened'
      ).waitFor();

      assert.ok(
        await rack.locator('[data-tile]').count()<22
      );


      await assertFullFit(frame,'after opening');

      const smallTiles=await frame.locator(
        '.o101-meld-row .o101-tile'
      ).evaluateAll(nodes=>nodes.map(n=>{

        const r=n.getBoundingClientRect();

        return {
          width:r.width,
          height:r.height
        };
      }));

      assert.ok(smallTiles.length>0);

      assert.ok(smallTiles.every(
        n=>n.width<=13.5&&n.height<=19.5
      ));

      console.log(
        'PASS: Ultra compact central tiles',
        JSON.stringify(smallTiles)
      );

      console.log(
        'PASS: Direct series opening',width
      );


      // Direct five-pair opening.

      frame=await mountOkey('okey_pairs');

      await frame.locator(
        '.o101-quick-tools [data-action="sort-pairs"]'
      ).tap();

      await frame.locator(
        '[data-action="rack-open-pair"]:enabled'
      ).tap();

      await frame.locator(
        '.o101-opening-meter .opened'
      ).waitFor();

      assert.ok(
        (await frame.locator(
          '.o101-opening-meter .opened'
        ).textContent()).includes('Çift')
      );

      console.log(
        'PASS: Direct pair opening',width
      );

      // Advanced automatic processing.

      frame=await mountOkey('okey_process');

      assert.ok(
        await frame.locator(
          '.rack-workable'
        ).count()>0
      );

      await frame.locator(
        '.o101-quick-tools [data-action="process"]'
      ).tap();

      await frame.locator('.o101-plan').waitFor();

      assert.ok(
        (await frame.locator(
          '.o101-plan strong'
        ).textContent()).includes('2 taş')
      );

      await frame.locator(
        '[data-action="confirm-auto"]:enabled'
      ).tap();

      await frame.locator(
        '.o101-rack [data-tile="26"]'
      ).waitFor();

      await frame.locator(
        '.o101-rack [data-tile="6"]'
      ).waitFor({state:'detached'});

      assert.equal(
        await frame.locator(
          '.o101-rack [data-tile]'
        ).count(),
        1
      );

      console.log(
        'PASS: Atomic chain processing',width
      );

      // Exact joker replacement.

      frame=await mountOkey('okey_replace');

      await frame.locator(
        '.rack-replaceable [data-tile="30"]'
      ).tap();

      await frame.locator(
        '[data-replace="000000000001"][data-index="1"]'
      ).tap();

      await frame.locator(
        '.o101-rack [data-tile="78"]'
      ).waitFor();

      assert.equal(
        await frame.locator(
          '.o101-rack [data-tile="30"]'
        ).count(),
        0
      );

      console.log(
        'PASS: Visual joker replacement',width
      );

      // Verify sandbox remains isolated.

      assert.equal(
        await page.locator(
          '.lidya-game-demo-frame'
        ).evaluate(
          n=>n.getAttribute('sandbox')
        ),
        'allow-scripts allow-modals'
      );

      console.log(
        'PASS: Okey premium browser suite',width
      );


      await page.evaluate(()=>{

        const host=document.getElementById('demo');

        host.style.width='100vw';
        host.style.height='100dvh';

      });

      // UNO: last card and original result screen.


      await page.evaluate(
        ()=>window.mountDemo('uno','uno_finish')
      );

      frame=page.frameLocator(
        '.lidya-game-demo-frame'
      );

      await frame.locator('.uno-root').waitFor();

      await frame.locator(
        '.uno-hand [data-uno-card]'
      ).first().tap();

      await frame.locator(
        '.uno-result'
      ).waitFor({timeout:15000});

      console.log(
        'PASS: UNO original win screen',width
      );

      // Ludo: final pawn and original result.

      await page.evaluate(
        ()=>window.mountDemo('ludo','ludo_finish')
      );

      frame=page.frameLocator(
        '.lidya-game-demo-frame'
      );

      await frame.locator('.ludo-board').waitFor();

      await frame.locator(
        '[data-pawn="1-3"]'
      ).tap();

      await frame.locator(
        '.ludo-result'
      ).waitFor({timeout:15000});

      console.log(
        'PASS: Ludo original win screen',width
      );

      // Frame dimensions and sandbox.

      const info=await page.locator(
        '.lidya-game-demo-frame'
      ).evaluate(n=>({
        sandbox:n.getAttribute('sandbox'),
        width:n.getBoundingClientRect().width
      }));

      assert.ok(
        !info.sandbox.includes('allow-same-origin')
      );

      assert.ok(info.width<=width+1);

      console.log(
        'PASS: Mobile frame isolation',width
      );

      // Access revocation.

      await page.evaluate(async()=>{
        await window.mountDemo('ludo','normal');
        window.authorized=false;
      });

      await page.locator(
        '.lidya-game-demo-frame'
      ).waitFor({
        state:'detached',timeout:15000
      });

      assert.equal(
        await page.evaluate(()=>window.denied),
        true
      );

      console.log(
        'PASS: Authorization revocation',width
      );

      // Account switch without DOM mutations.

      await page.evaluate(async()=>{
        window.authorized=true;
        await window.mountDemo('uno','normal');
        window.accountAlive=false;
      });

      await page.locator(
        '.lidya-game-demo-frame'
      ).waitFor({
        state:'detached',timeout:15000
      });

      assert.deepEqual(errors,[]);

      console.log(
        'PASS: Account switch cleanup',width
      );

      await page.close();
    }

    console.log('=== BROWSER TESTS PASSED ===');

  }finally{

    await browser?.close();
    server.kill();
  }

})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
