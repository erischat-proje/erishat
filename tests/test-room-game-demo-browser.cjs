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

    for(const width of [393,360]){

      const page=await browser.newPage({
        viewport:{width,height:800},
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
        '.o101-tools summary'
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
