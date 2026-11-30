'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const source=fs.readFileSync(
  'frontend/vip-rewards-live.js','utf8'
);

const css=fs.readFileSync(
  'frontend/visual-layout.css','utf8'
);

const start=source.indexOf(
  'function premiumProfileKey('
);

const end=source.indexOf(
  'function decorate(',start
);

assert(start>=0&&end>start);

const collections=[
  'male_bronze',
  'female_bronze',
  'male_silver',
  'female_silver',
  'male_gold',
  'female_gold',
  'male_dragon',
  'female_phoenix',
  'male_conqueror',
  'female_empress'
];

const key=name=>
  'welcome_wheel_'+name+'_profile_v1';

function fixture({
  supported=true,
  missingAsset=false,
  oldSurface=false
}={}){

  const classes=new Set();
  const styles=new Map();

  let resets=0;

  if(oldSurface){
    classes.add('eris-mini-paid');
    classes.add('visual-profile-surface');
  }

  const card={
    matches:()=>supported,
    classList:{
      add:x=>classes.add(x),
      remove:x=>classes.delete(x),
      contains:x=>classes.has(x)
    },
    style:{
      setProperty:(k,v)=>styles.set(k,v),
      removeProperty:k=>styles.delete(k)
    },
    querySelector:()=>null
  };

  const window={
    ErisChatCosmetics:{
      assetUrl:k=>missingAsset
        ?''
        :'https://example.test/'+k+'.svg'
    },
    ErisVisualLayout:{
      reset(){
        resets++;
        classes.delete('visual-profile-surface');
      }
    }
  };

  const renderer=new Function(
    'window',
    source.slice(start,end)+
    '\nreturn applyWheelProfileSurface;'
  )(window);

  return {
    card,classes,styles,renderer,
    resets:()=>resets
  };
}

for(const collection of collections){
  test('Premium profile: '+collection,()=>{
    const f=fixture();

    assert.equal(
      f.renderer(f.card,key(collection)),true
    );

    assert(f.classes.has(
      'lidya-wheel-profile-surface'
    ));

    assert(f.styles.get(
      '--wheel-surface-art'
    ).includes(key(collection)));

    assert(f.styles.has(
      '--wheel-surface-accent'
    ));

    assert(f.styles.has(
      '--wheel-surface-metal'
    ));
  });
}

test('Old border rendering is reset',()=>{
  const f=fixture({oldSurface:true});

  assert(f.renderer(
    f.card,key('male_bronze')
  ));

  assert.equal(f.resets(),1);
  assert(!f.classes.has('eris-mini-paid'));
  assert(!f.classes.has('visual-profile-surface'));
});

test('Profile removal clears all premium styles',()=>{
  const f=fixture();

  f.renderer(f.card,key('male_bronze'));

  assert.equal(f.renderer(f.card,null),false);
  assert.equal(f.styles.size,0);

  assert(!f.classes.has(
    'lidya-wheel-profile-surface'
  ));
});

test('Switching collections replaces artwork',()=>{
  const f=fixture();

  f.renderer(f.card,key('male_bronze'));

  const old=f.styles.get('--wheel-surface-art');

  f.renderer(f.card,key('male_dragon'));

  assert.notEqual(
    f.styles.get('--wheel-surface-art'),old
  );
});

test('Invalid collection is rejected',()=>{
  const f=fixture();

  assert.equal(
    f.renderer(f.card,key('invalid')),false
  );

  assert.equal(f.styles.size,0);
});

test('Missing artwork safely falls back',()=>{
  const f=fixture({missingAsset:true});

  assert.equal(
    f.renderer(f.card,key('male_bronze')),false
  );

  assert.equal(f.styles.size,0);
});

test('Mini profile is not modified by full profile renderer',()=>{
  const f=fixture({supported:false});

  assert.equal(
    f.renderer(f.card,key('male_bronze')),false
  );

  assert.equal(f.styles.size,0);
});

test('Premium artwork does not intercept interactions',()=>{
  const block=css.match(
    /\.lidya-wheel-profile-surface::before\{[^}]+\}/
  );

  assert(block);
  assert(block[0].includes('pointer-events:none'));
});

test('Profile layout supports active application theme',()=>{
  assert(css.includes('/* PREMIUM PROFILE V51 */'));
  assert(css.includes('var(--ui-raised'));
  assert(css.includes('var(--ui-panel'));
  assert(css.includes('var(--ui-ink)'));
});

for(const collection of [
  'male_silver','female_silver',
  'male_gold','female_gold'
]){
  test('Welcome public profile: '+collection,()=>{
    const f=fixture();
    const hero={querySelector:()=>({})};

    f.card.matches=selector=>
      selector.includes('#erisUserProfileModal');

    f.card.querySelector=selector=>
      selector==='.lidya-profile-hero'?hero:null;

    const asset='welcome_'+collection+'_profile_v1';

    assert.equal(f.renderer(f.card,asset),true);
    assert(f.classes.has('lidya-wheel-profile-surface'));
    assert(f.classes.has('lidya-welcome-package-profile'));
    assert(f.styles.get('--wheel-surface-art').includes(asset));
    assert(!f.styles.get('--wheel-surface-art').includes('/profile-surfaces/'));

    for(const prop of ['x','y','size','ix','iy','iw','ih']){
      assert(f.styles.has('--wheel-fit-'+prop));
    }

    assert(f.styles.has('--welcome-profile-ratio'));
    assert(f.styles.has('--welcome-profile-bg'));
    assert(f.styles.has('--welcome-profile-ink'));

    // Switching to another premium collection.
    assert.equal(f.renderer(f.card,key('male_dragon')),true);
    assert(!f.classes.has('lidya-welcome-package-profile'));
    assert(!f.styles.has('--welcome-profile-ratio'));

    // Reapply and remove the package.
    assert.equal(f.renderer(f.card,asset),true);
    assert.equal(f.renderer(f.card,null),false);
    assert.equal(f.styles.size,0);
    assert(!f.classes.has('lidya-welcome-package-profile'));
    assert(!f.classes.has('lidya-wheel-profile-surface'));
  });
}

test('Welcome public profile missing hero fallback',()=>{
  const f=fixture();
  f.card.matches=selector=>
    selector.includes('#erisUserProfileModal');

  assert.equal(
    f.renderer(f.card,'welcome_male_gold_profile_v1'),
    false
  );
  assert.equal(f.styles.size,0);
  assert(!f.classes.has('lidya-welcome-package-profile'));
});
