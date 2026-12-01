const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(
    '<html><body></body></html>',
    {
      url:'https://lidya.test',
      runScripts:'outside-only',
      pretendToBeVisual:true
    }
  );

  const w=dom.window,d=w.document;
  const requests=[];
  const state={
    enabled:true,
    can_manage:true,
    notices:[],
    actions:[{
      id:'request-1',
      kind:'request',
      seat_number:3,
      user_id:'peer-1',
      nickname:'Kullanıcı'
    }],
    members:[{
      user_id:'peer-1',
      nickname:'Kullanıcı'
    }]
  };

  w.ErisCurrentRoomId='room-test';

  w.ErisRoomUI={
    async refresh(){}
  };

  w.ErisRoom={
    async joinSeat(){
      throw Error('Unexpected seat join');
    }
  };

  w.ErisPlatform={
    async api(path,options){
      requests.push([path,options]);
      return structuredClone(state);
    }
  };

  const load=name=>w.eval(
    fs.readFileSync('frontend/'+name,'utf8')
  );

  const tick=()=>new Promise(
    resolve=>setTimeout(resolve,40)
  );

  try{
    load('lidya-i18n.js');
    load('seat-permission-live.js');

    const permissions=w.ErisSeatPermissions;

    w.LidyaI18n.setLanguage('az');

    await permissions.openSettings();
    await tick();

    const panel=()=>d.getElementById(
      'seatPermissionPanel'
    );

    assert.equal(
      panel().querySelector('h3').textContent,
      '✋ Oturacaq icazəsi'
    );

    assert.equal(
      panel().querySelector('[data-off]').textContent,
      'Oturacaq icazəsini deaktiv et'
    );

    assert.equal(
      panel().querySelector('[data-on]').disabled,
      true
    );

    const before=requests.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      panel().querySelector('h3').textContent,
      '✋ Koltuk İzni'
    );

    assert.equal(requests.length,before);

    console.log('PASS: Settings language and state');

    w.LidyaI18n.setLanguage('az');

    await permissions.openSeat(3);

    assert.equal(
      panel().querySelector('h3').textContent,
      '✋ 3. Oturacaq • Əyləşmə müraciətləri'
    );

    assert.equal(
      panel().querySelector('.seat-person b')
        .textContent,
      'Kullanıcı'
    );

    const approve=panel().querySelector(
      '.seat-person .accept'
    );

    assert.equal(
      approve.getAttribute('aria-label'),
      'Əyləşməyi təsdiqlə'
    );

    approve.click();
    await tick();

    const decision=requests.find(
      ([path])=>path.endsWith('/decision')
    );

    assert.equal(decision[1].method,'POST');

    assert.deepEqual(
      JSON.parse(decision[1].body),
      {accept:true}
    );

    console.log('PASS: Seat request API unchanged');

    await permissions.invite(3);

    const invite=panel().querySelector(
      '.seat-person button'
    );

    assert.equal(
      invite.getAttribute('aria-label'),
      'Kullanıcı adlı istifadəçini dəvət et'
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      invite.getAttribute('aria-label'),
      'Kullanıcı adlı kullanıcıyı davet et'
    );

    invite.click();
    await tick();

    const invitation=requests.find(
      ([path])=>path.endsWith('/seats/3/invite')
    );

    assert.deepEqual(
      JSON.parse(invitation[1].body),
      {user_id:'peer-1'}
    );

    console.log('PASS: Invitation and nickname preservation');

    state.can_manage=false;

    w.LidyaI18n.setLanguage('az');

    await permissions.openSettings();

    assert.equal(
      panel().querySelector('[data-error]').textContent,
      'Yalnız otaq sahibi və aktiv moderatorlar daxil ola bilərlər.'
    );

    assert.equal(
      panel().querySelector('[data-on]'),
      null
    );

    console.log('PASS: Permission enforcement unchanged');

    permissions.closeUi();

    state.actions=[{
      id:'invite-1',
      kind:'invite',
      own:true,
      seat_number:4
    }];

    w.dispatchEvent(
      new w.Event('erischat:room-opened')
    );

    await tick();

    const notice=d.querySelector(
      '[data-seat-alert="invite-1"]'
    );

    assert(notice);

    assert.equal(
      notice.querySelector('p').textContent,
      '4 nömrəli oturacaq üçün mikrofon dəvəti aldınız.'
    );

    const count=requests.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      notice.querySelector('p').textContent,
      '4 numaralı koltuk için mikrofon daveti aldınız.'
    );

    assert.equal(requests.length,count);

    console.log('PASS: Incoming invitation language switch');

    w.dispatchEvent(
      new w.Event('erischat:room-closed')
    );

    assert.equal(
      d.querySelector('.seat-permission-notice'),
      null
    );

    console.log('PASS: Room cleanup');
    console.log('=== SEAT PERMISSION AZ REGRESSION PASS ===');

  }finally{
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
