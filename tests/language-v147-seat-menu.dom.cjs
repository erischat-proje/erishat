const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body>
      <section id="erisRoomSurface" class="show">
        <div id="erisLiveSeats"></div>
      </section>
    </body></html>
  `,{
    url:'https://lidya.test',
    runScripts:'outside-only',
    pretendToBeVisual:true
  });

  const w=dom.window,d=w.document;
  const calls=[];

  // Track animation frames owned by this test.
  const pendingFrames=new Set();
  let closing=false;

  const nativeRequestFrame=
    w.requestAnimationFrame.bind(w);

  const nativeCancelFrame=
    w.cancelAnimationFrame.bind(w);

  w.requestAnimationFrame=callback=>{
    if(closing)return 0;

    const id=nativeRequestFrame(timestamp=>{
      pendingFrames.delete(id);
      if(!closing)callback(timestamp);
    });

    pendingFrames.add(id);
    return id;
  };

  w.cancelAnimationFrame=id=>{
    pendingFrames.delete(id);
    nativeCancelFrame(id);
  };

  w.ErisCurrentRoomId='room-test';
  w.ErisCurrentUserId='me';
  w.__erisRoomPermissions={is_owner:true};

  w.ErisRoom={
    async joinSeat(id,number){
      calls.push(['join',id,number]);
    },
    async muteSeat(id,number){
      calls.push(['mute',id,number]);
    },
    async ban(id,user){
      calls.push(['ban',id,user]);
    }
  };

  w.ErisRoomUI={async refresh(){}};

  const read=name=>fs.readFileSync(
    'frontend/'+name,'utf8'
  );

  const extract=(source,start,end)=>{
    const a=source.indexOf(start);
    const b=source.indexOf(end,a);
    assert(a>=0&&b>a);
    return source.slice(a,b);
  };

  const tick=()=>new Promise(
    resolve=>setTimeout(resolve,70)
  );

  try{
    w.eval(read('lidya-i18n.js'));

    const live=extract(
      read('room-live.js'),
      '  const roomSeatTr=',
      '  function attachRoomChat('
    );

    w.eval(`(()=>{
      const renderSeatNobilityBadge=()=>{};
      const token=()=>localStorage.getItem(
        'erischat_access_token'
      )||localStorage.getItem(
        'erischat.accessToken.v1'
      )||localStorage.getItem('token')||'';
      let roomOpenRequest=1;
      ${live}
      window.testRenderSeats=renderRoomSeats;
    })()`);

    const menu=extract(
      read('room-reference-ui.js'),
      '  const seatMenuTr=',
      '  function seatActions('
    );

    w.eval(`(()=>{
      const roomId=()=>window.ErisCurrentRoomId;
      const userId=()=>window.ErisCurrentUserId;
      const roomApi=()=>window.ErisRoom;
      const surface=()=>document.getElementById(
        'erisRoomSurface'
      );
      ${menu}
    })()`);

    w.LidyaI18n.setLanguage('az');

    w.testRenderSeats('room-test','Oda',[
      {
        seat_number:1,
        user_id:'me',
        nickname:'Sen'
      },
      {
        seat_number:2,
        user_id:'peer',
        nickname:'Kullanıcı'
      },
      {
        seat_number:3,
        locked:true
      }
    ],12);

    const seat=n=>d.querySelector(
      '[data-seat-number="'+n+'"]'
    );

    assert.equal(
      seat(2).querySelector('b').textContent,
      'Kullanıcı'
    );

    assert.equal(
      seat(3).getAttribute('aria-label'),
      'Kilidli oturacaq 3'
    );

    assert.equal(
      seat(4).getAttribute('aria-label'),
      'Boş oturacaq 4'
    );

    const unchangedSeat=seat(2);

    w.testRenderSeats('room-test','Oda',[
      {
        seat_number:1,
        user_id:'me',
        nickname:'Sen'
      },
      {
        seat_number:2,
        user_id:'peer',
        nickname:'Kullanıcı'
      },
      {
        seat_number:3,
        locked:true
      }
    ],12);

    assert.equal(seat(2),unchangedSeat);

    console.log('PASS: Real DOM seat identity preserved');
    console.log('PASS: Seat labels and nickname preservation');

    w.eval(read('room-menu-polish.js'));

    w.ErisRoomSeatMenu(seat(4));

    await tick();

    const button=key=>d.querySelector(
      '#eris-seat-actions button[data-l10n-aria-label="'+key+'"]'
    );

    const join=button('Koltuğa otur');

    assert(join);

    assert.equal(
      join.getAttribute('aria-label'),
      'Oturacağa əyləş'
    );

    assert(join.querySelector('[data-erm-icon="plus"]'));

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      join.getAttribute('aria-label'),
      'Koltuğa otur'
    );

    assert.equal(calls.length,0);

    join.click();
    await tick();

    assert.deepEqual(
      calls.at(-1),['join','room-test',4]
    );

    console.log('PASS: Seat join and live language switch');

    w.LidyaI18n.setLanguage('az');
    w.ErisRoomSeatMenu(seat(2));

    await tick();

    const mute=button('Koltuk mikrofonunu sustur');

    assert(mute);

    assert.equal(
      mute.title,
      'Oturacağın mikrofonunu söndür'
    );

    mute.click();
    await tick();

    assert.deepEqual(
      calls.at(-1),['mute','room-test',2]
    );

    console.log('PASS: Moderator mute API unchanged');

    w.ErisRoomSeatMenu(seat(2));

    let confirmation='';

    w.confirm=value=>{
      confirmation=value;
      return false;
    };

    button('Kullanıcıyı odadan at').click();
    await tick();

    assert.equal(
      confirmation,
      'Bu istifadəçi otaqdan çıxarılsın?'
    );

    assert.equal(
      calls.filter(row=>row[0]==='ban').length,
      0
    );

    console.log('PASS: Cancelled moderation has no side effect');

    w.__erisRoomPermissions={};
    w.ErisRoomSeatMenu(seat(2));

    assert.equal(
      button('Kullanıcıyı odadan at'),
      null
    );

    assert.equal(
      button('Koltuk mikrofonunu sustur'),
      null
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      seat(4).getAttribute('aria-label'),
      'Boş koltuk 4'
    );

    assert.equal(
      seat(2).querySelector('b').textContent,
      'Kullanıcı'
    );

    console.log('PASS: Permission and nickname isolation');
    console.log('=== SEAT MENU AZ REGRESSION PASS ===');

  }finally{
    closing=true;

    for(const id of pendingFrames){
      nativeCancelFrame(id);
    }

    pendingFrames.clear();

    await Promise.resolve();

    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
