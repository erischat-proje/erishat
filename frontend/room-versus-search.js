(()=>{
'use strict';

function mount(host,c,isCurrent,send){
  const core=window.LidyaRoomVersus;
  const {el,button,t}=window.LidyaRoomVersusBoard;

  const input=el('input','lrv-input');
  input.type='search';
  input.maxLength=64;
  input.placeholder=t(
    'Oda adı veya ID','Otaq adı və ya ID'
  );

  const duration=el('select','lrv-input');

  for(const [seconds,label] of [
    [90,'1,5'],[180,'3'],[300,'5']
  ]){
    const option=el('option','',
      label+t(' dakika',' dəqiqə')
    );
    option.value=String(seconds);
    duration.append(option);
  }

  duration.value='180';

  const list=el('div','lrv-list');
  const controls=el('div','lrv-actions');

  const heading=el('div','lrv-discovery-heading');
  heading.append(el('strong','',
    t('Rakip odalar','Rəqib otaqlar')
  ));

  let revision=0;
  let busy=false;
  let loading=false;
  let currentOffset=0;
  let currentQuery='';

  const mounted=()=>isCurrent()
    &&host.contains(input);

  const valid=()=>mounted()
    &&core.valid(c)
    &&core.snapshot()?.can_manage===true
    &&!c.action;

  function avatar(r){
    const box=el('div','lrv-rival-avatar','♛');

    if(!r.owner_avatar)return box;

    try{
      const raw=String(r.owner_avatar);

      const resolved=
        window.ErisChatCosmetics?.assetUrl?.(raw)
        ||raw;

      const url=new URL(resolved,document.baseURI);

      if(url.protocol!=='https:'
        &&!(url.protocol==='http:'
          &&url.origin===location.origin)){
        return box;
      }

      const img=el('img','lrv-rival-image');
      img.alt='';
      img.loading='lazy';
      img.referrerPolicy='no-referrer';

      img.addEventListener('load',()=>{
        box.replaceChildren(img);
      },{once:true});

      img.src=url.href;

    }catch{}

    return box;
  }

  async function load(
    offset=0,
    query=input.value.trim(),
    silent=false
  ){
    if(!valid()||busy)return;
    if(silent&&loading)return;

    const generation=++revision;
    loading=true;
    currentOffset=offset;
    currentQuery=query;

    if(!silent){
      list.replaceChildren(el('p','lrv-info',
        t('Yükleniyor…','Yüklənir…')
      ));
    }

    try{
      const data=await core.request(
        c,'/candidates?q='+encodeURIComponent(query)
        +'&offset='+offset
      );

      if(!valid()||generation!==revision)return;

      const fragment=document.createDocumentFragment();

      for(const r of data.rooms||[]){
        if(!r.room_id||r.room_id===c.id)continue;

        const ready=r.ready===true;

        const row=el('div','lrv-row lrv-rival');

        const info=el('div','lrv-rival-info');

        const count=Math.max(
          0,Number(r.member_count)||0
        );

        info.append(
          el('b','lrv-rival-name',r.name),
          el('p','lrv-info',
            'ID: '+r.public_id+' · '+count
            +t(' kişi',' nəfər')
          ),
          el('small',
            ready
              ?'lrv-ready'
              :'lrv-unavailable',
            ready
              ?t('● PK için hazır',
                 '● PK üçün hazır')
              :t('Uygun yetkili bulunmuyor',
                 'Uyğun səlahiyyətli şəxs yoxdur')
          )
        );

        const invite=button(
          ready
            ?t('Davet et','Dəvət et')
            :t('Bekle','Gözlə'),
          ready?'⚔':'•',
          async()=>{
            if(!ready||!valid()||busy
              ||loading)return;

            if(!window.confirm(t(
              'Bu odaya PK daveti gönderilsin mi?',
              'Bu otağa PK dəvəti göndərilsin?'
            )))return;

            busy=true;
            revision++;

            try{
              await send('/invite',{
                rival_room_id:r.room_id,
                duration:Number(duration.value)
              });
            }finally{
              busy=false;
              loading=false;

              if(valid()){
                load(currentOffset,currentQuery);
              }
            }
          }
        );

        invite.disabled=!ready;
        invite.dataset.versusUnavailable=
          ready?'0':'1';

        if(ready){
          invite.classList.add('primary');
        }

        row.append(avatar(r),info,invite);
        fragment.append(row);
      }

      if(!fragment.childNodes.length){
        fragment.append(el('p','lrv-info',
          t('Aramanıza uygun oda bulunamadı.',
            'Axtarışınıza uyğun otaq tapılmadı.')
        ));
      }

      const pages=el('div','lrv-actions');

      if(offset>0){
        pages.append(button(
          t('İlk sayfa','İlk səhifə'),'‹',
          ()=>load(0,query)
        ));
      }

      if(Number.isInteger(data.next_offset)
        &&data.next_offset>offset
        &&data.next_offset<=10000){
        pages.append(button(
          t('Sonraki sayfa','Növbəti səhifə'),'›',
          ()=>load(data.next_offset,query)
        ));
      }

      if(pages.childNodes.length){
        fragment.append(pages);
      }

      list.replaceChildren(fragment);

    }catch{
      if(valid()&&generation===revision){
        list.replaceChildren(el('p','lrv-info',
          t('Odalar yüklenemedi. Tekrar deneyin.',
            'Otaqlar yüklənmədi. Yenidən sınayın.')
        ));
      }
    }finally{
      if(generation===revision){
        loading=false;
      }
    }
  }

  controls.append(button(
    t('Ara','Axtar'),'⌕',()=>load()
  ));

  heading.append(button(
    t('Yenile','Yenilə'),'↻',()=>load()
  ));

  input.addEventListener('keydown',e=>{
    if(e.key==='Enter'){
      e.preventDefault();
      load();
    }
  });

  host.replaceChildren(
    input,controls,
    el('p','lrv-info',
      t('PK süresi','PK müddəti')
    ),
    duration,heading,list,
    el('p','lrv-info lrv-auto-refresh',
      t('İlk sayfa otomatik güncellenir.',
        'İlk səhifə avtomatik yenilənir.')
    )
  );

  const timer=setInterval(()=>{
    if(!mounted()||!core.valid(c)){
      clearInterval(timer);
      return;
    }

    if(document.hidden||currentOffset!==0
      ||list.contains(document.activeElement)
      ||input.value.trim()!==currentQuery){
      return;
    }

    load(0,currentQuery,true);
  },10000);

  load();
}

window.LidyaRoomVersusSearch={mount};

})();
