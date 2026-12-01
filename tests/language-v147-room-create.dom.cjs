const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const html=fs.readFileSync(
    'frontend/erischat-main.html','utf8'
  );

  const a=html.indexOf('<div id="createRoomModal"');
  const b=html.indexOf('<div id="toast"',a);

  const dom=new JSDOM(
    '<html><body>'+html.slice(a,b)+`
    <section id="erisRoomSurface" class="show">
      <b id="erisLiveTitle">Oda</b>
      <div class="room-v3-panel">
        <div class="room-v3-tabs"></div>
        <b id="roomV3Title"></b>
        <div id="roomV3Body"></div>
      </div>
    </section>
    </body></html>`,
    {
      url:'https://lidya.test',
      runScripts:'outside-only'
    }
  );

  const w=dom.window,d=w.document;
  const calls=[],toasts=[];

  let owner=true,releaseCreate,releaseRename;

  w.toast=value=>toasts.push(value);

  w.ErisCurrentRoomId='room-1';
  w.ErisCurrentUserId='owner-1';

  w.ErisRoom={
    async create(name){
      calls.push(['create',name]);
      return new Promise(
        resolve=>releaseCreate=resolve
      );
    },
    async get(id){
      return {
        id,
        name:'Oda',
        is_owner:owner
      };
    },
    async rename(id,name){
      calls.push(['rename',id,name]);

      return new Promise(
        resolve=>releaseRename=resolve
      );
    }
  };

  w.ErisRoomUI={async refresh(){}};

  try{
    w.eval(fs.readFileSync(
      'frontend/lidya-i18n.js','utf8'
    ));

    const start=html.indexOf(
      '/* LidyaChat: room creation and room discovery. */'
    );

    w.eval(html.slice(
      start,html.indexOf('</script>',start)
    ));

    w.openRoomsFromHome=()=>{};

    w.LidyaI18n.setLanguage('az');

    w.openCreateRoomModal();

    const input=d.getElementById('newRoomName');
    const status=d.getElementById(
      'createRoomStatus'
    );

    assert.equal(
      input.placeholder,
      'Otaq adı'
    );

    await w.createRoom();

    assert.equal(
      status.textContent,
      w.LidyaI18n.t('Oda adını gir.')
    );

    assert.equal(calls.length,0);

    input.value='Türkçe Oda';

    const pending=w.createRoom();

    await w.createRoom();

    assert.equal(
      calls.filter(x=>x[0]==='create').length,
      1
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      status.textContent,
      'Oda oluşturuluyor…'
    );

    assert.equal(input.value,'Türkçe Oda');

    w.LidyaI18n.setLanguage('az');

    releaseCreate({id:'new-room'});

    await pending;

    assert.deepEqual(
      calls[0],['create','Türkçe Oda']
    );

    assert.equal(
      toasts.at(-1),
      w.LidyaI18n.t(
        'Odan oluşturuldu! Odalar listesinde görebilirsin.'
      )
    );

    console.log('PASS: Create room and duplicate protection');

    const source=fs.readFileSync(
      'frontend/room-reference-ui.js','utf8'
    );

    const begin=source.indexOf(
      '  async function getRoom(){'
    );

    const end=source.indexOf(
      '  const seatsForLevel=',begin
    );

    assert(begin>=0&&end>begin);

    w.eval(`(()=>{
      let roomMenuRevision=0;
      const stopOnlineUsers=()=>{};
      const roomId=()=>window.ErisCurrentRoomId;
      const userId=()=>window.ErisCurrentUserId;
      const roomApi=()=>window.ErisRoom;
      const surface=()=>document.getElementById(
        'erisRoomSurface'
      );
      const panel=s=>s.querySelector('.room-v3-panel');

      ${source.slice(begin,end)}

      window.testOpenName=openName;
    })()`);

    owner=false;

    await w.testOpenName();

    assert.equal(
      d.getElementById('roomV3NameSave'),
      null
    );

    assert.equal(
      toasts.at(-1),
      w.LidyaI18n.t(
        'Oda adını yalnızca oda sahibi değiştirebilir.'
      )
    );

    console.log('PASS: Non-owner rename rejected');

    owner=true;

    await w.testOpenName();

    const name=d.getElementById('roomV3Name');
    const save=d.getElementById('roomV3NameSave');

    assert.equal(name.value,'Oda');

    name.value='Yeni Oda';

    w.LidyaI18n.setLanguage('tr');

    assert.equal(name.value,'Yeni Oda');
    assert.equal(save.textContent,'Kaydet');

    w.LidyaI18n.setLanguage('az');

    const saving=save.onclick();

    await save.onclick();

    assert.equal(
      calls.filter(x=>x[0]==='rename').length,
      1
    );

    releaseRename({name:'Yeni Oda'});

    await saving;

    assert.deepEqual(
      calls.at(-1),
      ['rename','room-1','Yeni Oda']
    );

    assert.equal(
      d.getElementById('erisLiveTitle')
        .textContent,
      'Yeni Oda'
    );

    console.log('PASS: Owner rename and raw name preservation');

    await w.testOpenName();

    const second=d.getElementById(
      'roomV3NameSave'
    );

    d.getElementById('roomV3Name')
      .value='Eski Oda';

    const stale=second.onclick();

    w.ErisCurrentRoomId='room-2';

    d.getElementById('erisLiveTitle')
      .textContent='Başka Oda';

    releaseRename({name:'Eski Oda'});

    await stale;

    assert.equal(
      d.getElementById('erisLiveTitle')
        .textContent,
      'Başka Oda'
    );

    console.log('PASS: Late rename response isolated');
    console.log('=== ROOM CREATE AZ REGRESSION PASS ===');

  }finally{
    await Promise.resolve();
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
