// Run with jsdom installed, e.g. NODE_PATH=/path/to/node_modules node this-file.
const {JSDOM}=require('jsdom'),assert=require('node:assert/strict'),fs=require('fs');
const wait=()=>new Promise(r=>setTimeout(r,25));
(async()=>{
 for(const role of ['owner','moderator','member']){
  const dom=new JSDOM('<!doctype html><html><head></head><body><div id="messages"><div class="title">Mesajlar</div><div class="list"></div></div><div id="chat"><div class="chatHead"><span class="ava"></span><b></b><small></small></div><div class="chatBody"></div><div class="compose"><input id="chatInput"><button class="primary">Gönder</button></div></div></body></html>',{url:'https://eris.test/',runScripts:'outside-only'});
  const w=dom.window,errors=[],calls=[];w.addEventListener('error',e=>errors.push(e.error?.stack||e.message));w.localStorage.setItem('token','test');
  let group={id:'grp_test',conversation_id:'grp_test',name:'Grup <test>',description:'Açıklama',my_role:role,closed:false,admins_only:false,members_can_invite:false,admins_edit_info:true,slow_seconds:0};
  let roster=[{user_id:'owner',nickname:'Kurucu',public_id:'1000000000',role:'owner'},{user_id:'admin',nickname:'Yönetici',public_id:'1000000001',role:'moderator'},{user_id:'member',nickname:'Üye <img src=x>',public_id:'1000000002',role:'member'}];
  let me={owner:'owner',moderator:'admin',member:'member'}[role];
  let holdAudit=false,resolveAudit;

  w.toast=()=>{};w.ErisApiTransport={poll(){}};
  w.ErisPlatform={conversations(){},getMe:async()=>({id:me}),getAccessToken:()=>'',messages:async()=>[{id:1,sender_id:'member',sender_nickname:'Üye <img src=x>',text:'Test mesajı',created_at:'2026-10-23T10:00:00Z'}],sendMessage:async()=>({}),api:async(path,opts={})=>{
    calls.push({path,...opts});const body=typeof opts.body==='string'?JSON.parse(opts.body):opts.body;
    if(path.startsWith('/conversations?'))return [{id:'grp_test',type:'group',name:group.name,members:[]}];
    if(path==='/message-groups/grp_test/members')return roster;
    if(path==='/message-groups/grp_test'){if(opts.method==='PATCH')Object.assign(group,body);return {...group}}
    if(path==='/message-groups/grp_test/close'){group.closed=true;return {closed:true}}
    if(path.includes('/notifications'))return {is_muted:false};
    if(path.endsWith('/invitations')&&opts.method==='GET')return [{user_id:'other',nickname:'Davetli'}];
    if(path.endsWith('/bans'))return [{user_id:'banned',nickname:'Yasaklı'}];
    if(path.endsWith('/audit')&&holdAudit)
      return new Promise(resolve=>resolveAudit=resolve);
    if(path.endsWith('/audit'))return [{id:1,action:'settings',actor_name:'Kurucu',created_at:'2026-10-23T10:00:00Z'}];
    if(path.includes('/search?'))return [{id:1,sender_nickname:'Üye',text:'Bulunan mesaj <script>oops</script>',created_at:'2026-10-23T10:00:00Z'}];
    return {};
  }};
  w.eval(fs.readFileSync('frontend/lidya-i18n.js','utf8'));
  w.LidyaI18n.setLanguage('tr');
  w.eval(fs.readFileSync('frontend/dm-live.js','utf8'));await wait();await w.ErisChatDM.load();await w.ErisChatDM.open('grp_test',group.name,'👥',null);await wait();
  assert.equal(w.document.querySelector('.group-message-sender').textContent,'Üye <img src=x>');assert.equal(w.document.querySelector('.group-message-sender img'),null);
  assert.equal(w.document.querySelector('[data-dm-gift]').hidden,true);
  const subtitle=w.document.querySelector('.chatHead small');
  const composer=w.document.querySelector('.compose');

  const stateCalls=calls.length;

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    subtitle.textContent,
    '3 üzv · Qrup məlumatları üçün ada toxun'
  );

  assert.equal(composer.hidden,false);
  assert.equal(calls.length,stateCalls);

  w.LidyaI18n.setLanguage('tr');

  assert.equal(
    subtitle.textContent,
    '3 üye · Grup bilgileri için ada dokun'
  );

  console.log('PASS: AZ/TR group header and open composer - '+role);

  if(role==='member'){
    group.admins_only=true;

    await w.ErisChatDM.open('grp_test',group.name,'👥',null);
    await wait();

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      subtitle.textContent,
      'Yalnız idarəçilər mesaj göndərə bilər'
    );

    assert.equal(composer.hidden,true);

    assert.equal(
      w.document.getElementById('chat').dataset.groupWriteBlocked,
      '1'
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(composer.hidden,true);

    console.log('PASS: Announcement mode restriction survives language switching');

    group.admins_only=false;

    const self=roster.find(m=>m.user_id===me);
    self.muted_until=new Date(Date.now()+3600000).toISOString();

    await w.ErisChatDM.open('grp_test',group.name,'👥',null);
    await wait();

    w.LidyaI18n.setLanguage('az');

    assert(subtitle.textContent.startsWith('Səssizə alınmısınız · '));
    assert.equal(composer.hidden,true);

    w.LidyaI18n.setLanguage('tr');

    assert(subtitle.textContent.startsWith('Susturuldunuz · '));
    assert.equal(composer.hidden,true);

    console.log('PASS: Muted group member remains blocked in both languages');

    delete self.muted_until;

    await w.ErisChatDM.open('grp_test',group.name,'👥',null);
    await wait();

    assert.equal(composer.hidden,false);
  }

  w.document.querySelector('.chatHead b').click();await wait();
  const card=()=>w.document.querySelector('[data-group-menu]');
  const button=text=>[...card().querySelectorAll('button')].find(b=>b.textContent===text);
  assert(card());assert.equal(card().querySelector('[data-name]').textContent,group.name);
  const originalPanel=card();
  const originalSearch=card().querySelector('input');
  const originalName=group.name;
  const originalCallCount=calls.length;

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    card().querySelector('header small').textContent,
    'QRUP İDARƏETMƏSİ'
  );

  assert.equal(
    card().querySelector('[data-summary] span').textContent,
    '3/50 üzv'
  );

  assert(card().querySelector('[data-summary]').textContent.includes(
    {owner:'Qrupun yaradıcısısınız',
     moderator:'İdarəçisiniz',
     member:'Üzvsünüz'}[role]
  ));

  assert(button('Üzvlər'));
  assert(button('Mesajlarda axtar'));

  assert.equal(
    !!button('Qrup icazələri'),
    role==='owner'
  );

  assert.equal(
    !!button('Qrupu bağla'),
    role==='owner'
  );

  assert.equal(
    !!button('Əməliyyat tarixçəsi'),
    role!=='member'
  );

  assert.equal(
    !!button('Qrupdan ayrıl'),
    role!=='owner'
  );

  assert.equal(card(),originalPanel);
  assert.equal(card().querySelector('input'),originalSearch);

  assert.equal(
    card().querySelector('[data-name]').textContent,
    originalName
  );

  assert.equal(
    card().querySelector('[data-description]').textContent,
    group.description
  );

  assert.equal(calls.length,originalCallCount);

  w.LidyaI18n.setLanguage('tr');

  assert(button('Üyeler'));
  assert.equal(calls.length,originalCallCount);

  console.log('PASS: AZ/TR management permissions and state - '+role);

  assert.equal(!!button('Grup izinleri'),role==='owner');assert.equal(!!button('Grubu kapat'),role==='owner');assert.equal(!!button('İşlem geçmişi'),role!=='member');
  assert.equal(!!button('Yönetici yap'),role==='owner');assert.equal(!!button('Sahipliği devret'),role==='owner');assert.equal(!!button('Sustur'),role!=='member');
  const rosterInput=card().querySelector('input');
  const memberRows=[...card().querySelectorAll('.group-member-row')];
  const rosterCalls=calls.length;

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    rosterInput.placeholder,
    'Üzvlərdə ad və ya ID axtar'
  );

  assert.equal(
    rosterInput.getAttribute('aria-label'),
    'Üzv axtar'
  );

  assert(memberRows[0].querySelector('small').textContent.includes('Yaradıcı'));
  assert(memberRows[1].querySelector('small').textContent.includes('İdarəçi'));
  assert(memberRows[2].querySelector('small').textContent.includes('Üzv'));

  assert.equal(
    memberRows[2].querySelector('b').textContent,
    'Üye <img src=x>'
  );

  assert.equal(
    !!button('İdarəçi təyin et'),
    role==='owner'
  );

  assert.equal(
    !!button('Sahibliyi ötür'),
    role==='owner'
  );

  assert.equal(
    !!button('Səssizə al'),
    role!=='member'
  );

  assert.equal(calls.length,rosterCalls);

  if(role==='owner'){
    const duration=card().querySelector('select');
    duration.value='1440';

    button('Sahibliyi ötür').click();
    await wait();

    const modal=w.document.querySelector('.dm-vault-modal');
    assert(modal);

    const text=modal.querySelector('p');
    const originalText=text.textContent;

    assert(originalText.includes('Yönetici'));
    assert(originalText.includes('yeni sahibi'));

    w.LidyaI18n.setLanguage('tr');

    assert(text.textContent.includes('yeni kurucusu'));
    assert.equal(duration.value,'1440');

    w.LidyaI18n.setLanguage('az');

    assert.equal(text.textContent,originalText);
    assert.equal(duration.value,'1440');

    modal.querySelector('[data-cancel]').click();
    await wait();

    assert.equal(
      calls.filter(c=>c.path.endsWith('/transfer')).length,
      0
    );

    console.log('PASS: Live ownership confirmation and safe cancellation');
  }

  rosterInput.value='1000000002';
  rosterInput.dispatchEvent(new w.Event('input'));

  assert.equal(
    card().querySelectorAll('.group-member-row').length,
    1
  );

  w.LidyaI18n.setLanguage('tr');

  assert.equal(rosterInput.value,'1000000002');

  assert.equal(
    card().querySelectorAll('.group-member-row').length,
    1
  );

  assert.equal(calls.length,rosterCalls);

  console.log('PASS: AZ/TR roster identity, roles and permissions - '+role);

  const search=card().querySelector('input');search.value='1000000002';search.dispatchEvent(new w.Event('input'));assert.equal(card().querySelectorAll('.group-member-row').length,1);assert(card().textContent.includes('Üye <img src=x>'));assert.equal(card().querySelector('img'),null);
  button('Mesajlarda ara').click();await wait();let form=card().querySelector('form');form.elements.q.value='mesaj';form.dispatchEvent(new w.Event('submit',{cancelable:true}));await wait();assert(card().textContent.includes('Bulunan mesaj <script>oops</script>'));assert.equal(card().querySelector('script'),null);

  const searchForm=card().querySelector('form');
  const searchResult=card().querySelector(
    '[data-results] .group-member-row'
  );

  const searchCalls=calls.length;
  const originalMessage=searchResult.querySelector('p').textContent;
  const originalSender=searchResult.querySelector('small span').textContent;

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    searchForm.querySelector('[data-group-search-label]').textContent,
    'Qrup mesajlarında axtar'
  );

  assert.equal(searchForm.elements.q.value,'mesaj');
  assert.equal(searchForm.elements.q.minLength,2);
  assert.equal(searchForm.elements.q.maxLength,100);

  assert.equal(
    searchResult.querySelector('p').textContent,
    originalMessage
  );

  assert.equal(
    searchResult.querySelector('small span').textContent,
    originalSender
  );

  assert.equal(
    card().querySelector('[data-results] .group-member-row'),
    searchResult
  );

  assert.equal(calls.length,searchCalls);

  w.LidyaI18n.setLanguage('tr');

  assert.equal(
    searchForm.querySelector('[data-group-search-label]').textContent,
    'Grup mesajlarında ara'
  );

  assert.equal(searchForm.elements.q.value,'mesaj');

  console.log('PASS: AZ/TR group search preserves query and results - '+role);

  if(role!=='member'){
    const auditCallsBefore=calls.filter(
      c=>c.path.endsWith('/audit')
    ).length;

    button('İşlem geçmişi').click();
    await wait();

    const record=card().querySelector(
      '[data-content] .group-member-row'
    );

    assert(record);

    assert.equal(
      record.querySelector('b').textContent,
      'Grup ayarları güncellendi'
    );

    const identities=record.querySelector('small span');
    assert.equal(identities.textContent,'Kurucu');

    const loadedCalls=calls.length;

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      record.querySelector('b').textContent,
      'Qrup ayarları yeniləndi'
    );

    assert.equal(identities.textContent,'Kurucu');

    assert.equal(
      card().querySelector('[data-content] .group-member-row'),
      record
    );

    assert.equal(calls.length,loadedCalls);

    assert.equal(
      calls.filter(c=>c.path.endsWith('/audit')).length,
      auditCallsBefore+1
    );

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      record.querySelector('b').textContent,
      'Grup ayarları güncellendi'
    );

    console.log('PASS: AZ/TR audit labels and original identities - '+role);

    button('Üyeler').click();
    await wait();

    const memberRow=[...card().querySelectorAll('.group-member-row')]
      .find(row=>row.querySelector('b').textContent==='Üye <img src=x>');

    assert(memberRow);

    const duration=memberRow.querySelector('select');
    duration.value='1440';

    w.LidyaI18n.setLanguage('az');

    assert.equal(duration.value,'1440');
    assert.equal(
      duration.selectedOptions[0].textContent,
      '24 saat'
    );

    const mute=[...memberRow.querySelectorAll('button')]
      .find(b=>b.textContent==='Səssizə al');

    assert(mute);

    mute.click();
    await wait();

    const muteCall=calls.filter(c=>
      c.path.endsWith('/members/member/control')
      &&c.method==='POST'
    ).at(-1);

    assert(muteCall);

    assert.deepEqual(JSON.parse(muteCall.body),{
      action:'mute',
      minutes:1440
    });

    w.LidyaI18n.setLanguage('tr');

    console.log('PASS: Original moderation action and 24-hour duration - '+role);
  }

  if(role==='owner'){
    button('Grup bilgileri').click();await wait();form=card().querySelector('form');form.elements.name.value='Yeni Grup';form.elements.description.value='Yeni açıklama';

    const originalInfoForm=form;
    const originalImageInput=card().querySelector('[name=image]');
    const infoCalls=calls.length;

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      form.querySelector('[data-group-edit-name]').textContent,
      'Qrup adı'
    );

    assert.equal(
      form.querySelector('[data-group-edit-description]').textContent,
      'Açıqlama'
    );

    assert.equal(
      form.querySelector('button').textContent,
      'Məlumatları yadda saxla'
    );

    assert(button('Şəkli dəyiş'));

    assert.equal(form.elements.name.value,'Yeni Grup');
    assert.equal(form.elements.description.value,'Yeni açıklama');

    assert.equal(
      card().querySelector('.group-settings-form'),
      originalInfoForm
    );

    assert.equal(
      card().querySelector('[name=image]'),
      originalImageInput
    );

    assert.equal(form.elements.name.maxLength,64);
    assert.equal(form.elements.description.maxLength,500);
    assert.equal(calls.length,infoCalls);

    w.LidyaI18n.setLanguage('tr');

    assert.equal(form.elements.name.value,'Yeni Grup');

    assert.equal(
      form.elements.description.value,
      'Yeni açıklama'
    );

    console.log('PASS: AZ/TR group information preserves original form');

    form.dispatchEvent(new w.Event('submit',{cancelable:true}));await wait();assert.equal(group.name,'Yeni Grup');
    button('Grup izinleri').click();await wait();form=card().querySelector('form');form.elements.admins_only.value='true';form.elements.members_can_invite.value='true';form.elements.slow_seconds.value='30';

    const originalPermissionForm=form;
    const permissionCalls=calls.length;

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      form.querySelector('[data-group-admins-only]').textContent,
      'Mesaj göndərmə'
    );

    assert.equal(
      form.querySelector('[data-group-slow-mode]').textContent,
      'Yavaş rejim'
    );

    assert.equal(
      form.elements.admins_only.selectedOptions[0].textContent,
      'Yalnız idarəçilər'
    );

    assert.equal(
      form.elements.members_can_invite.selectedOptions[0].textContent,
      'Bütün üzvlər'
    );

    assert.equal(
      form.elements.slow_seconds.selectedOptions[0].textContent,
      '30 saniyə'
    );

    assert.equal(
      form.querySelector('button').textContent,
      'İcazələri yadda saxla'
    );

    assert.equal(form.elements.admins_only.value,'true');

    assert.equal(
      form.elements.members_can_invite.value,
      'true'
    );

    assert.equal(form.elements.slow_seconds.value,'30');
    assert.equal(card().querySelector('form'),originalPermissionForm);
    assert.equal(calls.length,permissionCalls);

    w.LidyaI18n.setLanguage('tr');

    assert.equal(form.elements.slow_seconds.value,'30');

    assert.equal(
      form.elements.slow_seconds.selectedOptions[0].textContent,
      '30 saniye'
    );

    console.log('PASS: AZ/TR permissions and slow mode values preserved');

    form.dispatchEvent(new w.Event('submit',{cancelable:true}));await wait();assert.equal(group.admins_only,true);assert.equal(group.slow_seconds,30);

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      subtitle.textContent,
      '3 üzv · Qrup məlumatları üçün ada toxun · Yavaş rejim 30 san'
    );

    assert.equal(composer.hidden,false);

    w.LidyaI18n.setLanguage('tr');

    console.log('PASS: Localized slow mode without changing write permissions');


    const permissionWrite=calls.filter(
      c=>c.path==='/message-groups/grp_test'
        &&c.method==='PATCH'
    ).at(-1);

    assert.deepEqual(JSON.parse(permissionWrite.body),{
      admins_only:true,
      members_can_invite:true,
      admins_edit_info:true,
      slow_seconds:30
    });

    console.log('PASS: Original permission PATCH payload');

    button('Üye davet et').click();
    await wait();

    const inviteForm=card().querySelector('form');
    const inviteInput=inviteForm.elements.user_id;

    inviteInput.value='1000000008';

    const inviteCalls=calls.length;

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      inviteForm.querySelector('[data-invite-id-label]').textContent,
      'İstifadəçinin görünən ID nömrəsi'
    );

    assert.equal(
      inviteForm.querySelector('button').textContent,
      'Dəvət göndər'
    );

    assert.equal(inviteInput.value,'1000000008');
    assert.equal(inviteInput.maxLength,64);
    assert.equal(card().querySelector('form'),inviteForm);
    assert.equal(calls.length,inviteCalls);

    w.LidyaI18n.setLanguage('tr');

    inviteForm.dispatchEvent(
      new w.Event('submit',{cancelable:true})
    );

    await wait();

    const inviteWrite=calls.filter(c=>
      c.path==='/message-groups/grp_test/invitations'
      &&c.method==='POST'
    ).at(-1);

    assert.deepEqual(
      JSON.parse(inviteWrite.body),
      {user_id:'1000000008'}
    );

    console.log('PASS: AZ/TR invite form and original POST payload');

    button('Bekleyen davetler').click();await wait();w.LidyaI18n.setLanguage('az');
    assert(button('Dəvəti ləğv et'));
    assert(card().textContent.includes('Davetli'));
    w.LidyaI18n.setLanguage('tr');
    assert(button('Daveti iptal et'));button('Daveti iptal et').click();await wait();assert(calls.some(c=>c.path.endsWith('/invitations/other')&&c.method==='DELETE'));
    button('Grubu kapat').click();await wait();w.document.querySelector('[data-yes]').click();await wait();await wait();assert.equal(group.closed,true);assert.equal(button('Grubu kapat'),undefined);assert.equal(w.document.querySelector('.compose').hidden,true);

    w.LidyaI18n.setLanguage('az');

    assert.equal(
      subtitle.textContent,
      'Qrup bağlanıb · Yalnız oxuma'
    );

    assert.equal(composer.hidden,true);

    w.LidyaI18n.setLanguage('tr');

    assert.equal(
      subtitle.textContent,
      'Grup kapatıldı · Salt okunur'
    );

    assert.equal(composer.hidden,true);

    console.log('PASS: Closed group remains read-only in both languages');

  }
  if(role==='moderator'){
    button('Yasaklı üyeler').click();
    await wait();

    const bannedCalls=calls.length;

    w.LidyaI18n.setLanguage('az');

    assert(button('Qadağanı ləğv et'));
    assert(card().textContent.includes('Yasaklı'));
    assert.equal(calls.length,bannedCalls);

    button('Qadağanı ləğv et').click();
    await wait();

    w.LidyaI18n.setLanguage('tr');

    console.log('PASS: AZ unban action and original banned identity');await wait();assert(calls.some(c=>c.path.endsWith('/members/banned/control')&&JSON.parse(c.body).action==='unban'));
  }
  if(role==='moderator'){
    button('Üyeler').click();
    await wait();

    button('Gruptan çıkar').click();
    await wait();

    const oldConfirm=w.document.querySelector('.dm-vault-modal');
    assert(oldConfirm);

    const oldAccept=oldConfirm.querySelector('[data-yes]');

    const beforeDelete=calls.filter(c=>
      c.method==='DELETE'
      &&c.path.endsWith('/members/member')
    ).length;

    await w.ErisChatDM.open('grp_test',group.name,'👥',null);
    await wait();

    assert.equal(card(),null);
    assert.equal(oldConfirm.isConnected,false);

    oldAccept.click();
    await wait();

    assert.equal(calls.filter(c=>
      c.method==='DELETE'
      &&c.path.endsWith('/members/member')
    ).length,beforeDelete);

    console.log('PASS: Stale group confirmation cannot remove a member');

    w.document.querySelector('.chatHead b').click();
    await wait();

    holdAudit=true;

    button('İşlem geçmişi').click();
    await wait();

    assert.equal(typeof resolveAudit,'function');

    const oldPanel=card();

    me='new-account';

    w.dispatchEvent(new w.CustomEvent(
      'erischat:auth',
      {detail:{state:'ready',user:{id:me}}}
    ));

    await wait();

    assert.equal(card(),null);

    const previousContent=oldPanel.textContent;

    resolveAudit([{
      id:999,
      action:'settings',
      actor_name:'OLD PRIVATE GROUP DATA',
      created_at:new Date().toISOString()
    }]);

    holdAudit=false;

    await wait();

    assert.equal(oldPanel.textContent,previousContent);

    assert(!w.document.body.textContent.includes(
      'OLD PRIVATE GROUP DATA'
    ));

    assert.deepEqual(errors,[]);

    console.log('PASS: Late group audit response isolated after account switch');

    dom.window.close();
    continue;
  }

  card().querySelector('[data-close]').click();assert.equal(card(),null);assert.deepEqual(errors,[]);dom.window.close();
 }
 console.log('PASS: owner/admin/member menus, member filtering, safe names, message search, settings, invite revoke, unban, closure, compose state');
})().catch(e=>{console.error(e);process.exit(1)});
