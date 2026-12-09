const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body><div id="erisRoomSurface" class="show"></div></body></html>
  `,{
    url:'https://lidya.test',
    runScripts:'outside-only'
  });

  const w=dom.window,d=w.document;

  const calls=[],toasts=[],uploads=[];
  let tracks=[],access=true,poll;

  const tick=()=>new Promise(
    resolve=>setTimeout(resolve,30)
  );

  w.ErisCurrentRoomId='room-1';
  w.localStorage.setItem(
    'erischat_access_token','test-token'
  );

  w.ErisApiTransport={
    poll(fn){poll=fn}
  };

  w.toast=value=>toasts.push(value);

  w.ErisPlatform={
    async api(path,options={}){
      calls.push([path,options]);

      if(path==='/rooms/music-access/status'){
        return {active:access};
      }

      if(path==='/rooms/room-1/music'){
        return tracks;
      }

      if(path.endsWith('/playback')){
        const payload=JSON.parse(options.body);

        tracks[0].is_playing=
          payload.action==='play';

        return {ok:true};
      }

      if(options.method==='DELETE'){
        tracks=[];
        return {ok:true};
      }

      throw Error('Unexpected API: '+path);
    }
  };

  w.URL.createObjectURL=()=>
    'blob:https://lidya.test/audio';

  w.URL.revokeObjectURL=()=>{};

  w.fetch=async(url,options={})=>{
    if(options.method==='POST'){
      uploads.push({
        url,
        title:options.body.get('title'),
        file:options.body.get('file').name
      });
    }

    return {
      ok:true,
      async json(){return {ok:true}},
      async blob(){return new w.Blob(['audio'])}
    };
  };

  w.Audio=function(){
    const player=d.createElement('audio');
    let paused=true;

    Object.defineProperty(player,'paused',{
      get:()=>paused
    });

    Object.defineProperty(player,'duration',{
      get:()=>120
    });

    player.play=async()=>{paused=false};
    player.pause=()=>{paused=true};

    return player;
  };

  try{
    w.eval(fs.readFileSync(
      'frontend/lidya-i18n.js','utf8'
    ));

    w.eval(fs.readFileSync(
      'frontend/room-music-ui.js','utf8'
    ));

    w.LidyaI18n.setLanguage('az');

    w.ErisChatMusic.open();

    await tick();

    const q=selector=>d.querySelector(
      '#erisMusicPanel '+selector
    );

    const tr=key=>w.LidyaI18n.t(key);

    assert.equal(
      q('[data-title]').placeholder,
      'Mahnının adı'
    );

    assert.equal(
      q('#erisMusicNow').textContent,
      'Səslənən mahnı yoxdur'
    );

    assert.equal(
      q('#erisMusicList').textContent,
      'Musiqi növbəsi boşdur.'
    );

    assert.equal(
      q('[data-pass-state]').textContent,
      '✓ Pulsuz musiqiyə giriş aktivdir'
    );

    console.log('PASS: Music panel and empty queue');

    q('[data-title]').value='Türkçe Müzik';

    q('#erisMusicVolume').value='35';

    q('#erisMusicVolume').oninput({
      target:q('#erisMusicVolume')
    });

    const count=calls.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      q('[data-title]').value,
      'Türkçe Müzik'
    );

    assert.equal(
      q('#erisMusicVolume').value,'35'
    );

    assert.equal(
      w.localStorage.getItem(
        'eris_room_music_volume'
      ),
      '35'
    );

    assert.equal(calls.length,count);

    console.log('PASS: Language switch preserves volume and draft');

    w.LidyaI18n.setLanguage('az');

    tracks=[{
      id:'track-1',
      title:'Çalan parça yok',
      audio_url:'/test-audio',
      is_playing:false,
      needs_reupload:false,
      position_seconds:0
    }];

    await poll();

    assert.equal(
      q('#erisMusicList b').textContent,
      'Çalan parça yok'
    );

    assert.equal(
      q('#erisMusicList small').textContent,
      '⏸ Dayandırılıb'
    );

    const play=q('#erisMusicList button');

    await play.onclick();

    const playback=calls.find(
      row=>row[0].endsWith('/playback')
    );

    assert.equal(
      playback[0],
      '/rooms/room-1/music/track-1/playback'
    );

    assert.deepEqual(
      JSON.parse(playback[1].body),
      {
        action:'play',
        position_seconds:0
      }
    );

    assert.equal(
      q('#erisMusicNow').textContent,
      'Çalan parça yok'
    );

    assert.equal(
      q('#erisMusicList small').textContent,
      '▶ Səslənir'
    );

    const playingAudio=d.querySelector('audio');

    assert.equal(playingAudio.volume,0.35);

    const before=calls.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      q('#erisMusicList small').textContent,
      '▶ Oynuyor'
    );

    assert.equal(
      q('#erisMusicNow').textContent,
      'Çalan parça yok'
    );

    assert.equal(
      d.querySelector('audio'),
      playingAudio
    );

    assert.equal(calls.length,before);

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      q('#erisMusicNow').textContent,
      'Çalan parça yok'
    );

    console.log('PASS: Track title and playback preserved');

    const buttons=q('#erisMusicList')
      .querySelectorAll('button');

    assert.equal(buttons.length,2);

    const [playControl,del]=buttons;

    assert.equal(
      playControl.getAttribute('aria-label'),
      tr('Duraklat')
    );

    assert.equal(
      playControl.title,
      tr('Duraklat')
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      playControl.getAttribute('aria-label'),
      'Duraklat'
    );

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      playControl.getAttribute('aria-label'),
      tr('Duraklat')
    );

    assert.equal(
      del.getAttribute('aria-label'),
      tr('Müziği sil')
    );

    await del.onclick();

    assert.equal(
      calls.find(row=>
        row[1].method==='DELETE'
      )[0],
      '/rooms/room-1/music/track-1'
    );

    assert.equal(
      q('#erisMusicNow').textContent,
      'Səslənən mahnı yoxdur'
    );

    console.log('PASS: Track deletion target unchanged');

    const add=q('[data-add]');

    await add.onclick();

    assert.equal(
      toasts.at(-1),
      tr('Telefonundan bir müzik seç.')
    );

    const fileInput=q('[data-file]');

    let files=[
      new w.File(
        [new Uint8Array(8*1024*1024+1)],
        'Büyük.mp3',
        {type:'audio/mpeg'}
      )
    ];

    Object.defineProperty(fileInput,'files',{
      configurable:true,
      get:()=>files
    });

    await add.onclick();

    assert.equal(
      toasts.at(-1),
      tr('Müzik en fazla 8 MB olabilir.')
    );

    assert.equal(uploads.length,0);

    files=[
      new w.File(
        ['test audio'],
        'Türkçe.mp3',
        {type:'audio/mpeg'}
      )
    ];

    q('[data-title]').value='Türkçe Müzik';

    await add.onclick();

    assert.equal(uploads.length,1);

    assert.equal(
      uploads[0].title,
      'Türkçe Müzik'
    );

    assert.equal(
      uploads[0].file,
      'Türkçe.mp3'
    );

    console.log('PASS: Upload size and raw filename preserved');

    access=false;

    w.ErisChatMusic.open();

    await tick();

    assert.equal(
      q('[data-upload]').style.pointerEvents,
      'none'
    );

    assert.equal(
      q('[data-pass-state]').textContent,
      tr('Müzik erişimi kullanılamıyor')
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      q('[data-upload]').style.pointerEvents,
      'none'
    );

    console.log('PASS: Access restriction preserved');
    console.log('=== ROOM MUSIC AZ REGRESSION PASS ===');

  }finally{
    await Promise.resolve();
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
