const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM('<html><body></body></html>',{
    url:'https://eris.test',
    runScripts:'outside-only',
    pretendToBeVisual:true
  });

  const w=dom.window,d=w.document;
  const calls=[];
  let pollTick;
  let mediaCalls=0;
  let inboxLoads=0;

  const pause=()=>new Promise(r=>setTimeout(r,0));

  const makeCall=(id,kind)=>({
    id,kind,
    status:'ringing',
    incoming:true,
    peer_id:'peer',
    peer_name:'<img src=x> Sesli ara',
    conversation_id:'dm'
  });

  let nextCall=makeCall('video-call','video');

  w.toast=()=>{};

  w.ErisApiTransport={
    poll(fn){pollTick=fn}
  };

  w.ErisChatDM={
    load(){inboxLoads++}
  };

  Object.defineProperty(w.navigator,'mediaDevices',{
    configurable:true,
    value:{
      getUserMedia:async()=>{
        mediaCalls++;
        throw new Error('Unexpected media access');
      }
    }
  });

  w.ErisPlatform={
    getAccessToken:()=>'fixture-token',

    api:async(path,opts)=>{
      calls.push([path,opts]);

      if(path==='/calls/active'){
        const result=nextCall||{};
        nextCall=null;
        return result;
      }

      if(path.endsWith('/respond')){
        return {
          status:JSON.parse(opts.body).action
        };
      }

      throw new Error('Unexpected API path: '+path);
    }
  };

  w.eval(fs.readFileSync(
    'frontend/lidya-i18n.js','utf8'
  ));

  w.LidyaI18n.setLanguage('tr');

  w.eval(fs.readFileSync(
    'frontend/dm-calls.js','utf8'
  ));

  await pollTick();

  const ui=d.querySelector('.eris-call');
  assert(ui);

  assert.equal(
    ui.querySelector('.call-status').textContent,
    'Gelen görüntülü arama'
  );

  assert.equal(
    ui.querySelector('.call-name').textContent,
    '<img src=x> Sesli ara'
  );

  assert.equal(
    ui.querySelector('.call-name img'),
    null
  );

  assert.equal(
    ui.querySelector('.call-incoming').hidden,
    false
  );

  assert.equal(
    ui.querySelector('.call-actions').hidden,
    true
  );

  const camera=ui.querySelector('[data-incoming-camera]');
  const accept=ui.querySelector('[data-accept]');
  const reject=ui.querySelector('[data-reject]');
  const unavailable=ui.querySelector('[data-unavailable]');
  const avatar=ui.querySelector('.call-avatar');

  assert.equal(camera.hidden,false);

  const beforeLanguage=calls.length;

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    ui.querySelector('.call-status').textContent,
    'Gələn videozəng'
  );

  assert.equal(
    ui.getAttribute('aria-label'),
    'Zəng ekranı'
  );

  assert.equal(accept.textContent,'☎ Qəbul et');
  assert.equal(reject.textContent,'☎ Rədd et');
  assert.equal(unavailable.textContent,'Məşğulam');

  assert.equal(camera.textContent,'Kameramı söndür');

  assert.equal(
    ui.querySelector('.call-avatar'),
    avatar
  );

  assert.equal(
    ui.querySelector('.call-name').textContent,
    '<img src=x> Sesli ara'
  );

  assert.equal(calls.length,beforeLanguage);
  assert.equal(mediaCalls,0);

  console.log('PASS: Incoming video call live AZ localization');

  camera.click();

  assert.equal(camera.textContent,'Kameramı aç');
  assert.equal(camera.getAttribute('aria-pressed'),'false');

  w.LidyaI18n.setLanguage('tr');

  assert.equal(camera.textContent,'Kameramı aç');

  assert.equal(
    ui.querySelector('.call-status').textContent,
    'Gelen görüntülü arama'
  );

  assert.equal(accept.textContent,'☎ Kabul et');

  assert.equal(camera.getAttribute('aria-pressed'),'false');

  assert.equal(calls.length,beforeLanguage);
  assert.equal(mediaCalls,0);

  console.log('PASS: Camera preference survives language change');

  w.LidyaI18n.setLanguage('az');

  reject.click();
  await pause();

  assert.equal(d.querySelector('.eris-call'),null);

  const rejected=calls.find(([path])=>
    path==='/calls/video-call/respond'
  );

  assert(rejected);
  assert.equal(rejected[1].method,'POST');

  assert.deepEqual(
    JSON.parse(rejected[1].body),
    {action:'reject'}
  );

  assert.equal(mediaCalls,0);
  assert.equal(inboxLoads,1);

  console.log('PASS: Localized reject preserves original API action');

  nextCall=makeCall('voice-call','voice');

  await pollTick();

  const voiceUI=d.querySelector('.eris-call');

  assert(voiceUI);

  assert.equal(
    voiceUI.querySelector('.call-status').textContent,
    'Gələn səsli zəng'
  );

  assert.equal(
    voiceUI.querySelector('[data-incoming-camera]').hidden,
    true
  );

  voiceUI.querySelector('[data-unavailable]').click();
  await pause();

  const busy=calls.find(([path])=>
    path==='/calls/voice-call/respond'
  );

  assert(busy);

  assert.deepEqual(
    JSON.parse(busy[1].body),
    {action:'unavailable'}
  );

  assert.equal(d.querySelector('.eris-call'),null);
  assert.equal(mediaCalls,0);
  assert.equal(inboxLoads,2);

  console.log('PASS: Incoming voice call and unavailable action');

  dom.window.close();
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
