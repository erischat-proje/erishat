'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');

const source=fs.readFileSync(
 'frontend/welcome-wheel-live.js','utf8'
);

const start=source.indexOf('const paidKinds=');

const end=source.indexOf(
 'function paidLibraryNavigation(',start
);

assert(start>=0&&end>start);

class Element{
 constructor(tag,text,cls){
   this.tag=tag;
   this.textContent=text??'';
   this.className=cls??'';
   this.children=[];
   this.dataset={};
   this.attrs={};
 }
 append(...children){
   this.children.push(...children);
 }
 replaceChildren(...children){
   this.children=children;
 }
 setAttribute(key,value){
   this.attrs[key]=String(value);
 }
}

const wheels={
 male:[
   'male_bronze',
   'male_silver',
   'male_gold',
   'male_dragon',
   'male_conqueror'
 ],
 female:[
   'female_bronze',
   'female_silver',
   'female_gold',
   'female_phoenix',
   'female_empress'
 ]
};

const kinds=[
 'frame','bubble','profile','entrance','title'
];

const prices=[
 10000,20000,30000,50000,100000
];

const ctx=vm.createContext({
 window:{},
 node:(...args)=>new Element(...args),
 lidya:value=>value===null
   ?'—'
   :String(value)+' Lidya',
 wheelArtworkGeometry:Object.fromEntries(
   Object.values(wheels).flat().map(
     wheel=>[wheel,[0,0,0]]
   )
 )
});


// V1412B: load actual production localization helpers.
const copyStart=source.indexOf('const wheelCopy=');
const copyEnd=source.indexOf('const node=',copyStart);
assert(copyStart>=0&&copyEnd>copyStart);
const copySource=source.slice(copyStart,copyEnd);

vm.runInContext(
 copySource+'\nconst originalNode=node;node=(tag,value,cls)=>{const e=originalNode(tag,undefined,cls);if(value!==undefined)wt(e,value);return e;};\n'+source.slice(start,end)+
 '\nthis.validate=validatePaidLibrary;'+
 'this.asset=collectionAsset;'+
 'this.collections=renderPaidCollections;'+
 'this.history=renderPaidHistory;',
 ctx
);

const walk=(e,p)=>[
 ...(p(e)?[e]:[]),
 ...e.children.flatMap(x=>walk(x,p))
];

function fixture(gender='male'){
 const collections=wheels[gender].map(
   (wheel,i)=>({
     wheel,
     gender,
     name:wheel,
     owned_count:2,
     owned_assets:kinds.slice(0,2).map(
       kind=>ctx.asset(wheel,kind).key
     ),
     starting_price:prices[i],
     current_price:prices[i]*4,
     last_paid:prices[i]*2,
     total_spent:prices[i]*3,
     completed:false
   })
 );

 return {
   gender,
   owned_count:10,
   completed_collections:0,
   total_spent:630000,
   collections
 };
}

for(const gender of ['male','female']){
 test(gender+' five independent collections',()=>{
   const data=fixture(gender);

   assert.equal(
     ctx.validate(data).length,5
   );

   const parent=new Element('div');

   ctx.collections(
     parent,data,wheels[gender][3]
   );

   const assets=walk(
     parent,e=>e.className==='lww-library-asset'
   );

   assert.equal(assets.length,25);

   assert.equal(
     assets.filter(
       e=>e.dataset.owned==='true'
     ).length,10
   );

   assert.equal(
     assets.filter(
       e=>e.dataset.owned==='false'
     ).length,15
   );

   for(const asset of assets){
     const img=asset.children[0];

     assert(img.src.includes(
       'welcome_wheel_'+gender+'_'
     ));
   }
 });
}

test('all fifty artwork keys are unique',()=>{
 const keys=new Set();

 for(const wheel of Object.values(wheels).flat()){
   for(const kind of kinds){
     const asset=ctx.asset(wheel,kind);

     keys.add(asset.key);

     assert(fs.existsSync(
       'frontend/'+asset.image
     ));
   }
 }

 assert.equal(keys.size,50);
});

