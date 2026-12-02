'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const source=fs.readFileSync(
  'frontend/welcome-wheel-live.js','utf8'
);

const start=source.indexOf(
  'function wheelDisplaySlots('
);

const end=source.indexOf(
  'function wheel(data){',start
);

assert(start>=0&&end>start);

const build=new Function(
  source.slice(start,end)+
  '\nreturn wheelDisplaySlots;'
)();

const types=[
  'frame','bubble','profile','entrance',
  'frame','bubble','profile','title'
];

function fixture(owned=[]){
  const remaining=types.filter(
    type=>!owned.includes(type)
  ).length;

  return types.map((type,slot)=>({
    slot,
    type,
    name:type,
    asset_key:type,
    preview_asset:type+'.svg',
    permanent:true,
    duration_days:null,
    owned:owned.includes(type),
    probability:owned.includes(type)
      ?0:1/remaining
  }));
}

test('Premium wheel has five unique segments',()=>{
  const r=build(fixture(),true);
  assert.equal(r.visualSlots.length,5);
  assert.equal(r.step,72);
});

test('Every server slot maps to its exact reward',()=>{
  const slots=fixture();
  const r=build(slots,true);

  for(const slot of slots){
    const index=r.slotToVisual.get(slot.slot);

    assert.equal(
      r.visualSlots[index].asset_key,
      slot.asset_key
    );

    assert(
      r.visualSlots[index].sourceSlots
        .includes(slot.slot)
    );
  }
});

test('All original server slots are preserved',()=>{
  const r=build(fixture(),true);

  assert.deepEqual(
    r.visualSlots
      .flatMap(s=>s.sourceSlots)
      .sort((a,b)=>a-b),
    [0,1,2,3,4,5,6,7]
  );
});

test('Duplicate probabilities are aggregated',()=>{
  const r=build(fixture(),true);

  const total=r.visualSlots.reduce(
    (sum,s)=>sum+s.probability,0
  );

  assert(Math.abs(total-1)<1e-9);

  assert.equal(
    r.visualSlots.find(s=>s.type==='frame')
      .probability,
    0.25
  );
});

test('Owned rewards remain visible with zero probability',()=>{
  const r=build(
    fixture(['frame','profile']),true
  );

  assert.equal(r.visualSlots.length,5);

  for(const slot of r.visualSlots){
    if(slot.owned)
      assert.equal(slot.probability,0);
  }

  assert.equal(
    r.visualSlots.filter(s=>s.owned).length,2
  );
});

test('Completed collection remains five segments',()=>{
  const r=build(fixture(types),true);

  assert.equal(r.visualSlots.length,5);
  assert(r.visualSlots.every(s=>s.owned));
  assert(r.visualSlots.every(
    s=>s.probability===0
  ));
});

test('Legacy eight-slot wheel stays compatible',()=>{
  const r=build(fixture(),false);

  assert.equal(r.visualSlots.length,8);
  assert.equal(r.step,45);

  for(let i=0;i<8;i++)
    assert.equal(r.slotToVisual.get(i),i);
});

test('Renderer rotates toward mapped visual reward',()=>{
  assert(source.includes(
    '-visualIndex*step'
  ));

  assert(source.includes(
    'sectors[visualIndex].setAttribute'
  ));
});

test('DA uses actual visual segment count',()=>{
  assert(source.includes(
    "W('{0} ödül bölmesi',previewSlots.length)"
  ));

  assert(source.includes(
    'await visual.spin(slot.slot)'
  ));

  assert(source.includes(
    'demoSlot=(demoSlot+1)%previewSlots.length'
  ));
});

test('Wheel stage cannot shrink with action buttons',()=>{
  const match=source.match(
    /\.lww-paid-stage\{\s*position:relative;[^}]+\}/
  );

  assert(match);
  assert(match[0].includes('flex:0 0 auto;'));
  assert(match[0].includes('aspect-ratio:4 / 5;'));
  assert(match[0].includes('min-height:0;'));
});
