const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body>
      <section id="erisRoomSurface" class="show">
        <button id="erisRoomMicInline"></button>
        <button id="erisRoomAudioOutput"></button>
        <div id="erisLiveSeats">
          <div class="eris-seat"
               data-user-id="remote"
               data-muted="true">
            <div class="seat-pod"></div>
          </div>
        </div>
      </section>
    </body></html>
  `,{
    url:'https://lidya.test',
    runScripts:'outside-only',
    pretendToBeVisual:true
  });

  const w=dom.window,d=w.document;
  const toasts=[],requests=[];

  w.toast=value=>toasts.push(value);

  w.ErisPlatform={
    async api(...args){
      requests.push(args);
      throw Error('Unexpected network request');
    }
  };

  const load=name=>w.eval(
    fs.readFileSync('frontend/'+name,'utf8')
  );

  try{
    load('lidya-i18n.js');
    load('room-rtc-live.js');
    load('room-modern-audio.js');

    w.LidyaI18n.setLanguage('az');

    w.dispatchEvent(
      new w.CustomEvent('erischat:room-opened')
    );

    const mic=d.getElementById('erisRoomMicInline');
    const output=d.getElementById('erisRoomAudioOutput');
    const resume=d.getElementById('erisRoomAudioResume');
    const badge=d.querySelector('.lidya-mic-off');

    assert.equal(
      mic.title,
      'Mikrofon söndürülüb — aç'
    );

    assert.equal(
      output.title,
      'Otağın səsini söndür'
    );

    assert.equal(
      resume.textContent,
      '🔊 Otağın səsini başlat'
    );

    assert.equal(
      badge.title,
      'İdarəçilik tərəfindən səssizə alınıb'
    );

    console.log('PASS: AZ microphone and audio labels');

    await w.ErisRoomRTC.toggleOutput();

    assert.equal(output.title,'Otağın səsini aç');
    assert.equal(
      output.getAttribute('aria-pressed'),'false'
    );
    assert.equal(toasts.at(-1),'Otağın səsi söndürüldü.');

    console.log('PASS: AZ audio mute notification');

    const state=w.ErisRoomRTC.state();

    w.LidyaI18n.setLanguage('tr');

    assert.equal(mic.title,'Mikrofon kapalı — aç');
    assert.equal(output.title,'Oda sesini aç');
    assert.equal(badge.title,'Yönetim tarafından susturuldu');
    assert.equal(resume.textContent,'🔊 Oda sesini başlat');
    assert.equal(w.ErisRoomRTC.state().output,state.output);
    assert.equal(requests.length,0);

    console.log('PASS: Language switch preserves RTC state');

    await w.ErisRoomRTC.toggleOutput();

    assert.equal(output.title,'Oda sesini kapat');
    assert.equal(toasts.at(-1),'Oda sesleri açıldı.');

    w.LidyaI18n.setLanguage('az');

    assert.equal(output.title,'Otağın səsini söndür');
    assert.equal(output.getAttribute('aria-pressed'),'true');

    console.log('PASS: Audio toggle and language isolation');
    console.log('=== ROOM AUDIO AZ REGRESSION PASS ===');
  }finally{
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
