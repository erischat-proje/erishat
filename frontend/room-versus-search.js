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

  for(const seconds of [90,180,300]){
    const option=el('option','',
      seconds+t(' saniye',' saniyə')
    );
    option.value=String(seconds);
    duration.append(option);
  }

  duration.value='180';

  const list=el('div','lrv-list');
  const controls=el('div','lrv-actions');

  let revision=0,busy=false;

  const valid=()=>isCurrent()
    &&core.valid(c)
    &&core.snapshot()?.can_manage===true;

  async function load(offset=0,query=input.value.trim()){
    if(!valid()||busy)return;

    const generation=++revision;

    list.replaceChildren(
      el('p','lrv-info',t('Yükleniyor…','Yüklənir…'))
    );

    try{
      const data=await core.request(
        c,'/candidates?q='+encodeURIComponent(query)
        +'&offset='+offset
      );

      if(!valid()||generation!==revision)return;

      list.replaceChildren();

      for(const r of data.rooms||[]){
        if(!r.room_id||r.room_id===c.id)continue;

        const row=el('div','lrv-row');
        const info=el('div');

        info.append(
          el('b','',r.name),
          el('p','lrv-info',
            r.public_id+' · '+r.seat_count+t(' koltuk',' yer')
          )
        );

        const invite=button(
          t('Davet et','Dəvət et'),'⚔',
          async()=>{
            if(!valid()||busy)return;

            if(!window.confirm(t(
              'Bu odaya PK daveti gönderilsin mi?',
              'Bu otağa PK dəvəti göndərilsin?'
            )))return;

            busy=true;
            try{
              await send('/invite',{
                rival_room_id:r.room_id,
                duration:Number(duration.value)
              });
            }finally{busy=false;}
          }
        );

        row.append(info,invite);
        list.append(row);
      }

      if(!list.children.length){
        list.append(el('p','lrv-info',t(
          'Uygun rakip oda bulunamadı.',
          'Uyğun rəqib otaq tapılmadı.'
        )));
      }

      if(Number.isInteger(data.next_offset)
        &&data.next_offset>offset
        &&data.next_offset<=10000){
        list.append(button(
          t('Sonraki sayfa','Növbəti səhifə'),'›',
          ()=>load(data.next_offset,query)
        ));
      }

    }catch{
      if(valid()&&generation===revision){
        list.replaceChildren(
          el('p','lrv-info',t(
            'Odalar yüklenemedi.',
            'Otaqlar yüklənmədi.'
          ))
        );
      }
    }
  }

  controls.append(button(
    t('Ara','Axtar'),'⌕',()=>load()
  ));

  input.addEventListener('keydown',e=>{
    if(e.key==='Enter'){
      e.preventDefault();
      load();
    }
  });

  host.replaceChildren(
    input,controls,
    el('p','lrv-info',t('PK süresi','PK müddəti')),
    duration,list
  );

  load();
}

window.LidyaRoomVersusSearch={mount};

})();
