const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body>
      <section id="erisRoomSurface" class="show">
        <div class="room-v5-panel">
          <section class="room-v5-dialog"></section>
        </div>
      </section>
    </body></html>
  `,{
    url:'https://lidya.test',
    runScripts:'outside-only'
  });

  const w=dom.window,d=w.document;
  const requests=[],actions=[],toasts=[];

  const room={
    id:'room-1',
    name:'Oda Merkezi',
    public_id:'123456789012',
    level:3,
    is_owner:false,
    is_moderator:false,
    can_manage:false
  };

  let platformRole=null;

  w.ErisRoom={
    async get(id){
      requests.push(['room',id]);
      return {...room};
    }
  };

  w.ErisPlatform={
    async api(path){
      requests.push(['api',path]);
      return {role:platformRole};
    }
  };

  w.ErisRoomCompleteV3={
    openMenu(tab){
      actions.push(['menu',tab]);
    }
  };

  w.ErisBan={
    openRoom(id){
      actions.push(['ban',id]);
    }
  };

  w.ErisLudo={
    open(){
      actions.push(['ludo']);
    }
  };

  w.toast=value=>toasts.push(value);

  try{
    w.eval(fs.readFileSync(
      'frontend/lidya-i18n.js','utf8'
    ));

    const s=fs.readFileSync(
      'frontend/room-reference-ui.js','utf8'
    );

    const a=s.indexOf('  const roomCenterTr=');
    const b=s.indexOf('  async function theme(){',a);

    assert(a>=0&&b>a);

    w.eval(`(()=>{
      const rid=()=> 'room-1';
      const roomApi=()=>window.ErisRoom;
      const isOwner=r=>r.is_owner===true;
      const panel=()=>document.querySelector(
        '.room-v5-dialog'
      );
      let centerMenuRevision=0;
      const root=()=>document.getElementById(
        'erisRoomSurface'
      );
      const closePanels=()=>{
        centerMenuRevision++;
        document.querySelector('.room-v5-panel')
          .classList.remove('show');
      };
      const theme=()=>{};
      ${s.slice(a,b)}
      window.testRoomCenter=menu;
      window.testRoomTools=()=>openCenter('tools');
    })()`);

    const q=s=>d.querySelector(s);

    const button=key=>q(
      '[data-v5="'+key+'"]'
    );

    const tr=key=>w.LidyaI18n.t(key);

    w.LidyaI18n.setLanguage('az');

    await w.testRoomCenter();

    assert.equal(
      q('.room-center-heading h2').textContent,
      'Otaq Mərkəzi'
    );

    assert.equal(
      q('.room-center-identity-text strong')
        .textContent,
      'Oda Merkezi'
    );

    assert.equal(
      q('.room-center-identity-text small')
        .textContent,
      'ID: 123456789012'
    );

    assert.equal(
      q('.room-center-role').textContent,
      'İSTİFADƏÇİ'
    );

    for(const key of [
      'staff','bans','mutes','settings',
      'moderators','promote','theme',
      'adminroomban'
    ]){
      assert.equal(button(key),null,key);
    }

    assert.equal(button('ludo'),null);
    assert.equal(button('music'),null);

    await w.testRoomTools();

    assert.equal(button('settings'),null);
    assert.equal(button('info'),null);
    assert.ok(button('music'));

    assert.equal(
      button('ludo').getAttribute('aria-disabled'),
      'true'
    );

    button('ludo').click();

    assert.equal(
      toasts.at(-1),
      tr('Ludo 4. oda seviyesinde açılır.')
    );

    assert.equal(actions.length,0);

    console.log('PASS: Member permissions and game level gate');

    await w.testRoomCenter();

    const before=requests.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      q('.room-center-heading h2').textContent,
      'Oda Merkezi'
    );

    assert.equal(requests.length,before);

    assert.equal(
      q('.room-center-role').textContent,
      'KULLANICI'
    );

    console.log('PASS: Live language switch without API calls');

    room.is_moderator=true;

    w.LidyaI18n.setLanguage('az');

    await w.testRoomCenter();

    assert.equal(
      q('.room-center-role').textContent,
      'MODERATOR'
    );

    assert(button('staff'));
    assert(button('bans'));
    assert(button('settings'));
    assert.equal(button('promote'),null);
    assert.equal(button('adminroomban'),null);

    button('bans').click();

    assert.deepEqual(
      actions.at(-1),['menu','bans']
    );

    console.log('PASS: Moderator permissions unchanged');

    room.is_moderator=false;
    room.is_owner=true;

    await w.testRoomCenter();

    assert.equal(
      q('.room-center-role').textContent,
      'OTAQ SAHİBİ'
    );

    assert(button('moderators'));
    assert(button('promote'));
    assert(button('theme'));

    button('promote').click();

    assert.deepEqual(
      actions.at(-1),['menu','promote']
    );

    console.log('PASS: Owner permissions unchanged');

    room.is_owner=false;
    platformRole='UA';

    await w.testRoomCenter();

    assert(button('adminroomban'));

    button('adminroomban').click();

    assert.deepEqual(
      actions.at(-1),
      ['ban','123456789012']
    );

    platformRole='SA';

    await w.testRoomCenter();

    assert.equal(button('adminroomban'),null);

    console.log('PASS: Platform admin role isolation');

    room.level=4;

    await w.testRoomCenter();

    assert.equal(button('ludo'),null);
    assert.equal(button('music'),null);

    await w.testRoomTools();

    assert.equal(button('settings'),null);
    assert.equal(button('info'),null);
    assert.ok(button('music'));

    assert.equal(
      button('ludo').getAttribute('aria-disabled'),
      'false'
    );

    button('ludo').click();

    assert.deepEqual(
      actions.at(-1),['ludo']
    );

    console.log('PASS: Game unlock rule preserved');
    console.log('=== ROOM CENTER AZ REGRESSION PASS ===');

  }finally{
    await Promise.resolve();
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
