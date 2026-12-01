const {JSDOM}=require('jsdom'),fs=require('fs'),assert=require('node:assert/strict');
const pause=(ms=40)=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const dom=new JSDOM('<html><head></head><body><div id="messages"><div class="title">Mesajlar</div><div class="list"></div></div><div id="chat"><div class="chatHead"><div class="ava"></div><div class="grow"><b>Sohbet</b><small></small></div><button class="close">×</button></div><div class="chatBody"></div><div class="compose"><input id="chatInput"><button class="primary">Gönder</button></div></div></body></html>',{url:'https://eris.test',runScripts:'outside-only'});
 const w=dom.window,d=w.document,errors=[],calls=[];w.localStorage.setItem('token','fixture');w.toast=()=>{};w.ErisApiTransport={poll(){}};w.addEventListener('error',e=>errors.push(e.error?.stack||e.message));
 const group={id:'group',type:'group',name:'Arkadaşlar',members:[{user_id:'me',nickname:'Ben'}]},dm={id:'dm',type:'dm',members:[{user_id:'other',nickname:'Kişi'}]};
 let messages=[],poll=null,failCreate=false,failVote=false,holdCreate=false,resolveCreate;
 const makePoll=()=>({revision:0,question:'<img src=x> Ne yapalım?',multiple:true,options:[{id:0,text:'Oyun <script>',count:0},{id:1,text:'Sohbet',count:0}],my_choices:[],voter_count:0,is_closed:false,can_close:true,expires_at:new Date(Date.now()+86400000).toISOString()});
 w.ErisPlatform={conversations(){},getMe:async()=>({id:'me'}),getAccessToken:()=>'',messages:async()=>messages,messageHistory:async()=>({messages:structuredClone(messages),has_more:false}),editMessage:async()=>{},api:async(path,opts)=>{
  calls.push([path,opts]);if(path.startsWith('/conversations?'))return [group,dm];
  if(path==='/message-polls/group'&&opts?.method==='POST'){
   if(holdCreate)return await new Promise(r=>resolveCreate=r);if(failCreate)throw new Error('Yeniden dene');poll=makePoll();messages=[{id:10,conversation_id:'group',sender_id:'me',text:'[Anket] Soru',created_at:new Date().toISOString(),poll:structuredClone(poll)}];return structuredClone(messages[0]);
  }
  if(path.endsWith('/vote')){if(failVote)throw new Error('Oy kaydedilemedi');const choices=JSON.parse(opts.body).choices;if(JSON.stringify(choices)!==JSON.stringify(poll.my_choices))poll.revision++;poll.my_choices=choices;poll.voter_count=choices.length?1:0;poll.options.forEach(o=>o.count=choices.includes(o.id)?1:0);return structuredClone(poll)}
  if(path.endsWith('/close')){poll.is_closed=true;poll.can_close=false;poll.revision++;return structuredClone(poll)}
  if(path==='/message-polls/group/10')return structuredClone(poll);
  return {};
 }};
 w.eval(fs.readFileSync('frontend/lidya-i18n.js','utf8'));
 w.LidyaI18n.setLanguage('tr');
 w.eval(fs.readFileSync('frontend/dm-live.js','utf8'));await pause();await w.ErisChatDM.load();await w.ErisChatDM.open('dm','Kişi','K','other');assert(d.querySelector('[data-create-poll]').hidden);await w.ErisChatDM.open('group','Arkadaşlar','👥',null);assert(!d.querySelector('[data-create-poll]').hidden);
 d.querySelector('[data-create-poll]').click();let form=d.querySelector('[data-poll-create] form');assert.equal(form.querySelectorAll('[data-options] input').length,2);for(let i=0;i<8;i++)form.querySelector('[data-add-option]').click();assert.equal(form.querySelectorAll('[data-options] input').length,10);assert(form.querySelector('[data-add-option]').disabled);while(form.querySelectorAll('[data-options] input').length>2)form.querySelector('.dm-poll-option-editor button').click();
 form.elements.question.value='Soru';const options=form.querySelectorAll('[data-options] input');options[0].value='Oyun';options[1].value='Sohbet';form.elements.multiple.checked=true;form.elements.duration.value='86400';

 const beforeLanguage=calls.length;

 w.LidyaI18n.setLanguage('az');

 assert.equal(
   d.querySelector('[data-poll-create] h3').textContent,
   'Sorğu yarat'
 );

 assert.equal(
   form.querySelector('[data-poll-question-label]').textContent,
   'Sual'
 );

 assert.equal(
   form.querySelector('[data-add-option]').textContent,
   'Seçim əlavə et'
 );

 assert.equal(
   options[0].getAttribute('aria-label'),
   'Seçim 1'
 );

 assert.equal(
   options[1].getAttribute('aria-label'),
   'Seçim 2'
 );

 assert.equal(
   form.querySelector('[type=submit]').textContent,
   'Sorğunu göndər'
 );

 assert.equal(form.elements.question.value,'Soru');
 assert.equal(form.elements.question.maxLength,180);
 assert.equal(options[0].maxLength,80);
 assert.equal(options[0].value,'Oyun');
 assert.equal(options[1].value,'Sohbet');
 assert.equal(form.elements.multiple.checked,true);
 assert.equal(form.elements.duration.value,'86400');

 assert.equal(
   d.querySelector('[data-poll-create] form'),
   form
 );

 assert.equal(calls.length,beforeLanguage);

 w.LidyaI18n.setLanguage('tr');

 assert.equal(
   options[0].getAttribute('aria-label'),
   'Seçenek 1'
 );

 assert.equal(form.elements.question.value,'Soru');
 assert.equal(options[0].value,'Oyun');

 assert.equal(calls.length,beforeLanguage);

 console.log('PASS: AZ/TR poll creation and original form preservation');

