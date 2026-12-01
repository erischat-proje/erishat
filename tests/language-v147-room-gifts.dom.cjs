const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(
    '<html><body></body></html>',
    {
      url:'https://lidya.test',
      runScripts:'outside-only'
    }
  );

  const w=dom.window,d=w.document;
  const calls=[],toasts=[],previews=[];
  let balance=100,completeSend;

  const read=name=>fs.readFileSync(
    'frontend/'+name,'utf8'
  );

  const tick=()=>new Promise(
    resolve=>setTimeout(resolve,30)
  );

  w.ErisCurrentRoomId='room-1';

  w.ErisPlatform={
    async getMe(){
      return {lidya:balance};
    },

    async api(path,options={}){
      calls.push([path,options]);

      if(path.endsWith('/members')){
        return [{
          user_id:'peer',
          nickname:'Odadaki herkes'
        }];
      }

      if(path.endsWith('/favorites/gifts')){
        return {items:[{id:'gift-1'}]};
      }

      if(path.endsWith('/gifts')){
        return new Promise(
          resolve=>completeSend=resolve
        );
      }

      throw Error('Unexpected API: '+path);
    }
  };

  w.ErisRoomGift={
    async catalog(){
      return [{
        id:'gift-1',
        gift_key:'gift-1',
        name:'Bir hediye seç',
        price:10,
        image_url:'./test.png'
      },{
        id:'copper-1',
        gift_key:'copper-1',
        name:'Bakır yüzük',
        price:100,
        image_url:'./ring.png'
      }];
    }
  };

  w.toast=value=>toasts.push(value);

  // Exercise the actual shared cinema sound setter.
  const stage=read('gift-stage.js');

  const a=stage.indexOf('  function soundEnabled(');
  const b=stage.indexOf(
    "  doc.addEventListener('pointerdown'",a
  );

  assert(a>=0&&b>a);

  w.eval(`(()=>{
    const global=window,doc=document;
    let enabled=true,active=null;
    const unlock=()=>{};

    ${stage.slice(a,b)}

    window.ErisGiftStage={soundEnabled};
  })()`);

  w.ErisGiftStage.preview=value=>
    previews.push(JSON.parse(JSON.stringify(value)));

  w.LidyaRingGiftStage={
    preview:value=>previews.push(JSON.parse(JSON.stringify(value)))
  };

  try{
    w.eval(read('lidya-i18n.js'));
    w.eval(read('room-gift-ui-live.js'));

    w.LidyaI18n.setLanguage('az');

    w.openRoomGift('room-1');

    await tick();

    const q=s=>d.querySelector(s);
    const tr=key=>w.LidyaI18n.t(key);

    const recipient=id=>q(
      '[data-rec="'+id+'"]'
    );

    assert.equal(
      recipient('@room').textContent,
      'Otaqdakı hər kəs'
    );

    assert.equal(
      recipient('peer').textContent,
      'Odadaki herkes'
    );

    assert.equal(
      q('.egp-name').textContent,
      'Bir hediye seç'
    );

    assert.equal(
      q('[data-category-title]').textContent,
      tr('Agora & Halk Pazarı')
    );

    assert.equal(
      q('[data-cat="favorites"]').hidden,
      false
    );

    console.log('PASS: Categories, favorites and raw recipient names');

    q('[data-preview="gift-1"]').click();

    assert.deepEqual(
      previews.at(-1),
      {gift_key:'gift-1',quantity:1}
    );

    assert.equal(
      calls.filter(x=>
        x[1].method==='POST'
      ).length,
      0
    );

    console.log('PASS: Preview remains free');

    recipient('peer').click();
    q('[data-gift="gift-1"]').click();
    q('[data-qty="99"]').click();

    const send=q('.egp-send');

    assert.equal(send.disabled,true);

    assert.equal(
      q('[data-budget]').textContent,
      tr('Bu seçim için bakiyen yetersiz.')
    );

    q('[data-qty="3"]').click();

    assert.equal(send.disabled,false);

    assert.equal(
      q('[data-total]').textContent,
      '30 Lidya'
    );

    assert.equal(
      q('[data-target]').textContent,
      'Alıcı: Odadaki herkes'
    );

    const search=q('input[type=search]');
    search.value='Bir hediye';

    search.oninput({target:search});

    const before=calls.length;

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      search.value,'Bir hediye'
    );

    assert.equal(
      q('[data-selected]').textContent,
      'Bir hediye seç × 3'
    );

    assert.equal(
      q('[data-total]').textContent,
      '30 Lidya'
    );

    assert.equal(calls.length,before);

    console.log('PASS: Balance, quantity and selection preserved');

    w.LidyaI18n.setLanguage('az');

    w.ErisGiftStage.soundEnabled(false);

    assert.equal(
      q('[data-gift-sound]').textContent,
      tr('Ses kapalı')
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      q('[data-gift-sound]').textContent,
      'Ses kapalı'
    );

    assert.equal(
      q('[data-gift-sound]')
        .getAttribute('aria-pressed'),
      'false'
    );

    w.LidyaI18n.setLanguage('az');

    console.log('PASS: Shared sound setting remains localized');

    const sending=send.onclick();

    await send.onclick();

    const payments=calls.filter(
      row=>row[1].method==='POST'
    );

    assert.equal(payments.length,1);

    assert.equal(
      payments[0][0],
      '/rooms/room-1/gifts'
    );

    assert.deepEqual(
      JSON.parse(payments[0][1].body),
      {
        target:'user',
        recipient_id:'peer',
        gift_key:'gift-1',
        quantity:3
      }
    );

    assert.equal(send.disabled,true);

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      send.textContent,'Gönderiliyor…'
    );

    w.LidyaI18n.setLanguage('az');

    completeSend({ok:true});

    await sending;

    assert.equal(
      q('#egpBalance').textContent,
      '70 Lidya'
    );

    assert.equal(
      toasts.at(-1),
      tr('Hediye gönderildi')
    );

    console.log('PASS: Original gift payload and duplicate-send guard');

    balance=100;

    w.openRoomGift('room-1');

    await tick();

    q('[data-cat="rings"]').click();

    q('[data-preview="copper-1"]').click();

    assert.deepEqual(
      previews.at(-1),
      {gift_key:'copper-1'}
    );

    assert.equal(
      calls.filter(
        row=>row[1].method==='POST'
      ).length,
      1
    );

    console.log('PASS: Ring preview remains free');

    w.ErisRoomGiftUI.close();

    console.log('=== ROOM GIFTS AZ REGRESSION PASS ===');

  }finally{
    await Promise.resolve();
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
