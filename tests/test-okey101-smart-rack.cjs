const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync(
  'frontend/room-okey101.js','utf8'
);

const code=source.split(
  '// SMART_RACK_V21_BEGIN'
)[1].split(
  '// SMART_RACK_V21_END'
)[0];

const smartRack=vm.runInNewContext(
  code+'\nsmartRack;'
);

const run=tiles=>({kind:'run',tiles});
const pair=tiles=>({kind:'pair',tiles});

function checkTiles(hand,rack){

  assert.equal(rack.length,30);

  assert.deepEqual(
    Array.from(rack.filter(t=>t!==null))
      .sort((a,b)=>a-b),
    [...hand].sort((a,b)=>a-b)
  );
}

function checkGroup(rack,tiles){

  const start=rack.indexOf(tiles[0]);

  assert.ok(start>=0);

  for(let i=0;i<tiles.length;i++){
    assert.equal(rack[start+i],tiles[i]);
  }

  assert.equal(
    Math.floor(start/15),
    Math.floor((start+tiles.length-1)/15)
  );
}

test('Actual series stay together',()=>{

  const hand=[0,1,2,26,27,28,50];

  const rack=smartRack(hand,[
    run([0,1,2]),
    run([26,27,28])
  ]);

  checkTiles(hand,rack);
  checkGroup(rack,[0,1,2]);
  checkGroup(rack,[26,27,28]);
});

test('Space between complete groups',()=>{

  const rack=smartRack(
    [0,1,2,26,27,28],
    [run([0,1,2]),run([26,27,28])]
  );

  assert.equal(rack[3],null);
  assert.equal(rack[4],26);
});

test('Identical faces paired as physical tiles',()=>{

  const hand=[1,14,3,16,29,42,79];

  const rack=smartRack(hand,[
    pair([1,14]),
    pair([3,16]),
    pair([29,42])
  ]);

  checkTiles(hand,rack);

  checkGroup(rack,[1,14]);
  checkGroup(rack,[3,16]);
  checkGroup(rack,[29,42]);
});

test('Full hand of 22 tiles',()=>{

  const hand=Array.from(
    {length:22},(_,i)=>i
  );

  const groups=[
    run(hand.slice(0,7)),
    run(hand.slice(7,14)),
    run(hand.slice(14,21))
  ];

  const rack=smartRack(hand,groups);

  checkTiles(hand,rack);

  for(const g of groups){
    checkGroup(rack,g.tiles);
  }
});

test('Ten pairs and two loose tiles',()=>{

  const hand=Array.from(
    {length:22},(_,i)=>i
  );

  const groups=Array.from(
    {length:10},
    (_,i)=>pair([i*2,i*2+1])
  );

  const rack=smartRack(hand,groups);

  checkTiles(hand,rack);

  for(const g of groups){
    checkGroup(rack,g.tiles);
  }
});

test('Overlapping suggestions never duplicate tiles',()=>{

  const hand=[1,2,3,4,5,6];

  const rack=smartRack(hand,[
    run([1,2,3]),
    run([3,4,5])
  ]);

  checkTiles(hand,rack);
});

test('Unknown and malformed suggestions ignored',()=>{

  const hand=[1,2,3,4];

  const rack=smartRack(hand,[
    run([1,2,99]),
    run([1,1,2]),
    null,
    {kind:'invalid',tiles:[1,2,3]}
  ]);

  checkTiles(hand,rack);
});

test('Missing suggestions preserve entire hand',()=>{

  const hand=[104,105,4,17,26];

  checkTiles(
    hand,
    smartRack(hand,null)
  );
});

test('Input data is never mutated',()=>{

  const hand=[3,2,1,0];

  const groups=[run([1,2,3])];

  const before=JSON.stringify([hand,groups]);

  smartRack(hand,groups);

  assert.equal(
    JSON.stringify([hand,groups]),
    before
  );
});

test('Sort uses both server suggestion types',()=>{

  assert.ok(source.includes('data.suggestions'));
  assert.ok(source.includes('data.pair_suggestions'));
  assert.ok(source.includes('slots=smartRack('));
  assert.ok(source.includes('reserved.has(t)'));
});
