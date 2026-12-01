const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body>
      <section id="erisRoomSurface" class="show">
        <div class="room-v3-panel show">
          <button data-tab="users" class="active"></button>
          <div id="roomV3Body"></div>
        </div>
      </section>
    </body></html>
  `,{
    url:'https://lidya.test',
    runScripts:'outside-only',
    pretendToBeVisual:true
  });

  const w=dom.window,d=w.document;
  const calls=[],toasts=[];

  const rows=[
    {
      user_id:'owner',
      nickname:'Oda sahibi',
      role:'owner',
      seat_number:1
    },
    {
      user_id:'peer',
      nickname:'Kullanıcı',
      role:'user',
      seat_number:3
    },
    {
      user_id:'mod',
      nickname:'Moderatör',
      role:'moderator'
    }
  ];

  const room={
    id:'room-1',
    current_user_id:'owner',
    is_owner:true
  };

  w.ErisRoom={
    async members(){
      return rows;
    },
    async moderators(){
      return rows.filter(r=>r.role!=='user');
    },
    async bans(){
      return [{
        user_id:'banned',
        display_name:'Kullanıcı'
      }];
    },
    async chatMutes(){
      return [{
        user_id:'muted',
        nickname:'Kullanıcı'
      }];
    },
    async superKickStatus(){
      return {allowed:true,remaining:3};
    },
    async superKick(...args){
      calls.push(['superKick',...args]);
      return {ok:true};
    },
    async ban(...args){
      calls.push(['ban',...args]);
    },
    async muteChat(...args){
      calls.push(['muteChat',...args]);
    },
    async addModerator(...args){
      calls.push(['addModerator',...args]);
    },
    async removeModerator(...args){
      calls.push(['removeModerator',...args]);
    },
    async unban(...args){
      calls.push(['unban',...args]);
    },
    async unmuteChat(...args){
      calls.push(['unmuteChat',...args]);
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

    const a=s.indexOf('  const roomMemberTr=');
    const b=s.indexOf(
      '  async function settings(body,r){',a
    );

    assert(a>=0&&b>a);

    w.eval(`(()=>{
      const roomId=()=> 'room-1';
      const userId=()=> 'owner';
      const roomApi=()=>window.ErisRoom;
      const surface=()=>document.getElementById(
        'erisRoomSurface'
      );
      const openMenu=async()=>{};
      ${s.slice(a,b)}

      window.testMembers={
        render(body,r,rows,status){
          const state={
            body,
            panel:body.closest('.room-v3-panel'),
            room:'room-1',
            user:'owner',
            busy:0,
            pendingSuperKicks:new Map()
          };

          onlineUsersState=state;

          renderOnlineUsers(
            body,r,rows,status,state
          );
        },
        staff,guests,bans,mutes,
        moderators,promote
      };
    })()`);

    const body=d.getElementById('roomV3Body');

    const tr=key=>w.LidyaI18n.t(key);

    const button=(card,key)=>
      [...card.querySelectorAll('button')]
        .find(b=>b.textContent===tr(key));

    w.LidyaI18n.setLanguage('az');

    w.testMembers.render(
      body,room,rows,
      {allowed:true,remaining:3}
    );

    assert.equal(
      body.querySelector('.room-v3-note')
        .textContent,
      '3 onlayn istifadəçi'
    );

    const peer=body.querySelectorAll(
      '.room-v3-card'
    )[1];

    assert.equal(
      peer.querySelector('b').textContent,
      'Kullanıcı'
    );

    assert.equal(
      peer.querySelector('small').textContent,
      'İstifadəçi · 3. oturacaq'
    );

    const premium=peer.querySelector(
      '.lidya-super-kick-btn'
    );

    assert.equal(
      premium.textContent,
      w.LidyaI18n.format(
        '👑 Süper At · {0}/5',[3]
      )
    );

    const before=calls.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      peer.querySelector('small').textContent,
      'Kullanıcı · 3. koltuk'
    );

    assert.equal(
      premium.textContent,
      '👑 Süper At · 3/5'
    );

    assert.equal(calls.length,before);

    console.log('PASS: Member roles and live language switch');

    w.LidyaI18n.setLanguage('az');

    let confirmation='';

    w.confirm=value=>{
      confirmation=value;
      return false;
    };

    await premium.onclick();

    assert.equal(
      confirmation,
      'Kullanıcı super çıxarış səlahiyyəti ilə otaqdan çıxarılsın?'
      +'\nQalan hüququnuz: 3/5'
    );

    assert.equal(
      calls.filter(x=>x[0]==='superKick').length,
      0
    );

    await button(peer,'Odadan at').onclick();

    assert.equal(
      confirmation,
      'Kullanıcı otaqdan çıxarılsın?'
    );

    assert.equal(
      calls.filter(x=>x[0]==='ban').length,0
    );

    console.log('PASS: Cancelled moderation has no side effects');

    await button(peer,'Chatte sustur').onclick();

    assert.deepEqual(
      calls.at(-1),
      ['muteChat','room-1','peer']
    );

    console.log('PASS: Moderation target preserved');

    await w.testMembers.promote(body,room);

    assert.equal(
      body.querySelector('b').textContent,
      'Kullanıcı'
    );

    assert.equal(
      body.querySelector('small').textContent,
      tr('Oda kullanıcısı')
    );

    await body.querySelector('button').onclick();

    assert.deepEqual(
      calls.at(-1),
      ['addModerator','room-1','peer']
    );

    await w.testMembers.moderators(body,room);

    await body.querySelector('button').onclick();

    assert.deepEqual(
      calls.at(-1),
      ['removeModerator','room-1','mod']
    );

    console.log('PASS: Moderator assignment and removal');

    await w.testMembers.bans(body,room);

    assert.equal(
      body.querySelector('small').textContent,
      tr('Odadan atıldı')
    );

    await body.querySelector('button').onclick();

    assert.deepEqual(
      calls.at(-1),
      ['unban','room-1','banned']
    );

    await w.testMembers.mutes(body,room);

    await body.querySelector('button').onclick();

    assert.deepEqual(
      calls.at(-1),
      ['unmuteChat','room-1','muted']
    );

    console.log('PASS: Ban and mute removal targets');

    await w.testMembers.staff(body,room);

    assert.equal(
      body.querySelector('b').textContent,
      'Oda sahibi'
    );

    assert.equal(
      body.querySelector('small').textContent,
      tr('👑 Oda sahibi')
    );

    await w.testMembers.guests(body,room);

    assert.equal(
      body.querySelector('small').textContent,
      '3. oturacaq'
    );

    w.testMembers.render(
      body,
      {...room,is_owner:false,is_moderator:false},
      rows,
      null
    );

    const normalPeer=body.querySelectorAll(
      '.room-v3-card'
    )[1];

    assert.equal(
      button(normalPeer,'Odadan at'),
      undefined
    );

    assert.equal(
      button(normalPeer,'Chatte sustur'),
      undefined
    );

    console.log('PASS: Member permission isolation');
    console.log('=== ROOM MEMBERS AZ REGRESSION PASS ===');

  }finally{
    await Promise.resolve();
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
