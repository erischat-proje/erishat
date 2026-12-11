'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');

const {install}=require(
  '../frontend/room-radio-panel.js'
);

function fixture(t){
  const dom=new JSDOM(
    '<div id="erisRoomSurface" class="show">'+
    '<div id="menu"><div class="room-center-grid">'+
    '</div></div></div>',
    {url:'https://www.lidyachat.com'}
  );

  const win=dom.window;
  const doc=win.document;

  t.after(()=>win.close());

  Object.defineProperty(doc,'hidden',{
    configurable:true,value:false
  });

  let current=null;
  let language='tr';
  let menuValid=true;
  const calls=[];

  win.ErisCurrentRoomId='room1';
  win.ErisCurrentUserId='user1';

  win.ErisPlatform={
    getAccessToken:()=> 'test_token',
    async api(path,options){
      calls.push({
        path,
        method:options.method,
        body:JSON.parse(options.body)
      });

      return {};
    }
  };

  win.LidyaI18n={
    language:()=>language
  };

  win.ErisRoom={
    members:async()=>[
      {
        user_id:'dj2',
        nickname:'Test DJ'
      }
    ]
  };

  win.LidyaRadioSession={
    state:()=>current,
    refresh:async()=>current,
    status:()=>({volume:.7,muted:false}),
    unlock:()=>true,
    setVolume:()=>true,
    setMuted:()=>true
  };

  const api=install(win,doc);

  function state(extra={}){
    return {
      available:true,
      active:true,
      room_id:'room1',
      session_id:'a'.repeat(32),
      activation_epoch:'radio_epoch_test_1',
      revision:7,
      can_manage:false,
      can_control:false,
      can_assign_dj:false,
      sources:[{
        id:'track1',
        languages:['tr','az'],
        kind:'finite',
        title:'Test song',
        artist:'Test artist'
      }],
      queue:[],
      pending:[],
      catalog_available:true,
      playback:{
        source_id:'track1',
        kind:'finite',
        state:'playing',
        duration_ms:180000,
        effective_position_ms:12000
      },
      ...extra
    };
  }

  function set(next){
    current=next;

    win.dispatchEvent(
      new win.CustomEvent(
        'lidyachat:radio-state',
        {detail:next}
      )
    );
  }

  function button(label){
    return [...doc.querySelectorAll('button')]
      .find(b=>
        b.firstElementChild?.textContent===label
      );
  }

  function panel(){
    return doc.querySelector(
      '.lidya-radio-panel'
    );
  }

  function open(){
    assert.ok(button('Aç'));
    button('Aç').click();
  }

  function click(label){
    const b=button(label);
    assert.ok(b,label);
    b.click();
  }

  async function mount(){
    await api.mount(
      doc.getElementById('menu'),
      ()=>menuValid,
      ()=>{}
    );
  }

  return {
    win,doc,api,calls,state,set,
    panel,button,open,click,mount,
    invalidateMenu(){menuValid=false;},
    language(value){
      language=value;
      win.dispatchEvent(
        new win.Event(
          'lidyachat:language-change'
        )
      );
    }
  };
}

const settle=()=>new Promise(
  resolve=>setImmediate(resolve)
);

test('listener automatically sees compact panel',t=>{
  const f=fixture(t);

  f.set(f.state());

  assert.ok(f.panel());
  assert.ok(
    f.panel().classList.contains('lr-collapsed')
  );
});

test('listener has no DJ controls',t=>{
  const f=fixture(t);

  f.set(f.state());
  f.open();

  assert.ok(f.button('İstek gönder'));
  assert.ok(f.button('Sesi etkinleştir'));

  assert.equal(f.button('Duraklat'),undefined);
  assert.equal(f.button('Radyoyu kapat'),undefined);
  assert.equal(f.button('Oda üyelerini getir'),undefined);
});

test('owner can activate inactive radio',async t=>{
  const f=fixture(t);

  f.set(f.state({
    active:false,
    session_id:null,
    can_manage:true
  }));

  assert.equal(f.panel(),null);

  await f.mount();
  f.click('DJ & Radyo');
  f.click('Radyoyu başlat');

  await settle();

  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].method,'PUT');
  assert.equal(f.calls[0].body.active,true);
  assert.equal(f.calls[0].body.expected_revision,7);
});

