const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM(`
    <html><body>
      <div id="erisLiveMeta"></div>
      <section>
        <div class="eris-room-activity"></div>
        <div id="erisLiveChat"></div>
        <input id="erisLiveInput">
        <button id="erisLiveSend"></button>
      </section>
    </body></html>
  `,{
    url:'https://lidya.test',
    runScripts:'outside-only'
  });

  const w=dom.window,d=w.document;
  const sent=[],sockets=[],toasts=[];

  class WS{
    static OPEN=1;

    constructor(){
      this.readyState=1;
      sockets.push(this);
    }

    send(value){
      sent.push(JSON.parse(value));
    }

    close(){
      this.readyState=3;
      this.onclose?.({code:1000});
    }
  }

  w.WebSocket=WS;

  w.ResizeObserver=class{
    observe(){}
    disconnect(){}
  };

  w.ErisCurrentRoomId='room-1';

  w.ErisPlatform={
    getRealtimeUrl:path=>'wss://lidya.test'+path,
    getAccessToken:()=> 'test-token'
  };

  w.toast=value=>toasts.push(value);

  try{
    w.eval(fs.readFileSync(
      'frontend/lidya-i18n.js','utf8'
    ));

    const source=fs.readFileSync(
      'frontend/room-live.js','utf8'
    );

    const a=source.indexOf(
      '  function attachRoomChat('
    );

    const b=source.indexOf(
      '  async function openRoom(',a
    );

    assert(a>=0&&b>a);

    w.eval(`(()=>{
      let stopRoomHeartbeat=()=>{};
      let reconnectRoomTransport=()=>{};
      const blockedUsers=new Set(['blocked']);
      const queueRoomPresenceRefresh=()=>{};
      ${source.slice(a,b)}

      window.testChat=attachRoomChat;
      window.testStopChat=()=>stopRoomHeartbeat();
    })()`);

    const q=selector=>d.querySelector(selector);

    w.LidyaI18n.setLanguage('az');

    w.testChat('room-1');

    const socket=sockets[0];

    const receive=data=>socket.onmessage({
      data:JSON.stringify(data)
    });

    receive({
      type:'room_history',
      messages:[]
    });

    receive({
      type:'room_chat',
      id:'message-1',
      user_id:'peer',
      nickname:'Kullanıcı',
      text:'Gönderiliyor…',
      fan_level:5
    });

    const original=q(
      '[data-message-id="message-1"]'
    );

    assert.equal(
      original.querySelector('b').textContent,
      'Kullanıcı'
    );

    assert.equal(
      original.querySelector('.eris-chat-text')
        .textContent,
      'Gönderiliyor…'
    );

    assert.equal(
      original.querySelector('.eris-fan-badge')
        .alt,
      'Pərəstişkar səviyyəsi 5'
    );

    console.log('PASS: User-generated content unchanged');

    const input=q('#erisLiveInput');

    input.value='Türkçe mesaj';

    q('#erisLiveSend').click();

    assert.equal(sent.length,1);
    assert.equal(sent[0].type,'room_chat');
    assert.equal(sent[0].text,'Türkçe mesaj');

    const pending=q('[data-pending-chat]');

    assert.equal(
      pending.querySelector('small').textContent,
      'Göndərilir…'
    );

    input.value='Henüz gönderilmemiş mesaj';

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      pending.querySelector('small').textContent,
      'Gönderiliyor…'
    );

    assert.equal(
      input.value,
      'Henüz gönderilmemiş mesaj'
    );

    assert.equal(sent.length,1);
    assert.equal(sockets.length,1);

    console.log('PASS: Pending status and unsent draft preserved');

    w.LidyaI18n.setLanguage('az');

    receive({
      type:'room_chat_ack',
      client_nonce:sent[0].client_nonce
    });

    assert.equal(
      q('[data-pending-chat]'),null
    );

    console.log('PASS: Original message acknowledgment');

    receive({
      type:'room_gift',
      id:'gift-1',
      sender_nickname:'Kullanıcı',
      recipient_nickname:'Oda sahibi',
      gift_key:'Gül',
      total_price:100,
      recipient_amount:50,
      quantity:2
    });

    const gift=q(
      '[data-message-id="gift-gift-1"] .eris-chat-text'
    );

    assert.equal(
      gift.textContent,
      'Kullanıcı, Oda sahibi adlı istifadəçiyə Gül (100 🪙 ×2) göndərdi; Oda sahibi 50 🪙 qazandı.'
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      gift.textContent,
      'Oda sahibi isimli kullanıcıya Kullanıcı Gül (100 🪙 ×2) gönderdi; 50 🪙 kazandı.'
    );

    assert.equal(sent.length,1);

    console.log('PASS: Gift notification live translation');

    receive({
      type:'room_chat',
      id:'blocked-message',
      user_id:'blocked',
      nickname:'Blocked user',
      text:'Blocked content'
    });

    assert.equal(
      q('[data-message-id="blocked-message"]').hidden,
      true
    );

    console.log('PASS: Blocked-user visibility preserved');

    w.LidyaI18n.setLanguage('az');

    socket.readyState=3;
    input.value='Gönderilmemeli';

    q('#erisLiveSend').click();

    assert.equal(sent.length,1);

    assert.equal(
      input.value,'Gönderilmemeli'
    );

    assert.equal(
      toasts.at(-1),
      w.LidyaI18n.t(
        'Oda bağlantısı kesildi; mesaj gönderilmedi.'
      )
    );

    console.log('PASS: Offline send protection');
    console.log('=== ROOM CHAT AZ REGRESSION PASS ===');

  }finally{
    w.testStopChat?.();
    await Promise.resolve();
    dom.window.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
