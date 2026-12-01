const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body>
      <section id="erisRoomSurface" class="show">
        <b id="erisLiveTitle">Oda</b>
      </section>
    </body></html>
  `,{
    url:'https://lidya.test',
    runScripts:'outside-only'
  });

  const w=dom.window,d=w.document;

  const read=name=>fs.readFileSync(
    'frontend/'+name,'utf8'
  );

  const section=(s,start,end)=>{
    const a=s.indexOf(start);
    const b=s.indexOf(end,a);

    assert(a>=0&&b>a);
    return s.slice(a,b);
  };

  try{
    w.eval(read('lidya-i18n.js'));

    w.eval(`(()=>{
      ${section(
        read('room-live.js'),
        '  function roomPasswordModal(',
        '  function seatCountForRoom('
      )}

      window.testLegacyPassword=roomPasswordModal;
    })()`);

    w.eval(`(()=>{
      const esc=v=>String(v)
        .replaceAll('&','&amp;')
        .replaceAll('<','&lt;')
        .replaceAll('>','&gt;');

      ${section(
        read('room-reference-ui.js'),
        '  function passwordModal(',
        '  window.ErisRoomCenterMenu=menu;'
      )}

      window.testActivePassword=passwordModal;
    })()`);

    const q=selector=>d.querySelector(selector);

    const cells=()=>[
      ...d.querySelectorAll('.erp-cell')
    ];

    const setDigits=value=>{
      cells().forEach((cell,index)=>{
        cell.value=value[index]||'';
      });
    };

    w.LidyaI18n.setLanguage('az');

    const pending=w.testActivePassword('');

    assert.equal(
      q('.erp-title').textContent,
      '🔒 Otağa giriş şifrəsi'
    );

    assert.equal(
      q('.erp-sub').textContent,
      '4 rəqəmli otaq şifrəsini daxil et'
    );

    assert.equal(cells().length,4);

    assert.equal(
      cells()[0].getAttribute('aria-label'),
      'Şifrənin 1-ci rəqəmi'
    );

    setDigits('12');

    q('.erp-ok').click();

    assert.equal(
      q('.erp-error').textContent,
      '4 rəqəmli şifrəni tamamla.'
    );

    assert(q('#eris-room-password-modal'));

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      q('.erp-error').textContent,
      '4 haneli şifreyi tamamla.'
    );

    assert.equal(
      cells().map(c=>c.value).join(''),'12'
    );

    w.LidyaI18n.setLanguage('az');

    setDigits('0123');

    q('.erp-ok').click();

    assert.equal(await pending,'0123');

    console.log('PASS: Four-digit input and language switch');

    const retry=w.testActivePassword('wrong');

    assert.equal(
      q('.erp-title').textContent,
      '🔒 Otağa giriş şifrəsi'
    );

    assert.equal(
      q('.erp-error').textContent,
      'Şifrə yanlışdır. Yenidən cəhd et.'
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      q('.erp-error').textContent,
      'Şifre yanlış. Tekrar dene.'
    );

    q('.erp-x').click();

    assert.equal(await retry,null);

    console.log('PASS: Wrong-password retry and cancellation');

    w.LidyaI18n.setLanguage('az');

    const edit=w.testActivePassword(
      'Şifreyi Değiştir','1234'
    );

    assert.equal(
      q('.erp-title').textContent,
      '🔒 Şifrəni dəyiş'
    );

    assert.equal(
      cells().map(c=>c.value).join(''),'1234'
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      cells().map(c=>c.value).join(''),'1234'
    );

    setDigits('5678');
    q('.erp-ok').click();

    assert.equal(await edit,'5678');

    console.log('PASS: Password edit preserves entered digits');

    w.LidyaI18n.setLanguage('az');

    const legacy=w.testLegacyPassword('wrong');

    assert.equal(
      q('.erp-title').textContent,
      '🔒 Otaq şifrəsi'
    );

    assert.equal(
      q('.erp-error').textContent,
      'Şifrə yanlışdır. Yenidən cəhd et.'
    );

    setDigits('1');
    q('.erp-ok').click();

    assert.equal(
      q('.erp-error').textContent,
      'Tam 4 rəqəm daxil et.'
    );

    q('.erp-backdrop').click();

    assert.equal(await legacy,null);

    console.log('PASS: Legacy password modal');

    // Existing retry detection stays independent
    // of the selected interface language.
    const live=read('room-live.js');

    assert(live.includes(
      'attempt<3&&!joined'
    ));

    assert(live.includes(
      "attemptMessage='wrong'"
    ));

    assert(live.includes(
      '/şifre|kilitli|password/i'
    ));

    console.log('PASS: Original retry rule preserved');
    console.log('=== ROOM PASSWORD AZ REGRESSION PASS ===');

  }finally{
    await Promise.resolve();
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
