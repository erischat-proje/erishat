const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require(process.env.ERIS_JSDOM_MODULE||'jsdom');
const tick=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};
async function fixture(role='DA',custom=false){
 const dom=new JSDOM('<!doctype html><html><head></head><body><div id="adminMenuMount"></div></body></html>',{url:'https://fixture.test',runScripts:'outside-only'}),w=dom.window,d=w.document,calls=[],launched=[];
 w.setTimeout=()=>1;w.clearTimeout=()=>{};w.setInterval=()=>1;w.ERISCHAT_API_BASE='https://fixture.test';w.localStorage.setItem('erischat.accessToken.v1','fixture');w.toast=m=>{throw Error(m)};w.LidyaManagementCenter={open:async(...args)=>launched.push(['case',...args])};
 for(const [name,methods]of Object.entries({ErisSupport:['openAdmin','openAssigned'],ErisSuggestions:['openAdmin','openReview'],ErisReferral:['openAdmin'],ErisPaymentAssistance:['openQueue','openRequest','openRecord']}))w[name]=Object.fromEntries(methods.map(m=>[m,async(...a)=>launched.push([name,m,...a])]));
 let draft=null,publication=false,canManage=false,workflowConflict=false,caseId=null,sourceNotes=[],lastReferral=null;
 const desk='/v1/admin/operations-desk';
 let assignment=null;

 w.fetch=async(url,opt={})=>{const u=new URL(url),p=u.pathname,method=opt.method||'GET',body=opt.body?JSON.parse(opt.body):undefined;calls.push({p,method,body,query:u.searchParams});let status=200,data={};
 if(p==='/v1/admin/me')data={id:role,role,security_owner:false};
 else if(p==='/v1/admin/workspace')data={role,counts:{},tools:[...d.querySelectorAll('[data-a]')].map(b=>({key:b.dataset.a,title:b.textContent,description:'Task '+b.dataset.a,flow:'Inceleme',section:'Operations'}))};
 else if(p===desk+'/support')data={items:[{id:1,subject:'Assigned support issue',category:'account',phase:'active',unread:2}],next_before:null};
 else if(p.startsWith(desk+'/sources/')){
  if(p.endsWith('/notes')){sourceNotes.push({id:1,action:'internal_note',note:body.note,actor_name:'DA'});data={recorded:true};}
  else if(p.endsWith('/case')){caseId=7;data={case_id:7,existing:false};}
  else data={case_id:caseId,items:sourceNotes,next_before:null};
 }
 else if(p===desk+'/referrals'){
  if(method==='POST'){lastReferral={id:2,code:'NEWFIXTURECODE',...body};data=lastReferral;}
  else data={items:[{id:1,code:'FIXTURECODE',kind:custom?'CUSTOM':'USER',reward:7500,uses:1,max_uses:5,total_awarded:'2500',state:'active'}],next_before:null};
 }

 else if(p==='/v1/admin/referrals/1/assignment'){

  if(method==='PUT'){

   if(body.expected_assignment_id!==
      (assignment?.assignment_id??null)){

    status=409;
    data={detail:'Atama değişti'};

   }else{

    assignment=body.public_id?{
     assignment_id:71,
     public_id:body.public_id,
     nickname:'Fixture Bayi',
     owner_kind:body.owner_kind,
     assigned_at:'2026-12-10T18:00:00Z'
    }:null;

    data={ok:true,assignment};

   }

  }else{

   data={code_id:1,assignment};

  }

 }
 else if(p===desk+'/referrals/1/uses')data={items:[{id:1,name:'Fixture member',public_id:'1234567890',amount:'2500'}],next_before:null};
 else if(p===desk+'/referrals/1/cancel')data={cancelled:true};
 else if(p===desk+'/feedback')data={items:[{id:1,read:canManage,status:'triage',revision:0,can_manage:canManage}],next_before:null};
 else if(p==='/v1/admin/cases/staff')data=[{id:'DA',role:'DA',name:'DA',public_id:'1111111111'},{id:'DA2',role:'DA',name:'DA2',public_id:'2222222222'}];
 else if(p===desk+'/feedback/1/workflow'){if(workflowConflict){status=409;data={detail:'Takip kaydı değişti; ekranı yenileyin'};}else data={updated:true};}
 else if(p==='/v1/payment-assistance/admin/requests')data={items:[{id:'pay-1',public_id:'1234567890',nickname:'Fixture member',status:'pending',price_try:10,total:95,assigned_to:null,own:false,credited:false}],next:null};
 else if(p==='/v1/payment-assistance/requests/pay-1/accept')data={id:'pay-1',status:'connecting'};
 else if(p===desk+'/announcement-drafts'){
  if(method==='POST'){draft={id:1,message:body.message,revision:1,status:'draft',author_public_id:'1111111111'};data=draft;}
  else data={items:draft?[draft]:[],next_before:null};
 }
 else if(p===desk+'/announcement-drafts/1'&&method==='PUT'){draft={...draft,message:body.message,revision:draft.revision+1};data=draft;}
 else if(p===desk+'/announcement-drafts/1/publish'){publication=true;draft={...draft,status:'published',announcement_id:1,revision:draft.revision+1};data=draft;}
 else if(p===desk+'/announcement-drafts/1/discard'){draft={...draft,status:'discarded',revision:draft.revision+1};data=draft;}
 else if(p==='/v1/admin/announcements')data={items:publication?[{id:1,message:draft.message,admin_public_id:'1111111111'}]:[],next_before:null};
 else if(p===desk+'/announcements/1/withdraw'){publication=false;data={withdrawn:true};}
 else if(p===desk+'/appeals')data={items:[{id:1,status:'pending',reason:'Fresh evidence',request_id:10,kind:'account'}],next_before:null};
 else if(p===desk+'/appeals/1')data={id:1,status:'pending',reason:'Fresh evidence',explanation:'A documented appeal explanation',images:[],request_id:10,kind:'account',days:1,original_reason:'Original complaint',target_public_id:'1234567890',can_decide:true};
 else if(p==='/v1/admin/ban-workflow/appeals/1/decision')data={id:1,status:'approved'};
 else{status=404;data={detail:'Not Found'};}
 return {ok:status<400,status,json:async()=>JSON.parse(JSON.stringify(data))};
 };
 Object.defineProperty(d,'currentScript',{configurable:true,value:{src:'https://fixture.test/admin-live.js'}});for(const file of ['admin-workspace.js','admin-live.js'])w.eval(fs.readFileSync(path.join(__dirname,'../frontend',file),'utf8'));Object.defineProperty(d,'currentScript',{configurable:true,value:null});
 await w.ErisAdmin.open();await tick();
 const click=async title=>{const b=[...d.querySelectorAll('button')].find(b=>b.textContent===title);assert.ok(b,'button '+title);b.click();await tick();};
 const submit=async(title,values)=>{const b=[...d.querySelectorAll('button[type=submit]')].find(b=>b.textContent===title);assert.ok(b,'submit '+title);const f=b.closest('form');for(const [k,v]of Object.entries(values)){assert.ok(f.elements.namedItem(k),'field '+k);f.elements.namedItem(k).value=v;}f.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();};
 return {w,d,calls,launched,click,submit,setManage:v=>canManage=v,setWorkflowConflict:v=>workflowConflict=v,open:async key=>{await w.ErisAdmin.openTool(key);await tick();},close:()=>dom.window.close()};
}
test('support has a real scoped working desk, filters and a live conversation action',async()=>{const f=await fixture('SA');try{await f.open('tickets');assert.ok(f.d.body.textContent.includes('Assigned support issue'));await f.submit('Filtrele',{q:'support',phase:'active',category:'account',days:'7'});const c=f.calls.filter(c=>c.p.endsWith('/support')).at(-1);assert.equal(c.query.get('phase'),'active');assert.equal(c.query.get('days'),'7');await f.click('Görüşmeyi aç');assert.equal(f.launched.at(-1)[1],'openAssigned');assert.equal(f.launched.at(-1)[2],1);}finally{f.close();}});
test('source records accept internal notes and create a linked case without sending a customer message',async()=>{const f=await fixture('SA');try{await f.open('tickets');await f.click('İç not ve olay incelemesi');await f.submit('İç notu kaydet',{note:'This internal assessment records only verified support evidence'});assert.ok(f.d.body.textContent.includes('This internal assessment'));await f.submit('Bağlı olay dosyası aç',{category:'account_safety',summary:'Escalate the source support record with a concise protected incident summary'});assert.ok(f.d.body.textContent.includes('Bağlı olay dosyası #7 hazır'));await f.click('Bağlı olay dosyasını aç');assert.equal(f.launched.at(-1)[1],'cases');assert.equal(f.launched.at(-1)[2].caseId,7);assert.ok(!f.calls.some(c=>c.p.endsWith('/message')));}finally{f.close();}});
test('referral creation uses bounded exact inputs and an idempotency key',async()=>{const f=await fixture();try{await f.open('referrals');assert.ok(f.d.body.textContent.includes('2500 Lidya'));await f.submit('Kodu oluştur',{kind:'TANIDIK',max_uses:'3'});const c=f.calls.find(c=>c.p.endsWith('/referrals')&&c.method==='POST');assert.equal(c.body.max_uses,3);assert.equal(c.body.kind,'TANIDIK');assert.ok(c.body.request_key.length>=16);assert.ok(f.d.body.textContent.includes('NEWFIXTURECODE'));}finally{f.close();}});
test('referral usage is inspectable and cancellation records a reason without refund calls',async()=>{const f=await fixture();try{await f.open('referrals');await f.click('Kullanım ve ödül geçmişi');assert.ok(f.d.body.textContent.includes('1234567890'));await f.click('← Kodlara dön');const details=f.d.querySelector('details');details.open=true;await f.submit('Kodu iptal et',{note:'Withdraw this fixture code after the documented usage review'});const c=f.calls.find(c=>c.p.endsWith('/cancel'));assert.ok(c.body.note.length>=20);assert.ok(!f.calls.some(c=>/lidya\/(add|remove)/.test(c.p)));}finally{f.close();}});
test('feedback respects the existing read acknowledgement and adds actual state/assignee workflow',async()=>{const f=await fixture();try{await f.open('gaps');assert.ok(!f.d.body.textContent.includes('İş takibini yönet'));await f.click('Öneriyi oku');assert.equal(f.launched.at(-1)[1],'openReview');f.setManage(true);await f.open('gaps');await f.click('İş takibini yönet');await f.submit('Takibi güncelle',{status:'in_progress',assignee_id:'DA2',note:'Assign a concrete implementation owner for the verified product issue'});const c=f.calls.find(c=>c.p.endsWith('/workflow'));assert.equal(c.body.status,'in_progress');assert.equal(c.body.assignee_id,'DA2');assert.equal(c.body.revision,0);assert.ok(f.d.body.textContent.includes('iş takibi güncellendi'));}finally{f.close();}});
test('stale feedback conflicts stay visible without a success message',async()=>{const f=await fixture();try{f.setManage(true);f.setWorkflowConflict(true);await f.open('gaps');await f.click('İş takibini yönet');await f.submit('Takibi güncelle',{status:'completed',assignee_id:'DA',note:'A documented result that must not overwrite a newer workflow decision'});assert.ok(f.d.body.textContent.includes('Takip kaydı değişti'));assert.ok(!f.d.body.textContent.includes('iş takibi güncellendi'));}finally{f.close();}});
test('payment desk applies server filters and uses the original acceptance/handshake engine',async()=>{const f=await fixture();try{await f.open('payments');await f.submit('Filtrele',{q:'1234567890',records:'true',status:'pending',assignment:'unassigned',days:'7'});const c=f.calls.filter(c=>c.p.endsWith('/admin/requests')).at(-1);assert.equal(c.query.get('assignment'),'unassigned');assert.equal(c.query.get('records'),'true');await f.click('İsteği kabul et');assert.equal(f.calls.filter(c=>c.p.endsWith('/accept')).length,1);assert.equal(f.launched.at(-1)[1],'openRequest');assert.ok(!f.calls.some(c=>c.p.endsWith('/credit')));}finally{f.close();}});
test('announcement save and preview do not publish until an explicit native form choice',async()=>{const f=await fixture('FA');try{await f.open('announcement');await f.submit('Taslağı oluştur',{message:'A complete announcement draft that remains private until publication'});assert.ok(!f.calls.some(c=>c.p.endsWith('/publish')));await f.click('Kaydedilen sürümü önizle');assert.ok(!f.calls.some(c=>c.p.endsWith('/publish')));await f.submit('Duyuruyu yayınla',{confirm:'publish'});assert.equal(f.calls.filter(c=>c.p.endsWith('/publish')).length,1);assert.ok(f.d.body.textContent.includes('Duyuru yayınlandı'));}finally{f.close();}});
test('publication withdrawal preserves an explicit reason and uses the receipt-safe endpoint',async()=>{const f=await fixture();try{await f.open('announcement');await f.submit('Taslağı oluştur',{message:'A complete draft published only for this isolated UI fixture'});await f.click('Kaydedilen sürümü önizle');await f.submit('Duyuruyu yayınla',{confirm:'publish'});await f.click('← Yayın masasına dön');await f.click('Aktif duyuruları yönet');await f.submit('Duyuruyu yayından kaldır',{note:'Withdraw the fixture publication after a documented content correction'});assert.ok(f.calls.some(c=>c.p.endsWith('/withdraw')&&c.body.note.length>=20));assert.ok(!f.calls.some(c=>c.method==='DELETE'));}finally{f.close();}});
test('appeal desk shows original facts and sends an independent reasoned decision',async()=>{const f=await fixture('FA');try{await f.open('banappeals');await f.click('İlk karar ve kanıtı incele');assert.ok(f.d.body.textContent.includes('Original complaint'));await f.submit('İtiraz kararını kaydet',{action:'approve',note:'Independent review verifies the new evidence and the original sanction scope'});const c=f.calls.find(c=>c.p.endsWith('/appeals/1/decision'));assert.equal(c.body.action,'approve');assert.ok(c.body.note.length>=20);assert.ok(f.d.body.textContent.includes('kararı kaydedildi'));}finally{f.close();}});


