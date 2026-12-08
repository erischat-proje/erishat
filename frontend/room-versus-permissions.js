(()=>{
'use strict';

async function attachPermissions(roomId,entries,stillOpen){
  const core=window.LidyaRoomVersus;
  const {el,t}=window.LidyaRoomVersusBoard;
  const c=core.session();

  const valid=()=>Boolean(
    c&&core.valid(c)
    &&String(roomId)===c.id
    &&stillOpen()
  );

  if(!valid())return;

  let data;

  try{
    data=await core.request(c,'/permissions');
  }catch{return;}

  if(!valid()||!data?.permissions)return;

  for(const [uid,card] of entries){
    if(!card?.isConnected)continue;

    const enabled=data.permissions[uid];

    if(typeof enabled!=='boolean')continue;

    card.querySelector('.lrv-permission')?.remove();

    const b=el('button','lrv-permission');
    b.type='button';
    b.setAttribute('role','switch');

    const words=el('span','lrv-permission-words');
    const label=el('strong');
    const detail=el('small');
    const toggle=el('span','lrv-permission-switch');

    toggle.setAttribute('aria-hidden','true');
    words.append(label,detail);
    b.append(words,toggle);

    b.dataset.enabled=String(enabled);

    function paint(){
      const on=b.dataset.enabled==='true';
      const unknown=b.dataset.enabled==='unknown';

      label.textContent=t(
        'Odalar Arası PK','Otaqlar Arası PK'
      );

      detail.textContent=unknown
        ?t('Menüyü yeniden açın','Menyunu yenidən açın')
        :on?t('Yetki açık','İcazə aktivdir')
        :t('Yetki kapalı','İcazə deaktivdir');

      b.classList.toggle('enabled',on);
      b.setAttribute('aria-checked',String(on));
      b.setAttribute('aria-label',label.textContent);
    }

    b.onclick=async()=>{
      if(!valid()||!b.isConnected||b.disabled)return;

      b.disabled=true;

      try{
        const result=await core.request(
          c,'/permissions/'+encodeURIComponent(uid),
          {
            method:'PUT',
            body:JSON.stringify({
              enabled:b.dataset.enabled!=='true'
            })
          }
        );

        if(!valid()||!b.isConnected)return;

        if(String(result.user_id)!==String(uid)
          ||typeof result.enabled!=='boolean')
          throw new Error('invalid_permission');

        b.dataset.enabled=String(result.enabled);
        b.disabled=false;
        core.invalidate();

      }catch{
        if(!valid()||!b.isConnected)return;
        b.dataset.enabled='unknown';
      }

      paint();
    };

    paint();
    card.append(b);
  }
}

window.LidyaRoomVersusPermissions={
  attachPermissions
};

})();