failCreate=true;form.dispatchEvent(new w.Event('submit',{cancelable:true}));await pause();assert(d.querySelector('[data-status]').textContent.includes('Yeniden dene'));assert(!form.querySelector('[type=submit]').disabled);failCreate=false;form.dispatchEvent(new w.Event('submit',{cancelable:true}));await pause();assert.equal(d.querySelector('[data-poll-create]'),null);
 const requests=calls.filter(([p,o])=>p==='/message-polls/group'&&o?.method==='POST').map(([,o])=>JSON.parse(o.body));assert.equal(requests[0].request_key,requests[1].request_key);assert.equal(requests[1].duration_seconds,86400);assert.deepEqual(requests[1].options,['Oyun','Sohbet']);
 const row=()=>d.querySelector('.bubble[data-message-id="10"]'),voteForm=()=>row().querySelector('.dm-poll');assert.equal(row().querySelector('img'),null);assert.equal(voteForm().querySelector('h4').textContent,'<img src=x> Ne yapalım?');assert.equal(row().querySelector('script'),null);
 row().dispatchEvent(new w.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));assert(d.querySelector('[data-edit-selected]').disabled);assert(d.querySelector('[data-forward-selected]').disabled);d.querySelector('[data-clear-selected]').click();
 let input=voteForm().querySelector('input[value="0"]');input.checked=true;input.dispatchEvent(new w.Event('change'));

 const originalVoteForm=voteForm();
 const originalTitle=voteForm().querySelector('h4').textContent;
 const originalOptions=[...voteForm().querySelectorAll('label span')]
   .map(el=>el.textContent);

 const voteLanguageCalls=calls.length;

 w.LidyaI18n.setLanguage('az');

 assert.equal(
   voteForm().querySelector('[data-total]').textContent,
   '0 nəfər səs verdi'
 );

 assert.equal(
   voteForm().querySelector('[type=submit]').textContent,
   'Səsi yadda saxla'
 );

 assert(voteForm().textContent.includes(
   'Səsimi geri götür'
 ));

 assert(voteForm().textContent.includes(
   'Birdən çox seçim işarələnə bilər.'
 ));

 assert(voteForm().querySelector('input[value="0"]').checked);

 assert.equal(voteForm(),originalVoteForm);

 assert.equal(
   voteForm().querySelector('h4').textContent,
   originalTitle
 );

 assert.deepEqual(
   [...voteForm().querySelectorAll('label span')]
     .map(el=>el.textContent),
   originalOptions
 );

 assert.equal(calls.length,voteLanguageCalls);

 console.log('PASS: AZ vote controls and original pending selection');

 assert.equal(
   voteForm().querySelector('[data-poll-detail]').textContent,
   'Bitmə vaxtı: '+
     new w.Date(poll.expires_at).toLocaleString('az-AZ')
 );

 w.LidyaI18n.setLanguage('tr');

 assert.equal(
   voteForm().querySelector('[data-poll-detail]').textContent,
   'Bitiş: '+
     new w.Date(poll.expires_at).toLocaleString('tr-TR')
 );

 w.LidyaI18n.setLanguage('az');

 assert(voteForm().querySelector('input[value="0"]').checked);
 assert.equal(calls.length,voteLanguageCalls);

 console.log('PASS: Localized poll expiry and preserved pending vote');




 // Remote counts must preserve an unsubmitted choice.
 poll.options[1].count=2;poll.voter_count=2;poll.revision=1;w.dispatchEvent(new w.CustomEvent('erischat:event',{detail:{type:'dm_poll_updated',conversation_id:'group',message_id:10}}));await pause();assert(voteForm().querySelector('input[value="0"]').checked);assert.equal(voteForm().querySelector('[data-option-count="1"]').textContent,'2');assert.equal(
   voteForm().querySelector('[data-total]').textContent,
   '2 nəfər səs verdi'
 );

 assert.equal(voteForm(),originalVoteForm);

 assert(voteForm().querySelector('input[value="0"]').checked);

 const beforeVoteLanguage=calls.length;

 w.LidyaI18n.setLanguage('tr');

 assert.equal(
   voteForm().querySelector('[data-total]').textContent,
   '2 kişi oy verdi'
 );

 assert.equal(
   voteForm().querySelector('[type=submit]').textContent,
   'Oyu kaydet'
 );

 assert(voteForm().querySelector('input[value="0"]').checked);

 assert.equal(calls.length,beforeVoteLanguage);

 console.log('PASS: Live AZ/TR vote count and unsent choice preserved');

 poll.revision=0;poll.options[1].count=0;w.dispatchEvent(new w.CustomEvent('erischat:event',{detail:{type:'dm_poll_updated',conversation_id:'group',message_id:10}}));await pause();assert.equal(voteForm().querySelector('[data-option-count="1"]').textContent,'2');poll.revision=2;
 failVote=true;voteForm().dispatchEvent(new w.Event('submit',{cancelable:true}));await pause();assert(voteForm().querySelector('[data-poll-status]').textContent.includes('Oy kaydedilemedi'));assert(!voteForm().querySelector('[type=submit]').disabled);

 assert(
   [...voteForm().querySelectorAll('button')]
     .find(b=>b.textContent==='Oyumu kaldır').disabled
 );

 console.log('PASS: Failed vote preserves previously disabled controls');

