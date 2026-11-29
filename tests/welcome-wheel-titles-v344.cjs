'use strict';

const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const test=require('node:test');

const source=fs.readFileSync(
 'frontend/vip-rewards-live.js','utf8'
);

const start=source.indexOf('const wheelTitles=');
const end=source.indexOf('function paidProfile',start);

assert(start>=0&&end>start);

const ctx=vm.createContext({});

vm.runInContext(
 source.slice(start,end)+
 '\nthis.resolve=premiumTitle;this.titles=wheelTitles;',
 ctx
);

test('ten distinct premium titles',()=>{
 assert.equal(Object.keys(ctx.titles).length,10);
 assert.equal(new Set(Object.values(ctx.titles)).size,10);

 for(const [key,name] of Object.entries(ctx.titles)){
   assert.equal(ctx.resolve(key),name);
   assert(fs.existsSync(
     'frontend/welcome-wheel-v3/'+key+'.svg'
   ));
 }
});

test('exact title names',()=>{
 assert.equal(
   ctx.resolve('welcome_wheel_male_dragon_title_v1'),
   'Ejderha Ruhu'
 );
 assert.equal(
   ctx.resolve('welcome_wheel_female_phoenix_title_v1'),
   'Anka Efsanesi'
 );
});

test('invalid title keys rejected',()=>{
 for(const key of [
   'constructor',
   '__proto__',
   'invalid',
   'welcome_wheel_male_gold_title_v2',
   'welcome_wheel_male_phoenix_title_v1',
   'welcome_wheel_male_gold_frame_v1'
 ]){
   assert.equal(ctx.resolve(key),null);
 }
});
