const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
function slice(source,a,b){const i=source.indexOf(a),j=source.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return source.slice(i,j);}
async function withDom(run){const dom=new JSDOM('<main id="erisRoomSurface" class="show"></main>',{url:'https://lidyachat.com',runScripts:'outside-only'});try{const w=dom.window;w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('tr');await run(w);}finally{dom.window.close();}}
test('Password dialogs localize live without modifying digits, validation or cancellation',()=>withDom(async w=>{
  const escSource=`const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));`;
  const active=w.eval(escSource+'\n'+slice(read('room-reference-ui.js'),'  function passwordModal(','  window.ErisRoomCenterMenu=menu;')+'\n;passwordModal');
  const legacy=w.eval(slice(read('room-live.js'),'  function roomPasswordModal(','  window.ErisRoomPasswordModal=roomPasswordModal;')+'\n;roomPasswordModal');
  const d=w.document;
  for(const [open,args,key] of [[active,['Şifreyi Değiştir','0123'],'🔒 Şifreyi Değiştir'],[legacy,[],'🔒 Oda şifresi']]){
    w.LidyaI18n.setLanguage('tr');const pending=open(...args);
    const p=d.querySelector('#eris-room-password-modal'),cells=[...p.querySelectorAll('.erp-cell')];
    assert.equal(p.getAttribute('role'),'dialog');
    assert.equal(d.getElementById(p.getAttribute('aria-labelledby')).textContent,key);
    if(args.length)assert.equal(cells.map(c=>c.value).join(''),'0123');
    else '0123'.split('').forEach((v,i)=>cells[i].value=v);
    w.LidyaI18n.setLanguage('az');assert.equal(p.querySelector('.erp-title').textContent,w.LidyaI18n.t(key));
    assert.equal(p.querySelector('.erp-x').title,'Bağla');assert.equal(cells.map(c=>c.value).join(''),'0123');
    cells[3].value='';p.querySelector('.erp-ok').click();assert(p.isConnected);assert(p.querySelector('.erp-error').textContent);
    w.LidyaI18n.setLanguage('tr');assert.equal(p.querySelector('.erp-x').title,'Kapat');
    cells[3].value='3';p.querySelector('.erp-ok').click();assert.equal(await pending,'0123');
  }
  const pending=active('wrong');const p=d.querySelector('#eris-room-password-modal');w.LidyaI18n.setLanguage('az');assert.equal(p.querySelector('.erp-error').textContent,w.LidyaI18n.t('Şifre yanlış. Tekrar dene.'));p.querySelector('.erp-x').click();assert.equal(await pending,null);
}));
test('Ban list loading and actions localize without changing names or IDs',()=>withDom(async w=>{
  let resolve;const calls=[];w.ErisRoom={bans:()=>new Promise(r=>resolve=r),unban:async(...args)=>calls.push(args)};w.toast=()=>{};w.eval(read('room-ban-live.js'));
  const pending=w.openRoomBanManager('room-01'),d=w.document,p=d.querySelector('#erischatBanPanel'),status=p.querySelector('#erischatBanStatus');
  assert.equal(status.textContent,'Liste yükleniyor…');w.LidyaI18n.setLanguage('az');assert.equal(status.textContent,w.LidyaI18n.t('Liste yükleniyor…'));assert.equal(p.getAttribute('aria-label'),w.LidyaI18n.t('🚫 Oda’dan Atılanlar'));assert.equal(p.querySelector('#erischatBanClose').title,'Bağla');
  resolve([{user_id:'000123',nickname:'Kullanıcı'},{user_id:'000456',nickname:'<raw> 07'}]);await pending;
  const list=p.querySelector('#erischatBanList');assert.equal(list.querySelectorAll('b')[0].textContent,'Kullanıcı');assert.equal(list.querySelectorAll('b')[1].textContent,'<raw> 07');assert.equal(list.querySelector('raw'),null);assert.equal(calls.length,0);
  w.LidyaI18n.setLanguage('tr');assert.equal(list.querySelector('button').textContent,'Yasağı kaldır');w.LidyaI18n.setLanguage('az');assert.equal(list.querySelector('button').textContent,w.LidyaI18n.t('Yasağı kaldır'));await list.querySelector('button').onclick();assert.deepEqual(calls,[['room-01','000123']]);assert.equal(status.textContent,w.LidyaI18n.format('{0} kullanıcı bu odaya giremiyor',[1]));
  const reload=w.openRoomBanManager('room-01');assert.equal(status.textContent,w.LidyaI18n.t('Liste yükleniyor…'));resolve([]);await reload;assert.equal(calls.length,1);
}));
test('Legacy error copy and cache versions are safe across languages',()=>withDom(async w=>{
  const f=w.eval(slice(read('room-hardening.js'),'  const roomSecurityError=','  async function req(')+'\n;roomSecurityError');
  const unknown='Sunucu <raw> 000123';for(const k of ['İşlem başarısız','Oda açık değil','Oda şifresi 4 rakam olmalı.']){w.LidyaI18n.setLanguage('tr');assert.equal(f({message:k}),k);w.LidyaI18n.setLanguage('az');assert.equal(f({message:k}),w.LidyaI18n.t(k));assert.notEqual(f({message:k}),k);assert.equal(f({message:unknown}),unknown);}
  assert.equal(f(null),w.LidyaI18n.t('İşlem yapılamadı.'));
  const html=read('erischat-main.html');for(const n of ['room-live','room-reference-ui','room-ban-live','room-hardening','lidya-i18n'])assert(new RegExp('\\./'+n+'\\.js\\?v=[^"\\s]+-v1413a4(?:-v1414final(?:-v1415deep-followearn-v21(?:-v2full(?:-v21visual)?(?:-v22final)?(?:-v22audit)?(?:-v22complete)?(?:-catalogfinal)?(?:-visualfinal)?)?)?)?'+(n==='room-hardening'?'-roomunicode-v13':['room-live','room-reference-ui'].includes(n)?'-roomunicode-v12':'')+(n==='lidya-i18n'?'-profile-v24-messages-v26-admin-v27-admob-v1552-discovery-v46-giftpayout-v21-social-safety-v212-camera-v111final-camera-v116c-camera-v119a-referral-v15':'')+(n==='room-live'?'-avatarfit-v224-voice-v641-contribution-v1-pk14b-charisma108-versus1010d':'') +(n==='room-reference-ui'?'-roomfire-v18a-charisma107d-versus1010d':'')+(['room-live','room-reference-ui'].includes(n)?'-roomturbo-v121':'')+(n==='room-reference-ui'?'-cinema-v1f6d-room-toolbar-v11-roomfix-v15-okeyv213':'')+(n==='room-live'?'-roomturbo-v15-roomturbo-v24a-roomturbo-v25a-camera-v111final-cinema-v1f5c1-roomfix-v15':'')+'"').test(html),n);
}));


