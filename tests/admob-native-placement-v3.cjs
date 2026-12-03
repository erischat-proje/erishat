const assert=require('node:assert/strict');

const placement=require(
  '../frontend/lidya-native-placement-v3.js'
);

const ids=Array.from(
  {length:40},
  (_,i)=>String(i+1)
);

assert.deepEqual(
  placement.buildPlan(ids.slice(0,7)),[]
);

assert.deepEqual(
  placement.buildPlan(ids.slice(0,8)),
  [{afterPostId:'8',ordinal:8}]
);

assert.deepEqual(
  placement.buildPlan(ids),
  [
    {afterPostId:'8',ordinal:8},
    {afterPostId:'16',ordinal:16},
    {afterPostId:'24',ordinal:24}
  ]
);

assert.deepEqual(
  placement.buildPlan(
    ids.flatMap(id=>[id,id])
  ),
  placement.buildPlan(ids)
);

assert.deepEqual(
  placement.buildPlan([
    null,'',false,...ids
  ]),
  placement.buildPlan(ids)
);

for(const mode of ['for-you','recent']){
  assert.equal(
    placement.eligible({
      mode,query:'',media:'all'
    }),true
  );
}

for(const mode of [
  'following','saved','family',
  'profile','room','dm'
]){
  assert.equal(
    placement.eligible({
      mode,query:'',media:'all'
    }),false
  );
}

assert.equal(
  placement.eligible({
    mode:'for-you',
    query:'search',
    media:'all'
  }),false
);

assert.equal(
  placement.eligible({
    mode:'for-you',
    query:'',
    media:'video'
  }),false
);

const policy={
  enabled:true,
  mode:'test',
  placement:'explore',
  interval:8,
  max_slots:3
};

assert.equal(
  placement.policyAllowed(policy),true
);

for(const invalid of [
  null,
  {...policy,enabled:false},
  {...policy,mode:'live'},
  {...policy,interval:1},
  {...policy,max_slots:100},
  {...policy,placement:'room'}
]){
  assert.equal(
    placement.policyAllowed(invalid),false
  );
}

assert.deepEqual(placement.getPlan(),[]);

placement.reset();

console.log(
  'PASS: Native placement, spacing, duplicate, scope and policy guards'
);
