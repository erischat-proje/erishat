const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body>
      <div id="chat">
        <div class="chatHead">
          <div class="grow"><b>Kişi</b></div>
          <button class="close">×</button>
        </div>
      </div>
    </body></html>
  `,{
    url:'https://eris.test',
    runScripts:'outside-only'
  });

  const w=dom.window,d=w.document;
  const calls=[],toasts=[];
  let mediaCalls=0;
  let cid='dm';

  const pause=()=>new Promise(r=>setTimeout(r,0));

  w.toast=text=>toasts.push(text);
  w.ErisApiTransport={poll(){}};

  w.RTCPeerConnection=function(){};

  Object.defineProperty(w.navigator,'mediaDevices',{
    configurable:true,
    value:{
      getUserMedia:async()=>{
        mediaCalls++;
        throw new Error('Unexpected media access');
      }
    }
  });

  w.ErisChatDM={activeId:()=>cid};

  w.ErisPlatform={
    getAccessToken:()=>'',
    getMe:async()=>({id:'me'}),
    conversation:async id=>({
      id,type:'dm',
      members:[
        {user_id:'me'},
        {user_id:'peer'}
      ]
    }),
    api:async(path,opts)=>{
      calls.push([path,opts]);
      throw new Error('Sunucu test hatası');
    }
  };

  w.eval(fs.readFileSync(
    'frontend/lidya-i18n.js','utf8'
  ));

  w.LidyaI18n.setLanguage('tr');

  w.eval(fs.readFileSync(
    'frontend/dm-calls.js','utf8'
  ));

  w.ErisCalls.syncChat();
  await pause();

  const voice=d.querySelector('[data-voice]');
  const video=d.querySelector('[data-video]');
  const svg=voice.querySelector('svg');

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    voice.getAttribute('aria-label'),
    'Səsli zəng et'
  );

  assert.equal(
    video.getAttribute('title'),
    'Videozəng et'
  );

  assert.equal(voice.querySelector('svg'),svg);
  assert.equal(calls.length,0);

  console.log('PASS: AZ call controls preserve SVG icons');

  const pending=w.ErisCalls.start('voice');

  const modal=d.querySelector('.eris-call-consent');
  assert(modal);

  assert.equal(
    modal.querySelector('h2').textContent,
    'Zəngi başlat'
  );

  assert.equal(
    modal.querySelector('[data-call-fee-kind]').textContent,
    'Səsli zəng üçün'
  );

  const coin=modal.querySelector('strong img');

  assert(coin);
  assert.equal(
    modal.querySelector('strong').textContent.trim(),
    '40'
  );

  assert(modal.textContent.includes('20 Lidya'));
  assert(modal.textContent.includes('40 Lidya'));

  w.LidyaI18n.setLanguage('tr');

  assert.equal(
    modal.querySelector('h2').textContent,
    'Aramayı başlat'
  );

  assert.equal(
    modal.querySelector('[data-call-fee-kind]').textContent,
    'Sesli arama için'
  );

  assert.equal(
    modal.querySelector('strong img'),coin
  );

  assert.equal(calls.length,0);
  assert.equal(mediaCalls,0);

  console.log('PASS: Live AZ/TR fee consent preserves amounts and coin');

  modal.querySelector('.decline').click();
  await pending;

  assert(!modal.isConnected);
  assert.equal(calls.length,0);
  assert.equal(mediaCalls,0);

  console.log('PASS: Rejected consent cannot start a call');

  w.LidyaI18n.setLanguage('az');

  const accepted=w.ErisCalls.start('video');

  const second=d.querySelector('.eris-call-consent');

  assert.equal(
    second.querySelector('[data-call-fee-kind]').textContent,
    'Videozəng üçün'
  );

  second.querySelector('.agree').click();
  await accepted;

  assert.equal(calls.length,1);
  assert.equal(calls[0][0],'/calls');
  assert.equal(calls[0][1].method,'POST');

  assert.deepEqual(JSON.parse(calls[0][1].body),{
    conversation_id:'dm',
    target_id:'peer',
    kind:'video'
  });

  assert(toasts.includes('Sunucu test hatası'));
  assert.equal(mediaCalls,0);

  console.log('PASS: Original call API payload and raw error preserved');

  cid=null;

  await w.ErisCalls.start('voice');

  assert(toasts.includes('Şəxsi söhbət açın.'));
  assert.equal(calls.length,1);

  console.log('PASS: Localized missing conversation guard');

  dom.window.close();
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