test('DJ sees playback but not owner controls',t=>{
  const f=fixture(t);

  f.set(f.state({can_control:true}));
  f.open();

  assert.ok(f.button('Duraklat'));
  assert.ok(f.button('Yayını durdur'));

  assert.equal(f.button('Radyoyu kapat'),undefined);
  assert.equal(f.button('Oda üyelerini getir'),undefined);
});

test('owner sees DJ management',t=>{
  const f=fixture(t);

  f.set(f.state({
    can_manage:true,
    can_control:true,
    can_assign_dj:true
  }));

  f.open();

  assert.ok(f.button('Radyoyu kapat'));
  assert.ok(f.button('Oda üyelerini getir'));
});

test('revoked DJ loses controls immediately',t=>{
  const f=fixture(t);

  f.set(f.state({can_control:true}));
  f.open();

  assert.ok(f.button('Duraklat'));

  f.set(f.state({
    revision:8,
    can_control:false
  }));

  assert.equal(f.button('Duraklat'),undefined);
});

test('room closure removes panel',t=>{
  const f=fixture(t);

  f.set(f.state());

  f.win.dispatchEvent(
    new f.win.Event('erischat:room-closed')
  );

  assert.equal(f.panel(),null);
});

test('detached DJ button cannot issue command',t=>{
  const f=fixture(t);

  f.set(f.state({can_control:true}));
  f.open();

  const old=f.button('Duraklat');

  f.set(f.state({revision:8}));

  assert.equal(old.isConnected,false);

  old.onclick();

  assert.equal(f.calls.length,0);
});

test('detached room menu cannot reopen panel',async t=>{
  const f=fixture(t);

  f.set(f.state({
    active:false,
    session_id:null,
    can_manage:true
  }));

  await f.mount();

  const old=f.button('DJ & Radyo');

  old.remove();
  old.onclick();

  assert.equal(f.panel(),null);
});

test('language switch updates listener controls',t=>{
  const f=fixture(t);

  f.set(f.state());
  f.open();
  f.language('az');

  assert.ok(f.button('İstək göndər'));
  assert.ok(f.button('Səsi aktiv et'));
});

test('stale member list cannot cross sessions',async t=>{
  const f=fixture(t);

  let resolve;

  f.win.ErisRoom.members=()=>
    new Promise(r=>{resolve=r;});

  const owner={
    can_manage:true,
    can_control:true,
    can_assign_dj:true
  };

  f.set(f.state(owner));
  f.open();

  f.click('Oda üyelerini getir');

  f.set(f.state({
    ...owner,
    session_id:'b'.repeat(32),
    revision:8
  }));

  resolve([{
    user_id:'old_dj',
    nickname:'Old DJ'
  }]);

  await settle();

  assert.equal(f.button('Old DJ'),undefined);
});

test('song metadata rendered as text not HTML',t=>{
  const f=fixture(t);

  f.set(f.state({
    sources:[{
      id:'track1',
      languages:['tr','az'],
      kind:'finite',
      title:'<img src=x onerror=alert(1)>'
    }]
  }));

  f.open();

  assert.equal(
    f.panel().querySelector('img'),null
  );

  assert.ok(
    f.panel().textContent.includes('<img')
  );
});

test('live station hides pause and seek controls',t=>{
  const f=fixture(t);

  f.set(f.state({
    can_control:true,
    playback:{
      source_id:'station1',
      kind:'live',
      state:'playing',
      duration_ms:null,
      effective_position_ms:0
    }
  }));

  f.open();

  assert.equal(f.button('Duraklat'),undefined);
  assert.equal(f.button('+15 sn'),undefined);
  assert.ok(f.button('Yayını durdur'));
});

function matchingState(f,extra={}){
  return f.state({
    can_control:true,

    queue:[
      {
        id:'a'.repeat(32),
        title:'Requested song',
        artist:'Artist'
      },
      {
        id:'b'.repeat(32),
        title:'Second song'
      }
    ],

    sources:[
      {
        id:'track1',
        languages:['tr','az'],
        kind:'finite',
        title:'Approved music'
      },
      {
        id:'station1',
        languages:['tr','az'],
        kind:'live',
        title:'Live station'
      }
    ],

    ...extra
  });
}

function chooseTrack(f){
  const select=f.panel().querySelector(
    '.lr-match-select'
  );

  assert.ok(select);

  select.value='track1';

  select.dispatchEvent(
    new f.win.Event('change')
  );

  return select;
}

