'use strict';

const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const browser=await chromium.launch({
    headless:true,
    args:['--no-sandbox']
  });

  try{
    for(const viewport of [
      {width:320,height:640},
      {width:393,height:820},
      {width:430,height:932},
      {width:820,height:393}
    ]){
      const page=await browser.newPage({
        viewport
      });

      await page.setContent(`
        <!doctype html>
        <html lang="tr">
        <head>
          <meta name="viewport"
            content="width=device-width,initial-scale=1">
          <style>
            body{margin:0}
            #erisRoomSurface{
              position:fixed;
              inset:0;
              background:#332719;
              z-index:30000;
            }
            #seat{
              position:absolute;
              top:18%;
              left:20px;
              width:64px;
              height:64px;
            }
            #erisLiveChat{
              position:absolute;
              left:10px;
              right:10px;
              bottom:65px;
              height:30%;
            }
            #mic{
              position:absolute;
              bottom:10px;
              right:20px;
              width:48px;
              height:48px;
            }
          </style>
        </head>
        <body>
          <div id="erisRoomSurface" class="show">
            <button id="seat">Seat</button>
            <div id="erisLiveChat"></div>
            <button id="mic">Mic</button>
          </div>
        </body>
        </html>
      `);

      await page.addStyleTag({
        path:path.resolve('frontend/nobility.css')
      });

      await page.evaluate(()=>{
        // Isolate geometry from network/video decoding.
        HTMLMediaElement.prototype.play=
          function(){
            return Promise.resolve();
          };

        HTMLMediaElement.prototype.pause=
          function(){};

        HTMLMediaElement.prototype.load=
          function(){};

        Object.defineProperty(
          HTMLMediaElement.prototype,'src',{
            configurable:true,
            get(){
              return this.getAttribute(
                'data-test-src'
              )||'';
            },
            set(value){
              this.setAttribute(
                'data-test-src',value
              );
            }
          }
        );

        window.LidyaNobilityAssets={
          resolve:()=> 'test-entrance'
        };

        window.touchCounts={
          seat:0,mic:0
        };

        for(const id of ['seat','mic']){
          document.getElementById(id)
            .addEventListener('click',()=>{
              window.touchCounts[id]++;
            });
        }
      });

      await page.addScriptTag({
        path:path.resolve(
          'frontend/nobility-entrance.js'
        )
      });

      for(const rank of [1,2,3,4]){
        await page.evaluate(rank=>{
          window.touchCounts={seat:0,mic:0};

          LidyaNobilityEntrance.play(
            rank,'Test',()=>{},
            {live:true}
          );
        },rank);

        const overlay=page.locator(
          '.ln-entrance-overlay'
        );

        assert.equal(await overlay.count(),1);

        await page.locator(
          '.ln-entrance-return'
        ).click({timeout:1500});

        assert.equal(
          await overlay.getAttribute(
            'data-room-docked'
          ),
          'true'
        );

        const box=await overlay.boundingBox();

        const chat=await page.locator(
          '#erisLiveChat'
        ).boundingBox();

        assert(box&&chat);

        assert(box.x>=chat.x-1);
        assert(box.y>=chat.y-1);

        assert(
          box.x+box.width<=
          chat.x+chat.width+1
        );

        assert(
          box.y+box.height<=
          chat.y+chat.height+1
        );

        await page.locator('#seat')
          .click({timeout:1500});

        await page.locator('#mic')
          .click({timeout:1500});

        const counts=await page.evaluate(
          ()=>window.touchCounts
        );

        assert.deepEqual(counts,{
          seat:1,mic:1
        });

        await page.locator(
          '.ln-entrance-close'
        ).click({timeout:1500});

        assert.equal(await overlay.count(),0);

        console.log(
          'PASS:',
          viewport.width+'x'+viewport.height,
          'rank='+rank,
          'dock, seat, mic, close'
        );
      }

      await page.close();
    }

    console.log(
      'PASS: 16 browser geometry scenarios'
    );

  }finally{
    await browser.close();
  }
}

main().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
