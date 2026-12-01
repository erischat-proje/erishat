const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body>
      <div id="roomV3Body"></div>
    </body></html>
  `,{
    url:'https://lidya.test',
    runScripts:'outside-only',
    pretendToBeVisual:true
  });

  const w=dom.window,d=w.document;
  const calls=[],toasts=[],opened=[];
  let sent=4;

  const room={
    id:'room-1',
    name:'Oda bilgileri',
    public_id:'123456789012',
    level:5,
    seat_count:16,
    member_count:8,
    locked:true
  };

  w.ErisRoom={
    async callFollowers(id){
      calls.push(['invite',id]);
      return {sent};
    },
    async get(){
      return {...room,is_active:true};
    }
  };

  w.ErisPlatform={
    getAccessToken:()=> 'test-token',
    async getMe(){
      return {id:'me'};
    },
    async api(path,options){
      calls.push([
        'api',path,options.method,
        JSON.parse(options.body)
      ]);

      return {id:123};
    }
  };

  w.toast=value=>toasts.push(value);

  let urlIndex=0;

  w.URL.createObjectURL=()=>
    'blob:https://lidya.test/'+(++urlIndex);

  w.URL.revokeObjectURL=()=>{};

  const read=name=>fs.readFileSync(
    'frontend/'+name,'utf8'
  );

  function section(s,start,end){
    const a=s.indexOf(start);
    const b=s.indexOf(end,a);

    assert(a>=0&&b>a,[start,end]);

    return s.slice(a,b);
  }

  try{
    w.eval(read('lidya-i18n.js'));

    const source=read('room-reference-ui.js');

    w.eval(`(()=>{
      const roomId=()=> 'room-1';
      const roomApi=()=>window.ErisRoom;
      const openMenu=async()=>{};

      const esc=v=>String(v)
        .replaceAll('&','&amp;')
        .replaceAll('<','&lt;')
        .replaceAll('>','&gt;');

      ${section(
        source,
        '  const roomLevelTr=',
        '  function levelRows('
      )}

      ${section(
        source,
        '  async function info(body,r){',
        '  const roomMemberTr='
      )}

      window.testRoomInfo=info;
      window.testRoomReport=reportRoom;
    })()`);

    const body=d.getElementById('roomV3Body');
    const tr=key=>w.LidyaI18n.t(key);
    const q=selector=>body.querySelector(selector);

    w.LidyaI18n.setLanguage('az');

    await w.testRoomInfo(body,room);

    assert.equal(
      q('.room-v3-card b').textContent,
      '🏠 Oda bilgileri'
    );

    assert.equal(
      q('.room-v3-card small').textContent,
      'ID: 123456789012'
    );

    assert.equal(
      body.querySelectorAll('.room-v3-card')[1]
        .querySelector('b').textContent,
      w.LidyaI18n.format('Seviye {0}',[5])
    );

    const invite=q('[data-call-followers]');

    assert.equal(
      invite.textContent,
      tr('📣 Takipçilerini çağır')
    );

    const count=calls.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      invite.textContent,
      '📣 Takipçilerini çağır'
    );

    assert.equal(calls.length,count);

    w.LidyaI18n.setLanguage('az');

    await invite.onclick({
      currentTarget:invite
    });

    assert.deepEqual(
      calls.at(-1),['invite','room-1']
    );

    assert.equal(
      toasts.at(-1),
      w.LidyaI18n.format(
        '{0} takipçine oda daveti gönderildi.',
        [4]
      )
    );

    sent=0;

    await invite.onclick({
      currentTarget:invite
    });

    assert.equal(
      toasts.at(-1),
      tr('Davet gönderilebilecek takipçin bulunamadı.')
    );

    console.log('PASS: Room information and follower invitations');

    await w.testRoomReport(body,room);

    const form=q('[data-room-report]');
    const reason=q('[name=reason]');
    const evidence=q('[name=evidence]');
    const error=q('[data-error]');

    assert.equal(reason.maxLength,200);

    reason.value='Türkçe şikâyet metni';

    const files=[
      new w.File(['test'],'Kanıt.png',{
        type:'image/png'
      })
    ];

    Object.defineProperty(evidence,'files',{
      configurable:true,
      get:()=>files
    });

    evidence.onchange();

    assert.equal(
      q('[data-preview] small').textContent,
      'Kanıt.png'
    );

    assert.equal(
      q('[data-preview] button')
        .getAttribute('aria-label'),
      w.LidyaI18n.format(
        '{0} kanıtını kaldır',['Kanıt.png']
      )
    );

    const before=calls.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      reason.value,'Türkçe şikâyet metni'
    );

    assert.equal(
      q('[data-preview] small').textContent,
      'Kanıt.png'
    );

    assert.equal(calls.length,before);

    w.LidyaI18n.setLanguage('az');

    // An existing image cannot be combined
    // with video evidence.
    files.splice(
      0,files.length,
      new w.File(['test'],'Video.mp4',{
        type:'video/mp4'
      })
    );

    evidence.onchange();

    assert.equal(
      error.textContent,
      tr('En fazla 3 fotoğraf veya yalnızca 1 video seç.')
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      error.textContent,
      'En fazla 3 fotoğraf veya yalnızca 1 video seç.'
    );

    w.LidyaI18n.setLanguage('az');

    // Invalid selection did not discard the
    // previously accepted image.
    assert.equal(
      q('[data-preview] small').textContent,
      'Kanıt.png'
    );

    console.log('PASS: Evidence rules and filename preservation');

    await form.onsubmit({
      preventDefault(){}
    });

    const request=calls.at(-1);

    assert.equal(request[0],'api');
    assert.equal(
      request[1],'/rooms/room-1/reports'
    );
    assert.equal(request[2],'POST');

    assert.equal(
      request[3].reason,
      'Türkçe şikâyet metni'
    );

    assert.equal(
      request[3].attachments.length,1
    );

    assert(
      request[3].attachments[0]
        .startsWith('data:image/png;base64,')
    );

    assert.equal(
      toasts.at(-1),
      w.LidyaI18n.format(
        'Şikâyet desteğe iletildi. Kayıt #{0}',
        [123]
      )
    );

    console.log('PASS: Report payload and attachment unchanged');

    const live=read('room-live.js');

    w.testOpenRoom=(...args)=>opened.push(args);

    w.eval(`(()=>{
      const openRoom=(...args)=>
        window.testOpenRoom(...args);

      ${section(
        live,
        '  const roomSeatTr=',
        '  function renderRoomSeats('
      )}

      ${section(
        live,
        '  async function offerReturnToRoom(){',
        "  document.addEventListener('visibilitychange'"
      )}

      window.testReturn=offerReturnToRoom;
    })()`);

    w.ErisCurrentRoomId=null;

    w.localStorage.setItem(
      'eris_last_room',
      JSON.stringify({
        id:'room-1',
        name:'Oda bilgileri',
        user_id:'me'
      })
    );

    await w.testReturn();

    const overlay=d.getElementById(
      'eris-room-return'
    );

    assert(overlay);

    assert.equal(
      overlay.querySelector('p').textContent,
      w.LidyaI18n.format(
        'En son {0} odasındaydın. Geri dönmek ister misin?',
        ['Oda bilgileri']
      )
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      overlay.querySelector('p').textContent,
      'En son Oda bilgileri odasındaydın. Geri dönmek ister misin?'
    );

    assert.equal(opened.length,0);

    overlay.querySelector('button').click();

    assert.deepEqual(
      opened[0],['room-1','Oda bilgileri']
    );

    assert.equal(
      w.localStorage.getItem('eris_last_room'),
      null
    );

    console.log('PASS: Return-to-room identity preserved');
    console.log('=== ROOM INFO REPORT AZ REGRESSION PASS ===');

  }finally{
    await Promise.resolve();
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