test('only queue head can be matched',t=>{
  const f=fixture(t);

  f.set(matchingState(f));
  f.open();

  assert.equal(
    f.panel().querySelectorAll(
      '.lr-match-select'
    ).length,1
  );
});

test('DJ dispatch includes selected source and request',async t=>{
  const f=fixture(t);

  f.set(matchingState(f));
  f.open();

  assert.equal(
    f.button('Yayına al').disabled,true
  );

  chooseTrack(f);

  assert.equal(
    f.button('Yayına al').disabled,false
  );

  f.click('Yayına al');

  await settle();

  assert.equal(f.calls.length,1);

  assert.deepEqual(f.calls[0].body,{
    action:'start',
    source_id:'track1',
    request_id:'a'.repeat(32),
    session_id:'a'.repeat(32),
    expected_revision:7
  });
});

test('listener cannot match requests',t=>{
  const f=fixture(t);

  f.set(matchingState(f,{
    can_control:false
  }));

  f.open();

  assert.equal(
    f.panel().querySelector(
      '.lr-match-select'
    ),null
  );

  assert.equal(
    f.button('Yayına al'),undefined
  );
});

test('live stations excluded from matching',t=>{
  const f=fixture(t);

  f.set(matchingState(f));
  f.open();

  const select=chooseTrack(f);

  assert.deepEqual(
    [...select.options].map(x=>x.value),
    ['', 'track1']
  );
});

test('old dispatch button denied after queue change',t=>{
  const f=fixture(t);

  f.set(matchingState(f));
  f.open();

  chooseTrack(f);

  const old=f.button('Yayına al');

  f.set(matchingState(f,{
    revision:8,
    queue:[{
      id:'b'.repeat(32),
      title:'New head'
    }]
  }));

  assert.equal(old.isConnected,false);

  old.onclick();

  assert.equal(f.calls.length,0);
});

test('matching controls support Azerbaijani',t=>{
  const f=fixture(t);

  f.set(matchingState(f));
  f.open();
  f.language('az');

  assert.ok(f.button('Yayıma al'));

  assert.equal(
    f.panel().querySelector(
      '.lr-match-select'
    ).getAttribute('aria-label'),
    'Mahnı seç'
  );
});

test('unavailable catalogue blocks matching',t=>{
  const f=fixture(t);

  f.set(matchingState(f,{
    catalog_available:false
  }));

  f.open();

  assert.equal(
    f.panel().querySelector(
      '.lr-match-select'
    ),null
  );
});

function microphoneFixture(f){
  let enabled=false;
  let pending=false;
  let calls=0;

  f.win.__erisRoomPermissions={
    current_user_seat:1
  };

  f.win.ErisRoomRTC={
    state:()=>({
      microphone:enabled,
      pending
    }),

    async toggle(){
      calls++;
      enabled=!enabled;

      f.win.dispatchEvent(
        new f.win.Event(
          'erischat:room-audio-state'
        )
      );
    }
  };

  return {
    calls:()=>calls,
    enabled:()=>enabled,

    set(value){
      enabled=value;

      f.win.dispatchEvent(
        new f.win.Event(
          'erischat:room-audio-state'
        )
      );
    },

    pending(value){
      pending=value;

      f.win.dispatchEvent(
        new f.win.Event(
          'erischat:room-audio-state'
        )
      );
    }
  };
}

test('DJ can toggle existing microphone',async t=>{
  const f=fixture(t);
  const mic=microphoneFixture(f);

  f.set(f.state({can_control:true}));
  f.open();

  f.click('Mikrofonu aç');

  await settle();

  assert.equal(mic.calls(),1);
  assert.equal(mic.enabled(),true);

  assert.ok(f.button('Mikrofonu kapat'));
});

test('DJ can turn microphone off',async t=>{
  const f=fixture(t);
  const mic=microphoneFixture(f);

  mic.set(true);

  f.set(f.state({can_control:true}));
  f.open();

  f.click('Mikrofonu kapat');

  await settle();

  assert.equal(mic.enabled(),false);
  assert.equal(mic.calls(),1);
});

test('listener has no DJ microphone button',t=>{
  const f=fixture(t);

  microphoneFixture(f);

  f.set(f.state());
  f.open();

  assert.equal(
    f.panel().querySelector('.lr-microphone'),
    null
  );
});

