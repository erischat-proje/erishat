'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');

const source=fs.readFileSync(
 'frontend/appearance-inventory.js',
 'utf8'
);

const start=source.indexOf(
 'function welcomePermanent('
);

const end=source.indexOf(
 'async function render(root,',start
);

assert(start>=0&&end>start);

const helpersStart=source.indexOf('const uiTr=');
const helpersEnd=source.indexOf('const uiText=',helpersStart);

assert(helpersStart>=0&&helpersEnd>helpersStart);

const ctx=vm.createContext({window:{}});

vm.runInContext(
 source.slice(helpersStart,helpersEnd)+
 '\n'+source.slice(start,end)+
 '\nthis.permanent=welcomePermanent;'+
 'this.timeValid=welcomeTimeValid;'+
 'this.canChange=welcomeCanChange;'+
 'this.sourceLabel=welcomeSourceLabel;'+
 'this.actionLabel=welcomeActionLabel;',
 ctx
);

function item(overrides={}){
 return {
   source:'welcome_wheel',
   permanent:true,
   expires_at:null,
   expired:false,
   activation_enabled:true,
   locked:false,
   compatible:true,
   equipped:false,
   ...overrides
 };
}

for(const kind of [
 'frame','bubble','profile','entrance','title'
]){
 test(kind+' permanent reward can be equipped',()=>{
   const data=item({type:kind});

   assert(ctx.permanent(data));
   assert(ctx.canChange(data));

   assert.equal(
     ctx.actionLabel(data),'Kullan'
   );
 });

 test(kind+' permanent reward can be removed',()=>{
   const data=item({
     type:kind,
     equipped:true
   });

   assert(ctx.canChange(data));

   assert.equal(
     ctx.actionLabel(data),
     'Etkinliği kaldır'
   );
 });
}

test('permanent reward remains valid in 2100',()=>{
 assert(ctx.canChange(
   item(),Date.UTC(2100,0,1)
 ));
});

test('permanent label has no expiration date',()=>{
 assert.equal(
   ctx.sourceLabel(item()),
   'Premium Çark · Kalıcı ödül'
 );
});

for(const invalid of [
 {locked:true},
 {expired:true},
 {compatible:false},
 {activation_enabled:false},
 {activation_enabled:undefined}
]){
 test('permanent permission denied '+JSON.stringify(invalid),()=>{
   assert(!ctx.canChange(item(invalid)));
 });
}

test('legacy package cannot claim permanent ownership',()=>{
 const data=item({
   source:'welcome_package'
 });

 assert(!ctx.permanent(data));
 assert(!ctx.canChange(data));
});

test('null expiry alone cannot grant permanent usage',()=>{
 const data=item({
   permanent:false
 });

 assert(!ctx.canChange(data));
});

test('invalid expiry rejected',()=>{
 const data=item({
   permanent:false,
   expires_at:'not-a-date'
 });

 assert(!ctx.canChange(data));
});

for(const source of [
 'welcome_package','welcome_wheel'
]){
 test(source+' valid temporary reward works',()=>{
   const data=item({
     source,
     permanent:false,
     expires_at:'2099-01-01T00:00:00Z'
   });

   assert(ctx.canChange(
     data,Date.UTC(2098,0,1)
   ));
 });

 test(source+' expired temporary reward blocked',()=>{
   const data=item({
     source,
     permanent:false,
     expires_at:'2020-01-01T00:00:00Z'
   });

   assert(!ctx.canChange(data));
 });

 test(source+' exact expiry boundary blocked',()=>{
   const data=item({
     source,
     permanent:false,
     expires_at:'2099-01-01T00:00:00Z'
   });

   assert(!ctx.canChange(
     data,Date.UTC(2099,0,1)
   ));
 });
}

test('permanent flag cannot bypass a real expiration',()=>{
 const data=item({
   expires_at:'2020-01-01T00:00:00Z'
 });

 assert(!ctx.permanent(data));
 assert(!ctx.canChange(data));
});

test('inventory uses existing secure preference API',()=>{
 assert(source.includes(
   "mutate('/welcome-packages/appearance/preference'"
 ));

 assert(source.includes(
   'welcomeCanChange(item)'
 ));
});
