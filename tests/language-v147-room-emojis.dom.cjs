const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body>
      <div id="erisRoomSurface" class="show">
        <div id="erisLiveSeats">
          <div class="eris-seat" data-user-id="me"></div>
          <div class="eris-seat" data-user-id="peer"></div>
        </div>
        <div class="eris-room-compose">
          <button id="erisLiveSend">Gönder</button>
        </div>
      </div>
    </body></html>
  `,{
    url:'https://lidya.test',
    runScripts:'outside-only'
  });

  const w=dom.window,d=w.document;
  const sent=[],toasts=[],requests=[];
  let level=2,unlocked=[
    'vip_1','vip_2','lidya_sticker_1'
  ];

  let fail=false,clock=100000;

  w.Date.now=()=>clock;

  w.localStorage.setItem(
    'erischat_access_token','test-token'
  );

  w.ErisCurrentRoomId='room-1';
  w.__erisCurrentRoomUserId='me';

  w.__erisRoomSocket={
    readyState:1,
    __erisRoomId:'room-1',
    send(value){
      sent.push(JSON.parse(value));
    }
  };

  w.ErisRoomBlocks=new Set();
  w.toast=value=>toasts.push(value);

  w.fetch=async(url,options)=>{
    requests.push([url,options]);

    return {
      ok:!fail,
      async json(){
        return {
          level,
          unlocked_ids:[...unlocked]
        };
      }
    };
  };

  const tick=()=>new Promise(
    resolve=>setTimeout(resolve,25)
  );

  try{
    w.eval(fs.readFileSync(
      'frontend/lidya-i18n.js','utf8'
    ));

    w.eval(fs.readFileSync(
      'frontend/room-emojis.js','utf8'
    ));

    const q=s=>d.querySelector(s);
    const tr=key=>w.LidyaI18n.t(key);
    const emoji=id=>q(
      '[data-emoji-id="'+id+'"]'
    );

    w.LidyaI18n.setLanguage('az');

    w.ErisRoomEmojis.open();

    await tick();

    assert.equal(
      q('header b').textContent,
      'Lidya emojiləri'
    );

    assert.equal(
      d.querySelectorAll('[data-emoji-id]').length,
      28
    );

    assert.equal(
      emoji('laugh').querySelector('.ee-label')
        .textContent,
      tr('Kahkaha')
    );

    q('[data-tab="vip"]').click();

    assert.equal(
      d.querySelectorAll('[data-emoji-id]').length,
      24
    );

    assert.equal(
      emoji('vip_2').getAttribute('aria-disabled'),
      'false'
    );

    assert.equal(
      emoji('vip_12').getAttribute('aria-disabled'),
      'true'
    );

    assert.equal(
      emoji('lidya_sticker_1')
        .getAttribute('aria-disabled'),
      'false'
    );

    assert.equal(
      emoji('lidya_sticker_2')
        .getAttribute('aria-disabled'),
      'true'
    );

    console.log('PASS: Standard and VIP collections');

    emoji('vip_12').click();

    assert.equal(sent.length,0);

    assert.equal(
      toasts.at(-1),
      w.LidyaI18n.format(
        'Bu emoji VIP {0} seviyesinde açılır.',
        [12]
      )
    );

    emoji('lidya_sticker_2').click();

    assert.equal(sent.length,0);

    assert.equal(
      toasts.at(-1),
      tr('VIP merkezinden Lidya çıkartmalarını etkinleştir.')
    );

    console.log('PASS: Locked VIP and sticker grants');

    q('[data-level="2"]').click();

    const selected=emoji('vip_2');
    const count=requests.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      selected.querySelector('.ee-label')
        .textContent,
      'Zümrüt Bakış'
    );

    assert.equal(
      q('[data-level="2"]')
        .getAttribute('aria-pressed'),
      'true'
    );

    assert.equal(
      emoji('vip_2'),selected
    );

    assert.equal(requests.length,count);
    assert.equal(sent.length,0);

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      selected.querySelector('.ee-label')
        .textContent,
      'Zümrüd baxış'
    );

    selected.click();

    assert.deepEqual(
      sent.at(-1),
      {
        type:'room_reaction',
        reaction_id:'vip_2'
      }
    );

    console.log('PASS: Live language switch and original reaction ID');

    w.ErisRoomEmojis.openInteraction('peer');

    assert.equal(
      d.querySelectorAll('[data-emoji-id]').length,
      6
    );

    emoji('send_heart').click();

    assert.equal(sent.length,1);

    assert.equal(
      toasts.at(-1),
      tr('Yeni emoji için biraz bekle.')
    );

    clock+=2100;

    emoji('send_heart').click();

    assert.deepEqual(
      sent.at(-1),
      {
        type:'room_reaction',
        reaction_id:'send_heart',
        target_user_id:'peer'
      }
    );

    console.log('PASS: Cooldown and targeted interaction');

    clock+=2100;

    w.ErisRoomEmojis.openVip();

    await tick();

    level=0;
    unlocked=[];

    w.dispatchEvent(
      new w.Event('erischat:vip-updated')
    );

    await tick();

    assert.equal(
      emoji('vip_2').getAttribute('aria-disabled'),
      'true'
    );

    const before=sent.length;

    emoji('vip_2').click();

    assert.equal(sent.length,before);

    console.log('PASS: VIP downgrade removes access');

    fail=true;

    w.ErisRoomEmojis.openVip();

    await tick();

    assert.equal(
      q('.ee-status').textContent,
      tr('VIP bilgisi alınamadı. Normal emojiler kullanılabilir.')
    );

    assert.equal(
      q('[data-retry]').hidden,false
    );

    q('[data-tab="standard"]').click();

    q('[data-user-id="me"]').remove();

    emoji('laugh').click();

    assert.equal(sent.length,before);

    assert.equal(
      toasts.at(-1),
      tr('Emoji göndermek için bir koltuğa otur.')
    );

    console.log('PASS: Lookup failure and seat requirement');

    w.ErisRoomEmojis.receive({
      id:'remote-1',
      room_id:'room-1',
      user_id:'peer',
      reaction_id:'vip_12',
      duration_ms:1000
    });

    const reaction=q(
      '[data-user-id="peer"] .eris-seat-reaction'
    );

    assert(reaction);

    assert.equal(
      reaction.getAttribute('aria-label'),
      tr('Lidya Efsanesi')
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      reaction.getAttribute('aria-label'),
      'Lidya Efsanesi'
    );

    w.ErisRoomBlocks.add('peer');

    w.dispatchEvent(
      new w.Event('erischat:room-blocks-updated')
    );

    assert.equal(
      q('.eris-seat-reaction'),null
    );

    console.log('PASS: Received reactions and blocked-user isolation');

    w.dispatchEvent(
      new w.Event('erischat:room-closed')
    );

    assert.equal(
      q('#erisRoomEmojiPanel').hidden,true
    );

    console.log('PASS: Room teardown');
    console.log('=== ROOM EMOJIS AZ REGRESSION PASS ===');

  }finally{
    await Promise.resolve();
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