test('DJ cannot bypass seat requirement',t=>{
  const f=fixture(t);
  const mic=microphoneFixture(f);

  f.win.__erisRoomPermissions.current_user_seat=null;

  f.set(f.state({can_control:true}));
  f.open();

  const button=f.panel().querySelector(
    '.lr-microphone'
  );

  assert.equal(button.disabled,true);

  button.onclick();

  assert.equal(mic.calls(),0);
});

test('revoked DJ cannot use old microphone control',t=>{
  const f=fixture(t);
  const mic=microphoneFixture(f);

  f.set(f.state({can_control:true}));
  f.open();

  const old=f.panel().querySelector(
    '.lr-microphone'
  );

  f.set(f.state({
    revision:8,
    can_control:false
  }));

  old.onclick();

  assert.equal(mic.calls(),0);
});

test('microphone state events update panel',t=>{
  const f=fixture(t);
  const mic=microphoneFixture(f);

  f.set(f.state({can_control:true}));
  f.open();

  mic.set(true);

  assert.equal(
    f.button('Mikrofonu kapat')
      .getAttribute('aria-pressed'),
    'true'
  );

  mic.set(false);

  assert.ok(f.button('Mikrofonu aç'));
});

test('microphone toggle does not change music playback',async t=>{
  const f=fixture(t);

  microphoneFixture(f);

  f.set(f.state({can_control:true}));
  f.open();

  f.click('Mikrofonu aç');

  await settle();

  assert.equal(f.calls.length,0);
  assert.ok(f.button('Duraklat'));
});

test('pending microphone permission displayed',t=>{
  const f=fixture(t);
  const mic=microphoneFixture(f);

  f.set(f.state({can_control:true}));
  f.open();

  mic.pending(true);

  assert.ok(
    f.button('Mikrofon işlemini iptal et')
  );
});

test('microphone unavailable without RTC bridge',t=>{
  const f=fixture(t);

  f.set(f.state({can_control:true}));
  f.open();

  assert.equal(
    f.panel().querySelector('.lr-microphone')
      .disabled,
    true
  );
});

test('microphone controls support Azerbaijani',t=>{
  const f=fixture(t);
  const mic=microphoneFixture(f);

  mic.set(true);

  f.set(f.state({can_control:true}));
  f.open();
  f.language('az');

  assert.ok(f.button('Mikrofonu bağla'));
});

test('owner controls fully switch to Azerbaijani',t=>{
  const f=fixture(t);

  microphoneFixture(f);

  f.set(f.state({
    can_manage:true,
    can_control:true,
    can_assign_dj:true
  }));

  f.open();
  f.language('az');

  for(const label of [
    'Radionu bağla',
    'Fasilə ver',
    'Mikrofonu aç',
    'Yayımı dayandır',
    'İstək göndər',
    'Otaq üzvlərini göstər',
    'Səsi aktiv et',
    '+15 san',
    '−15 san'
  ]){
    assert.ok(f.button(label),label);
  }

  assert.equal(
    f.button('Radyoyu kapat'),undefined
  );
});

test('language can return to Turkish',t=>{
  const f=fixture(t);

  f.set(f.state({can_control:true}));
  f.open();

  f.language('az');
  assert.ok(f.button('Fasilə ver'));

  f.language('tr');
  assert.ok(f.button('Duraklat'));

  assert.equal(
    f.button('Fasilə ver'),undefined
  );
});

test('existing room menu changes language',async t=>{
  const f=fixture(t);

  f.set(f.state({
    active:false,
    session_id:null,
    can_manage:true
  }));

  await f.mount();

  assert.ok(f.button('DJ & Radyo'));

  f.language('az');

  assert.ok(f.button('DJ və Radio'));

  f.language('tr');

  assert.ok(f.button('DJ & Radyo'));
});

test('inactive owner controls localized',async t=>{
  const f=fixture(t);

  f.set(f.state({
    active:false,
    session_id:null,
    can_manage:true
  }));

  await f.mount();

  f.click('DJ & Radyo');
  f.language('az');

  assert.ok(f.button('Radionu başlat'));
});

