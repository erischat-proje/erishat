const {JSDOM}=require('jsdom');
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
  const dom=new JSDOM('<html><body></body></html>',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,d=w.document, calls=[],opened=[],toasts=[];
  const read=name=>fs.readFileSync('frontend/'+name,'utf8');
  let invitations=[],fail=false,poll;
  try{
    w.eval(read('lidya-i18n.js'));
    w.ErisAuth={user:{id:'me'}};
    w.ErisRoom={
      async pendingInvites(){calls.push(['poll']);return invitations;},
      async acceptInvite(id){calls.push(['accept',id]);if(fail)throw Error('Davet yanıtlanamadı.');return {room_id:'room-42'};},
      async rejectInvite(id){calls.push(['reject',id]);}
    };
    w.openRoom=(...args)=>opened.push(args);
    w.toast=msg=>toasts.push(msg);
    const realInterval=w.setInterval,realTimeout=w.setTimeout;
    w.setInterval=fn=>{poll=fn;return 1};w.setTimeout=()=>1;
    const source=read('room-reference-ui.js');
    const a=source.indexOf('/* Followed-user room invitations. */');
    const b=source.indexOf('\n})();',a);
    assert(a>=0&&b>a);
    try{w.eval(source.slice(a,b+'\n})();'.length));}
    finally{w.setInterval=realInterval;w.setTimeout=realTimeout;}
    assert.equal(typeof poll,'function');
    const invite={id:'invite-1',sender_name:'Kabul et',room_name:'Oda daveti'};
    invitations=[invite];
    w.LidyaI18n.setLanguage('az');
    await poll();
    const q=s=>d.querySelector('#eris-room-invitation-modal '+s);
    assert.equal(q('h2').textContent,'Otaq dəvəti');
    assert.equal(q('[data-room]').textContent,'Oda daveti');
    assert.equal(q('[data-message]').textContent,'İzlədiyiniz Kabul et adlı istifadəçi sizi otağına çağırır.');
    const count=calls.length;
    w.LidyaI18n.setLanguage('tr');
    assert.equal(q('[data-message]').textContent,'Kabul et isimli, takipçisi olduğunuz kullanıcı sizi odasına çağırıyor.');
    assert.equal(q('[data-room]').textContent,'Oda daveti');
    assert.equal(calls.length,count);
    w.LidyaI18n.setLanguage('az');
    fail=true;await q('[data-accept]').onclick();
    assert.equal(q('[data-accept]').disabled,false);
    assert.equal(toasts.at(-1),'Dəvət cavablandırıla bilmədi.');
    fail=false;await q('[data-accept]').onclick();
    assert.deepEqual(calls.at(-1),['accept','invite-1']);
    assert.deepEqual(opened.at(-1),['room-42','Oda daveti']);
    assert.equal(d.getElementById('eris-room-invitation-modal'),null);
    await poll();assert.equal(d.getElementById('eris-room-invitation-modal'),null);
    invitations=[{...invite,id:'invite-2'}];await poll();
    await q('[data-reject]').onclick();
    assert.deepEqual(calls.at(-1),['reject','invite-2']);
    assert.equal(opened.length,1);
    console.log('PASS: Invite translation, identity, failure retry, accept and reject');
    // Verify semantic icon mapping and both independent renderers.
    const mapStart=source.indexOf('button.dataset.roomActionIcon=({');
    const mapEnd=source.indexOf("})[label]||'more';",mapStart);
    assert(mapStart>=0&&mapEnd>mapStart);
    const map=Function('label','const button={dataset:{}};'+source.slice(mapStart,mapEnd+"})[label]||'more';".length)+'return button.dataset.roomActionIcon;');
    for(const [label,key] of Object.entries({'Koltuğa otur':'plus','Koltuğun kilidini aç':'lock','Koltuk mikrofonunu sustur':'mute','Koltuk mikrofonunu aç':'audio','Mesaj gönder':'users','Kullanıcıyı odadan at':'ban'}))assert.equal(map(label),key);
    assert(read('room-menu-polish.js').includes('b.dataset.roomActionIcon||('));
    assert(read('room-png-premium.js').includes('button.dataset.roomActionIcon||('));
    console.log('PASS: Language-independent icon mapping and both consumers');
    console.log('=== ROOM INVITES AZ REGRESSION PASS ===');
  }finally{await Promise.resolve();w.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
