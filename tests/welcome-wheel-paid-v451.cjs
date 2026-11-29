'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');
const crypto=require('node:crypto');

const source=fs.readFileSync(
 'frontend/welcome-wheel-live.js','utf8'
);

const start=source.indexOf('const paidPending=');
const end=source.indexOf('function paidSummary(',start);

assert(start>=0&&end>start);

const ctx=vm.createContext({
 window:{crypto:crypto.webcrypto}
});

vm.runInContext(
 source.slice(start,end)+
 '\nthis.make=paidPayload;'+
 'this.matches=paidReceiptMatches;'+
 'this.id=paidRequestId;',
 ctx
);

function status(){
 return {
   paid:true,
   available:true,
   can_spin:true,
   completed:false,
   current_price:50000,
   owned_count:0,
   revision:1,
   week_id:'2026-11-30',
   wheel:'male_dragon'
 };
}

function result(request){
 return {
   request_id:request.request_id,
   wheel:request.wheel,
   week_id:request.week_id,
   charged_lidya:request.expected_price,
   spin_number:request.expected_spins+1,
   award:{
     wheel:request.wheel,
     permanent:true,
     expires_at:null
   }
 };
}

test('secure unique payment request IDs',()=>{
 const ids=new Set();

 for(let i=0;i<100;i++){
   const id=ctx.id();

   assert.match(id,
     /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
   );

   ids.add(id);
 }

 assert.equal(ids.size,100);
});

test('secure random fallback',()=>{
 const previous=ctx.window.crypto;

 ctx.window.crypto={
   getRandomValues:array=>
     crypto.webcrypto.getRandomValues(array)
 };

 try{
   assert.match(ctx.id(),
     /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
   );
 }finally{
   ctx.window.crypto=previous;
 }
});

test('payment payload contains only approved fields',()=>{
 const id=ctx.id();
 const request=ctx.make(status(),id);

 assert.deepEqual(
   Object.keys(request).sort(),
   [
     'request_id','wheel','week_id',
     'revision','expected_spins','expected_price'
   ].sort()
 );

 assert.equal(request.expected_price,50000);
 assert.equal(request.request_id,id);
});

for(const invalid of [
 {paid:false},
 {available:false},
 {can_spin:false},
 {completed:true},
 {current_price:null},
 {current_price:-1},
 {current_price:0},
 {current_price:1.5},
 {owned_count:5},
 {owned_count:-1},
 {revision:0}
]){
 test('reject invalid quote '+JSON.stringify(invalid),()=>{
   assert.throws(()=>ctx.make(
     {...status(),...invalid},
     ctx.id()
   ));
 });
}

test('valid permanent receipt accepted',()=>{
 const request=ctx.make(status(),ctx.id());

 assert(ctx.matches(request,result(request)));
});

for(const invalid of [
 {charged_lidya:1},
 {request_id:'wrong'},
 {wheel:'female_phoenix'},
 {week_id:'2026-12-07'},
 {spin_number:4}
]){
 test('reject mismatched receipt '+JSON.stringify(invalid),()=>{
   const request=ctx.make(status(),ctx.id());

   assert(!ctx.matches(
     request,
     {...result(request),...invalid}
   ));
 });
}

test('temporary receipt rejected',()=>{
 const request=ctx.make(status(),ctx.id());
 const response=result(request);

 response.award.permanent=false;

 assert(!ctx.matches(request,response));
});

test('receipt with expiration rejected',()=>{
 const request=ctx.make(status(),ctx.id());
 const response=result(request);

 response.award.expires_at='2026-12-30';

 assert(!ctx.matches(request,response));
});
