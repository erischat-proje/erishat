const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync(
  'frontend/room-okey101.js','utf8'
);

const code=source.split(
  '// RACK_OPENING_V23_BEGIN'
)[1].split(
  '// RACK_OPENING_V23_END'
)[0];

const {plan,allowed}=vm.runInNewContext(
  code+'\n({plan:rackOpeningPlan,allowed:rackOpenAllowed});'
);

const joker=[3,13];

function calculate(
  tiles,mode='series',j=joker
){

  const rack=Array.from(
    {length:30},
    (_,i)=>tiles[i]??null
  );

  return plan(
    rack,
    rack.filter(t=>t!==null),
    j,mode
  );
}

function state(overrides={}){
  return {
    status:'playing',
    turn:1,
    phase:'discard',
    threshold:101,
    pair_threshold:5,
    players:[],
    ...overrides
  };
}

test('Live series points',()=>{

  const p=calculate(
    [6,7,8,null,32,33,34,null,50]
  );

  assert.equal(p.points,48);
  assert.equal(p.groups.length,2);
  assert.equal(p.remaining.length,1);
});

test('Descending series recognized',()=>{

  const p=calculate([8,7,6,null,50]);

  assert.equal(p.points,24);

  assert.deepEqual(
    Array.from(p.groups[0].tiles),
    [6,7,8]
  );
});

test('Same-number different-color set',()=>{

  const p=calculate(
    [7,33,59,85,null,50]
  );

  assert.equal(p.points,32);
  assert.equal(p.groups[0].kind,'set');
});

test('Same-color duplicate is not a set',()=>{

  const p=calculate([7,20,33,null,50]);

  assert.equal(p.points,0);
});

test('Five actual physical pairs',()=>{

  const p=calculate([
    0,13,null,
    1,14,null,
    2,15,null,
    3,16,null,
    4,17,null,50
  ],'pair');

  assert.equal(p.points,5);
  assert.equal(p.count,10);
});

test('Same rank different color is not pair',()=>{

  const p=calculate(
    [7,33,null,50],'pair'
  );

  assert.equal(p.points,0);
});

test('Real joker fills missing rank',()=>{

  const p=calculate([6,90,8,null,50]);

  assert.equal(p.points,24);

  assert.equal(
    p.groups[0].faces[1][1],8
  );
});

test('Fake joker is not unrestricted wildcard',()=>{

  const p=calculate(
    [6,104,8,null,50]
  );

  assert.equal(p.points,0);
});

test('Fake joker has its fixed face',()=>{

  const p=calculate(
    [88,89,104,null,50]
  );

  assert.equal(p.points,36);
});

test('Run cannot wrap from 13 to 1',()=>{

  const p=calculate([11,12,0,null,50]);

  assert.equal(p.points,0);
});

test('Never combines tiles across empty slot',()=>{

  const p=calculate(
    [6,7,null,8,null,50]
  );

  assert.equal(p.points,0);
});

test('Never combines tiles across rack rows',()=>{

  const r=Array(30).fill(null);

  r[13]=6;
  r[14]=7;
  r[15]=8;
  r[20]=50;

  const p=plan(
    r,[6,7,8,50],joker,'series'
  );

  assert.equal(p.points,0);
});

test('At least one discard always remains',()=>{

  const p=calculate([6,7,8,9]);

  assert.equal(p.count,3);
  assert.equal(p.remaining.length,1);
});

test('Full hand conserves physical tiles',()=>{

  const hand=[
    6,7,8,9,10,11,12,
    null,
    32,33,34,35,36,37,38,
    58,59,60,61,62,63,64,
    null,79
  ];

  const p=calculate(hand);

  const result=[
    ...p.groups.flatMap(g=>g.tiles),
    ...p.remaining
  ];

  assert.equal(result.length,22);
  assert.equal(new Set(result).size,22);
});

test('101 opening threshold enforced',()=>{

  const p={
    groups:[{}],
    points:100,
    remaining:[50]
  };

  assert.equal(
    allowed(p,'series',state(),{seat:1}),
    false
  );

  p.points=101;

  assert.equal(
    allowed(p,'series',state(),{seat:1}),
    true
  );
});

test('Progressive threshold enforced',()=>{

  const p={
    groups:[{}],
    points:112,
    remaining:[50]
  };

  assert.equal(
    allowed(
      p,'series',
      state({threshold:113}),
      {seat:1}
    ),false
  );
});

test('Out-of-turn and draw phase rejected',()=>{

  const p={
    groups:[{}],
    points:120,
    remaining:[50]
  };

  assert.equal(
    allowed(
      p,'series',
      state({turn:2}),
      {seat:1}
    ),false
  );

  assert.equal(
    allowed(
      p,'series',
      state({phase:'draw'}),
      {seat:1}
    ),false
  );
});

test('Pair opener cannot open new series',()=>{

  const p={
    groups:[{}],
    points:120,
    remaining:[50]
  };

  assert.equal(
    allowed(
      p,'series',state(),
      {seat:1,opened:'pair'}
    ),false
  );
});

test('Series opener requires pair opener on table',()=>{

  const p={
    groups:[{}],
    points:2,
    remaining:[50]
  };

  assert.equal(
    allowed(
      p,'pair',state(),
      {seat:1,opened:'series'}
    ),false
  );

  assert.equal(
    allowed(
      p,'pair',
      state({
        players:[{opened:'pair'}]
      }),
      {seat:1,opened:'series'}
    ),true
  );
});

test('Direct finish below threshold requires one remainder',()=>{

  const p={
    groups:[{}],
    points:90,
    remaining:[50]
  };

  assert.equal(
    allowed(
      p,'series',state(),{seat:1},true
    ),true
  );

  p.remaining.push(51);

  assert.equal(
    allowed(
      p,'series',state(),{seat:1},true
    ),false
  );
});

test('Direct opening retains original server action',()=>{

  assert.ok(
    source.includes("return send('open',payload)")
  );

  assert.ok(
    source.includes(
      'payload.finish_tile=plan.remaining[0]'
    )
  );
});


test('Actual demo server suggestions enable series and pair opening',()=>{

  const {execFileSync}=require('node:child_process');

  const snapshots=JSON.parse(
    execFileSync('python',['-c',`
import sys,json
sys.path.insert(0,'backend')

from app.room_game_demo_engine import (
    create_demo,interface_snapshot
)

print(json.dumps([
    interface_snapshot(create_demo(
        "okey101",scenario=name
    ))
    for name in ("okey_open","okey_pairs")
]))
`],{encoding:'utf8'})
  );

  const smartCode=source.split(
    '// SMART_RACK_V21_BEGIN'
  )[1].split(
    '// SMART_RACK_V21_END'
  )[0];

  const smartRack=vm.runInNewContext(
    smartCode+'\nsmartRack;'
  );

  for(const [i,v] of snapshots.entries()){

    const p=v.state.players.find(
      p=>p.user_id===v.my_id
    );

    const mode=i?'pair':'series';

    const rack=smartRack(
      p.hand,
      i?v.pair_suggestions:v.suggestions
    );

    const result=plan(
      rack,p.hand,v.state.joker,mode
    );

    assert.equal(rack.length,30);

    assert.equal(
      rack.filter(t=>t!==null).length,
      p.hand.length
    );

    assert.ok(
      result.points>=(
        i?v.state.pair_threshold:v.state.threshold
      ),
      JSON.stringify({mode,rack,result})
    );

    assert.equal(
      allowed(result,mode,v.state,p),
      true
    );

    assert.ok(result.remaining.length>=1);
  }
});

