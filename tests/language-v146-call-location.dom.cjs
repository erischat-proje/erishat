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
  const calls=[],toasts=[],locations=[];
  let geoCalls=0,mediaCalls=0,tick;
  let hidden=true,allowLocation=false;
  let privacyLoads=0,current=null;
  let now=Date.now();

  const q=s=>d.querySelector(s);
  const pause=()=>new Promise(r=>setTimeout(r,10));

  let quota={
    remaining:9,
    daily_limit:10,
    initial_seconds:60,
    premium:false
  };

  const tracks=['audio','video'].map(kind=>({
    kind,enabled:true,stopped:false,
    stop(){this.stopped=true}
  }));

  w.Date.now=()=>now;

  w.toast=t=>toasts.push(t);
  w.RTCPeerConnection=function(){};
  w.Audio=class{
    async play(){}
    pause(){}
  };

  w.ErisPrivacy={load(){privacyLoads++}};

  Object.defineProperty(w.navigator,'geolocation',{
    configurable:true,
    value:{
      getCurrentPosition(ok,fail){
        geoCalls++;

        if(!allowLocation)return fail();

        ok({coords:{
          latitude:10,
          longitude:20
        }});
      }
    }
  });

  Object.defineProperty(w.navigator,'mediaDevices',{
    configurable:true,
    value:{
      async getUserMedia(config){
        mediaCalls++;
        assert.equal(config.video.facingMode,'user');
        return {getTracks:()=>tracks};
      }
    }
  });

  w.ErisPlatform={
    getAccessToken:()=>'fixture-token',

    async setLocation(value){
      locations.push(value);
    },

    async api(path,opts){
      calls.push([path,opts]);

      if(path.includes('/status?mode=')){
        return {
          quota,
          radius_km:30,
          active_users:17,
          location_required:!locations.length,
          location_hidden:hidden
        };
      }

      if(path.endsWith('/premium')){
        quota={
          remaining:20,
          daily_limit:20,
          initial_seconds:120,
          premium:true
        };

        return quota;
      }

      if(path.endsWith('/queue')){
        assert.deepEqual(
          JSON.parse(opts.body),
          {mode:'video'}
        );

        current={
          id:'loc-test',
          mode:'video',
          status:'active',
          initiator:false,
          ends_at:new Date(now+120000).toISOString()
        };

        return {quota,call:current,active_users:18};
      }

      if(path.endsWith('/extend')){
        assert(JSON.parse(opts.body).request_key);

        current.ends_at=
          new Date(now+360000).toISOString();

        return {call:current,seconds:240};
      }

      if(path.endsWith('/cancel'))return {};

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
    'frontend/location-calls.js','utf8'
  ));

  await w.ErisLocationCalls.open();

  const landing=q('.eris-location');
  const video=q('[data-mode="video"]');
  const image=video.querySelector('img');

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    video.querySelector('strong').textContent,
    'Video ilə uyğunlaşma'
  );

  assert.equal(video.querySelector('img'),image);
  assert.equal(q('.eris-location'),landing);
  assert.equal(geoCalls,0);
  assert.equal(calls.length,0);

  console.log('PASS: AZ landing preserves assets and location privacy');

  video.click();
  await pause();

  assert.equal(q('[data-standard]').disabled,true);

  assert.equal(
    q('[data-location]').textContent,
    'Məxfilik ayarlarını aç'
  );

  q('[data-location]').click();
  await pause();

  assert.equal(privacyLoads,1);
  assert.equal(geoCalls,0);
  assert.equal(q('.eris-location'),null);

  console.log('PASS: Hidden location routes to privacy settings');

  hidden=false;

  await w.ErisLocationCalls.open('video');

  assert.equal(
    q('.loc-status').textContent,
    'Başlamaq üçün məkan icazəsi lazımdır.'
  );

  assert.equal(q('.loc-count').textContent,'17 onlayn');

  assert.equal(
    q('.loc-quota').textContent,
    'Qalan 9/10 uyğunlaşma haqqı • 30 km yaxınlıq ərazisi'
  );

  const before=calls.length;

  w.LidyaI18n.setLanguage('tr');

  assert.equal(
    q('.loc-quota').textContent,
    'Kalan 9/10 eşleşme hakkı • 30 km yakınlık alanı'
  );

  assert.equal(calls.length,before);
  assert.equal(geoCalls,0);
  assert.equal(locations.length,0);

  w.LidyaI18n.setLanguage('az');

  q('[data-location]').click();
  await pause();

  assert(toasts.includes(
    'Yaxınlıqdakı şəxslərlə uyğunlaşmaq üçün məkan icazəsi lazımdır.'
  ));

  assert.equal(locations.length,0);
  assert.equal(mediaCalls,0);

  allowLocation=true;

  q('[data-location]').click();
  await pause();

  assert.equal(geoCalls,2);

  assert.deepEqual(
    JSON.parse(JSON.stringify(locations[0])),
    {latitude:10,longitude:20,city:'Yakınım'}
  );

  console.log('PASS: Permission denial and original location payload');

  q('[data-premium]').click();

  const modal=q('.loc-dialog');

  assert(modal.textContent.includes('1.000 Lidya'));

  modal.querySelector('[data-info]').click();

  const info=[...d.querySelectorAll('.loc-dialog')].at(-1);

  assert(info.textContent.includes('200 Lidya'));
  assert(info.textContent.includes('240 saniyə'));

  w.LidyaI18n.setLanguage('tr');

  assert(info.textContent.includes('240 saniye'));

  info.querySelector('[data-yes]').click();
  modal.querySelector('[data-no]').click();

  await pause();

  assert.equal(
    calls.filter(([p])=>p.endsWith('/premium')).length,
    0
  );

  q('[data-premium]').click();
  q('.loc-dialog [data-yes]').click();

  await pause();

  assert.equal(
    calls.filter(([p])=>p.endsWith('/premium')).length,
    1
  );

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    q('.loc-quota').textContent,
    'Qalan 20/20 uyğunlaşma haqqı • Premium • 30 km yaxınlıq ərazisi'
  );

  console.log('PASS: Premium terms and original purchase endpoint');

  q('[data-premium]').click();
  await pause();

  assert.equal(mediaCalls,1);

  now+=4000;
  tick();
  await pause();

  assert(w.ErisLocationCalls.isActive());

  q('[data-mic]').click();
  q('[data-camera]').click();

  assert(tracks.every(t=>!t.enabled));
  assert.equal(q('[data-peer]').hidden,true);

  const liveCalls=calls.length;
  const liveGeoCalls=geoCalls;

  w.LidyaI18n.setLanguage('tr');

  assert.equal(
    q('[data-mic]').getAttribute('aria-label'),
    'Mikrofonu aç'
  );

  assert.equal(
    q('[data-camera]').getAttribute('aria-label'),
    'Kamerayı aç'
  );

  assert.equal(calls.length,liveCalls);
  assert.equal(geoCalls,liveGeoCalls);
  assert(tracks.every(t=>!t.enabled));

  console.log('PASS: Active location call preserves media and privacy');

  w.LidyaI18n.setLanguage('az');

  q('[data-extend]').click();

  assert(q('.loc-dialog').textContent.includes('200 Lidya'));

  q('.loc-dialog [data-yes]').click();
  await pause();

  assert(toasts.includes(
    'Ortaq müddətə 240 saniyə əlavə edildi.'
  ));

  await w.ErisLocationCalls.end();

  assert(tracks.every(t=>t.stopped));
  assert.equal(q('.eris-location'),null);

  console.log('PASS: Extension and location call cleanup');

  dom.window.close();
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
