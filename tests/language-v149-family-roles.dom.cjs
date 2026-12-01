const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require(process.env.ERIS_JSDOM_MODULE||'jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
const tick=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r))};
async function setup(role){
 const dom=new JSDOM('<div id="shell"><div class="eh-family-hero"></div><div class="eh-family-actions"><button data-action="manage">Aileyi yönet</button></div><div data-family-panel></div></div>',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,shell=w.document.querySelector('#shell');const calls=[];let session='token',handler=async()=>({});
 const roster=[{user_id:'owner',nickname:'Kurucu',role:'owner'},{user_id:'admin/1',nickname:'Aile yöneticisi',role:'admin'},{user_id:'member/1',nickname:'Aile üyesi',role:'member'}];
 w.ErisPlatform={getAccessToken:()=>session,api:async(path,opt={})=>{calls.push({path,...opt});if(path.includes('/feed?'))return {items:[],has_more:false};if(path==='/families/f1/members')return roster;return handler(path,opt)}};
 w.ErisSocialFeed={renderFamilyRows:async()=>{},release:()=>{}};w.toast=()=>{};
 w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');w.eval(read('family-v2.js'));
 await w.ErisFamilyV2.enhance(shell,{id:'f1',name:'Aile',level:1,member_count:3,capacity:30,balance:0},roster,role,w.ErisPlatform.api,async()=>{});await tick();
 shell.querySelector('[data-action=manage]').click();await tick();
 return {w,shell,calls,handler:f=>handler=f,session:t=>session=t,close:()=>{shell.querySelector('[data-family-feed]')?._familyDispose?.();dom.window.close()}};
}
test('AZ/TR owner roles retain raw names and canonical role payload, prevent duplicate approval',async()=>{
 const h=await setup('owner'),{w,shell}=h;try{
 const rows=[...shell.querySelectorAll('.ef4-management-card')];assert.equal(rows.length,2);assert.equal(rows[0].querySelector('.ef3-person strong').textContent,'Aile yöneticisi');assert.equal(rows[0].querySelector('.ef3-person small').textContent,'Ailə idarəçisi');
 const member=rows[1],actions=member.querySelectorAll('.ef4-management-actions button');assert.equal(actions.length,3);assert.equal(actions[0].textContent,'İdarəçi təyin et');actions[0].click();const ask=member.querySelector('.ef4-decision');assert.match(ask.textContent,/Aile üyesi/);const n=h.calls.length;
 w.LidyaI18n.setLanguage('tr');assert.match(ask.textContent,/Aile üyesi aile yöneticisi olacak/);assert.equal(h.calls.length,n);let resolve;h.handler(()=>new Promise(r=>resolve=r));const approve=ask.querySelector('.ef3-approve');approve.click();approve.click();assert.equal(h.calls.filter(c=>c.method==='PATCH').length,1);const c=h.calls.at(-1);assert.equal(c.path,'/families/f1/members/member%2F1');assert.deepEqual(JSON.parse(c.body),{user_id:'member/1',role:'admin'});w.LidyaI18n.setLanguage('az');assert.equal(approve.textContent,w.LidyaI18n.t('İşleniyor…'));resolve({});await tick();
 }finally{h.close()}
});
test('AZ administrator sees only ordinary member removal and cancellation sends no mutation',async()=>{
 const h=await setup('admin'),{w,shell}=h;try{
 const rows=shell.querySelectorAll('.ef4-management-card');assert.equal(rows.length,1);const row=rows[0];assert.equal(row.querySelector('.ef3-person strong').textContent,'Aile üyesi');const buttons=row.querySelectorAll('.ef4-management-actions button');assert.equal(buttons.length,1);assert.equal(buttons[0].textContent,'Ailədən çıxar');buttons[0].click();const ask=row.querySelector('.ef4-decision');w.LidyaI18n.setLanguage('tr');assert.match(ask.textContent,/Aile üyesi aileden ve aile sohbetinden çıkarılacak/);ask.querySelector('.ef3-donate-controls button').click();assert.equal(row.querySelector('.ef4-decision'),null);assert.equal(h.calls.filter(c=>c.method).length,0);
 }finally{h.close()}
});
