'use strict';

const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const test=require('node:test');

const source=fs.readFileSync(
 'frontend/welcome-wheel-live.js','utf8'
);

const start=source.indexOf('function createWheelSound');
const end=source.indexOf('function removeWheelPanel',start);

assert(start>=0&&end>start);

function setup(){
 const records=[];
 let created=0,closed=0;

 class Audio{
   constructor(){
     created++;
     this.state='running';
     this.currentTime=10;
     this.destination={};
   }

   createOscillator(){
     const item={};
     records.push(item);

     return {
       frequency:{
         setValueAtTime(v){item.frequency=v}
       },
       connect(){},
       disconnect(){},
       start(v){item.start=v},
       stop(v){item.stop=v}
     };
   }

   createGain(){
     return {
       gain:{
         setValueAtTime(){},
         exponentialRampToValueAtTime(){}
       },
       connect(){},
       disconnect(){}
     };
   }

   close(){
     closed++;
     this.state='closed';
     return Promise.resolve();
   }
 }

 const doc={hidden:false};

 const ctx=vm.createContext({
   window:{AudioContext:Audio},
   document:doc
 });

 vm.runInContext(
   source.slice(start,end)+
   '\nthis.make=createWheelSound;this.match=matchingAwardSlot;',
   ctx
 );

 return {
   ctx,records,doc,
   sound:ctx.make(),
   counts:()=>({created,closed})
 };
}

test('sound disabled by default',()=>{
 const a=setup();

 a.sound.prime();
 a.sound.play('spin');

 assert.equal(a.counts().created,0);
 assert.equal(a.records.length,0);
});

test('opt-in creates sound context',()=>{
 const a=setup();

 assert.equal(a.sound.toggle(),true);
 a.sound.prime();

 assert.equal(a.counts().created,1);
});

test('24 progressively slower metallic ticks',()=>{
 const a=setup();

 a.sound.toggle();
 a.sound.prime();
 a.sound.play('spin');

 assert.equal(a.records.length,24);

 const first=
   a.records[1].start-a.records[0].start;

 const last=
   a.records[23].start-a.records[22].start;

 assert(last>first);
 assert(a.records[23].frequency<
        a.records[0].frequency);
});

test('four-note reward melody',()=>{
 const a=setup();

 a.sound.toggle();
 a.sound.prime();
 a.sound.play('win');

 assert.equal(a.records.length,4);
 assert.equal(a.records[0].frequency,523.25);
});

test('mute closes audio immediately',()=>{
 const a=setup();

 a.sound.toggle();
 a.sound.prime();

 assert.equal(a.sound.toggle(),false);
 assert.equal(a.counts().closed,1);

 a.sound.play('win');

 assert.equal(a.records.length,0);
});

test('panel disposal stops sound',()=>{
 const a=setup();

 a.sound.toggle();
 a.sound.prime();
 a.sound.stop();
 a.sound.stop();

 assert.equal(a.counts().closed,1);

 a.sound.play('spin');

 assert.equal(a.records.length,0);
});

test('hidden document prevents audio',()=>{
 const a=setup();

 a.doc.hidden=true;
 a.sound.toggle();
 a.sound.prime();

 assert.equal(a.counts().created,0);
});

test('unsupported AudioContext does not block reward',()=>{
 const a=setup();

 a.ctx.window.AudioContext=undefined;

 a.sound.toggle();
 a.sound.prime();

 assert.doesNotThrow(()=>a.sound.play('spin'));
 assert.doesNotThrow(()=>a.sound.play('win'));
});

test('only actual matching award uses current slot',()=>{
 const a=setup();

 const slot={
   slot:1,
   type:'bubble',
   asset_key:'welcome_wheel_male_gold_bubble_v1'
 };

 const data={
   wheel:'male_gold',
   slots:[null,slot]
 };

 const award={
   ...slot,
   wheel:'male_gold'
 };

 assert.equal(a.ctx.match(data,award),slot);

 for(const invalid of [
   {...award,slot:9},
   {...award,wheel:'male_dragon'},
   {...award,type:'frame'},
   {...award,asset_key:'welcome_male_gold_bubble_v1'}
 ]){
   assert.equal(a.ctx.match(data,invalid),null);
 }
});
