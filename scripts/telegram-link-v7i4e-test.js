'use strict';
const assert=require('node:assert/strict');
const {controller,labels}=require('../frontend/telegram-link-v7i4e.js');
const T='A'.repeat(43), C='b'.repeat(22), ID='9007199254740999';
const ready={linked:false,pending_confirmation:false,telegram_user_id:null};
const pending={linked:false,pending_confirmation:true,telegram_user_id:ID};
const linked={linked:true,telegram_user_id:ID,bot_id:'123'};
const issued={linked:false,ticket:T,expires_in_seconds:300};
function setup(responses=[]){let time=1000,session='s',visible=true,state;const calls=[];
  const ctl=controller({api:async(p,o)=>{calls.push([p,o]);const r=responses.shift();if(typeof r==='function')return r();if(r instanceof Error)throw r;return r;},session:()=>session,visible:()=>visible,paint:s=>state=s,now:()=>time});
  return {ctl,calls,get s(){return state},add:r=>responses.push(r),advance:n=>{time+=n;ctl.tick()},switch:()=>{session='other';ctl.tick()},hide:()=>{visible=false;ctl.tick()}};}
async function run(){let count=0;const test=async(name,fn)=>{await fn();count++;console.log('PASS:',name)};
 await test('authenticated status and no-store transport',async()=>{const x=setup([ready]);await x.ctl.open();assert.equal(x.s.phase,'ready');assert.equal(x.calls[0][0],'/me/telegram-link/status');assert.equal(x.calls[0][1].cache,'no-store');assert.equal(x.calls[0][1].redirect,'error');});
 await test('ticket and conservative 300 second countdown',async()=>{const x=setup([ready,issued]);await x.ctl.open();await x.ctl.issue();assert.equal(x.s.ticket,T);assert.equal(x.s.remaining,300);x.advance(299000);assert.equal(x.s.remaining,1);x.advance(1000);assert.equal(x.s.phase,'expired');assert.equal(x.s.ticket,'');});
 await test('copy is explicit and contains the private command only',async()=>{const x=setup([ready,issued]);await x.ctl.open();await x.ctl.issue();let copied='';assert(await x.ctl.copy(async v=>copied=v));assert.equal(copied,'/linkaccount '+T);assert.equal(x.s.note,'copied');x.ctl.reset();assert.equal(x.s.ticket,'');assert(!(await x.ctl.copy(async()=>assert.fail())));});
 await test('pending status clears ticket and confirms exact displayed identity',async()=>{const x=setup([ready,issued,pending,{linked:true,telegram_user_id:ID}]);await x.ctl.open();await x.ctl.issue();await x.ctl.refresh();assert.equal(x.s.phase,'pending');assert.equal(x.s.id,ID);assert.equal(x.s.ticket,'');assert(!(await x.ctl.confirm('short')));assert.equal(x.calls.length,3);await x.ctl.confirm(C);assert.equal(x.s.phase,'linked');assert.deepEqual(JSON.parse(x.calls[3][1].body),{confirmation:C});});
 await test('restored pending status does not invent expiry',async()=>{const x=setup([pending]);await x.ctl.open();assert.equal(x.s.phase,'pending');assert.equal(x.s.remaining,0);});
 await test('already linked status prevents new code issue',async()=>{const x=setup([linked]);await x.ctl.open();assert.equal(x.s.phase,'linked');assert(!(await x.ctl.issue()));assert.equal(x.calls.length,1);});
 await test('disabled API hides issue and performs no mutation',async()=>{const x=setup([Object.assign(Error('private'),{status:503})]);await x.ctl.open();assert.equal(x.s.phase,'unavailable');assert(!(await x.ctl.issue()));assert.equal(x.calls.length,1);assert(!JSON.stringify(x.s).includes('private'));});
 await test('malformed payload fails closed',async()=>{const x=setup([ready,{...issued,ticket:'<script>'}]);await x.ctl.open();assert(!(await x.ctl.issue()));assert.equal(x.s.phase,'error');assert.equal(x.s.ticket,'');});
 await test('duplicate mutation prevented and no automatic retry',async()=>{let resolve;const p=new Promise(r=>resolve=r);const x=setup([ready,()=>p]);await x.ctl.open();const first=x.ctl.issue();assert(!(await x.ctl.issue()));resolve(Promise.reject(Error('network')));assert(!(await first));assert.equal(x.calls.length,2);assert.equal(x.s.phase,'error');});
 await test('account switch invalidates late response and aborts',async()=>{let resolve;const x=setup([ready,()=>new Promise(r=>resolve=r)]);await x.ctl.open();const first=x.ctl.issue();x.switch();assert(x.calls[1][1].signal.aborted);resolve(issued);assert(!(await first));assert.equal(x.s.ticket,'');assert.equal(x.s.phase,'idle');});
 await test('profile close invalidates late status',async()=>{let resolve;const x=setup([()=>new Promise(r=>resolve=r)]);const first=x.ctl.open();x.hide();resolve(linked);assert(!(await first));assert.equal(x.s.id,'');});
 await test('confirm mismatch never presents success',async()=>{const x=setup([pending,{linked:true,telegram_user_id:'999'}]);await x.ctl.open();assert(!(await x.ctl.confirm(C)));assert.equal(x.s.phase,'error');});
 await test('expired confirmation makes no request',async()=>{const x=setup([ready,issued,pending]);await x.ctl.open();await x.ctl.issue();await x.ctl.refresh();x.advance(300000);assert(!(await x.ctl.confirm(C)));assert.equal(x.calls.length,3);});
 await test('failed copy gives fixed local message',async()=>{const x=setup([ready,issued]);await x.ctl.open();await x.ctl.issue();assert(!(await x.ctl.copy(async()=>{throw Error('secret');})));assert.equal(x.s.note,'copyFailed');});
 console.log('=== V7I.4E controller:',count,'passed ===');}
run().catch(e=>{console.error(e);process.exitCode=1;});
