const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body>
      <div id="rooms"></div>
      <div id="realRooms"></div>
      <div id="home"></div>
      <section id="lidyaHomeRoomsV1">
        <div data-room-status></div>
        <div data-room-track></div>
      </section>
    </body></html>
  `,{
    url:'https://lidya.test',
    runScripts:'outside-only',
    pretendToBeVisual:true
  });

  const w=dom.window,d=w.document;
  const requests=[],opened=[];

  const rooms=[{
    id:'room-1',
    name:'Oda',
    owner_name:'Kullanıcı',
    member_count:7,
    daily_gift_lidya:500,
    public_id:'123456789012',
    is_active:true,
    locked:true
  }];

  w.openRoom=(...args)=>opened.push(args);

  w.fetch=async(...args)=>{
    requests.push(args);
    return {
      ok:true,
      async json(){return rooms}
    };
  };

  const read=name=>fs.readFileSync(
    'frontend/'+name,'utf8'
  );

  function extract(source,start,end){
    const a=source.indexOf(start);
    const b=source.indexOf(end,a);
    assert(a>=0&&b>a);
    return source.slice(a,b);
  }

  try{
    w.eval(read('lidya-i18n.js'));

    const discovery=extract(
      read('discovery-live.js'),
      '  const roomListTr=',
      '  function controls('
    );

    w.eval(`(()=>{
      const fingerprints=new WeakMap();
      let latestSnapshot=null;
      const fold=value=>String(value||'')
        .toLocaleLowerCase('tr-TR');
      ${discovery}
      window.testRenderRooms=renderRooms;
    })()`);

    w.LidyaI18n.setLanguage('az');

    w.testRenderRooms(
      'rooms',rooms,'Şu anda aktif oda yok.'
    );

    const root=d.getElementById('rooms');
    const filter=root.querySelector('input');
    const selects=root.querySelectorAll('select');

    assert.equal(
      filter.placeholder,
      w.LidyaI18n.t('Oda adı veya ID ara')
    );

    assert.notEqual(
      filter.placeholder,
      'Oda adı veya ID ara'
    );

    assert.equal(
      root.querySelector('.roomText b')
        .textContent,
      '🔒 Oda'
    );

    assert.equal(
      root.querySelector('[data-result]')
        .textContent,
      '1 aktiv otaq'
    );

    assert.equal(selects[0].value,'all');

    console.log('PASS: Directory localization');

    filter.value='Oda';
    const before=requests.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(filter.value,'Oda');
    assert.equal(selects[0].value,'all');

    assert.equal(
      filter.placeholder,
      'Oda adı veya ID ara'
    );

    assert.equal(requests.length,before);

    console.log('PASS: Filters preserved');

    filter.value='';

    const alternative=extract(
      read('room-live.js'),
      '  const roomListTr=',
      '  function roomListStyle('
    );

    w.eval(`(()=>{
      ${alternative}
      window.testRoomCard=roomCard;
    })()`);

    const card=w.testRoomCard(rooms[0],false);

    d.body.append(card);

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      card.querySelector('.room-meta')
        .textContent,
      '7 nəfər • Kullanıcı'
    );

    assert.equal(
      card.querySelector('.room-id')
        .textContent,
      'ID: 123456789012'
    );

    assert.equal(
      card.querySelector('.eris-room-lock-badge')
        .title,
      'Şifrəli otaq'
    );

    card.querySelector('.eris-room-list-open')
      .click();

    assert.deepEqual(
      opened.at(-1),['room-1','Oda']
    );

    console.log('PASS: Room identity unchanged');

    w.localStorage.setItem(
      'erischat_access_token','test-token'
    );

    w.eval(read('home-rooms-strip-v1.js'));

    await w.LidyaHomeRooms.refresh();

    const home=d.querySelector(
      '#lidyaHomeRoomsV1'
    );

    assert.equal(
      home.querySelector('.lhr-name').textContent,
      'Oda'
    );

    assert.equal(
      home.querySelector('.lhr-count').textContent,
      '7 nəfər'
    );

    const count=requests.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      home.querySelector('.lhr-count').textContent,
      '7 kişi'
    );

    assert.equal(
      home.querySelector('.lhr-name').textContent,
      'Oda'
    );

    assert.equal(requests.length,count);

    console.log('PASS: Live home strip language switch');
    console.log('=== ROOM LIST AZ REGRESSION PASS ===');

  }finally{
    await Promise.resolve();
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