test('active wheel marked correctly',()=>{
 const parent=new Element('div');

 ctx.collections(
   parent,fixture(),'male_dragon'
 );

 assert.equal(
   walk(parent,e=>
     e.textContent==='Haftanın aktif çarkı'
   ).length,1
 );

 assert.equal(
   walk(parent,e=>
     e.textContent==='Rotasyon bekleniyor'
   ).length,4
 );
});

test('all five independent next prices shown',()=>{
 const parent=new Element('div');

 ctx.collections(
   parent,fixture(),'male_dragon'
 );

 for(const price of prices){
   assert.equal(
     walk(parent,e=>e.textContent===
       'Sonraki dönüş: '+price*4+' Lidya'
     ).length,1
   );
 }
});

for(const mutate of [
 d=>d.collections.pop(),
 d=>d.gender='unknown',
 d=>d.collections[0].wheel='female_bronze',
 d=>d.collections[0].owned_count=6,
 d=>d.collections[0].owned_assets=[
   'forged','forged'
 ],
 d=>d.collections[0].owned_assets=[
   ctx.asset('female_bronze','frame').key,
   ctx.asset('female_bronze','bubble').key
 ],
 d=>d.collections[1]=d.collections[0]
]){
 test('invalid collection rejected '+String(mutate),()=>{
   const data=fixture();
   mutate(data);

   assert.throws(()=>ctx.validate(data));
 });
}

test('invalid artwork paths rejected',()=>{
 assert.throws(()=>ctx.asset('../private','frame'));
 assert.throws(()=>ctx.asset('male_gold','vip'));
});

test('completed collection has no next payment',()=>{
 const data=fixture();

 const c=data.collections[0];

 c.completed=true;
 c.owned_count=5;
 c.current_price=null;

 c.owned_assets=kinds.map(
   kind=>ctx.asset(c.wheel,kind).key
 );

 const parent=new Element('div');

 ctx.collections(parent,data,null);

 assert.equal(
   walk(parent,e=>e.textContent===
     'Tüm nesneler kazanıldı'
   ).length,1
 );
});

function receipt(wheel){
 return {
   transaction_id:'test-'+wheel,
   wheel,
   week_id:'2026-11-30',
   spin_number:1,
   charged_lidya:50000,
   balance_after:950000,
   created_at:'2026-11-30T10:00:00Z',
   award:{
     wheel,
     type:'frame',
     asset_key:ctx.asset(wheel,'frame').key,
     name:'Premium frame',
     permanent:true,
     expires_at:null
   }
 };
}

function history(){
 return {
   count:2,
   total_spent:100000,
   transactions:[
     receipt('male_dragon'),
     receipt('male_gold')
   ]
 };
}

test('full transaction history rendered',()=>{
 const parent=new Element('div');

 ctx.history(parent,history(),'all');

 assert.equal(
   walk(parent,e=>e.className===
     'lww-library-card'
   ).length,2
 );
});

test('transaction history filtered by wheel',()=>{
 const parent=new Element('div');

 ctx.history(
   parent,history(),'male_dragon'
 );

 assert.equal(
   walk(parent,e=>e.className===
     'lww-library-card'
   ).length,1
 );

 assert.equal(
   walk(parent,e=>e.textContent===
     'İşlem numarası: test-male_dragon'
   ).length,1
 );

 assert.equal(
   walk(parent,e=>e.textContent===
     'İşlem numarası: test-male_gold'
   ).length,0
 );
});

test('empty transaction history handled',()=>{
 const parent=new Element('div');

 ctx.history(parent,{
   count:0,total_spent:0,transactions:[]
 });

 assert.equal(
   walk(parent,e=>e.textContent===
     'Bu bölümde henüz işlem bulunmuyor.'
   ).length,1
 );
});

test('forged history asset rejected',()=>{
 const data=history();

 data.transactions[0].award.asset_key='forged';

 assert.throws(()=>ctx.history(
   new Element('div'),data
 ));
});

test('temporary reward cannot appear as permanent',()=>{
 const data=history();

 data.transactions[0].award.permanent=false;

 assert.throws(()=>ctx.history(
   new Element('div'),data
 ));
});
