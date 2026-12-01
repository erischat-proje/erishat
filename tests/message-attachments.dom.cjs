const {JSDOM}=require('jsdom'),fs=require('fs'),assert=require('node:assert/strict');
const pause=()=>new Promise(r=>setTimeout(r,25)),date=new Date().toISOString();
(async()=>{
 const dom=new JSDOM('<html><head></head><body><div id="messages"><div class="title">Mesajlar</div><div class="list"></div></div><div id="chat"><div class="chatHead"><span class="ava"></span><b>Sohbet</b><small></small></div><div class="chatBody"></div><div class="compose"><input id="chatInput"><button class="primary">Gönder</button></div></div></body></html>',{url:'https://eris.test/',runScripts:'outside-only'});
 const w=dom.window,errors=[],requests=[],revoked=[],downloads=[],uploads=[],toasts=[];let lastPicker,uploadResolve,delayUpload=false,counter=0,responseBody='bytes';
 w.addEventListener('error',e=>errors.push(e.error?.stack||e.message));w.localStorage.setItem('token','fixture');w.toast=t=>toasts.push(t);w.ErisApiTransport={poll(){}};w.HTMLMediaElement.prototype.pause=function(){};w.HTMLMediaElement.prototype.load=function(){};
 w.URL.createObjectURL=()=>`blob:fixture-${++counter}`;w.URL.revokeObjectURL=url=>revoked.push(url);w.HTMLAnchorElement.prototype.click=function(){downloads.push(this.download)};
 const originalInputClick=w.HTMLInputElement.prototype.click;w.HTMLInputElement.prototype.click=function(){if(this.type==='file')lastPicker=this;else originalInputClick.call(this)};
 w.fetch=async(url,options)=>{requests.push({url,options});return {ok:true,blob:async()=>new w.Blob([responseBody]),headers:{get:()=>null}}};
 const media=(id,type,name)=>({id,conversation_id:'dm',sender_id:'peer',sender_nickname:'Arkadaş',text:'['+type+']',created_at:date,media_type:type,media_name:name,media_size:4096,media_url:'/messages/dm/'+id+'/media'});
 const doc=media(10,'document','rapor <img src=x>.pdf'),video=media(11,'video','video.mp4'),image=media(13,'image','resim.png'),voice=media(14,'voice','ses.webm');
 let latest=[doc,video],sharedCalls=[];
 w.ErisPlatform={conversations(){},getMe:async()=>({id:'me'}),getAccessToken:()=> 'fixture',messageMediaUrl:path=>'https://eris.test/v1'+path,messages:async()=>latest,
  api:async path=>path.startsWith('/conversations?')?[{id:'dm',type:'dm',members:[{user_id:'peer',nickname:'Arkadaş'}]},{id:'other',type:'dm',members:[{user_id:'otherUser',nickname:'Diğer'}]}]:{},
  messageHistory:async id=>({messages:id==='dm'?latest:[],has_more:false}),
  sendMessageMedia:async(id,file,type,seconds)=>{uploads.push({id,file,type,seconds});const result=media(30,type,file.name);result.sender_id='me';if(delayUpload)return new Promise(resolve=>{uploadResolve=()=>{latest.push(result);resolve(result)}});latest.push(result);return result},
  sharedMessages:async(id,kind,q,before)=>{sharedCalls.push({id,kind,q,before});return {messages:q?[doc]:kind==='video'?[video]:kind==='document'?[doc]:kind==='image'?[image]:kind==='voice'?[voice]:[doc,video,image,voice],has_more:kind==='document'&&!before,next_before:kind==='document'&&!before?10:null}}
 };
 w.eval(fs.readFileSync('frontend/lidya-i18n.js','utf8'));
 w.LidyaI18n.setLanguage('tr');
 w.eval(fs.readFileSync('frontend/dm-attachment-preview.js','utf8'));w.eval(fs.readFileSync('frontend/dm-live.js','utf8'));await pause();await w.ErisChatDM.load();await w.ErisChatDM.open('dm','Arkadaş','A','peer');await pause();
 const row=id=>w.document.querySelector('.bubble[data-message-id="'+id+'"]'),panel=()=>w.document.querySelector('[data-shared-panel]');
 assert.equal(row(10).querySelector('.dm-document-message b').textContent,doc.media_name);assert.equal(row(10).querySelector('img'),null);
 row(10).querySelector('button').click();await pause();assert.deepEqual(downloads,[doc.media_name]);assert.equal(requests.at(-1).options.headers.Authorization,'Bearer fixture');
 const nativeCalls=[],nativeChunks=[];responseBody='x'.repeat(150000);w.ErisChatAndroid={beginDocument:(name,size)=>{nativeCalls.push(['begin',name,size]);return 'native-1'},appendDocument:(id,data)=>{nativeChunks.push(Buffer.from(data,'base64'));return true},finishDocument:id=>nativeCalls.push(['finish',id]),abortDocument:id=>nativeCalls.push(['abort',id])};
 row(10).querySelector('button').click();

 const deadline=Date.now()+5000;

 while(!nativeCalls.some(c=>c[0]==='finish')
       &&Date.now()<deadline){
   await pause();
 }

 assert(
   nativeCalls.some(c=>c[0]==='finish'),
   'Native document transfer did not complete'
 );

 assert.equal(nativeCalls[0][2],150000);assert.equal(nativeChunks.length,3);assert.equal(Buffer.concat(nativeChunks).length,150000);assert(nativeCalls.some(c=>c[0]==='finish'));assert.equal(downloads.length,1);w.dispatchEvent(new w.CustomEvent('erischat:document-saved',{detail:{id:'native-1',saved:true}}));assert(toasts.includes('Belge kaydedildi.'));
 w.ErisChatAndroid={cameraVersion:()=>"3"};row(10).querySelector('button').click();await pause();assert(toasts.some(t=>t.includes('APK sürümünü güncelleyin')));assert.equal(downloads.length,1);delete w.ErisChatAndroid;responseBody='bytes';
 row(11).querySelector('button').click();await pause();assert(row(11).querySelector('video').src.startsWith('blob:fixture-'));assert.equal(row(11).querySelector('video').controls,true);
 w.document.querySelector('[data-shared-messages]').click();await pause();assert(panel());assert.equal(panel().querySelectorAll('.dm-shared-item').length,4);assert.equal(panel().querySelector('.dm-shared-info img'),null);assert(requests.some(r=>r.url.includes('thumbnail=1')));
 const archivePanel=panel();
 const originalCard=panel().querySelector('.dm-shared-item');
 const originalName=originalCard.querySelector('.dm-shared-info b').textContent;
 const originalCalls=sharedCalls.length;

 w.LidyaI18n.setLanguage('az');

 assert.equal(
   panel().querySelector('header small').textContent,
   'SÖHBƏT ARXİVİ'
 );

 assert.equal(
   panel().querySelector('[data-kind="all"]').textContent,
   'Hamısı'
 );

 assert.equal(
   panel().querySelector('[data-kind="image"]').textContent,
   'Fotoşəkil'
 );

 assert.equal(
   panel().querySelector('[data-kind="voice"]').textContent,
   'Səs'
 );

 assert.equal(
   panel().querySelector('[data-kind="document"]').textContent,
   'Sənəd'
 );

 assert.equal(
   panel().querySelector('[data-more]').textContent,
   'Daha köhnə paylaşımlar'
 );

 assert.equal(
   panel().querySelector('nav').getAttribute('aria-label'),
   'Fayl növü'
 );

 assert.equal(panel(),archivePanel);
 assert.equal(panel().querySelector('.dm-shared-item'),originalCard);
 assert.equal(originalCard.querySelector('.dm-shared-info b').textContent,originalName);
 assert.equal(sharedCalls.length,originalCalls);

 w.LidyaI18n.setLanguage('tr');

 assert.equal(
   panel().querySelector('[data-kind="all"]').textContent,
   'Tümü'
 );

 assert.equal(sharedCalls.length,originalCalls);

 console.log('PASS: AZ archive filters and existing media preserved');

 panel().querySelector('[data-kind="video"]').click();await pause();assert.equal(panel().querySelectorAll('.dm-shared-item').length,1);assert.equal(sharedCalls.at(-1).kind,'video');panel().querySelector('.dm-shared-actions button').click();await pause();const url=panel().querySelector('video').src;assert(url.startsWith('blob:fixture-'));
 panel().querySelector('[data-kind="document"]').click();await pause();assert(revoked.includes(url));assert.equal(panel().querySelector('[data-more]').hidden,false);panel().querySelector('[data-more]').click();await pause();assert.equal(sharedCalls.at(-1).before,10);
 let form=panel().querySelector('form');form.elements.q.value='rapor';

 form.elements.q.dispatchEvent(new w.Event('input'));

 w.LidyaI18n.setLanguage('az');

 assert.equal(
   panel().querySelector('[data-kind="document"]')
     .getAttribute('aria-selected'),
   'true'
 );

 assert.equal(form.elements.q.value,'rapor');

 assert.equal(
   panel().querySelector('[data-status]').textContent,
   w.LidyaI18n.t('Aramak için Ara düğmesine dokun.')
 );

 w.LidyaI18n.setLanguage('tr');

 assert.equal(form.elements.q.value,'rapor');

 console.log('PASS: Archive query and selected category survive language switching');

 form.dispatchEvent(new w.Event('submit',{cancelable:true}));await pause();assert.equal(sharedCalls.at(-1).q,'rapor');assert(panel().textContent.includes(doc.media_name));assert.equal(panel().querySelector('.dm-shared-info img'),null);panel().dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(panel(),null);
 // File picker is bound to the person whose composer opened it.
 w.document.querySelector('[data-dm-photo]').click();assert(w.document.querySelector('[data-video]'));w.document.querySelector('[data-document]').click();assert(lastPicker.accept.includes('.pdf'));const stalePicker=lastPicker;
 await w.ErisChatDM.open('other','Diğer','D','otherUser');Object.defineProperty(stalePicker,'files',{value:[new w.File(['pdf'],'a.pdf',{type:'application/pdf'})]});stalePicker.onchange();assert.equal(uploads.length,0);assert(toasts.some(t=>t.includes('Sohbet değişti')));
 await w.ErisChatDM.open('dm','Arkadaş','A','peer');w.document.querySelector('[data-dm-photo]').click();w.document.querySelector('[data-video]').click();assert.equal(lastPicker.accept,'video/mp4,video/webm');
 delayUpload=true;Object.defineProperty(lastPicker,'files',{value:[new w.File(['video'],'an.mp4',{type:'video/mp4'})]});lastPicker.onchange();await pause();assert.equal(uploads.length,0);assert(w.document.querySelector('[data-attachment-preview]'));w.document.querySelector('[data-preview-send]').click();await pause();assert.equal(uploads[0].type,'video');assert.equal(w.document.querySelector('[data-upload-status]').hidden,false);
 await w.ErisChatDM.open('other','Diğer','D','otherUser');uploadResolve();await pause();assert.equal(row(30),null);assert.equal(w.document.querySelector('[data-upload-status]').hidden,true);
 await w.ErisChatDM.open('dm','Arkadaş','A','peer');assert(row(30));w.document.querySelector('[data-dm-photo]').click();w.document.querySelector('[data-document]').click();const huge=new w.File(['x'],'buyuk.pdf',{type:'application/pdf'});Object.defineProperty(huge,'size',{value:21*1024*1024});Object.defineProperty(lastPicker,'files',{value:[huge]});lastPicker.onchange();assert.equal(uploads.length,1);assert(toasts.some(t=>t.includes('20 MB')));
 w.document.querySelector('[data-shared-messages]').click();await pause();w.dispatchEvent(new w.CustomEvent('erischat:auth',{detail:{state:'logged_out'}}));assert.equal(panel(),null);assert.deepEqual(errors,[]);dom.window.close();
 console.log('PASS: document download, safe names, authenticated video, gallery tabs/search/paging/thumbs, URL cleanup, stale picker, upload routing/status/size, logout');
 // Transport retains multipart content and vault access for gallery requests.
 const tdom=new JSDOM('<html></html>',{url:'https://eris.test',runScripts:'outside-only'}),t=tdom.window,network=[];t.Headers=Headers;t.FormData=FormData;t.localStorage.setItem('token','fixture');t.ErisChatDMVaultToken='vault';t.fetch=async(url,options)=>{network.push({url,options});return {ok:true,json:async()=>({}),headers:new Headers()}};t.eval(fs.readFileSync('frontend/platform.js','utf8'));
 await t.ErisPlatform.sharedMessages('dm','document','rapor',10);await t.ErisPlatform.sendMessageMedia('dm',new File(['x'],'a.pdf',{type:'application/pdf'}),'document',0);assert(network[0].url.includes('/shared?kind=document&q=rapor&before=10'));assert.equal(network[0].options.headers.get('X-Eris-DM-Vault'),'vault');assert.equal(network[1].options.body.get('media_type'),'document');assert.equal(network[1].options.timeout,120000);tdom.window.close();console.log('PASS: gallery and document upload transport');
})().catch(e=>{console.error(e);process.exit(1)});
