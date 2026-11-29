'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const entrySource=fs.readFileSync(
  'frontend/vip-entrance.js','utf8'
);

const profileSource=fs.readFileSync(
  'frontend/vip-rewards-live.js','utf8'
);

const collections=[
  'male_bronze','female_bronze',
  'male_silver','female_silver',
  'male_gold','female_gold',
  'male_dragon','female_phoenix',
  'male_conqueror','female_empress'
];

function extract(source,start,end){
  const a=source.indexOf(start);
  const b=source.indexOf(end,a);
  assert(a>=0&&b>a);
  return source.slice(a,b);
}

function entryFixture(){
  const queue=[];
  let calls=0;

  const window={
    ErisAuth:{
      user:{nickname:'Test kullanıcısı'}
    }
  };

  const theme=new Function(
    'asset','reduced',
    extract(
      entrySource,
      'const wheelEntryThemes=',
      'function nobilityRank'
    )+'\nreturn welcomeTheme;'
  )(key=>key,()=>true);

  const preview=new Function(
    'window','queue','next','welcomeTheme',
    extract(
      entrySource,
      'function previewWheel(key)',
      'window.ErisRoomEntrance={'
    )+'\nreturn previewWheel;'
  )(window,queue,()=>calls++,theme);

  return {queue,preview,calls:()=>calls};
}

test('All ten entrance previews are accepted',()=>{
  for(const collection of collections){
    const f=entryFixture();

    const key=
      'welcome_wheel_'+collection+'_entrance_v1';

    assert.equal(f.preview(key),true);
    assert.equal(f.queue.length,1);
    assert.equal(f.queue[0].preview,true);
    assert.equal(f.queue[0].welcome_entry,key);
    assert.equal(f.calls(),1);
  }
});

test('Invalid entrance identifiers are rejected',()=>{
  const f=entryFixture();

  for(const key of [
    null,'invalid','__proto__',
    'welcome_wheel_male_phoenix_entrance_v1',
    'welcome_wheel_male_gold_profile_v1'
  ]){
    assert.equal(f.preview(key),false);
  }

  assert.equal(f.queue.length,0);
  assert.equal(f.calls(),0);
});

test('Legacy entries keep their own preview system',()=>{
  const f=entryFixture();

  assert.equal(
    f.preview('welcome_male_gold_entrance_v1'),
    false
  );
});

test('Entrance preview queue remains bounded',()=>{
  const f=entryFixture();

  for(let n=0;n<30;n++){
    f.preview(
      'welcome_wheel_male_bronze_entrance_v1'
    );
  }

  assert.equal(f.queue.length,8);
});

test('Entrance preview uses local preview events',()=>{
  const f=entryFixture();

  f.preview(
    'welcome_wheel_male_dragon_entrance_v1'
  );

  assert.equal(f.queue[0].preview,true);
  assert.equal(f.queue[0].event_id,undefined);
  assert.equal(f.queue[0].user_id,undefined);
});

function profileFixture(){
  const classes=new Set();
  const styles=new Map();

  const head={
    classList:{
      add:k=>classes.add(k),
      remove:k=>classes.delete(k)
    },
    style:{
      setProperty:(k,v)=>styles.set(k,v),
      removeProperty:k=>styles.delete(k)
    }
  };

  const card={
    querySelector:s=>
      s==='.eris-mini-head'?head:null,

    classList:{
      contains:()=>false,
      remove(){}
    }
  };

  const window={
    ErisChatCosmetics:{
      assetUrl:key=>
        'https://example.test/welcome-wheel-v3/'
        +key+'.svg'
    }
  };

  const apply=new Function(
    'window',
    extract(
      profileSource,
      'function premiumProfileKey',
      'function paidProfile'
    )+'\nreturn applyWheelProfile;'
  )(window);

  return {card,classes,styles,apply};
}

test('All mini profiles use existing transparent assets',()=>{
  for(const collection of collections){
    const f=profileFixture();

    const key=
      'welcome_wheel_'+collection+'_profile_v1';

    assert(f.apply(f.card,key));

    const art=f.styles.get('--wheel-profile-art');

    assert(art.includes(
      '/profile-surfaces/'+key+'.svg'
    ));

    assert(fs.existsSync(
      'frontend/welcome-wheel-v3/profile-surfaces/'
      +key+'.svg'
    ));

    assert(f.styles.has('--wheel-mini-accent'));
    assert(f.styles.has('--wheel-mini-metal'));
  }
});

test('Mini profile removal clears all collection styles',()=>{
  const f=profileFixture();

  f.apply(
    f.card,
    'welcome_wheel_male_bronze_profile_v1'
  );

  assert.equal(f.apply(f.card,null),false);
  assert.equal(f.styles.size,0);
  assert.equal(f.classes.size,0);
});

test('Mini profile switching updates artwork',()=>{
  const f=profileFixture();

  f.apply(
    f.card,
    'welcome_wheel_male_bronze_profile_v1'
  );

  const first=f.styles.get('--wheel-profile-art');

  f.apply(
    f.card,
    'welcome_wheel_female_phoenix_profile_v1'
  );

  assert.notEqual(
    f.styles.get('--wheel-profile-art'),first
  );
});

test('Profile preview does not call mutation APIs',()=>{
  const preview=extract(
    profileSource,
    'function previewWheelProfile(key)',
    'function paidProfile'
  );

  assert(!/\b(fetch|api|mutate)\s*\(/.test(preview));
  assert(preview.includes('applyWheelProfile(card,key)'));
});

test('Profile preview has dismissal and cleanup',()=>{
  const preview=extract(
    profileSource,
    'function previewWheelProfile(key)',
    'function paidProfile'
  );

  assert(preview.includes('dialog.showModal()'));
  assert(preview.includes('dialog.close()'));
  assert(preview.includes('()=>dialog.remove()'));
});

test('Both preview methods are connected to both surfaces',()=>{
  for(const file of [
    'frontend/welcome-wheel-live.js',
    'frontend/appearance-inventory.js'
  ]){
    const source=fs.readFileSync(file,'utf8');

    assert(source.includes('?.previewWheel('));
    assert(source.includes('?.previewWheelProfile('));
  }
});
