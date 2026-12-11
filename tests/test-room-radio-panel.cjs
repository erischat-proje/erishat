'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');

const {
  permissions,
  sessionPayload,
  modePayload,
  sourceLabel,
  formatTime
}=require('../frontend/room-radio-panel.js');

function state(extra={}){
  return {
    available:true,
    active:true,
    can_manage:true,
    can_control:true,
    can_assign_dj:true,
    activation_epoch:'radio_epoch_test_1',
    session_id:'a'.repeat(32),
    revision:7,
    ...extra
  };
}

test('owner permissions',()=>{
  const p=permissions(state());

  assert.equal(p.owner,true);
  assert.equal(p.assign,true);
  assert.equal(p.controller,true);
});

test('DJ cannot assign DJ',()=>{
  const p=permissions(state({
    can_manage:false,
    can_assign_dj:false
  }));

  assert.equal(p.controller,true);
  assert.equal(p.owner,false);
  assert.equal(p.assign,false);
});

test('listener has no control permissions',()=>{
  const p=permissions(state({
    can_manage:false,
    can_control:false,
    can_assign_dj:false
  }));

  assert.equal(p.controller,false);
  assert.equal(p.assign,false);
});

test('inactive mode blocks DJ controls',()=>{
  const p=permissions(state({
    active:false
  }));

  assert.equal(p.controller,false);
  assert.equal(p.assign,false);
});

test('session payload includes revision',()=>{
  const p=sessionPayload(
    state(),{action:'pause'}
  );

  assert.equal(p.expected_revision,7);
  assert.equal(p.session_id,'a'.repeat(32));
});

test('session metadata cannot be overridden',()=>{
  const p=sessionPayload(
    state(),{
      session_id:'old',
      expected_revision:0
    }
  );

  assert.equal(p.session_id,'a'.repeat(32));
  assert.equal(p.expected_revision,7);
});

test('inactive session denied',()=>{
  assert.throws(()=>{
    sessionPayload(state({active:false}));
  });
});

test('invalid revision denied',()=>{
  assert.throws(()=>{
    sessionPayload(state({revision:-1}));
  });
});

test('owner can start mode',()=>{
  const p=modePayload(
    state({active:false}),true
  );

  assert.equal(p.active,true);
  assert.equal(p.expected_revision,7);
});

test('listener cannot start mode',()=>{
  assert.throws(()=>{
    modePayload(
      state({can_manage:false}),true
    );
  });
});

test('source title and artist',()=>{
  assert.equal(
    sourceLabel({
      title:'Lidya',
      artist:'Azərbaycan'
    }),
    'Lidya — Azərbaycan'
  );
});

test('source without artist',()=>{
  assert.equal(
    sourceLabel({title:'Lidya'}),
    'Lidya'
  );
});

test('playback time formatting',()=>{
  assert.equal(formatTime(83000),'01:23');
  assert.equal(formatTime(0),'00:00');
});

test('negative playback time clamped',()=>{
  assert.equal(formatTime(-1000),'00:00');
});

test('unavailable radio permissions',()=>{
  const p=permissions(null);

  assert.equal(p.available,false);
  assert.equal(p.controller,false);
  assert.equal(p.assign,false);
});


require('node:test')(
  'Radio V1.1 dynamic catalogue language filtering',
  ()=>{
    const assert=require('node:assert/strict');
    const radio=require('../frontend/room-radio-panel.js');

    const sources=[
      {id:'tr',languages:['tr']},
      {id:'az',languages:['az']},
      {id:'en',languages:['en']},
      {id:'de',languages:['de']},
      {id:'ru',languages:['ru']},
      {id:'ar',languages:['ar']},
      {id:'shared',languages:['tr','az']},
      {id:'unknown',languages:['und']},
      {id:'legacy'}
    ];

    const ids=language=>
      radio.localizedSources(sources,language)
        .map(s=>s.id);

    assert.deepEqual(ids('tr'),['tr','shared']);
    assert.deepEqual(ids('az'),['az','shared']);
    assert.deepEqual(ids('tr-TR'),['tr','shared']);
    assert.deepEqual(ids('az_AZ'),['az','shared']);

    for(const language of ['en','de','ru','ar']){
      assert.deepEqual(ids(language),[language]);
    }

    for(const language of ['fr','und','',null,'../']){
      assert.deepEqual(ids(language),[]);
    }

    assert.equal(sources.length,9);

    assert.deepEqual(
      radio.localizedSources(null,'tr'),[]
    );
  }
);