test('Room contribution lifetime total and period labels',
  ()=>withDom(async w=>{

    w.ErisCurrentRoomId='room-01';

    const calls=[];

    w.ErisPlatform={
      api:async path=>{
        calls.push(path);
        return [];
      }
    };

    w.eval(read('room-modern-controls.js'));

    const emit=(type,room)=>{
      w.dispatchEvent(new w.CustomEvent(
        type,{detail:{room}}
      ));
    };

    emit('erischat:room-opened',{
      id:'room-01',
      spent_lidya:25206577
    });

    const d=w.document;

    const button=d.querySelector(
      '#erisRoomContributionButton'
    );

    assert(button);

    const amount=button.querySelector(
      '.lidya-contribution-total'
    );

    assert(amount);
    assert.equal(amount.textContent,'25.206M');
    assert.equal(button.textContent.trim(),'25.206M');

    const crown=d.createElement('img');
    crown.className='rp-icon';
    button.append(crown);

    emit('erischat:room-state-updated',{
      id:'room-01',
      spent_lidya:999999
    });

    assert.equal(amount.textContent,'999.999K');
    assert(button.contains(crown));

    emit('erischat:room-state-updated',{
      id:'another-room',
      spent_lidya:10
    });

    assert.equal(amount.textContent,'999.999K');

    emit('erischat:room-state-updated',{
      id:'room-01',
      spent_lidya:0
    });

    assert.equal(amount.textContent,'0');

    emit('erischat:room-state-updated',{
      id:'room-01'
    });

    assert.equal(amount.textContent,'—');

    button.click();

    const modal=d.querySelector(
      '#erisRoomContribution'
    );

    assert.equal(modal.hidden,false);

    const periods=[
      ...modal.querySelectorAll('[data-period]')
    ];

    const keys=[
      'Günlük','Haftalık','Aylık','Sezonluk'
    ];

    assert.equal(periods.length,4);

    for(const lang of ['tr','az','tr']){
      w.LidyaI18n.setLanguage(lang);

      periods.forEach((b,i)=>{
        assert.equal(
          b.textContent.trim(),
          w.LidyaI18n.t(keys[i])
        );
      });
    }

    periods[1].click();

    assert.equal(
      periods[1].getAttribute('aria-pressed'),
      'true'
    );

    assert(calls.some(
      path=>path.includes('period=weekly')
    ));

    modal.querySelector('.rc-close').click();

    assert.equal(modal.hidden,true);

    await Promise.resolve();
}));

test('Contribution survives menu repaint',
  ()=>withDom(async w=>{

    const frames=[];

    w.requestAnimationFrame=fn=>{
      frames.push(fn);
      return frames.length;
    };

    w.ErisCurrentRoomId='room-01';

    w.ErisPlatform={
      api:async()=>[]
    };

    w.eval(read('room-modern-controls.js'));
    w.eval(read('room-menu-polish.js'));

    const emit=()=>{
      w.dispatchEvent(new w.CustomEvent(
        'erischat:room-opened',{
          detail:{
            room:{
              id:'room-01',
              spent_lidya:25206577
            }
          }
        }
      ));
    };

    const flush=()=>{
      const jobs=frames.splice(0);
      jobs.forEach(fn=>fn(0));
    };

    emit();
    flush();

    const b=w.document.querySelector(
      '#erisRoomContributionButton'
    );

    assert(b);

    const amount=b.querySelector(
      '.lidya-contribution-total'
    );

    assert(amount);
    assert.equal(amount.textContent,'25.206M');

    const crown=w.document.createElement('img');
    crown.className='rp-icon';
    b.append(crown);

    for(const lang of ['tr','az','tr']){
      w.LidyaI18n.setLanguage(lang);
      emit();
      await Promise.resolve();
      flush();

      assert(b.contains(amount));
      assert(b.contains(crown));
      assert.equal(b.textContent.trim(),'25.206M');
      assert.equal(b.querySelector('.erm-caption'),null);
    }
}));