failVote=false;voteForm().dispatchEvent(new w.Event('submit',{cancelable:true}));await pause();assert(voteForm().querySelector('input[value="0"]').checked);
 // Repeating the same vote must leave the form usable.
 voteForm().dispatchEvent(new w.Event('submit',{cancelable:true}));await pause();assert(!voteForm().querySelector('[type=submit]').disabled);
 [...voteForm().querySelectorAll('button')].find(b=>b.textContent==='Oyumu kaldır').click();await pause();assert.equal(voteForm().querySelectorAll('input:checked').length,0);
 const closeCalls=()=>calls.filter(
   ([path])=>path.endsWith('/close')
 ).length;

 const previousCloseCalls=closeCalls();

 [...voteForm().querySelectorAll('button')]
   .find(b=>b.textContent==='Anketi kapat').click();

 await pause();

 const confirmation=d.querySelector('.dm-vault-modal');

 assert(confirmation);

 const staleAccept=confirmation.querySelector('[data-yes]');
 const languageCalls=calls.length;

 w.LidyaI18n.setLanguage('az');

 assert.equal(
   confirmation.querySelector('p').textContent,
   'Sorğu bağlanacaq və yeni səslər qəbul edilməyəcək. Davam edilsin?'
 );

 assert.equal(calls.length,languageCalls);

 w.LidyaI18n.setLanguage('tr');

 await w.ErisChatDM.open('dm','Kişi','K','other');

 assert.equal(confirmation.isConnected,false);

 staleAccept.click();

 await pause();

 assert.equal(closeCalls(),previousCloseCalls);

 console.log('PASS: Old poll confirmation cannot close another chat poll');

 await w.ErisChatDM.open('group','Arkadaşlar','👥',null);

 [...voteForm().querySelectorAll('button')].find(b=>b.textContent==='Anketi kapat').click();await pause();d.querySelector('.dm-vault-modal [data-yes]').click();await pause();assert(voteForm().querySelector('[type=submit]').disabled);assert(voteForm().textContent.includes('Anket kapalı'));

 const closedCalls=calls.length;

 w.LidyaI18n.setLanguage('az');

 assert(voteForm().textContent.includes('Sorğu bağlıdır.'));
 assert(voteForm().querySelector('[type=submit]').disabled);

 assert([...voteForm().querySelectorAll('input')]
   .every(el=>el.disabled));

 assert.equal(calls.length,closedCalls);

 w.LidyaI18n.setLanguage('tr');

 assert(voteForm().textContent.includes('Anket kapalı.'));
 assert(voteForm().querySelector('[type=submit]').disabled);

 console.log('PASS: Closed poll remains blocked in both languages');

 const closedVoteCalls=calls.filter(
   ([path])=>path.endsWith('/vote')
 ).length;

 voteForm().dispatchEvent(new w.Event(
   'submit',{cancelable:true}
 ));

 await pause();

 assert.equal(
   calls.filter(([path])=>path.endsWith('/vote')).length,
   closedVoteCalls
 );

 console.log('PASS: Programmatic submission cannot vote on a closed poll');



