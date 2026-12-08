const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
const source=read('room-reference-ui.js');
function extract(start,end){
  const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
  assert(a>=0&&b>a,start);return source.slice(a,b);
}
async function withRoom(run){
  const dom=new JSDOM('<section class="room-v3-panel show"><main></main></section>',{url:'https://lidyachat.com',runScripts:'outside-only'});
  try{
    const w=dom.window;
    w.eval(read('lidya-i18n.js'));
    w.LidyaI18n.setLanguage('tr');
    w.ErisRoleBadges={bind(node,row){const badge=w.document.createElement('i');badge.dataset.testBadge=row.role||'user';badge.textContent='★';node.append(badge);}};
    const calls=[];
    const rows=[{user_id:'owner-1',nickname:'Oda sahibi',role:'owner'},{user_id:'mod-1',nickname:null,role:'moderator'},{user_id:'user-1',nickname:'Kullanıcı',role:'user',seat_number:12},{user_id:'user-2',nickname:'<raw> 00123',role:'user'}];
    const api={moderators:async()=>rows.filter(r=>r.role!=='user'),members:async()=>rows,addModerator:async(...a)=>calls.push(['add',...a]),removeModerator:async(...a)=>calls.push(['remove',...a]),ban:async(...a)=>calls.push(['ban',...a]),muteChat:async(...a)=>calls.push(['mute',...a])};
    const h=w.eval('let roomMenuRevision=1;const roomId=()=>window.__testRoomId;const roomApi=()=>window.__testRoomApi;const openMenu=async()=>{};\n'+extract('  const roomMemberTr=','  let onlineUsersState=')+'\n'+extract('  function managementRow(','  async function settings(')+'\n;({managementRow,staff,guests,moderators,promote,roomMemberIdentity})');
    w.__testRoomId='room-1';
    w.ErisPlatform={getAccessToken:()=> 'test-token'};
    w.__testRoomApi=api;
    await run(w,h,w.document.querySelector('main'),calls,rows);
  }finally{dom.window.close();}
}
test('Staff fallback localizes live without changing nickname or removing role badge',()=>withRoom(async(w,h,body,calls)=>{
  await h.staff(body,{id:'room-1'});
  const titles=body.querySelectorAll('b');
  assert.equal(titles.length,2);
  assert.equal(titles[0].firstChild.textContent,'Oda sahibi');
  assert.equal(titles[1].querySelector('span').textContent,'Kullanıcı');
  w.LidyaI18n.setLanguage('az');
  assert.equal(titles[0].firstChild.textContent,'Oda sahibi');
  assert.equal(titles[1].querySelector('span').textContent,'İstifadəçi');
  assert.equal(titles[1].querySelector('i').dataset.testBadge,'moderator');
  assert.equal(body.querySelectorAll('small')[1].textContent,w.LidyaI18n.t('🛡️ Moderatör'));
  w.LidyaI18n.setLanguage('tr');
  assert.equal(titles[1].querySelector('span').textContent,'Kullanıcı');
  assert.equal(calls.length,0);
}));
test('Moderation actions retain canonical room and user IDs across TR/AZ switches',()=>withRoom(async(w,h,body,calls)=>{
  await h.moderators(body,{id:'room-1'});
  assert.equal(body.querySelectorAll('.room-v3-card').length,1);
  w.LidyaI18n.setLanguage('az');
  const remove=body.querySelector('button');
  assert.equal(remove.textContent,w.LidyaI18n.t('× Yetkiyi kaldır'));
  assert.equal(calls.length,0);
  await remove.onclick();
  assert.deepEqual(calls,[['remove','room-1','mod-1']]);
  await h.promote(body,{id:'room-1'});
  assert.equal(body.querySelectorAll('.room-v3-card').length,2);
  const names=body.querySelectorAll('b');
  assert.equal(names[0].firstChild.textContent,'Kullanıcı');
  assert.equal(names[1].firstChild.textContent,'<raw> 00123');
  assert.equal(names[1].querySelector('raw'),null);
  w.LidyaI18n.setLanguage('tr');
  const add=body.querySelectorAll('button')[1];
  assert.equal(add.textContent,'＋ Moderatör yap');
  await add.onclick();
  assert.deepEqual(calls,[['remove','room-1','mod-1'],['add','room-1','user-2']]);
  await h.guests(body,{id:'room-1'});
  assert.equal(body.querySelectorAll('.room-v3-card').length,2);
  w.LidyaI18n.setLanguage('az');
  assert.equal(body.querySelector('b').firstChild.textContent,'Kullanıcı');
  assert.equal(body.querySelector('small').textContent,w.LidyaI18n.format('{0}. koltuk',[12]));
  assert.equal(calls.length,2);
}));
test('Room panel navigation tooltips follow locale and cache version is current',()=>withRoom(async(w)=>{
  const d=w.document;
  for(const [cls,key] of [['room-v3-back','Oda merkezine dön'],['room-v3-close','Kapat']]){
    const match=source.match(new RegExp('<button[^>]*class="'+cls+'"[^>]*>[^<]*</button>'));
    assert(match,cls);
    const host=d.createElement('div');host.innerHTML=match[0];d.body.append(host);
    const b=host.querySelector('button');
    b.setAttribute('data-l10n-aria-label',b.getAttribute('aria-label'));
    w.LidyaI18n.apply(host);
    w.LidyaI18n.setLanguage('az');
    assert.equal(b.title,w.LidyaI18n.t(key));assert.equal(b.getAttribute('aria-label'),b.title);
    w.LidyaI18n.setLanguage('tr');assert.equal(b.title,key);
  }
  const h=w.eval(extract('  const roomCenterTr=','  async function menu()')+'\n;({roomCenterText})');
  const b=d.createElement('button');d.body.append(b);
  h.roomCenterText(b,'Menüyü kapat',[],'title');h.roomCenterText(b,'Menüyü kapat',[],'aria-label');
  w.LidyaI18n.setLanguage('az');assert.equal(b.title,'Menyunu bağla');assert.equal(b.getAttribute('aria-label'),b.title);
  w.LidyaI18n.setLanguage('tr');assert.equal(b.title,'Menüyü kapat');
  assert(source.includes("'Menüyü kapat',[],'title'"));
  assert(read('erischat-main.html').includes('./room-reference-ui.js?v=language-v1413a3'));
}));

test('Charisma moderator permissions preserve canonical IDs and reject stale panels',()=>withRoom(async(w,h,body,calls)=>{
  const attached=[];

  w.LidyaRoomCharismaMenu={
    attachPermissions:async(rid,entries,stillOpen)=>{
      assert.equal(rid,'room-1');
      assert.equal(entries.length,1);
      assert.equal(entries[0][0],'mod-1');
      assert.equal(entries[0][1],body.lastElementChild);
      assert.equal(stillOpen(),true);
      attached.push(stillOpen);
    }
  };

  await h.moderators(body,{id:'room-1',is_owner:false});
  assert.equal(attached.length,0);

  await h.moderators(body,{id:'room-1',is_owner:true});
  assert.equal(attached.length,1);
  assert.equal(attached[0](),true);

  body.closest('.room-v3-panel').classList.remove('show');

  assert.equal(attached[0](),false);

  await body.querySelector('button').onclick();

  assert.equal(calls.length,0);
}));
