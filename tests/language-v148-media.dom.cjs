const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const tick=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r))};
function setup(){
 const dom=new JSDOM('<input id="file" type="file">',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document,input=d.querySelector('input'),calls=[],stopped=[];let fail=null,late=null;
 w.HTMLMediaElement.prototype.play=async()=>{};w.HTMLMediaElement.prototype.pause=()=>{};w.HTMLMediaElement.prototype.load=()=>{};
 Object.defineProperty(w.navigator,'mediaDevices',{value:{getUserMedia:async options=>{calls.push(JSON.parse(JSON.stringify(options)));if(fail)throw fail;if(late)return late;const facing=options.video.facingMode.ideal;const track={stop:()=>stopped.push(facing),getSettings:()=>({facingMode:facing})};return {getTracks:()=>[track],getVideoTracks:()=>[track]}}}});
 w.eval(fs.readFileSync('frontend/lidya-i18n.js','utf8'));w.LidyaI18n.setLanguage('az');w.eval(fs.readFileSync('frontend/social-media.js','utf8'));
 return {w,d,input,calls,stopped,api:w.ErisSocialMedia,tr:k=>w.LidyaI18n.t(k),setFail:e=>fail=e,setLate:p=>late=p,close:()=>{w.ErisSocialMedia.cancel(input);dom.window.close()}};
}
test('AZ/TR camera permissions, mode, native capture and late stream cleanup',async()=>{const h=setup();try{
 const {w,d,input,api,tr,calls,stopped}=h,q=s=>d.querySelector(s);api.choose(input,true);await tick();
 assert.equal(q('.eris-camera [data-status]').textContent,tr('Hazırsan çekim düğmesine dokun.'));assert.equal(q('[data-shutter]').getAttribute('aria-label'),tr('Fotoğraf çek'));assert.equal(calls[0].audio,false);assert.equal(calls[0].video.facingMode.ideal,'environment');
 w.LidyaI18n.setLanguage('tr');assert.equal(q('[data-status]').textContent,'Hazırsan çekim düğmesine dokun.');assert.equal(calls.length,1);
 q('[data-mode="video"]').click();await tick();assert.equal(calls[1].audio,true);assert.equal(q('[data-shutter]').getAttribute('aria-label'),'Video kaydet');assert.ok(stopped.length>=1);
 q('[data-flip]').click();await tick();assert.equal(calls[2].video.facingMode.ideal,'user');w.LidyaI18n.setLanguage('az');assert.equal(q('[data-lens]').textContent,tr('Ön kamera'));
 let native=0;input.click=()=>native++;q('[data-native]').click();await tick();assert.equal(native,1);assert.equal(input.accept,'video/*');assert.equal(input.getAttribute('capture'),'user');assert.equal(q('.eris-camera'),null);
 h.setFail(new w.DOMException('denied','NotAllowedError'));api.choose(input,true);await tick();assert.equal(q('[data-status]').textContent,tr('Kamera izni verilmedi. Uygulama izinlerinden kamerayı açıp tekrar dene.'));w.LidyaI18n.setLanguage('tr');assert.match(q('[data-status]').textContent,/Kamera izni verilmedi/);api.cancel(input);
 h.setFail(null);let finish;h.setLate(new Promise(r=>finish=r));api.choose(input,true);await tick();api.cancel(input);let cleaned=0;finish({getTracks:()=>[{stop:()=>cleaned++}]});await tick();assert.equal(cleaned,1);assert.equal(q('.eris-camera'),null);
 }finally{h.close()}});
test('AZ/TR shared validation retains file types, size and duration limits',async()=>{const h=setup();try{
 const {w,d,api,tr}=h;
 const rejected=async(file,limit,key,args=[])=>{let error;try{await api.validate(file,limit)}catch(e){error=e}assert.ok(error,'Expected media rejection');assert.equal(error.mediaKey,key);assert.deepEqual(Array.from(error.mediaArgs),args);assert.equal(error.message,w.LidyaI18n.format(key,args));return error};
 await rejected({type:'application/pdf',size:1},50,'JPG, PNG, WEBP, GIF, MP4 veya WEBM seç.');await rejected({type:'image/png',size:10*1024*1024+1},50,'Fotoğraf en fazla 10 MB olabilir.');await api.validate({type:'image/png',size:10*1024*1024},50);
 const err=await rejected({type:'video/mp4',size:51*1024*1024},50,'Video en fazla {0} MB olabilir.',[50]);await rejected({type:'video/mp4',size:81*1024*1024},80,'Video en fazla {0} MB olabilir.',[80]);
 const note=d.createElement('p');d.body.append(note);w.LidyaI18n.bindText(note,err.mediaKey,err.mediaArgs);w.LidyaI18n.setLanguage('tr');assert.equal(note.textContent,'Video en fazla 50 MB olabilir.');await rejected({type:'video/mp4',size:81*1024*1024},80,'Video en fazla {0} MB olabilir.',[80]);
 // Trigger actual metadata validation without decoding a real video in jsdom.
 let seconds=31,revoked=0;w.URL.createObjectURL=()=> 'blob:media-test';w.URL.revokeObjectURL=()=>revoked++;
 const create=d.createElement.bind(d);d.createElement=(tag,...args)=>{const el=create(tag,...args);if(tag==='video'){Object.defineProperty(el,'duration',{get:()=>seconds});Object.defineProperty(el,'src',{set:()=>queueMicrotask(()=>el.onloadedmetadata?.())});}return el};
 await rejected({type:'video/mp4',size:1},50,'Video en fazla 30 saniye olabilir.');seconds=30;await api.validate({type:'video/webm',size:1},80);assert.equal(revoked,2);
 }finally{h.close()}});
