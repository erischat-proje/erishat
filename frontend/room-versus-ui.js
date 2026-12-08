(()=>{
'use strict';

const core=()=>window.LidyaRoomVersus;
const board=()=>window.LidyaRoomVersusBoard;

let dialog=null,body=null,owner=null;
let painted='',search=false,seen='';

function close(){
  dialog?.remove();
  dialog=body=owner=null;
  painted='';
  search=false;
}

async function send(path,payload){
  const c=owner;
  const d=dialog;

  if(!core().valid(c)||c.action)return;

  for(const n of d.querySelectorAll('button,input,select'))
    n.disabled=true;

  try{
    await core().command(c,path,payload);

    if(dialog===d&&core().valid(c)){
      search=false;
      painted='';
    }

  }catch{
    if(dialog===d&&core().valid(c)){
      window.toast?.(board().t(
        'PK işlemi tamamlanamadı.',
        'PK əməliyyatı tamamlanmadı.'
      ));
    }

  }finally{
    if(dialog===d&&core().valid(c)){
      for(const n of d.querySelectorAll('button,input,select'))
        n.disabled=(
          n.dataset.versusUnavailable==='1'
        );

      render();
    }
  }
}

function render(){
  if(!dialog)return;
  if(!core().valid(owner)){close();return;}

  const data=core().snapshot();
  const {el,button,t}=board();

  if(data?.enabled===false){
    close();
    return;
  }

  if(!data?.enabled){
    if(painted!=='loading'){
      body.replaceChildren(el('p','lrv-info',
        t('Bağlantı bekleniyor…','Bağlantı gözlənilir…')
      ));
      painted='loading';
    }
    return;
  }

  if(owner.action)return;

  const b=data.battle;
  const active=['pending','running'].includes(b?.status);

  if(!data.can_manage&&!active){
    if(b?.status!=='finished'){close();return;}
  }

  if(b?.status==='pending'&&!data.can_manage){
    close();return;
  }

  if(active)search=false;

  if(data.can_manage&&(search||!b)){
    const key='search:'+owner.id+':'+t('tr','az');

    if(painted!==key){
      painted=key;

      const origin=dialog;

      window.LidyaRoomVersusSearch.mount(
        body,owner,
        ()=>Boolean(dialog===origin&&painted===key),
        send
      );
    }

    return;
  }

  if(!b){close();return;}

  const key=JSON.stringify([
    b,data.can_manage,t('tr','az')
  ]);

  if(key!==painted){
    painted=key;

    if(b.status==='pending'){
      window.LidyaRoomVersusInvite.paint(
        body,owner,data,send
      );

    }else{
      board().paint(body,b);

      if(b.status==='running'){
        body.append(el('p','lrv-info',t(
          'Odanızdaki geçerli hediyeler takım puanına eklenir.',
          'Otağınızdakı uyğun hədiyyələr komanda xalına əlavə edilir.'
        )));
      }else if(data.can_manage){
        body.append(button(
          t('Yeni PK','Yeni PK'),'⚔',
          ()=>{search=true;painted='';render();}
        ));
      }
    }
  }

  board().tick(body,b);

  if(b.status==='pending'){
    const expired=core().remaining(
      b.invite_expires_at
    )<=0;

    for(const n of body.querySelectorAll(
      '[data-versus-decision] button'
    )){
      n.disabled=expired||owner.action;
    }
  }
}

function open(){
  const c=core()?.session();
  const data=core()?.snapshot();

  if(!c||!data?.enabled)return;

  if(!data.can_manage
    &&data.battle?.status!=='running'
    &&data.battle?.status!=='finished')return;

  close();

  if(document.querySelector('dialog[open]'))return;

  const {el,button,t}=board();

  owner=c;
  dialog=el('dialog','lrv-dialog');
  const head=el('header','lrv-head');

  head.append(
    el('strong','',t('Odalar Arası PK','Otaqlar Arası PK')),
    button('','×',close)
  );

  body=el('div');
  dialog.append(head,body);
  document.body.append(dialog);

  dialog.addEventListener('cancel',e=>{
    e.preventDefault();close();
  });

  dialog.showModal();
  render();
}

function tick(){
  if(dialog)render();

  if(!core()?.allowed()){
    document.querySelectorAll(
      '[data-v5="versus"]'
    ).forEach(n=>n.remove());
  }

  const c=core()?.session();
  const data=core()?.snapshot();
  const b=data?.battle;

  if(!c){seen='';close();return;}

  if(!data?.can_manage
    ||b?.status!=='pending'
    ||b.right_room_id!==c.id
    ||core().remaining(b.invite_expires_at)<=0)return;

  const key=c.uid+':'+c.id+':'+b.id;

  if(seen===key||dialog||document.hidden)return;

  if(document.querySelector(
    'dialog[open],#erischatGiftPanel.show,'
    +'.eris-gift-cinema,.eris-admin-overlay,'
    +'.room-v3-panel.show,.room-v5-panel.show'
  ))return;

  const root=document.querySelector('#erisRoomSurface.show');

  if(!root||['ludo-mode','okey-mode','okey101-mode',
    'uno-mode'].some(x=>root.classList.contains(x)))return;

  open();

  if(dialog)seen=key;
}

setInterval(tick,500);

window.addEventListener('erischat:room-closed',()=>{
  seen='';close();
});

window.addEventListener('erischat:auth',()=>{
  seen='';close();
});

window.LidyaRoomVersusUI={open,close,render};

window.addEventListener(
  'lidyachat:versus-state',render
);

})();
