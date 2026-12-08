(()=>{
'use strict';

const az=()=>window.LidyaI18n?.language?.()==='az';
const t=(tr,a)=>az()?a:tr;
const core=()=>window.LidyaRoomCharisma;
const room=()=>String(window.ErisCurrentRoomId||'');
const token=()=>window.ErisPlatform?.getAccessToken?.()||'';
const manager=()=>core()?.managerState?.();

let dialog=null;
let selected=60;
let busy=false;
let identity=null;
let signature='';

const el=(tag,text,cls)=>{
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=text;
  if(cls)n.className=cls;
  n.dataset.lidyaDynamic='1';
  return n;
};

function button(label,icon,action,cls=''){
  const b=el('button',undefined,'lrc-btn '+cls);
  b.type='button';
  b.append(el('span',label),el('span',icon));
  b.onclick=action;
  return b;
}

function close(){
  dialog?.remove();
  dialog=null;
  identity=null;
  signature='';
}

function valid(){
  return Boolean(dialog&&identity
    &&identity.room===room()
    &&identity.token===token()
    &&document.querySelector('#erisRoomSurface.show')
    &&manager());
}

function time(n){
  if(n===null)return '∞';

  n=Math.max(0,Number(n)||0);

  return [
    Math.floor(n/3600),
    Math.floor(n%3600/60),
    n%60
  ].map(v=>String(v).padStart(2,'0')).join(':');
}

async function action(kind){
  if(!valid()||busy)return;

  const state=manager();
  const origin=dialog;

  if(kind==='stop'&&!window.confirm(t(
    'Karizma bitirilsin mi? Tüm sayaçlar sıfırlanacak.',
    'Karizma bitirilsin? Bütün sayğaclar sıfırlanacaq.'
  )))return;

  busy=true;
  render();

  try{
    await core().command(
      kind,
      kind==='start'
        ?{duration_minutes:selected}
        :{round_id:state.round_id}
    );
  }catch{
    if(dialog===origin)window.toast?.(t(
      'Karizma işlemi tamamlanamadı.',
      'Karizma əməliyyatı tamamlanmadı.'
    ));
  }finally{
    busy=false;
    core()?.refresh?.();
    render();
  }
}

function render(){
  if(!dialog)return;

  if(!valid()){
    close();
    return;
  }

  const state=manager();

  const key=JSON.stringify([
    state.round_id,state.active,selected,
    busy,az()
  ]);

  if(signature!==key){
    signature=key;
    dialog.replaceChildren();

    const header=el('header',undefined,'lrc-menu-head');

    header.append(
      el('strong',t('Karizma Yönetimi','Karizma idarəetməsi')),
      button('', '×', close)
    );

    dialog.append(header);

    dialog.append(el('p',
      state.active
        ?t('Karizma aktif','Karizma aktivdir')
        :t('Karizma kapalı','Karizma deaktivdir'),
      'lrc-menu-status'
    ));

    dialog.append(el('div','','lrc-menu-time'));

    if(!state.active){
      dialog.append(el('p',t(
        'Karizma süresi','Karizma müddəti'
      )));

      const grid=el('div',undefined,'lrc-duration-grid');

      const durations=[
        [15,t('15 Dk','15 Dəq')],
        [30,t('30 Dk','30 Dəq')],
        [60,t('1 Saat','1 Saat')],
        [120,t('2 Saat','2 Saat')],
        [180,t('3 Saat','3 Saat')],
        [0,t('Süresiz','Müddətsiz')]
      ];

      for(const [value,label] of durations){
        const b=button(label,'◷',()=>{
          selected=value;
          render();
        },selected===value?'selected':'');

        b.disabled=busy;
        b.setAttribute('aria-pressed',
          String(selected===value));

        grid.append(b);
      }

      dialog.append(grid);
    }

    const control=button(
      state.active
        ?t('Karizmayı Bitir','Karizmanı bitir')
        :t('Karizmayı Başlat','Karizmanı başlat'),
      state.active?'■':'▶',
      ()=>action(state.active?'stop':'start'),
      'lrc-primary'
    );

    control.disabled=busy;
    dialog.append(control);

    dialog.append(el('small',t(
      'Karizma kapanınca tüm sayaçlar sıfırlanır.',
      'Karizma bağlandıqda bütün sayğaclar sıfırlanır.'
    )));
  }

  const clock=dialog.querySelector('.lrc-menu-time');
  if(clock)clock.textContent=state.active
    ?time(state.remaining_seconds)
    :'00:00:00';
}

function open(){
  if(!manager())return;

  close();

  identity={room:room(),token:token()};
  selected=60;

  dialog=el('dialog',undefined,'lrc-manager-dialog');

  dialog.addEventListener('cancel',e=>{
    e.preventDefault();
    close();
  });

  document.body.append(dialog);
  dialog.showModal();
  render();
}

function paintPermission(b){
  const unknown=b.dataset.permission==='unknown';
  const on=b.dataset.permission==='true';

  b.querySelector('.lrc-permission-label').textContent=
    t('Karizma Yönetimi','Karizma idarəetməsi');

  b.querySelector('.lrc-permission-detail').textContent=
    unknown
      ?t('Menüyü yeniden açın','Menyunu yenidən açın')
      :on
        ?t('Yetki açık','İcazə aktivdir')
        :t('Yetki kapalı','İcazə deaktivdir');

  b.setAttribute('aria-label',
    t('Karizma Yönetimi','Karizma idarəetməsi'));

  b.setAttribute('aria-checked',String(on));
  b.classList.toggle('enabled',on&&!unknown);
}

async function attachPermissions(
  roomId,entries,stillOpen
){
  const access=token();
  const currentRoom=room();

  const valid=()=>Boolean(
    access&&access===token()
    &&currentRoom===room()
    &&stillOpen()
    &&document.querySelector('#erisRoomSurface.show')
  );

  const path='/rooms/'+encodeURIComponent(roomId)
    +'/charisma/permissions';

  if(!valid())return;

  let data;

  try{
    data=await window.ErisPlatform.api(path);
  }catch{
    return;
  }

  if(!valid()||!data?.permissions)return;

  for(const [userId,card] of entries){
    if(!card?.isConnected)continue;

    if(!Object.prototype.hasOwnProperty.call(
      data.permissions,userId
    ))continue;

    const enabled=data.permissions[userId];

    if(typeof enabled!=='boolean')continue;

    card.querySelector('.lrc-permission')?.remove();

    const b=el('button',undefined,'lrc-permission');
    b.type='button';
    b.dataset.permission=String(enabled);
    b.setAttribute('role','switch');

    const words=el('span',undefined,'lrc-permission-words');

    words.append(
      el('strong','','lrc-permission-label'),
      el('small','','lrc-permission-detail')
    );

    const toggle=el(
      'span',undefined,'lrc-permission-switch'
    );

    toggle.setAttribute('aria-hidden','true');

    b.append(words,toggle);

    paintPermission(b);

    b.onclick=async()=>{
      if(!valid()||!b.isConnected||b.disabled)return;

      const desired=b.dataset.permission!=='true';

      b.disabled=true;

      try{
        const result=await window.ErisPlatform.api(
          path+'/'+encodeURIComponent(userId),
          {
            method:'PUT',
            body:JSON.stringify({enabled:desired})
          }
        );

        if(!valid()||!b.isConnected)return;

        if(String(result.user_id)!==String(userId)
          ||typeof result.enabled!=='boolean'){
          throw new Error('invalid_permission_response');
        }

        b.dataset.permission=String(result.enabled);

        paintPermission(b);
        b.disabled=false;

        window.toast?.(result.enabled
          ?t('Karizma yetkisi verildi','Karizma icazəsi verildi')
          :t('Karizma yetkisi kaldırıldı','Karizma icazəsi ləğv edildi'));

        core()?.refresh?.();

      }catch{
        if(!valid()||!b.isConnected)return;

        b.dataset.permission='unknown';
        paintPermission(b);

        window.toast?.(t(
          'Yetki doğrulanamadı. Menüyü yeniden açın.',
          'İcazə təsdiqlənmədi. Menyunu yenidən açın.'
        ));
      }
    };

    const remove=card.querySelector('button');

    if(remove)card.insertBefore(b,remove);
    else card.append(b);
  }
}

window.addEventListener(
  'lidyachat:language-change',()=>{
    document.querySelectorAll('.lrc-permission')
      .forEach(paintPermission);
  }
);

window.LidyaRoomCharismaMenu={
  open,
  close,
  allowed:()=>Boolean(manager()),
  attachPermissions
};

setInterval(()=>{
  if(dialog)render();

  if(!manager()){
    document.querySelectorAll(
      '[data-v5="charisma"]'
    ).forEach(n=>n.remove());
  }
},500);

window.addEventListener('erischat:room-closed',close);
window.addEventListener('erischat:auth',close);
window.addEventListener('lidyachat:language-change',render);

})();
