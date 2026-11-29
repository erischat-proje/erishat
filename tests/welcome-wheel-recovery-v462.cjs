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

const A='1234567890';
const B='9876543210';

function storage(){
 const records=new Map();

 return {
   records,
   getItem:key=>records.has(key)
     ?records.get(key):null,
   setItem:(key,value)=>records.set(key,value),
   removeItem:key=>records.delete(key)
 };
}

function boot(saved){
 const ctx=vm.createContext({
   window:{
     localStorage:saved,
     crypto:crypto.webcrypto
   },
   wheelArtworkGeometry:{
     male_dragon:[],
     female_phoenix:[],
     male_bronze:[]
   }
 });

 vm.runInContext(
   source.slice(start,end)+
   '\nthis.read=readPaidPending;'+
   'this.save=storePaidPending;'+
   'this.clear=clearPaidPending;'+
   'this.key=pendingStorageKey;'+
   'this.stale=stalePaidQuote;',
   ctx
 );

 return ctx;
}

function request(){
 return {
   request_id:crypto.randomUUID(),
   wheel:'male_dragon',
   week_id:'2026-11-30',
   revision:1,
   expected_spins:3,
   expected_price:400000
 };
}

test('payment survives complete application restart',()=>{
 const disk=storage();
 const first=boot(disk);

 const original=request();

 first.save(A,original);

 const restarted=boot(disk);
 const restored=restarted.read(A);

 assert.equal(
   JSON.stringify(restored.request),
   JSON.stringify(original)
 );

 assert.equal(restored.inFlight,false);
});

test('different accounts have independent pending keys',()=>{
 const disk=storage();
 const app=boot(disk);

 const a=request();
 const b=request();

 app.save(A,a);
 app.save(B,b);

 assert.equal(
   app.read(A).request.request_id,
   a.request_id
 );

 assert.equal(
   app.read(B).request.request_id,
   b.request_id
 );
});

test('another account cannot recover pending request',()=>{
 const app=boot(storage());

 app.save(A,request());

 assert.equal(app.read(B),null);
});

test('duplicate pending purchase refused',()=>{
 const app=boot(storage());

 app.save(A,request());

 assert.throws(()=>app.save(A,request()));
});

test('successful receipt clears persisted request',()=>{
 const disk=storage();
 const app=boot(disk);

 const entry=app.save(A,request());

 app.clear(A,entry);

 assert.equal(app.read(A),null);
 assert.equal(boot(disk).read(A),null);
});

test('old receipt cannot delete a newer request',()=>{
 const disk=storage();
 const first=boot(disk);

 const old=first.save(A,request());

 first.clear(A,old);

 const second=boot(disk);
 const recent=second.save(A,request());

 first.clear(A,old);

 assert.equal(
   second.read(A).request.request_id,
   recent.request.request_id
 );
});

test('no authentication token stored',()=>{
 const disk=storage();
 const app=boot(disk);

 app.save(A,{
   ...request(),
   token:'secret-token',
   password:'secret-password'
 });

 const raw=disk.getItem(app.key(A));

 assert(!raw.includes('secret-token'));
 assert(!raw.includes('secret-password'));

 assert.deepEqual(
   Object.keys(JSON.parse(raw)).sort(),
   ['version','account','request'].sort()
 );
});

test('storage failure prevents payment preparation',()=>{
 const disk=storage();

 disk.setItem=()=>{
   throw Error('Storage unavailable');
 };

 const app=boot(disk);

 assert.throws(()=>app.save(A,request()));
});

test('storage verification failure prevents payment',()=>{
 const disk=storage();

 disk.setItem=()=>{};

 const app=boot(disk);

 assert.throws(()=>app.save(A,request()));
});

test('corrupt payment record fails closed',()=>{
 const disk=storage();
 const app=boot(disk);

 disk.setItem(app.key(A),'{invalid');

 assert.throws(()=>app.read(A));
});

test('stored account mismatch rejected',()=>{
 const disk=storage();
 const app=boot(disk);

 app.save(A,request());

 disk.setItem(
   app.key(B),
   disk.getItem(app.key(A))
 );

 assert.throws(()=>app.read(B));
});

for(const invalid of [
 {wheel:'unknown'},
 {request_id:'invalid'},
 {expected_price:1600001},
 {expected_price:-1},
 {expected_price:0},
 {expected_spins:5},
 {revision:0}
]){
 test('reject invalid persisted request '+JSON.stringify(invalid),()=>{
   const app=boot(storage());

   assert.throws(()=>app.save(A,{
     ...request(),...invalid
   }));
 });
}

test('in-flight request keeps same memory identity',()=>{
 const app=boot(storage());

 const pending=app.save(A,request());

 pending.inFlight=true;

 assert.equal(app.read(A),pending);
});

test('unchanged valid quote cannot be abandoned as stale',()=>{
 const app=boot(storage());
 const req=request();

 const current={
   available:true,
   paid:true,
   wheel:req.wheel,
   week_id:req.week_id,
   revision:req.revision,
   owned_count:req.expected_spins,
   current_price:req.expected_price
 };

 assert.equal(app.stale(req,current),false);

 assert.equal(
   app.stale(req,{
     ...current,revision:2
   }),true
 );

 assert.equal(
   app.stale(req,{
     ...current,week_id:'2026-12-07'
   }),true
 );

 assert.equal(
   app.stale(req,{
     ...current,owned_count:4
   }),true
 );
});

test('unavailable status does not prove stale quote',()=>{
 const app=boot(storage());

 assert.equal(
   app.stale(request(),null),false
 );

 assert.equal(
   app.stale(request(),{
     available:false
   }),false
 );
});
