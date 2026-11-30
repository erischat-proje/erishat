const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const s = fs.readFileSync('frontend/vip-entrance.js','utf8');
const host = {dataset:{entranceRoomId:'101'}};
let visible = true;
const ctx = {
  document:{querySelector:()=>visible?host:null},
  window:{ErisCurrentRoomId:'101'}
};
const fn = vm.runInNewContext(
  '('+s.slice(s.indexOf('function roomHost(d){'),
  s.indexOf('function show(d){')).trim()+')',ctx);

test('Correct room',()=>assert.equal(fn({room_id:'101'}),host));
test('Wrong room',()=>assert.equal(fn({room_id:'202'}),null));
test('Missing room ID',()=>assert.equal(fn({}),null));
test('Main menu blocked',()=>{
  visible=false;
  assert.equal(fn({room_id:'101'}),null);
});
