const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const read=name=>fs.readFileSync('frontend/'+name,'utf8');
const tick=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};
function setup(){
 const dom=new JSDOM('<article id="post"></article>',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document,card=d.querySelector('#post');
 let session='first',fail=false;
 const calls=[],reports=[];
 const row={id:11,user_id:'user-11',nickname:'Kullanıcı',body:'İlk yorumu sen yaz.',is_mine:true,is_pinned:true,like_count:2,reply_count:1};
 const child={id:12,user_id:'user-12',nickname:'Yanıtla',body:'Yorumlar',parent_id:11,like_count:0};
 w.ErisPlatform={getAccessToken:()=>session,api:async(path,opt={})=>{
  calls.push({path,method:opt.method||'GET',body:opt.body?JSON.parse(opt.body):null});
  if(path.includes('/engagement'))return {like_count:3,comment_count:2,liked_by_me:false};
  if(path.includes('/comments?')){if(fail)throw Error('Sunucu ham hata');return {items:path.includes('parent_id=')?[child]:[row],has_more:false,next_cursor:null};}
  if(path.endsWith('/comments/11')&&opt.method==='PATCH')return {...row,body:JSON.parse(opt.body).body};
  if(path.endsWith('/comments')&&opt.method==='POST')return {id:13,parent_id:11};
  if(path.endsWith('/like'))return {liked_by_me:true,like_count:3,comment_count:2};
  return row;
 }};
 w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');
 w.eval(read('explore-comments.js'));
 w.ErisExploreComments.attach(card,{id:8,is_mine:true,like_count:3,comment_count:2},{report:r=>reports.push(r.id),confirmDelete:async()=>false});
 const q=s=>card.querySelector(s),click=s=>{assert.ok(q(s),s);q(s).click();},tr=k=>w.LidyaI18n.t(k);
 return {dom,w,d,card,q,click,tr,calls,reports,row,setFail:x=>fail=x,logout:()=>{session='';}};
}
test('AZ/TR comments preserve raw text, reply and edit drafts, filter and request contract',async()=>{
 const h=setup(),{w,q,click,tr,calls}=h;
 try{
  click('[data-comments-button]');await tick();
  assert.equal(q('.ec-comment-toolbar strong').textContent,'Şərhlər');
  assert.equal(q('.ec-comment-name').textContent,'Kullanıcı');
  assert.equal(q('.ec-comment-content p').textContent,'İlk yorumu sen yaz.');
  assert.equal(q('[data-thread-toggle]').textContent,w.LidyaI18n.format('Yanıtlar ({0})',[1]));
  click('[data-thread-toggle]');await tick();
  assert.equal(q('.ec-thread .ec-comment-name').textContent,'Yanıtla');
  assert.equal(q('.ec-thread .ec-comment-content p').textContent,'Yorumlar');
  const input=q('textarea');input.value='Yorumlar';
  q('.ec-comment-controls button:nth-child(2)').click();
  assert.equal(q('[data-comment-mode] span').textContent,w.LidyaI18n.format('{0} kullanıcısına yanıt',['Kullanıcı']));
  const n=calls.length;w.LidyaI18n.setLanguage('tr');
  assert.equal(input.value,'Yorumlar');assert.equal(calls.length,n);
  assert.equal(q('[data-comment-mode] span').textContent,'Kullanıcı kullanıcısına yanıt');
  assert.equal(q('.ec-comment-content p').textContent,'İlk yorumu sen yaz.');
  w.LidyaI18n.setLanguage('az');
  q('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
  assert.deepEqual(calls.find(x=>x.method==='POST'&&x.path.endsWith('/comments')).body,{body:'Yorumlar',parent_id:11});
  input.value='Taslak';
  const edit=[...h.card.querySelectorAll('.ec-comment-menu button')].find(x=>x.textContent===tr('Düzenle'));assert.ok(edit);edit.click();
  assert.equal(input.value,'İlk yorumu sen yaz.');
  w.LidyaI18n.setLanguage('tr');assert.equal(q('form button[type=submit]').textContent,'Değişikliği kaydet');
  q('[data-comment-mode] button').click();assert.equal(input.value,'Taslak');
  q('[data-comment-order]').value='oldest';q('[data-comment-order]').dispatchEvent(new w.Event('change'));await tick();
  assert.ok(calls.some(x=>x.path.includes('order=oldest')));
  assert.equal(q('textarea').value,'Taslak');
 }finally{h.dom.window.close();}
});
test('comment error retry and language change retain server text and block requests after logout',async()=>{
 const h=setup(),{w,q,click,calls}=h;
 try{
  h.setFail(true);click('[data-comments-button]');await tick();
  assert.match(q('[data-comment-status]').textContent,/Sunucu ham hata/);
  const retry=q('[data-comment-status] button');assert.equal(retry.textContent,w.LidyaI18n.t('Yorumları yeniden dene'));
  const n=calls.length;w.LidyaI18n.setLanguage('tr');assert.equal(retry.textContent,'Yorumları yeniden dene');assert.equal(calls.length,n);
  h.setFail(false);retry.click();await tick();assert.ok(q('[data-comment-id="11"]'));
  h.logout();const before=calls.length;click('[data-like]');await tick();assert.equal(calls.length,before);
 }finally{h.dom.window.close();}
});
