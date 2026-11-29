'use strict';

const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const test=require('node:test');

const source=fs.readFileSync(
 'frontend/visual-layout.js','utf8'
);

const start=source.indexOf('const wheelApertures=');
const end=source.indexOf('async function describe',start);

assert(start>=0&&end>start);

const ctx=vm.createContext({});

vm.runInContext(
 source.slice(start,end)+
 '\nthis.geometry=wheelGeometry;',
 ctx
);

const wheels=[
 'male_bronze','female_bronze',
 'male_silver','female_silver',
 'male_gold','female_gold',
 'male_dragon','female_phoenix',
 'male_conqueror','female_empress'
];

for(const wheel of wheels){

 test(wheel+' measured frame aperture',()=>{
   const key=`welcome_wheel_${wheel}_frame_v1`;
   const m=ctx.geometry(key,512,512);

   assert(m);
   const {x,y,diameter}=m.aperture;

   assert(x>.40&&x<.60);
   assert(y>.40&&y<.60);
   assert(diameter>.50&&diameter<.85);
   assert(x-diameter/2>=0);
   assert(x+diameter/2<=1);
   assert(y-diameter/2>=0);
   assert(y+diameter/2<=1);

   assert.equal(
     ctx.geometry(key,640,240),
     null
   );
 });

 test(wheel+' readable chat bubble',()=>{
   const key=`welcome_wheel_${wheel}_bubble_v1`;
   const m=ctx.geometry(key,640,240);

   assert(m);
   assert(m.fill);
   assert.equal(m.ink,'#fff8ed');
   assert.equal(m.slice.length,4);
   assert(m.slice[0]+m.slice[2]<240);
   assert(m.slice[1]+m.slice[3]<640);
 });

 test(wheel+' full profile geometry',()=>{
   const key=`welcome_wheel_${wheel}_profile_v1`;
   const m=ctx.geometry(key,360,512);

   assert(m);
   assert.equal(m.fill,false);
   assert.equal(m.slice.length,4);
   assert(m.slice[0]+m.slice[2]<512);
   assert(m.slice[1]+m.slice[3]<360);
 });
}

test('all frame openings have distinct geometry',()=>{
 const values=wheels.map(wheel=>JSON.stringify(
   ctx.geometry(
     `welcome_wheel_${wheel}_frame_v1`,512,512
   ).aperture
 ));

 assert.equal(new Set(values).size,10);
});

test('legacy and invalid assets use existing layout',()=>{
 for(const key of [
   'welcome_male_gold_frame_v1',
   'welcome_wheel_male_phoenix_frame_v1',
   'welcome_wheel_female_dragon_frame_v1',
   'welcome_wheel_male_gold_title_v1',
   'welcome_wheel_male_gold_frame_v2'
 ]){
   assert.equal(ctx.geometry(key,512,512),null);
 }
});