test('custom referral form accepts Turkish, symbols, emoji, short and long codes',async()=>{
 const f=await fixture();try{
  f.w.confirm=()=>true;
  for(const code of ['A','58','SELÇUK58','Lidya Chat 58','★KRAL★','👑VIP🔥','<TEST>&%_','👑'.repeat(256)]){
   await f.open('referrals');
   const input=f.d.querySelector('input[name=code]');assert.ok(input);input.value=code;assert.ok(input.checkValidity());
   await f.submit('Özel Kodu Oluştur',{code,reward:'15000',max_uses:'1',active:'true'});
   const c=f.calls.filter(c=>c.p.endsWith('/referrals')&&c.method==='POST').at(-1);
   assert.equal(c.body.kind,'CUSTOM');assert.equal(c.body.code,code);assert.equal(c.body.reward,15000);
   assert.ok(f.d.body.textContent.includes(code));
  }
 }finally{f.close();}
});


// REFERRAL_ASSIGNMENT_DOM_V15

test('DA assigns and removes a custom referral',async()=>{

 const f=await fixture('DA',true);

 try{

  f.w.confirm=()=>true;

  await f.open('referrals');

  await f.click('Bayi / Bayi Temsilcisi Ata');

  assert.ok(
   f.d.body.textContent.includes(
    'Bu kod henüz bir bayiye atanmadı.'
   )
  );

  await f.submit('Atamayı kaydet',{
   owner_kind:'dealer',
   public_id:'1234567890'
  });

  const call=f.calls.filter(
   x=>x.p.endsWith('/assignment')&&x.method==='PUT'
  ).at(-1);

  assert.equal(call.body.public_id,'1234567890');
  assert.equal(call.body.owner_kind,'dealer');
  assert.equal(call.body.expected_assignment_id,null);

  assert.ok(
   f.d.body.textContent.includes('Fixture Bayi')
  );

  await f.click('Mevcut atamayı kaldır');

  const remove=f.calls.filter(
   x=>x.p.endsWith('/assignment')&&x.method==='PUT'
  ).at(-1);

  assert.equal(remove.body.public_id,null);
  assert.equal(remove.body.owner_kind,null);
  assert.equal(remove.body.expected_assignment_id,71);

 }finally{

  f.close();

 }

});


test('cancelled assignment sends no mutation',async()=>{

 const f=await fixture('DA',true);

 try{

  f.w.confirm=()=>false;

  await f.open('referrals');
  await f.click('Bayi / Bayi Temsilcisi Ata');

  await f.submit('Atamayı kaydet',{
   owner_kind:'support',
   public_id:'1234567890'
  });

  assert.equal(
   f.calls.filter(
    x=>x.p.endsWith('/assignment')&&x.method==='PUT'
   ).length,0
  );

  assert.ok(
   !f.d.body.textContent.includes(
    'Referans kodu ataması kaydedildi.'
   )
  );

 }finally{

  f.close();

 }

});


test('standard referral has no assignment action',async()=>{

 const f=await fixture('DA');

 try{

  await f.open('referrals');

  assert.ok(
   !f.d.body.textContent.includes(
    'Bayi / Bayi Temsilcisi Ata'
   )
  );

 }finally{

  f.close();

 }

});
