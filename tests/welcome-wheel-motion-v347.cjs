'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');

const source=fs.readFileSync(
 'frontend/welcome-wheel-live.js','utf8'
);

const start=source.indexOf('const premiumThemes=');
const end=source.indexOf('function adminPreviews',start);

assert(start>=0&&end>start);

class Element{
 constructor(tag){
   this.tag=tag;
   this.attrs={};
   this.children=[];
   this.style={};
   this.parent=null;
 }

 setAttribute(k,v){
   this.attrs[k]=String(v);
 }

 append(e){
   if(e.parent){
     e.parent.children.splice(
       e.parent.children.indexOf(e),1
     );
   }

   e.parent=this;
   this.children.push(e);
 }
}

const context=vm.createContext({
 document:{
   createElementNS:(_,tag)=>new Element(tag)
 },
 window:{
   matchMedia:()=>({matches:true})
 },
 setTimeout
});


// V1412B: load actual production localization helpers.
const copyStart=source.indexOf('const wheelCopy=');
const copyEnd=source.indexOf('const node=',copyStart);
assert(copyStart>=0&&copyEnd>copyStart);
const copySource=source.slice(copyStart,copyEnd);

vm.runInContext(
 copySource+source.slice(start,end)+
 '\nthis.make=wheel;this.geometry=wheelArtworkGeometry;',
 context
);

const themes={
 male_bronze:'bronze',
 female_bronze:'rose',
 male_silver:'silver',
 female_silver:'pearl',
 male_gold:'gold',
 female_gold:'queen',
 male_dragon:'dragon',
 female_phoenix:'phoenix',
 male_conqueror:'conqueror',
 female_empress:'empress'
};

const kinds=[
 'frame','bubble','profile','entrance',
 'frame','bubble','profile','title'
];

function fixture(key){
 return {
   wheel:key,
   theme:themes[key],
   name:key,
   wheel_asset:
     `welcome-wheel-v3/wheels/${key}.webp`,
   slots:kinds.map((type,i)=>({
     slot:i,
     type,
     name:type,
     duration_days:i<4?1:3,
     probability:[24,20,16,12,10,8,6,4][i]/100,
     preview_asset:
       `welcome-wheel-v3/welcome_wheel_${key}_${type}_v1.svg`
   }))
 };
}

const walk=(e,p)=>[
 ...(p(e)?[e]:[]),
 ...e.children.flatMap(x=>walk(x,p))
];

const layer=(w,name)=>walk(
 w.svg,e=>e.attrs['data-layer']===name
)[0];

for(const key of Object.keys(themes)){

 test(key+' premium body and 8 slots',async()=>{
   const data=fixture(key);
   const w=context.make(data);

   const body=layer(w,'frame');
   const rotor=layer(w,'rotor');
   const hub=layer(w,'artwork-medallion');
   const pointer=layer(w,'pointer');

   assert(body&&rotor&&hub&&pointer);
   assert.equal(w.svg.attrs['data-wheel-art'],key);
   assert.equal(rotor,w.group);

   assert.equal(body.parent,w.svg);
   assert.equal(hub.parent,w.svg);
   assert.equal(pointer.parent,w.svg);

   assert.equal(
     body.children[0].attrs.href,
     './'+data.wheel_asset
   );

   const prizes=walk(rotor,e=>e.tag==='image');

   assert.equal(prizes.length,8);

   for(let i=0;i<8;i++){
     assert.equal(
       prizes[i].attrs.href,
       './'+data.slots[i].preview_asset
     );

     await w.spin(i);

     assert.equal(
       rotor.style.transform,
       `rotate(${-i*45}deg)`
     );

     assert.equal(
       w.svg.attrs['data-winning-slot'],
       String(i)
     );

     assert.equal(body.style.transform,undefined);
     assert.equal(hub.style.transform,undefined);
     assert.equal(pointer.style.transform,undefined);
   }
 });
}

test('premium wheel artwork matches installed geometry',()=>{
 const data=JSON.parse(fs.readFileSync(
   'frontend/welcome-wheel-v3/wheels/layout.json',
   'utf8'
 ));

 assert.equal(Object.keys(context.geometry).length,10);

 for(const [key,item] of Object.entries(data.wheels)){
   assert.equal(
     JSON.stringify(context.geometry[key]),
     JSON.stringify([
       ...item.approx_center,
       item.approx_inner_radius
     ])
   );
 }
});

test('invalid artwork and mismatched rewards rejected',()=>{
 for(const mutate of [
   d=>d.wheel_asset='https://invalid.example/a.webp',
   d=>d.wheel_asset='../private.webp',
   d=>d.wheel='unknown',
   d=>d.slots.pop(),
   d=>d.slots[0].preview_asset=
     'welcome-wheel-v3/welcome_wheel_female_gold_frame_v1.svg',
   d=>d.slots[0].type='vip'
 ]){
   const d=fixture('male_gold');
   mutate(d);
   assert.throws(()=>context.make(d));
 }
});

test('repeated animated premium spins',async()=>{
 context.window.matchMedia=()=>({matches:false});
 context.setTimeout=(fn,ms)=>{
   assert.equal(ms,2440);
   fn();
 };

 try{
   const w=context.make(fixture('male_dragon'));

   await w.spin(7);

   const first=parseFloat(
     w.group.style.transform.slice(7)
   );

   await w.spin(7);

   const second=parseFloat(
     w.group.style.transform.slice(7)
   );

   assert(second-first>=1800);
   assert.equal(
     w.svg.attrs['data-winning-slot'],'7'
   );
 }finally{
   context.window.matchMedia=()=>({matches:true});
   context.setTimeout=setTimeout;
 }
});

test('invalid results cannot rotate premium wheel',()=>{
 const w=context.make(fixture('female_empress'));

 for(const slot of [-1,8,2.5,'3',null]){
   assert.throws(()=>w.spin(slot));
 }

 assert.equal(
   w.group.style.transform,
   'rotate(0deg)'
 );
});
