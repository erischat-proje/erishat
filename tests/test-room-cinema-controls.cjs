const test=require('node:test');
const assert=require('node:assert/strict');

const {resolveCommand}=require(
  '../frontend/room-cinema-controls.js'
);

const state={
  video_id:'abcdefghijk',
  position:5,
  duration_seconds:100
};

test('backward seek clamps at zero',()=>{
  assert.equal(
    resolveCommand('back',state).fields.position,0
  );
});

test('forward seek clamps at duration',()=>{
  assert.equal(
    resolveCommand('forward',{
      ...state,position:98
    }).fields.position,100
  );
});

test('invalid seek rejected',()=>{
  for(const position of [-1,101,NaN,Infinity]){
    assert.throws(()=>resolveCommand(
      'seek',state,{position}
    ));
  }
});

test('valid video selection',()=>{
  assert.deepEqual(
    resolveCommand('load',{},{
      video_id:'abcdefghijk'
    }),
    {
      action:'load',
      fields:{video_id:'abcdefghijk'}
    }
  );
});

test('invalid action and video rejected',()=>{
  assert.throws(()=>resolveCommand('unknown',state));
  assert.throws(()=>resolveCommand('load',state,{
    video_id:'https://example.com'
  }));
});