poll.is_closed=false;poll.revision=0;w.dispatchEvent(new w.CustomEvent('erischat:event',{detail:{type:'dm_poll_updated',conversation_id:'group',message_id:10}}));await pause();assert(voteForm().querySelector('[type=submit]').disabled);
 d.querySelector('[data-create-poll]').click();

 const staleForm=d.querySelector('[data-poll-create] form');

 assert(staleForm);

 const createCalls=calls.filter(
   ([path,opts])=>path==='/message-polls/group'
     &&opts?.method==='POST'
 ).length;

 await w.ErisChatDM.open('dm','Kişi','K','other');

 assert.equal(d.querySelector('[data-poll-create]'),null);

 staleForm.dispatchEvent(new w.Event(
   'submit',{cancelable:true}
 ));

 await pause();

 assert.equal(
   calls.filter(([path,opts])=>
     path==='/message-polls/group'
     &&opts?.method==='POST'
   ).length,
   createCalls
 );

 console.log('PASS: Detached poll creation form cannot submit');


 await w.ErisChatDM.open('group','Arkadaşlar','👥',null);d.querySelector('[data-create-poll]').click();form=d.querySelector('[data-poll-create] form');form.elements.question.value='Yeni';form.querySelectorAll('[data-options] input').forEach((x,i)=>x.value='Seçenek '+i);holdCreate=true;form.dispatchEvent(new w.Event('submit',{cancelable:true}));await pause();w.dispatchEvent(new w.CustomEvent('erischat:auth',{detail:{state:'logged_out'}}));resolveCreate({id:99,conversation_id:'group',sender_id:'me',text:'Eski hesap',poll:makePoll()});await pause();assert.equal(d.querySelector('[data-poll-create]'),null);assert.equal(d.querySelector('[data-message-id="99"]'),null);assert.deepEqual(errors,[]);
 dom.window.close();console.log('PASS: group-only poll composer, option limits, stable retry key, safe labels, poll edit/forward guard, votes, unsent-choice preservation, repeat vote, clear/close, chat switch and logout');
})().catch(e=>{console.error(e);process.exit(1)});
