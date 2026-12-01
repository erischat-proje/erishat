'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');

const source=fs.readFileSync(
 'frontend/welcome-wheel-live.js','utf8'
);

const start=source.indexOf(
 'function paidAdminPriceRows('
);

const end=source.indexOf(
 'function paidAdminTools(',start
);

assert(start>=0&&end>start);

const wheels=[
 'male_bronze','female_bronze',
 'male_silver','female_silver',
 'male_gold','female_gold',
 'male_dragon','female_phoenix',
 'male_conqueror','female_empress'
];

const defaults=[
 10000,10000,
 20000,20000,
 30000,30000,
 50000,50000,
 100000,100000
];

class Element{
 constructor(tag,text,cls){
   this.tag=tag;
   this.textContent=text??'';
   this.className=cls??'';
   this.children=[];
 }

 append(...children){
   this.children.push(...children);
 }

 prepend(...children){
   this.children.unshift(...children);
 }

 replaceChildren(...children){
   this.children=children;
 }
}

const ctx=vm.createContext({
 window:{},
 wheelArtworkGeometry:Object.fromEntries(
   wheels.map(wheel=>[wheel,[]])
 ),
 paidKinds:{
   frame:'frame',
   bubble:'bubble',
   profile:'profile',
   entrance:'entrance',
   title:'title'
 },
 collectionAsset:(wheel,kind)=>({
   key:'welcome_wheel_'+wheel+'_'+kind+'_v1'
 }),
 node:(...args)=>new Element(...args),
 lidya:value=>String(value)+' Lidya',
 paidCollectionCard:c=>new Element(
   'article',c.wheel,'collection'
 ),
 paidHistoryCard:r=>new Element(
   'article',r.transaction_id,'transaction'
 )
});


// V1412B: load actual production localization helpers.
const copyStart=source.indexOf('const wheelCopy=');
const copyEnd=source.indexOf('const node=',copyStart);
assert(copyStart>=0&&copyEnd>copyStart);
const copySource=source.slice(copyStart,copyEnd);

vm.runInContext(
 copySource+'\nconst originalNode=node;node=(tag,value,cls)=>{const e=originalNode(tag,undefined,cls);if(value!==undefined)wt(e,value);return e;};\n'+source.slice(start,end)+
 '\nthis.rows=paidAdminPriceRows;'+
 'this.payload=paidAdminPricePayload;'+
 'this.pid=paidAdminPublicId;'+
 'this.account=renderPaidAdminAccount;',
 ctx
);

function prices(){
 return Object.fromEntries(
   wheels.map((wheel,index)=>[
     wheel,defaults[index]
   ])
 );
}

test('approved full price progression',()=>{
 assert.deepEqual(
   Array.from(ctx.rows(50000)),
   [50000,100000,200000,400000,800000]
 );
});

test('highest permitted collection cost',()=>{
 assert.equal(
   ctx.rows(100000).reduce((a,b)=>a+b,0),
   3100000
 );
});

for(const price of [
 0,-1,999,100001,
 true,'50000',1.5,NaN
]){
 test('reject invalid admin price '+String(price),()=>{
   assert.throws(()=>ctx.rows(price));
 });
}

test('all ten independent prices submitted',()=>{
 const values=prices();

 values.male_dragon=75000;

 const data=ctx.payload(
   {revision:3},values
 );

 assert.equal(data.revision,3);
 assert.equal(Object.keys(data.prices).length,10);
 assert.equal(data.prices.male_dragon,75000);
 assert.equal(data.prices.female_phoenix,50000);
});

test('missing price rejected',()=>{
 const values=prices();

 delete values.male_dragon;

 assert.throws(()=>ctx.payload(
   {revision:3},values
 ));
});

test('unknown wheel price rejected',()=>{
 const values=prices();

 delete values.male_dragon;

 values.unknown=50000;

 assert.throws(()=>ctx.payload(
   {revision:3},values
 ));
});

test('invalid revision rejected',()=>{
 assert.throws(()=>ctx.payload(
   {revision:-1},prices()
 ));
});

test('valid public ID preserved',()=>{
 assert.equal(
   ctx.pid(' 1234567890 '),
   '1234567890'
 );
});

for(const id of [
 '',
 '123',
 '12345678901',
 '12345abcde',
 '../admin',
 '1234567890&other=1'
]){
 test('invalid public ID '+id,()=>{
   assert.throws(()=>ctx.pid(id));
 });
}

function account(){
 const wheel='male_dragon';

 return {
   public_id:'1234567890',
   nickname:'Test Collector',
   is_active:true,
   gender:'male',
   owned_count:1,
   completed_collections:0,
   total_spent:50000,
   read_only:true,
   wallet_changed:false,
   collections:[{
     wheel,
     compatible:true,
     owned_count:1,
     owned_assets:[
       ctx.collectionAsset(wheel,'frame').key
     ],
     transactions:[{
       wheel,
       transaction_id:'test-payment'
     }]
   }]
 };
}

const walk=(e,p)=>[
 ...(p(e)?[e]:[]),
 ...e.children.flatMap(x=>walk(x,p))
];

test('DA account and transaction rendered',()=>{
 const parent=new Element('div');

 ctx.account(parent,account());

 assert.equal(
   walk(parent,e=>
     e.textContent==='Test Collector'
   ).length,1
 );

 assert.equal(
   walk(parent,e=>
     e.textContent==='test-payment'
   ).length,1
 );
});

test('archived gender collection visible to DA',()=>{
 const parent=new Element('div');

 const data=account();

 data.gender='female';
 data.collections[0].compatible=false;

 ctx.account(parent,data);

 assert.equal(
   walk(parent,e=>e.textContent===
     'Önceki cinsiyete ait arşivlenmiş koleksiyon'
   ).length,1
 );
});

test('non-read-only response rejected',()=>{
 const data=account();

 data.read_only=false;

 assert.throws(()=>ctx.account(
   new Element('div'),data
 ));
});

test('wallet mutation response rejected',()=>{
 const data=account();

 data.wallet_changed=true;

 assert.throws(()=>ctx.account(
   new Element('div'),data
 ));
});

test('forged collection asset rejected',()=>{
 const data=account();

 data.collections[0].owned_assets=['forged'];

 assert.throws(()=>ctx.account(
   new Element('div'),data
 ));
});

test('mismatched transaction rejected',()=>{
 const data=account();

 data.collections[0].transactions[0].wheel=
   'female_phoenix';

 assert.throws(()=>ctx.account(
   new Element('div'),data
 ));
});
