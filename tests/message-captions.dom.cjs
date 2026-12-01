const {JSDOM}=require('jsdom'),fs=require('fs'),assert=require('node:assert/strict');
const wait=(ms=35)=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const dom=new JSDOM('<html><head></head><body><div id="messages"><div class="title">Mesajlar</div><div class="list"></div></div><div id="chat"><div class="chatHead"><div class="ava"></div><div class="grow"><b>Sohbet</b><small></small></div><button class="close">×</button></div><div class="chatBody"></div><div class="compose"><input id="chatInput"><button class="primary">Gönder</button></div></div></body></html>',{url:'https://eris.test',runScripts:'outside-only'});
 const w=dom.window,d=w.document,errors=[],uploads=[],polls=[];let picker,fail=true,hold=false,resolveUpload,latest=[],n=0;
 w.localStorage.setItem('token','fixture');w.toast=()=>{};w.ErisApiTransport={poll:(fn,ms)=>polls.push({fn,ms})};w.addEventListener('error',e=>errors.push(e.error?.stack||e.message));w.URL.createObjectURL=()=>`blob:caption-${++n}`;w.URL.revokeObjectURL=()=>{};w.HTMLMediaElement.prototype.pause=function(){};w.HTMLMediaElement.prototype.load=function(){};
 w.fetch=async()=>({ok:true,blob:async()=>new w.Blob(['photo'],{type:'image/png'}),headers:{get:()=>null}});
 const nativeClick=w.HTMLInputElement.prototype.click;w.HTMLInputElement.prototype.click=function(){if(this.type==='file')picker=this;else nativeClick.call(this)};
 const conversation={id:'dm',type:'dm',members:[{user_id:'peer',nickname:'Kişi'}]},caption='<img src=x>\nAçıklama 👋';
 const makeMessage=()=>({id:50,conversation_id:'dm',sender_id:'me',text:'[Fotoğraf]\n'+caption,caption,media_type:'image',media_name:'resim.png',media_url:'/messages/dm/50/media',created_at:new Date().toISOString()});
 w.ErisPlatform={conversations(){},getMe:async()=>({id:'me'}),getAccessToken:()=>'',messageMediaUrl:path=>path,messages:async()=>latest,messageHistory:async()=>({messages:structuredClone(latest),has_more:false}),api:async path=>{
  if(path.startsWith('/conversations?'))return [conversation];if(path.startsWith('/message-search?'))return {items:[{conversation,message:makeMessage()}],has_more:false};return {};
 },sendMessageMedia:async(id,file,type,seconds,text)=>{uploads.push({id,file,type,seconds,caption:text});if(fail)throw new Error('Gönderim hatası');if(hold)return new Promise(r=>resolveUpload=r);const m={...makeMessage(),id:51,caption:text,text:'[Fotoğraf]'+(text?'\n'+text:'')};latest=[m];return m}};
 w.eval(fs.readFileSync('frontend/lidya-i18n.js','utf8'));
 w.LidyaI18n.setLanguage('tr');
 w.eval(fs.readFileSync('frontend/dm-attachment-preview.js','utf8'));w.eval(fs.readFileSync('frontend/dm-live.js','utf8'));await wait();await w.ErisChatDM.load();await w.ErisChatDM.open('dm','Kişi','K','peer');await wait();
 function choose(seconds=0){d.querySelector('[data-dm-photo]').click();if(seconds){d.querySelector('[data-temp="'+seconds+'"]').click();d.querySelector('[data-source=gallery]').click()}else d.querySelector('[data-gallery]').click();Object.defineProperty(picker,'files',{value:[new w.File(['photo'],'resim.png',{type:'image/png'})]});picker.onchange()}
 const field=()=>d.querySelector('[data-preview-caption]'),send=()=>d.querySelector('[data-preview-send]');
 d.querySelector('#chatInput').value='Metin taslağı';choose();assert.equal(field().maxLength,1000);field().value='  '+caption+'  ';field().dispatchEvent(new w.Event('input'));assert(d.querySelector('[data-preview-caption-count]').textContent.includes(String(field().value.length)));const originalField=field();
 const originalCaption=field().value;
 const originalPreview=d.querySelector('[data-preview-art] img');
 const originalUrl=originalPreview.src;

 w.LidyaI18n.setLanguage('az');

 assert.equal(send().textContent,'Göndər');

 assert.equal(
   field().placeholder,
   'Bu fayl üçün açıqlama yaz…'
 );

 assert.equal(
   d.querySelector('[data-attachment-preview] h3').textContent,
   'Göndərmə önizləməsi'
 );

 assert.equal(
   d.querySelector('[data-preview-caption-title]').textContent,
   'Açıqlama (istəyə bağlı)'
 );

 assert.equal(field(),originalField);
 assert.equal(field().value,originalCaption);
 assert.equal(originalPreview.src,originalUrl);
 assert.equal(uploads.length,0);

 w.LidyaI18n.setLanguage('tr');

 assert.equal(send().textContent,'Gönder');
 assert.equal(field().value,originalCaption);
 assert.equal(uploads.length,0);

 console.log('PASS: AZ/TR preview switch preserves caption and file');

 send().click();await wait();assert.equal(uploads[0].caption,caption);assert.equal(field().value,'  '+caption+'  ');assert(!field().disabled);assert(d.querySelector('[data-status]').textContent.includes('Gönderim hatası'));
 fail=false;hold=true;send().click();send().click();await wait();assert.equal(uploads.length,2);assert(field().disabled);assert.equal(uploads[1].file,uploads[0].file);assert.equal(uploads[1].caption,caption);const m=makeMessage();latest=[m];resolveUpload(m);await wait();assert.equal(d.querySelector('[data-attachment-preview]'),null);assert.equal(d.querySelector('#chatInput').value,'Metin taslağı');const row=()=>d.querySelector('.bubble[data-message-id="50"]');assert.equal(row().querySelector('.dm-media-caption').textContent,caption);assert.equal(row().querySelector('.dm-media-caption img'),null);assert.equal(row().querySelector('.dm-media-caption script'),null);assert.equal(row().querySelectorAll('.dm-media-caption').length,1);
 // Metadata-only refresh changes text safely without replacing the photo player.
 const image=row().querySelector('.dm-inline-photo');latest=[{...m,caption:'Sunucudaki açıklama'}];await polls.find(p=>p.ms===8000).fn();await wait();assert.equal(row().querySelector('.dm-media-caption').textContent,'Sunucudaki açıklama');assert.equal(row().querySelector('.dm-inline-photo'),image);
 // Incoming forwarded media renders the caption from its realtime event.
 w.dispatchEvent(new w.CustomEvent('erischat:event',{detail:{type:'dm_message',conversation_id:'dm',message_id:60,sender_id:'peer',text:'[Video]\nİletilen <script>',caption:'İletilen <script>',forwarded:true,media_type:'video',created_at:new Date().toISOString()}}));await wait();assert.equal(d.querySelector('[data-message-id="60"] .dm-media-caption').textContent,'İletilen <script>');assert(d.querySelector('[data-message-id="60"] .dm-forward-label'));assert.equal(d.querySelector('[data-message-id="60"] script'),null);
 choose();field().value='x'.repeat(1001);send().click();await wait();assert.equal(uploads.length,2);assert(d.querySelector('[data-status]').textContent.includes('1000'));assert.equal(d.activeElement,field());d.querySelector('[data-preview-cancel]').click();
 // Temporary photo captions stay hidden and are discarded even if a script sets the field.
 choose(10);assert(d.querySelector('[data-preview-caption-label]').hidden);assert(field().disabled);field().value='Gönderilmemeli';hold=false;send().click();await wait();assert.equal(uploads.at(-1).caption,'');assert.equal(uploads.at(-1).seconds,10);
 // Search results show the matching media caption alongside the filename.
 d.querySelector('[data-open-global-search]').click();d.querySelector('[data-global-query]').value='Açıklama';d.querySelector('[data-global-form]').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait();assert(d.querySelector('.dm-star-card p').textContent.includes(caption));assert(d.querySelector('.dm-star-card p').textContent.includes('resim.png'));assert.equal(d.querySelector('.dm-star-card p img'),null);
 assert.deepEqual(errors,[]);dom.window.close();console.log('PASS: caption field/counter, send/retry preservation, pending lock, safe media rendering, player preservation, realtime forwarded caption, length guard, temporary-photo suppression, text draft and search excerpt');
 const tdom=new JSDOM('<html></html>',{url:'https://eris.test',runScripts:'outside-only'}),t=tdom.window,network=[];t.Headers=Headers;t.FormData=FormData;t.localStorage.setItem('token','fixture');t.fetch=async(url,options)=>{network.push(options);return {ok:true,json:async()=>({}),headers:new Headers()}};t.eval(fs.readFileSync('frontend/platform.js','utf8'));
 await t.ErisPlatform.sendMessageMedia('dm',new File(['x'],'a.pdf',{type:'application/pdf'}),'document',0,caption);assert.equal(network[0].body.get('caption'),caption);assert.equal(network[0].body.get('media_type'),'document');await t.ErisPlatform.sendMessageMedia('dm',new File(['x'],'a.pdf',{type:'application/pdf'}),'document',0);assert.equal(network[1].body.get('caption'),null);tdom.window.close();console.log('PASS: actual multipart transport includes caption and keeps legacy no-caption requests compatible');
})().catch(e=>{console.error(e);process.exit(1)});
