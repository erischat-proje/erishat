const {JSDOM}=require('jsdom'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const source=process.env.GROUP_HEADER_SOURCE_DIR||'frontend',pause=()=>new Promise(r=>setTimeout(r,20));
(async()=>{for(const navFirst of [true,false]){
 const dom=new JSDOM('<html><head></head><body><div id="messages"><div class="title">Mesajlar</div><div class="list"></div></div><div id="chat"><div class="chatHead"><div class="ava"></div><b>Sohbet</b><small></small></div><div class="chatBody"></div><div class="compose"><input id="chatInput"><button class="primary">Gönder</button></div></div><button id="outside-user" data-user-id="other">Kullanıcı</button></body></html>',{url:'https://eris.test/',runScripts:'outside-only'});
 const w=dom.window,errors=[],profiles=[];w.addEventListener('error',e=>errors.push(e.error?.stack||e.message));w.localStorage.setItem('token','fixture');w.ErisApiTransport={poll(){}};w.toast=()=>{};w.ErisFloatingProfile={open:id=>profiles.push(id)};
 w.ErisPlatform={conversations(){},getMe:async()=>({id:'me'}),messages:async()=>[],api:async p=>{
  if(p.startsWith('/conversations?'))return [{id:'dm_a',type:'dm',members:[{user_id:'alice',nickname:'Alice'}]},{id:'dm_b',type:'dm',members:[{user_id:'bob',nickname:'Bob'}]},{id:'grp_test',type:'group',name:'Grubumuz',members:[]},{id:'family_test',type:'family',name:'Test aile sohbeti',members:[]},{id:'welcome:me',type:'welcome',members:[]}];
  if(p==='/message-groups/grp_test')return {name:'Grubumuz',description:'Test',my_role:'owner',closed:false,admins_only:false,members_can_invite:false,admins_edit_info:true,slow_seconds:0};
  if(p==='/message-groups/grp_test/members')return [{user_id:'me',nickname:'Ben',role:'owner',public_id:'1000000001'}];return {};
 }};
 const load=n=>w.eval(fs.readFileSync(path.join(source,n),'utf8'));load('lidya-i18n.js');w.LidyaI18n.setLanguage('tr');if(navFirst)load('user-profile-navigation.js');load('dm-live.js');if(!navFirst)load('user-profile-navigation.js');await pause();await w.ErisChatDM.load();
 const title=()=>w.document.querySelector('.chatHead b'),avatar=()=>w.document.querySelector('.chatHead .ava'),menu=()=>w.document.querySelector('[data-group-menu]'),close=()=>menu().querySelector('[data-close]').click();
 await w.ErisChatDM.open('dm_a','Alice','A','alice');await pause();title().click();avatar().click();assert.deepEqual(profiles,['alice','alice']);assert.equal(title().dataset.userId,'alice');
 // Without an explicit fourth argument, the old code inherits the previous DM user.
 await w.ErisChatDM.open('grp_test','Grubumuz','👥');const count=profiles.length;title().click();await pause();assert(menu(),'Group title must open management after a DM');assert.equal(profiles.length,count);assert.equal(w.__erisActiveDmUserId,null);assert.equal(title().hasAttribute('data-user-id'),false);assert.equal(avatar().hasAttribute('data-user-id'),false);close();
 w.LidyaI18n.setLanguage('az');

 assert.equal(
   title().getAttribute('aria-label'),
   'Grubumuz · Qrup menyusu'
 );

 assert.equal(
   avatar().getAttribute('aria-label'),
   'Grubumuz · Qrup menyusu'
 );

 w.LidyaI18n.setLanguage('tr');

 assert.equal(
   title().getAttribute('aria-label'),
   'Grubumuz · Grup menüsü'
 );

 console.log('PASS: AZ/TR group header accessibility');

 // A capture listener must ignore stale user markers, including nested title targets.
 title().dataset.userId='alice';avatar().dataset.userId='alice';w.__erisActiveDmUserId='alice';const nested=w.document.createElement('span');nested.textContent='Grubumuz';title().replaceChildren(nested);nested.click();await pause();assert(menu());assert.equal(profiles.length,count);close();
 avatar().click();await pause();assert(menu());assert.equal(profiles.length,count);close();title().dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await pause();assert(menu());close();
 await w.ErisChatDM.open('dm_b','Bob','B','bob');await pause();title().click();avatar().click();assert.deepEqual(profiles.slice(-2),['bob','bob']);assert.equal(menu(),null);for(const el of [title(),avatar()]){assert.equal(el.onclick,null);assert.equal(el.onkeydown,null)}
 w.LidyaI18n.setLanguage('az');

 for(const el of [title(),avatar()]){
   assert(!String(el.getAttribute('aria-label')||'')
     .includes('Qrup menyusu'));

   assert(!String(el.getAttribute('aria-label')||'')
     .includes('Grubumuz'));
 }

 w.LidyaI18n.setLanguage('tr');

 console.log('PASS: No stale group accessibility binding in private chat');

 for(const [id,name] of [['family_test','Test aile sohbeti'],['welcome:me','LidyaChat']]){const before=profiles.length;await w.ErisChatDM.open(id,name,'X','bob');title().click();avatar().click();await pause();assert.equal(profiles.length,before);assert.equal(w.__erisActiveDmUserId,null);assert.equal(title().hasAttribute('data-user-id'),false)}
 let outsideRequested=false;const originalApi=w.ErisPlatform.api;w.ErisPlatform.api=async p=>{if(p==='/users/other'){outsideRequested=true;return {id:'other',nickname:'Başka kullanıcı'}}return originalApi(p)};w.document.getElementById('outside-user').click();await pause();assert.equal(outsideRequested,true);assert.deepEqual(errors,[]);dom.window.close();
}console.log('PASS: both script orders; DM → group → other DM; stale IDs; nested title; avatar; keyboard; family/system; other profile links');})().catch(e=>{console.error(e);process.exit(1)});
