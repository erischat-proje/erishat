const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body>
      <section id="erisRoomSurface" class="show">
        <div class="room-v3-panel">
          <div class="room-v3-tabs"></div>
          <b id="roomV3Title"></b>
          <div id="roomV3Body"></div>
        </div>
      </section>
    </body></html>
  `,{
    url:'https://lidya.test',
    runScripts:'outside-only'
  });

  const w=dom.window,d=w.document;
  const calls=[];

  const room={
    id:'room-1',
    name:'Türkçe Oda',
    level:4,
    seat_count:12,
    member_count:7,
    is_owner:true,
    is_moderator:false,
    seat_permission:true,
    chat_enabled:true,
    locked:false,
    password_set:false,
    level_progress:2500,
    next_level_threshold:10000,
    level_rewards:[{
      level:4,
      threshold:1000,
      reward:'Yeni oda görsel ayrıcalıkları'
    },{
      level:5,
      threshold:10000,
      reward:'16 koltuk kapasitesi açılır'
    }]
  };

  w.ErisRoom={
    async setCapacity(id,count){
      calls.push(['capacity',id,count]);
      room.seat_count=count;
    },
    async setChat(id,enabled){
      calls.push(['chat',id,enabled]);
      room.chat_enabled=enabled;
    }
  };

  w.openRoom=(id,name)=>{
    calls.push(['open',id,name]);
  };

  try{
    w.eval(fs.readFileSync(
      'frontend/lidya-i18n.js','utf8'
    ));

    const s=fs.readFileSync(
      'frontend/room-reference-ui.js','utf8'
    );

    function section(start,end){
      const a=s.indexOf(start);
      const b=s.indexOf(end,a);
      assert(a>=0&&b>a);
      return s.slice(a,b);
    }

    w.testRoom=room;

    w.eval(`(()=>{
      let roomMenuRevision=0;
      const stopOnlineUsers=()=>{};
      const getRoom=async()=>window.testRoom;
      const roomApi=()=>window.ErisRoom;
      const surface=()=>document.getElementById(
        'erisRoomSurface'
      );
      const panel=s=>s.querySelector('.room-v3-panel');
      const esc=v=>String(v).replaceAll('&','&amp;')
        .replaceAll('<','&lt;').replaceAll('>','&gt;');

      ${section('  const LEVEL_REWARDS =','  function css()')}

      ${section('  const roomNameTr=','  async function openName()')}

      ${section('  const roomLevelTr=','  async function info(')}

      window.testOpenLevels=openLevels;
    })()`);

    w.LidyaI18n.setLanguage('az');

    await w.testOpenLevels();

    const q=selector=>d.querySelector(selector);

    assert.equal(
      q('#roomV3Title').textContent,
      'Otağın inkişafı'
    );

    assert.equal(
      q('.room-v3-summary-title').textContent,
      'Səviyyə 4'
    );

    assert.equal(
      q('.room-v3-summary-meta').textContent,
      '12 oturacaq • 7 iştirakçı'
    );

    assert.equal(
      q('.room-v3-progress i').style.width,
      '25%'
    );

    const locked=q('[data-seat-count="16"]');

    assert.equal(locked.disabled,true);

    assert.equal(
      locked.title,
      'Səviyyə 5 tələb olunur'
    );

    assert.equal(
      q('.room-v3-level.current .room-v3-note')
        .textContent,
      'Yeni otaq vizual imtiyazları'
    );

    console.log('PASS: AZ level rewards and progression');

    const before=calls.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      q('.room-v3-summary-title').textContent,
      'Seviye 4'
    );

    assert.equal(locked.disabled,true);
    assert.equal(calls.length,before);

    console.log('PASS: Language switch preserves capacity lock');

    w.LidyaI18n.setLanguage('az');

    room.level=5;

    await w.testOpenLevels();

    const enabled=q('[data-seat-count="16"]');

    assert.equal(enabled.disabled,false);

    await enabled.onclick();

    assert.deepEqual(
      calls[0],['capacity','room-1',16]
    );

    assert.deepEqual(
      calls[1],['open','room-1','Türkçe Oda']
    );

    assert.equal(
      q('.room-v3-summary-meta').textContent,
      '16 oturacaq • 7 iştirakçı'
    );

    console.log('PASS: Capacity API and room name preserved');

    const chat=q('[data-level-chat]');

    assert.equal(chat.textContent,'Söhbəti bağla');

    await chat.onclick();

    assert.deepEqual(
      calls.at(-1),['chat','room-1',false]
    );

    assert.equal(
      q('[data-level-chat]').textContent,
      'Söhbəti aç'
    );

    console.log('PASS: Chat state and API preserved');

    room.is_owner=false;
    room.is_moderator=false;

    await w.testOpenLevels();

    assert.equal(q('[data-seat-count]'),null);
    assert.equal(q('[data-level-chat]'),null);
    assert.equal(q('[data-level-lock]'),null);

    console.log('PASS: Management permissions preserved');
    console.log('=== ROOM LEVELS AZ REGRESSION PASS ===');

  }finally{
    await Promise.resolve();
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
