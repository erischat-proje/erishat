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
  const calls=[],toasts=[];
  let tick,mediaCalls=0;

  const pause=()=>new Promise(r=>setTimeout(r,10));
  const q=s=>d.querySelector(s);

  let quota={
    remaining:9,
    daily_limit:10,
    initial_seconds:60,
    premium:false
  };

  let current=null;
  let now=Date.now();

  w.Date.now=()=>now;

  const tracks=['audio','video'].map(kind=>({
    kind,
    enabled:true,
    stopped:false,
    stop(){this.stopped=true}
  }));

  const stream={
    getTracks:()=>tracks
  };

  w.toast=text=>toasts.push(text);
  w.RTCPeerConnection=function(){};

  w.Audio=class{
    async play(){}
    pause(){}
  };

  Object.defineProperty(w.navigator,'mediaDevices',{
    configurable:true,
    value:{
      getUserMedia:async config=>{
        mediaCalls++;
        assert.equal(config.video.facingMode,'user');
        return stream;
      }
    }
  });

  w.ErisPlatform={
    getAccessToken:()=>'fixture-token',

    api:async(path,opts)=>{
      calls.push([path,opts]);

      if(path.includes('/status?mode='))
        return {quota,active_users:17};

      if(path==='/anonymous-calls/premium'){
        quota={
          remaining:20,
          daily_limit:20,
          initial_seconds:120,
          premium:true
        };

        return quota;
      }

      if(path==='/anonymous-calls/queue'){
        assert.deepEqual(
          JSON.parse(opts.body),
          {mode:'video'}
        );

        current={
          id:'anon-test',
          mode:'video',
          status:'active',
          initiator:false,
          ends_at:new Date(now+120000).toISOString()
        };

        return {
          quota,
          call:current,
          active_users:18
        };
      }

      if(path.includes('/events?after='))
        return {
          call:current,
          events:[],
          cursor:0,
          active_users:18
        };

      if(path.endsWith('/extend')){
        assert(JSON.parse(opts.body).request_key);

        current.ends_at=
          new Date(now+360000).toISOString();

        return {call:current,seconds:240};
      }

      if(path.endsWith('/profile-request'))
        return {};

      if(path.endsWith('/profile-response'))
        return {};

      if(path==='/anonymous-calls/cancel')
        return {};

      throw Error('Unexpected API: '+path);
    }
  };

  w.eval(fs.readFileSync(
    'frontend/lidya-i18n.js','utf8'
  ));

  w.LidyaI18n.setLanguage('tr');

  w.setInterval=fn=>{
    tick=fn;
    return 1;
  };

  w.eval(fs.readFileSync(
    'frontend/anonymous-calls.js','utf8'
  ));

  await w.ErisAnonymousCalls.open('video');

  const ui=q('.eris-anonymous');
  assert(ui);

  assert.equal(
    q('.anon-count').textContent,
    '17 çevrim içi'
  );

  assert.equal(
    q('.anon-quota').textContent,
    'Bugün 9/10 arama hakkı'
  );

  const standard=q('[data-standard]');
  const premium=q('[data-premium]');
  const asset=premium.querySelector('img');
  const assetSrc=asset.src;
  const before=calls.length;

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    q('.anon-title').textContent,
    'Anonim videozəng'
  );

  assert.equal(
    q('.anon-count').textContent,
    '17 onlayn'
  );

  assert.equal(
    q('.anon-quota').textContent,
    'Bu gün 9/10 zəng haqqı'
  );

  assert.equal(
    q('.anon-status').textContent,
    'Zəng paketini seç'
  );

  assert.equal(asset.src,assetSrc);
  assert.equal(premium.querySelector('img'),asset);

  assert.equal(calls.length,before);
  assert.equal(mediaCalls,0);

  console.log('PASS: AZ anonymous package and quota localization');

  premium.click();

  const modal=q('.anon-dialog');

  assert(modal);
  assert(modal.textContent.includes('500 Lidya'));

  modal.querySelector('[data-info]').click();

  const info=[...d.querySelectorAll('.anon-dialog')].at(-1);

  assert(info.textContent.includes('240 saniyə'));
  assert(info.textContent.includes('100 Lidya'));

  w.LidyaI18n.setLanguage('tr');

  assert(info.textContent.includes('240 saniye'));
  assert.equal(calls.length,before);

  info.querySelector('[data-yes]').click();
  modal.querySelector('[data-no]').click();

  await pause();

  assert.equal(calls.length,before);
  assert.equal(mediaCalls,0);

  console.log('PASS: Premium information and rejected purchase preserve balance');

  premium.click();
  q('.anon-dialog [data-yes]').click();

  await pause();

  assert.equal(
    calls.filter(([p])=>
      p==='/anonymous-calls/premium').length,
    1
  );

  assert.equal(standard.hidden,true);

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    q('.anon-quota').textContent,
    'Bu gün 20/20 zəng haqqı • Premium'
  );

  console.log('PASS: Premium quota updates and remains localized');

  premium.click();
  await pause();

  assert.equal(mediaCalls,1);

  assert.equal(
    q('.anon-status').textContent,
    'Zəhmət olmasa gözləyin, zəngə qoşulacaqsınız'
  );

  now+=4000;
  tick();
  await pause();

  assert.equal(
    w.ErisAnonymousCalls.isActive(),
    true
  );

  assert.equal(q('.anon-count').textContent,'18 onlayn');

  const mic=q('[data-mic]');
  const camera=q('[data-camera]');
  const self=q('.anon-self');

  assert.equal(self.srcObject,stream);
  assert.equal(q('[data-peer]').hidden,true);

  mic.click();
  camera.click();

  assert.equal(tracks[0].enabled,false);
  assert.equal(tracks[1].enabled,false);

  const liveCalls=calls.length;

  w.LidyaI18n.setLanguage('tr');

  assert.equal(
    mic.getAttribute('aria-label'),
    'Mikrofonu aç'
  );

  assert.equal(
    camera.getAttribute('aria-label'),
    'Kamerayı aç'
  );

  assert.equal(tracks[0].enabled,false);
  assert.equal(tracks[1].enabled,false);

  assert.equal(q('.anon-self'),self);
  assert.equal(calls.length,liveCalls);

  console.log('PASS: Anonymous media state and hidden identity preserved');

  w.LidyaI18n.setLanguage('az');

  q('[data-extend]').click();

  assert(q('.anon-dialog').textContent.includes('100 Lidya'));

  q('.anon-dialog [data-yes]').click();

  await pause();

  assert(toasts.includes(
    'Ortaq müddətə 240 saniyə əlavə edildi.'
  ));

  console.log('PASS: Localized extension with original request key');

  q('[data-request]').click();
  await pause();

  assert(toasts.includes('Profil sorğusu göndərildi.'));

  assert.equal(q('[data-peer]').hidden,true);

  current.profile_incoming=true;
  current.profile_status='pending';

  tick();
  await pause();

  const profileDialog=q('.anon-dialog');
  assert(profileDialog);

  assert(profileDialog.textContent.includes(
    'Qarşı tərəf profilinizə daxil olmaq istəyir.'
  ));

  w.LidyaI18n.setLanguage('tr');

  assert(profileDialog.textContent.includes(
    'Karşı taraf profilinize erişmek istedi'
  ));

  profileDialog.querySelector('[data-no]').click();

  await pause();

  const response=calls.find(([p])=>
    p.endsWith('/profile-response'));

  assert(response);

  assert.deepEqual(
    JSON.parse(response[1].body),
    {action:'reject'}
  );

  assert.equal(q('[data-peer]').hidden,true);

  console.log('PASS: Profile rejection and anonymous identity protection');

  await w.ErisAnonymousCalls.end();

  assert.equal(q('.eris-anonymous'),null);
  assert(tracks.every(t=>t.stopped));

  assert(calls.some(([p])=>
    p==='/anonymous-calls/cancel'));

  await w.ErisAnonymousCalls.open('voice');

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    q('.anon-title').textContent,
    'Anonim səsli zəng'
  );

  await w.ErisAnonymousCalls.end();

  console.log('PASS: Anonymous voice title and media cleanup');

  dom.window.close();
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
