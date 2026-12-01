const {JSDOM}=require('jsdom');
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
  const dom=new JSDOM('<html><body><div id="erisLiveTitle">Oda</div></body></html>',{url:'https://lidya.test',runScripts:'outside-only'});
  const w=dom.window,d=w.document,calls=[],toasts=[],opened=[];
  const read=name=>fs.readFileSync('frontend/'+name,'utf8');
  try{
    w.eval(read('lidya-i18n.js'));
    w.ErisPlatform={api:async(path,options={})=>{
      calls.push([path,options.method||'GET',options.body===undefined?null:JSON.parse(options.body)]);
      return {ok:true};
    }};
    // Load the real transport wrapper, not a fake ErisRoom object.
    w.eval(read('room-actions.js'));
    const api=w.ErisRoom;
    w.LidyaI18n.setLanguage('az');
    await api.rename('room/1',' Oda adı ');
    assert.deepEqual(calls.at(-1),['/rooms/room%2F1/name','PATCH',{name:'Oda adı'}]);
    await api.setCapacity('room/1',16);
    assert.deepEqual(calls.at(-1),['/rooms/room%2F1/seats','PATCH',{seat_count:16}]);
    await api.setTheme('room/1','vip');
    assert.deepEqual(calls.at(-1),['/rooms/room%2F1/theme','PATCH',{theme:'vip'}]);
    await api.setPassword('room/1','0123','9876');
    assert.deepEqual(calls.at(-1),['/rooms/room%2F1/password','PUT',{password:'0123',current_password:'9876'}]);
    await api.acceptInvite('invite/1');
    assert.deepEqual(calls.at(-1),['/rooms/invites/invite%2F1/accept','POST',{}]);
    await api.rejectInvite('invite/2');
    assert.deepEqual(calls.at(-1),['/rooms/invites/invite%2F2/reject','POST',{}]);
    console.log('PASS: Real room API contract, identifiers and password digits');
    const source=read('room-reference-ui.js');
    const a=source.indexOf('  async function setCapacity(value){');
    const b=source.indexOf('  function mic(){',a);
    assert(a>=0&&b>a);
    w.toast=value=>toasts.push(value);
    w.openRoom=(...args)=>opened.push(args);
    w.eval(`(()=>{
      const roomApi=()=>window.ErisRoom;
      const rid=()=> 'room/1';
      const q=id=>document.getElementById(id);
      const roomCenterTr=key=>window.LidyaI18n.t(key);
      ${source.slice(a,b)}
      window.testCapacity=setCapacity;
    })()`);
    const before=calls.length;
    await w.testCapacity(13);
    assert.equal(calls.length,before);
    assert.equal(toasts.at(-1),'Oturacaq sayı 12 və ya 16 ola bilər.');
    await w.testCapacity(12);
    assert.deepEqual(calls.at(-1),['/rooms/room%2F1/seats','PATCH',{seat_count:12}]);
    assert.equal(toasts.at(-1),'12 oturacaq tutumu yadda saxlanıldı ✓');
    assert.deepEqual(opened.at(-1),['room/1','Oda']);
    w.LidyaI18n.setLanguage('tr');
    await w.testCapacity(16);
    assert.equal(toasts.at(-1),'16 koltuk kapasitesi kaydedildi ✓');
    console.log('PASS: Capacity validation and localized result');
    assert(source.includes("1:'Temel oda • 12 koltuk'"));
    assert.equal(w.LidyaI18n.t('Temel oda • 12 koltuk'),'Temel oda • 12 koltuk');
    w.LidyaI18n.setLanguage('az');
    assert.equal(w.LidyaI18n.t('Temel oda • 12 koltuk'),'Əsas otaq • 12 oturacaq');
    // Exercise the exact nickname expression used by the menu.
    const nameSource=source.match(/seat\.dataset\.seatNickname\|\|seat\.getAttribute\('aria-label'\)\|\|([^,\n]+)/);
    assert(nameSource);
    const seat=d.createElement('button');
    seat.dataset.seatNickname='Kullanıcı';
    seat.setAttribute('aria-label','Oturacaq 3 • Kullanıcı');
    const name=Function('seat','return '+nameSource[0])(seat);
    assert.equal(name,'Kullanıcı');
    assert(read('room-live.js').includes("b.dataset.seatNickname=occupied?String(seat.nickname||seat.user_name||''):'';"));
    console.log('PASS: Raw seat nickname independent of translated accessibility label');
    console.log('=== ROOM FINAL CONTRACT AZ PASS ===');
  }finally{await Promise.resolve();w.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
