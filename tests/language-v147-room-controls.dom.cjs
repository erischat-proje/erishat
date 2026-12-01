const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body>
      <section id="erisRoomSurface" class="show">
        <button id="erisRoomGift"></button>
        <button id="erisRoomMusic"></button>
        <button id="erisRoomWallpaper"></button>
        <button id="erisRoomMoreTop"></button>
        <button id="erisRoomLeaveTop"></button>
        <div class="eris-room-emblem"></div>
      </section>
    </body></html>
  `,{
    url:'https://lidya.test',
    runScripts:'outside-only',
    pretendToBeVisual:true
  });

  const w=dom.window,d=w.document;
  const requests=[],toasts=[];
  let rows=[];

  w.ErisCurrentRoomId='room-test';
  w.toast=value=>toasts.push(value);

  w.ErisPlatform={
    async api(path,options){
      requests.push([path,options]);
      if(path.includes('gift-leaderboard'))return rows;
      return {ok:true};
    }
  };

  const load=name=>w.eval(
    fs.readFileSync('frontend/'+name,'utf8')
  );

  try{
    load('lidya-i18n.js');
    load('room-actions.js');
    load('room-modern-controls.js');
    load('room-menu-polish.js');

    w.dispatchEvent(
      new w.Event('erischat:room-opened')
    );

    const tick=()=>new Promise(
      resolve=>setTimeout(resolve,60)
    );

    await tick();

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      d.querySelector('#erisRoomMoreTop')
       .getAttribute('aria-label'),
      'Otaq menyusu'
    );

    assert.equal(
      d.querySelector('#erisRoomLeaveTop').title,
      'Otaqdan çıx'
    );

    assert.equal(
      d.querySelector('#erisRoomFloatingBubble')
       .getAttribute('aria-label'),
      'Otağa qayıt'
    );

    console.log('PASS: AZ room accessibility labels');

    d.querySelector('#erisRoomContributionButton')
     .click();

    await tick();

    const ranking=d.querySelector('#erisRoomContribution');

    assert.equal(
      ranking.querySelector('h2').textContent,
      w.LidyaI18n.t('Oda katkısı')
    );

    assert.equal(
      ranking.querySelector('.rc-list').textContent,
      w.LidyaI18n.t(
        'Bu dönemde henüz odaya hediye gönderilmedi.'
      )
    );

    const before=requests.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      ranking.querySelector('h2').textContent,
      'Oda katkısı'
    );

    assert.equal(requests.length,before);

    console.log('PASS: Live ranking language switch');

    rows=[{
      rank:1,
      nickname:'Kullanıcı',
      user_id:'test-user',
      total_lidya:1250
    }];

    ranking.querySelector('[data-period="weekly"]')
      .click();

    await tick();

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      ranking.querySelector('.rc-name').textContent,
      'Kullanıcı'
    );

    assert.equal(
      ranking.querySelector('.rc-amount').textContent,
      (1250).toLocaleString('az-AZ')+' Lidya'
    );

    console.log('PASS: Nickname and numeric preservation');

    await assert.rejects(
      w.ErisRoom.addMusic('room-test','',null),
      error=>error.message===w.LidyaI18n.t(
        'Telefonundan bir müzik dosyası seç.'
      )
    );

    await w.ErisRoom.rename('room-test','Türkçe Oda');

    const [path,options]=requests.at(-1);

    assert.equal(path,'/rooms/room-test/name');
    assert.equal(options.method,'PATCH');
    assert.equal(
      JSON.parse(options.body).name,
      'Türkçe Oda'
    );

    console.log('PASS: Room API payload unchanged');

    assert.equal(
      requests.filter(([,opts])=>
        opts?.method==='POST'
      ).length,0
    );

    console.log('PASS: Language switch creates no purchases');
    console.log('=== V147 ROOM CONTROLS TEST PASS ===');
  }finally{
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
