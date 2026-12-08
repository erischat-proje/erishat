(()=>{
'use strict';

function paint(host,c,data,send){
  const core=window.LidyaRoomVersus;

  const {el,button,t,paint}=
    window.LidyaRoomVersusBoard;

  const b=data.battle;

  if(!b||b.status!=='pending')return;

  paint(host,b);

  const incoming=b.right_room_id===c.id;

  host.append(el('p','lrv-info',
    incoming
      ?t('Gelen PK daveti','Gələn PK dəvəti')
      :t('Rakip odanın onayı bekleniyor.',
         'Rəqib otağın təsdiqi gözlənilir.')
  ));

  if(!data.can_manage)return;

  const actions=el('div','lrv-actions');

  function valid(){
    const latest=core.snapshot();

    return core.valid(c)
      &&latest?.can_manage===true
      &&latest.battle?.id===b.id
      &&latest.battle?.status==='pending'
      &&core.remaining(b.invite_expires_at)>0;
  }

  function decision(accept){
    if(!valid())return;

    if(accept&&!window.confirm(t(
      'Odalar arası PK başlatılsın mı?',
      'Otaqlar arası PK başladılsın?'
    )))return;

    return send(
      '/'+encodeURIComponent(b.id)+'/decision',
      {accept}
    );
  }

  if(incoming){
    const accept=button(
      t('Kabul et','Qəbul et'),'✓',
      ()=>decision(true)
    );

    accept.classList.add('primary');

    actions.append(
      accept,
      button(t('Reddet','Rədd et'),'×',
        ()=>decision(false))
    );

  }else{
    actions.append(button(
      t('Daveti iptal et','Dəvəti ləğv et'),'×',
      ()=>{
        if(!valid())return;

        return send(
          '/'+encodeURIComponent(b.id)+'/cancel'
        );
      }
    ));
  }

  actions.dataset.versusDecision='1';
  host.append(actions);
}

window.LidyaRoomVersusInvite={paint};

})();