test('request fields localized without losing draft',t=>{
  const f=fixture(t);

  f.set(f.state());
  f.open();

  const title=f.panel().querySelector(
    'input[placeholder="Şarkı adı"]'
  );

  title.value='Test song';

  title.dispatchEvent(
    new f.win.Event('input')
  );

  f.language('az');

  const localized=f.panel().querySelector(
    'input[placeholder="Mahnının adı"]'
  );

  assert.ok(localized);
  assert.equal(localized.value,'Test song');

  assert.equal(
    localized.getAttribute('aria-label'),
    'Mahnının adı'
  );
});

test('command error updates with language',async t=>{
  const f=fixture(t);

  f.win.ErisPlatform.api=async()=>{
    throw Error('test_failure');
  };

  f.set(f.state({can_control:true}));
  f.open();
  f.click('Duraklat');

  await settle();

  const message=()=>f.panel()
    .querySelector('.lr-error')?.textContent;

  assert.equal(
    message(),
    'İşlem tamamlanamadı. Tekrar deneyin.'
  );

  f.language('az');

  assert.equal(
    message(),
    'Əməliyyat tamamlanmadı. Yenidən cəhd edin.'
  );
});

test('microphone error updates with language',async t=>{
  const f=fixture(t);

  microphoneFixture(f);

  f.win.ErisRoomRTC.toggle=async()=>{
    throw Error('test_failure');
  };

  f.set(f.state({can_control:true}));
  f.open();
  f.click('Mikrofonu aç');

  await settle();

  f.language('az');

  assert.equal(
    f.panel().querySelector('.lr-error').textContent,
    'Mikrofon əməliyyatı tamamlanmadı.'
  );
});

test('decorative button icons are accessible',t=>{
  const f=fixture(t);

  f.set(f.state());
  f.open();

  for(const b of f.panel().querySelectorAll('button')){
    assert.equal(
      b.lastElementChild.getAttribute('aria-hidden'),
      'true'
    );

    assert.equal(
      b.lastElementChild.classList.contains('lr-icon'),
      true
    );
  }
});

test('volume accessibility label changes language',t=>{
  const f=fixture(t);

  f.set(f.state());
  f.open();

  const label=()=>f.panel()
    .querySelector('.lr-volume')
    .getAttribute('aria-label');

  assert.equal(label(),'Müzik ses seviyesi');

  f.language('az');

  assert.equal(label(),'Musiqi səs səviyyəsi');
});


test('V1.1 catalogue follows application language',t=>{
  const f=fixture(t);

  f.set(f.state({
    can_control:true,

    sources:[
      {
        id:'turkish',
        kind:'live',
        title:'Turkish Station',
        languages:['tr']
      },
      {
        id:'azerbaijani',
        kind:'live',
        title:'Azerbaijani Station',
        languages:['az']
      },
      {
        id:'german',
        kind:'live',
        title:'German Station',
        languages:['de']
      },
      {
        id:'unclassified',
        kind:'live',
        title:'Unknown Station',
        languages:['und']
      }
    ]
  }));

  f.open();

  assert.ok(f.button('Turkish Station'));
  assert.equal(f.button('Azerbaijani Station'),undefined);
  assert.equal(f.button('German Station'),undefined);
  assert.equal(f.button('Unknown Station'),undefined);

  f.language('az');

  assert.ok(f.button('Azerbaijani Station'));
  assert.equal(f.button('Turkish Station'),undefined);
  assert.equal(f.button('German Station'),undefined);

  f.language('de');

  assert.ok(f.button('German Station'));
  assert.equal(f.button('Turkish Station'),undefined);
  assert.equal(f.button('Azerbaijani Station'),undefined);

  f.language('tr');

  assert.ok(f.button('Turkish Station'));
  assert.equal(f.button('German Station'),undefined);

  assert.equal(f.calls.length,0);
});


test('V1.1 language switch preserves current shared broadcast',t=>{
  const f=fixture(t);

  const current=f.state({
    can_control:true,

    sources:[{
      id:'track1',
      kind:'finite',
      title:'Current shared track',
      languages:['tr']
    }]
  });

  f.set(current);
  f.open();

  assert.ok(
    f.panel().textContent.includes(
      'Current shared track'
    )
  );

  f.language('az');

  assert.ok(
    f.panel().textContent.includes(
      'Current shared track'
    )
  );

  assert.equal(
    f.button('Current shared track'),
    undefined
  );

  assert.equal(
    current.playback.source_id,
    'track1'
  );

  assert.equal(f.calls.length,0);
});
