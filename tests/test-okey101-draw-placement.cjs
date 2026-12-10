const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync(
  'frontend/room-okey101.js','utf8'
);

const movement=source.split(
  '// NATURAL_RACK_V22_BEGIN'
)[1].split('// NATURAL_RACK_V22_END')[0];

const placement=source.split(
  '// DRAW_PLACEMENT_V211C_BEGIN'
)[1].split('// DRAW_PLACEMENT_V211C_END')[0];

const place=vm.runInNewContext(
  movement+'\n'+placement+'\nplaceDrawnTile;'
);

const rack=values=>Array.from(
  {length:30},
  (_,i)=>values[i]??null
);

const values=r=>Array.from(
  r.filter(t=>t!==null)
).sort((a,b)=>a-b);

test('Draw into exact empty destination',()=>{
  const result=place(
    rack([1,2,3]),
    [1,2,3],
    [1,2,3,9],
    29
  );

  assert.equal(result[29],9);
  assert.deepEqual(values(result),[1,2,3,9]);
  assert.equal(result.length,30);
});

test('Draw into occupied destination',()=>{
  const result=place(
    rack([1,2,3]),
    [1,2,3],
    [1,2,3,9],
    1
  );

  assert.equal(result[1],9);
  assert.deepEqual(values(result),[1,2,3,9]);
});

test('Incoming tile already rendered by poll',()=>{
  const result=place(
    rack([1,2,3,9]),
    [1,2,3],
    [1,2,3,9],
    28
  );

  assert.equal(result[28],9);
  assert.deepEqual(values(result),[1,2,3,9]);
});

test('Rejected draw does not create tile',()=>{
  assert.equal(
    place(rack([1,2]),[1,2],[1,2],29),
    null
  );
});

test('Multiple unexpected tiles rejected',()=>{
  assert.equal(
    place(rack([1,2]),[1,2],[1,2,3,4],29),
    null
  );
});

test('Duplicate physical tile rejected',()=>{
  assert.equal(
    place(rack([1,2]),[1,2],[1,2,2],29),
    null
  );
});

test('Unexpected hand replacement rejected',()=>{
  assert.equal(
    place(rack([1,2]),[1,2],[2,3,4],29),
    null
  );
});

test('Invalid destination rejected',()=>{
  for(const slot of [-1,30,2.5,null]){
    assert.equal(
      place(rack([1,2]),[1,2],[1,2,3],slot),
      null
    );
  }
});

test('Original rack is not mutated',()=>{
  const original=rack([1,2,3]);
  const before=[...original];

  place(original,[1,2,3],[1,2,3,9],29);

  assert.deepEqual(original,before);
});

