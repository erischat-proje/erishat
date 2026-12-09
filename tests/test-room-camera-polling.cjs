const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(enabled){
  const timers = new Map();
  let serial = 0;
  let calls = 0;
  const module = {exports:{}};

  vm.runInNewContext(
    fs.readFileSync('frontend/room-camera-state.js','utf8'),
    {
      module,
      setTimeout(fn,ms){
        const id=++serial;
        timers.set(id,{fn,ms});
        return id;
      },
      clearTimeout:id=>timers.delete(id)
    }
  );

  const sync=module.exports.createStateSync({
    api:{state:async()=>{
      calls++;
      return {enabled};
    }},
    onState:()=>{},
    intervalMs:4000,
    idleIntervalMs:30000
  });

  return {
    sync,timers,
    calls:()=>calls,
    delays:()=>Array.from(timers.values(),t=>t.ms)
  };
}

test('enabled camera polls every four seconds',async()=>{
  const s=setup(true);
  await s.sync.start();
  await s.sync.refresh();
  assert.deepEqual(s.delays(),[4000]);
  s.sync.dispose();
});

test('disabled camera polls every thirty seconds',async()=>{
  const s=setup(false);
  await s.sync.start();
  await s.sync.refresh();
  assert.deepEqual(s.delays(),[30000]);
  s.sync.dispose();
});

test('manual refresh bypasses idle delay',async()=>{
  const s=setup(false);
  await s.sync.start();
  await s.sync.refresh();
  const previous=s.calls();
  await s.sync.invalidate(false);
  assert.equal(s.calls(),previous+1);
  s.sync.dispose();
});

test('disposed session removes polling timer',async()=>{
  const s=setup(true);
  await s.sync.start();
  await s.sync.refresh();
  s.sync.dispose();
  assert.equal(s.timers.size,0);
});
