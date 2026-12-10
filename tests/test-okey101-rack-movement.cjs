const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync(
  'frontend/room-okey101.js','utf8'
);

const code=source.split(
  '// NATURAL_RACK_V22_BEGIN'
)[1].split(
  '// NATURAL_RACK_V22_END'
)[0];

const move=vm.runInNewContext(
  code+'\nmoveRackTile;'
);

function rack(tiles){
  return Array.from(
    {length:30},
    (_,i)=>tiles[i]??null
  );
}

function values(r){
  return Array.from(
    r.filter(t=>t!==null)
  ).sort((a,b)=>a-b);
}

function preserve(before,after){
  assert.equal(after.length,30);
  assert.deepEqual(
    values(before),values(after)
  );
}

test('Insert tile by shifting right',()=>{

  const r=rack([3,4,5,8,9,null,12]);

  const next=move(r,6,3);

  assert.deepEqual(
    Array.from(next.slice(0,7)),
    [3,4,5,12,8,9,null]
  );

  preserve(r,next);
});

test('Insert by nearest left gap',()=>{

  const r=rack([1,null,3,4,5,6,7,8]);

  const next=move(r,7,2);

  assert.deepEqual(
    Array.from(next.slice(0,8)),
    [1,3,8,4,5,6,7,null]
  );

  preserve(r,next);
});

test('Move into empty slot directly',()=>{

  const r=rack([1,2,3]);

  const next=move(r,0,9);

  assert.equal(next[0],null);
  assert.equal(next[9],1);
  assert.equal(next[1],2);

  preserve(r,next);
});

test('Transfer between rack rows',()=>{

  const r=rack([1,2,3]);

  r[15]=20;
  r[16]=21;

  const next=move(r,0,15);

  assert.equal(next[0],null);
  assert.equal(next[15],1);
  assert.equal(next[16],20);
  assert.equal(next[17],21);

  preserve(r,next);
});

test('Never push tiles across row boundary',()=>{

  const r=rack([]);

  r[13]=1;
  r[14]=2;
  r[15]=3;

  const next=move(r,15,14);

  assert.equal(next[13],2);
  assert.equal(next[14],3);
  assert.equal(next[15],null);

  preserve(r,next);
});

test('Full destination row swaps safely',()=>{

  const r=rack(
    Array.from({length:16},(_,i)=>i)
  );

  const next=move(r,15,5);

  assert.equal(next[5],15);
  assert.equal(next[15],5);

  preserve(r,next);
});

test('Invalid slots are rejected',()=>{

  const r=rack([1,2]);

  for(const [from,to] of [
    [-1,2],
    [0,30],
    [4,5],
    [0,1.5]
  ]){

    assert.equal(
      move(r,from,to),null
    );
  }
});

test('Same position is harmless',()=>{

  const r=rack([1,2,3]);

  assert.deepEqual(
    Array.from(move(r,1,1)),r
  );
});

test('Input rack remains unchanged',()=>{

  const r=rack([1,2,3,4]);

  const before=[...r];

  move(r,0,3);

  assert.deepEqual(r,before);
});

test('Physical tile conservation across 1000 moves',()=>{

  let r=rack(
    Array.from({length:22},(_,i)=>i)
  );

  const original=[...r];

  for(let i=0;i<1000;i++){

    const occupied=r
      .map((t,j)=>t===null?-1:j)
      .filter(j=>j!==-1);

    const from=occupied[
      (i*17)%occupied.length
    ];

    const to=(i*13+7)%30;

    r=move(r,from,to);

    preserve(original,r);
  }
});

test('Gesture and tap use same local helper',()=>{

  assert.ok(
    source.includes(
      'applyRackMove(tileId,to)'
    )
  );

  assert.ok(
    source.includes('d.t,Number(target.dataset.slot)')
  );

  assert.ok(
    source.includes('selected[0],\n         Number(slot.dataset.slot)')
  );
});
