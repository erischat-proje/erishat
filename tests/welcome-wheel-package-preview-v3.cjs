'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');

const source=fs.readFileSync(
  'frontend/welcome-catalog-preview-v11.js','utf8'
);

for(const gender of ['male','female']){
  for(const tier of ['bronze','silver','gold']){
    const kinds={
      bronze:['frame','bubble'],
      silver:['frame','bubble','profile','entrance'],
      gold:['frame','bubble','profile','entrance','title']
    }[tier];

    for(const kind of kinds){
      test(`${gender} ${tier} ${kind} preview`,()=>{
        const dom=new JSDOM('<main></main>',{
          url:'https://www.lidyachat.com/',
          runScripts:'outside-only'
        });

        try{
          const w=dom.window;
          const calls=[];
          w.alert=msg=>assert.fail(msg);

          w.ErisChatLiveShop={
            preview:item=>calls.push([item.type,item.asset_key])
          };

          w.ErisChatVIP={
            previewWelcomeProfile:key=>{
              calls.push(['profile',key]);
              return true;
            }
          };

          w.ErisRoomEntrance={
            previewWelcome:key=>{
              calls.push(['entrance',key]);
              return true;
            }
          };

          w.eval(source);
          const d=w.document;
          w.LidyaWelcomeCatalogPreview.render(
            d.querySelector('main')
          );

          if(gender==='female'){
            [...d.querySelectorAll('.lwp-preview-tab')][1].click();
          }

          const key=`welcome_${gender}_${tier}_${kind}_v1`;

          const figure=[...d.querySelectorAll(
            `[data-tier="${tier}"] figure`
          )].find(el=>el.querySelector('img')
            ?.getAttribute('src').endsWith(key+'.svg'));

          assert(figure,'Missing reward: '+key);

          const labels={
            frame:'Avatar üzerinde gör',
            bubble:'Balonu önizle',
            profile:'Profili önizle',
            entrance:'▶ Animasyonu izle',
            title:'Unvanı önizle'
          };

          const button=[...figure.querySelectorAll('button')]
            .find(b=>b.textContent.trim()===labels[kind]);

          assert(button,'Missing preview button');
          assert.equal(button.type,'button');

          button.click();

          assert.equal(calls.length,1);
          assert.equal(calls[0][0],kind);
          assert.equal(calls[0][1],key);
        }finally{
          dom.window.close();
        }
      });
    }
  }
}
