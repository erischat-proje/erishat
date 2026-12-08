'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const s=fs.readFileSync('frontend/vip-entrance.js','utf8');

function extract(a,b){
  return s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
}

const theme=new Function('asset','reduced',
  extract('const wheelEntryThemes=','function nobilityRank')
  +'\nreturn welcomeTheme;'
)(key=>key,()=>true);

const collections={
  male_silver:'Gümüş Hükümdar',
  female_silver:'Gümüş Prenses',
  male_gold:'Altın İmparator',
  female_gold:'Altın Kraliçe'
};

for(const [key,name] of Object.entries(collections)){
  test('Package entrance: '+key,()=>{
    const t=theme({welcome_entry:'welcome_'+key+'_entrance_v1'});
    assert.equal(t.name,name);
    assert.equal(t.welcomePackage,true);
    assert.equal(t.packageCollection,key);
    assert.equal(t.duration,key.endsWith('gold')?4500:4200);
    assert.equal(t.inlineFrame,'welcome_'+key+'_bubble_v1');
  });
}

test('Preview validation and bounded queue',()=>{
  const queue=[];
  const preview=new Function('window','queue','next',
    extract('function previewWelcome(key)','window.ErisRoomEntrance={')
    +'\nreturn previewWelcome;'
  )({ErisAuth:{user:{nickname:'Test'}}},queue,()=>{});

  for(const key of Object.keys(collections)){
    assert.equal(preview('welcome_'+key+'_entrance_v1'),true);
  }

  for(const key of [null,'invalid','__proto__',
    'welcome_male_bronze_entrance_v1',
    'welcome_wheel_male_gold_entrance_v1']){
    assert.equal(preview(key),false);
  }

  for(let i=0;i<30;i++)
    preview('welcome_male_gold_entrance_v1');

  assert.equal(queue.length,8);
  assert(queue.every(x=>x.preview===true&&!x.user_id));
});

test('Package entrance suppresses competing effects',async()=>{
  for(const key of Object.keys(collections)){
    const events=[];
    const queue=[{
      user_id:'test-user',
      welcome_entry:'welcome_'+key+'_entrance_v1',
      shop_entry:'shop-test',
      entrance_asset:'relationship-test',
      vip_entry_level:5,
      normal_entry:true
    }];

    const run=new Function(
      'queue','welcomeTheme','events',
      `let pumping=false,active=null,epoch=1;
      let entryTimer=null;
      const document={hidden:false};
      const shopReady=Promise.resolve();
      const shopThemes={'shop-test':{}};
      const roomHost=()=>true;
      const nobilityRank=()=>4;
      const play=async(d,t)=>events.push(t.name);
      const window={
        ErisRoomBlocks:{has:()=>false},
        ErisRelationshipEntrance:{
          show:async()=>events.push('relationship')
        },
        LidyaNobilityEntrance:{
          show:async()=>events.push('nobility')
        }
      };
      ${extract('function scheduleEntry(){','function roomHost(d){')}
      return next().then(()=>{
        if(entryTimer!==null){
          throw Error('Empty queue scheduled a timer');
        }
      });`
    );

    await run(queue,theme,events);
    assert.deepEqual(events,[collections[key]]);
    assert.equal(queue.length,0);
  }
});

test('Package artwork fallback remains safe',()=>{
  const theme={entryFrame:'motion.webp',still:'static.svg'};
  const artwork={src:'bubble.svg'};
  const el={dataset:{
    packageCollection:'male_gold',
    welcomePackage:'true'
  }};
  let removed=0,started=0;
  const packageMotion={remove:()=>removed++};
  const holder={};

  new Function(
    'artwork','el','theme','packageMotion','holder','start',
    'const active=holder;'+
    extract('artwork.onerror=()=>{',
            'holder.loadTimer=setTimeout(start,1200);')
  )(artwork,el,theme,packageMotion,holder,()=>started++);

  artwork.onerror();
  assert.equal(artwork.src,'motion.webp');
  assert.equal(removed,1);
  assert.equal(el.dataset.welcomePackage,'true');

  artwork.onerror();
  assert.equal(artwork.src,'static.svg');

  artwork.onerror();
  assert.equal(artwork.hidden,true);
  assert.equal(started,1);
});


test('Entrance scheduler prevents duplicate timers',()=>{
  const run=new Function(
    `let entryTimer=null;
    let pumping=false,active=null;
    const queue=[{}];
    const timers=[];
    let calls=0;

    const setTimeout=(fn,delay)=>{
      timers.push({fn,delay});
      return timers.length;
    };

    const next=()=>{calls++;};

    ${extract('function scheduleEntry(){','async function next(){')}

    return {
      scheduleEntry,
      timers,
      calls:()=>calls,
      pending:()=>entryTimer
    };`
  )();

  for(let i=0;i<20;i++)
    run.scheduleEntry();

  assert.equal(run.timers.length,1);
  assert.equal(run.timers[0].delay,0);
  assert.equal(run.calls(),0);

  run.timers[0].fn();

  assert.equal(run.calls(),1);
  assert.equal(run.pending(),null);
});
