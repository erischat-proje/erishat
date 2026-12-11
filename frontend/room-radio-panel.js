(function(root,factory){
  'use strict';

  const api=factory();

  if(typeof module==='object'&&module.exports){
    module.exports=api;
  }else{
    root.LidyaRadioMenu=api.install(
      root,root.document
    );
  }
})(globalThis,function(){
  'use strict';

  function normalizeLanguage(value){
    if(typeof value!=='string')return 'und';

    const lang=value.trim().toLowerCase()
      .replace(/_/g,'-').split('-')[0];

    return /^[a-z]{2,3}$/.test(lang)
      ?lang:'und';
  }

  function localizedSources(sources,language){
    const lang=normalizeLanguage(language);

    if(lang==='und'||!Array.isArray(sources)){
      return [];
    }

    return sources.filter(source=>
      source
      &&Array.isArray(source.languages)
      &&source.languages.includes(lang)
    );
  }

  function permissions(s){
    return {
      available:s?.available===true,
      active:s?.active===true,
      owner:s?.can_manage===true,
      controller:s?.active===true
        &&s?.can_control===true,
      assign:s?.active===true
        &&s?.can_assign_dj===true
    };
  }

  function sessionPayload(s,extra={}){
    if(!s?.active
       ||typeof s.session_id!=='string'
       ||!Number.isSafeInteger(s.revision)
       ||s.revision<0){
      throw Error('radio_inactive');
    }

    return {
      ...extra,
      session_id:s.session_id,
      expected_revision:s.revision
    };
  }

  function modePayload(s,active){
    if(!permissions(s).owner
       ||!s.available
       ||typeof active!=='boolean'){
      throw Error('radio_owner_required');
    }

    return {
      active,
      expected_epoch:s.activation_epoch,
      expected_revision:s.revision
    };
  }

  function sourceLabel(s){
    const title=String(s?.title||'');
    const artist=String(s?.artist||'');

    return artist
      ?title+' — '+artist
      :title;
  }

  function formatTime(ms){
    const seconds=Math.max(
      0,Math.floor(Number(ms||0)/1000)
    );

    return String(
      Math.floor(seconds/60)
    ).padStart(2,'0')+':'+String(
      seconds%60
    ).padStart(2,'0');
  }

  function install(win,doc){
    let root=null;
    let state=null;
    let scope=null;
    let signature='';
    let collapsed=true;
    let busy=null;
    let error='';
    let members=[];
    let draft={title:'',artist:''};

    const session=()=>win.LidyaRadioSession;

    const surface=()=>doc.getElementById(
      'erisRoomSurface'
    );

    const language=()=>normalizeLanguage(
      win.LidyaI18n?.language?.()||'tr'
    );

    const az=()=>language()==='az';

    const languageSources=state=>
      localizedSources(state?.sources,language());

    const t=(tr,other)=>az()?other:tr;

    function identity(){
      const platform=win.ErisPlatform;

      const token=platform
        ?.getAccessToken?.();

      const roomId=String(
        win.ErisCurrentRoomId||''
      );

      const userId=String(
        win.ErisCurrentUserId||''
      );

      if(!token||!roomId||!userId
         ||!surface()?.classList.contains('show')){
        return null;
      }

      return {platform,token,roomId,userId};
    }

    function same(a,b){
      return !!a&&!!b
        &&a.platform===b.platform
        &&a.token===b.token
        &&a.roomId===b.roomId
        &&a.userId===b.userId;
    }

    function close(){
      busy?.controller.abort();

      root?.remove();

      root=null;
      state=null;
      scope=null;
      busy=null;
      signature='';
      collapsed=true;
      members=[];
      error='';
      draft={title:'',artist:''};
    }

    function el(tag,cls,text){
      const n=doc.createElement(tag);

      if(cls)n.className=cls;
      if(text!==undefined)n.textContent=text;

      return n;
    }

    function button(parent,label,icon,action){
      const b=el('button','lr-button');

      b.type='button';

      b.append(
        el('span','',label),
        el('span','lr-icon',icon)
      );

      b.lastElementChild.setAttribute(
        'aria-hidden','true'
      );

      b.disabled=!!busy;

      b.onclick=()=>{
        if(!b.isConnected||busy
           ||!same(scope,identity()))return;

        return action();
      };

      parent.append(b);

      return b;
    }

    function section(parent,title){
      const s=el('section','lr-section');

      s.append(el('h3','',title));

      parent.append(s);

      return s;
    }

    function input(parent,key,label){
      const n=el('input','lr-input');

      n.type='text';
      n.maxLength=128;
      n.placeholder=label;
      n.value=draft[key];

      n.setAttribute('aria-label',label);

      n.oninput=()=>{
        draft[key]=n.value;
      };

      parent.append(n);

      return n;
    }

    async function command(
      path,method,payload
    ){
      const c=identity();

      if(!c||!same(scope,c)||busy)return;

      const controller=new AbortController();

      const task={controller};

      busy=task;
      error='';

      render(true);

      const timeout=win.setTimeout(
        ()=>controller.abort(),10000
      );

      try{
        await c.platform.api(
          '/rooms/'+encodeURIComponent(
            c.roomId
          )+'/radio'+path,
          {
            method,
            body:JSON.stringify(payload),
            signal:controller.signal
          }
        );

        if(!same(c,identity())
           ||busy!==task
           ||controller.signal.aborted)return;

        await session()?.refresh(true);

        if(!same(c,identity())
           ||busy!==task
           ||controller.signal.aborted)return;

        if(path==='/requests'){
          draft={title:'',artist:''};
        }

      }catch{
        if(same(c,identity())
           &&busy===task){
          error=[
            'İşlem tamamlanamadı. Tekrar deneyin.',
            'Əməliyyat tamamlanmadı. Yenidən cəhd edin.'
          ];
        }

        if(same(c,identity())){
          session()?.refresh();
        }

      }finally{
        win.clearTimeout(timeout);

        if(busy===task){
          busy=null;
          render(true);
        }
      }
    }

    function mode(active){
      const s=session()?.state();

      if(!permissions(s).owner)return;

      return command(
        '/mode','PUT',
        modePayload(s,active)
      );
    }

    function action(
      path,method,extra,controller=false
    ){
      const s=session()?.state();

      if(!permissions(s).active)return;

      if(controller
         &&!permissions(s).controller)return;

      return command(
        path,method,
        sessionPayload(s,extra)
      );
    }

    function playback(actionName,extra={}){
      return action(
        '/playback','POST',
        {action:actionName,...extra},
        true
      );
    }

    function decision(id,value){
      if(!/^[a-f0-9]{32}$/.test(id))return;

      return action(
        '/requests/'+id+'/decision',
        'POST',
        {action:value}
      );
    }

    async function loadMembers(){
      const c=identity();

      if(!same(scope,c)
         ||!permissions(
           session()?.state()
         ).assign)return;

      const sid=session()?.state()?.session_id;

      const current=()=>same(c,identity())
        &&same(scope,c)
        &&session()?.state()?.session_id===sid
        &&permissions(session()?.state()).assign;

      try{
        const rows=await win.ErisRoom
          ?.members?.(c.roomId);

        if(!current())return;

        members=Array.isArray(rows)
          ?rows.filter(row=>
            typeof row.user_id==='string'
            &&row.user_id!==c.userId
            &&row.ghost!==true
          ).slice(0,100)
          :[];

        render(true);

      }catch{
        if(!current())return;

        error=[
          'Oda üyeleri yüklenemedi.',
          'Otaq üzvləri yüklənmədi.'
        ];

        render(true);
      }
    }

    function microphoneState(){
      const rtc=win.ErisRoomRTC;
      const audio=rtc?.state?.()||{};

      const seated=Number(
        win.__erisRoomPermissions
          ?.current_user_seat
      )>0;

      return {
        available:typeof rtc?.toggle==='function',
        active:audio.microphone===true,
        pending:audio.pending===true,
        seated
      };
    }

    function updateMicrophone(){
      const node=root?.querySelector(
        '.lr-microphone'
      );

      if(!node)return;

      const mic=microphoneState();

      node.disabled=!!busy
        ||!same(scope,identity())
        ||!permissions(session()?.state()).controller
        ||!mic.available
        ||(!mic.seated&&!mic.active&&!mic.pending);

      node.firstElementChild.textContent=
        mic.pending
          ?t(
            'Mikrofon işlemini iptal et',
            'Mikrofon əməliyyatını ləğv et'
          )
          :mic.active
            ?t(
              'Mikrofonu kapat',
              'Mikrofonu bağla'
            )
            :!mic.seated
              ?t(
                'Mikrofon için koltuğa otur',
                'Mikrofon üçün oturacağa əyləş'
              )
              :t(
                'Mikrofonu aç',
                'Mikrofonu aç'
              );

      node.setAttribute(
        'aria-pressed',String(mic.active)
      );

      node.classList.toggle(
        'lr-mic-active',mic.active
      );
    }

    async function toggleMicrophone(){
      const c=identity();

      if(!same(scope,c)
         ||busy
         ||!permissions(session()?.state()).controller){
        return;
      }

      const mic=microphoneState();

      if(!mic.available
         ||(!mic.seated&&!mic.active&&!mic.pending)){
        return;
      }

      try{
        await win.ErisRoomRTC.toggle();
      }catch{
        if(same(c,identity())){
          error=[
            'Mikrofon işlemi tamamlanamadı.',
            'Mikrofon əməliyyatı tamamlanmadı.'
          ];

          render(true);
        }
      }finally{
        if(same(c,identity())){
          updateMicrophone();
        }
      }
    }

    function render(force=false){
      if(!same(scope,identity())
         ||!state?.available
         ||doc.hidden){
        root?.remove();
        root=null;
        signature='';
        return;
      }

      if(!state.active&&collapsed){
        root?.remove();
        root=null;
        signature='';
        return;
      }

      const p=state.playback||{};
      const roles=permissions(state);

      const key=JSON.stringify([
        state.session_id,
        state.revision,
        state.active,
        state.can_manage,
        state.can_control,
        state.can_assign_dj,
        state.dj_user_id,
        state.catalog_available,
        state.sources,
        state.queue,
        state.pending,
        p.source_id,
        p.kind,
        p.state,
        collapsed,
        !!busy,
        error,
        members,
        language()
      ]);

      if(!force&&root&&signature===key){
        const time=root.querySelector(
          '.lr-time'
        );

        if(time){
          time.textContent=formatTime(
            p.effective_position_ms
          );
        }

        updateMicrophone();

        return;
      }

      signature=key;

      const oldScroll=root?.scrollTop||0;

      const focusKey=(
        root?.contains(doc.activeElement)
        ?doc.activeElement?.placeholder
        :null
      );

      if(!root){
        root=el(
          'section','lidya-radio-panel'
        );

        surface()?.append(root);
      }

      root.classList.toggle(
        'lr-collapsed',collapsed
      );

      root.replaceChildren();

      const header=el('div','lr-header');

      header.append(
        el('strong','lr-brand','LIDYA RADIO')
      );

      button(
        header,
        collapsed?t('Aç','Aç'):t('Küçült','Kiçilt'),
        collapsed?'⌄':'⌃',
        ()=>{
          collapsed=!collapsed;
          render(true);
        }
      );

      root.append(header);

      if(collapsed)return;

      if(error){
        root.append(
          el('div','lr-error',t(...error))
        );
      }

      if(!state.active){
        if(roles.owner){
          button(
            root,
            t('Radyoyu başlat','Radionu başlat'),
            '◉',
            ()=>mode(true)
          );
        }

        return;
      }

      const hero=el('div','lr-hero');

      const disc=el('div','lr-disc');

      disc.append(
        el('span','lr-disc-center','♫')
      );

      hero.append(disc);

      const current=(
        state.sources||[]
      ).find(x=>x.id===p.source_id);

      hero.append(
        el(
          'strong','lr-track',
          current?sourceLabel(current):
            t('Yayın bekleniyor','Yayım gözlənilir')
        )
      );

      hero.append(
        el(
          'small','lr-broadcast',
          p.kind==='live'
            ?t('CANLI RADYO','CANLI RADİO')
            :t('DJ YAYINI','DJ YAYIMI')
        )
      );

      if(p.kind==='finite'){
        hero.append(
          el(
            'div','lr-time',
            formatTime(
              p.effective_position_ms
            )
          )
        );
      }

      root.append(hero);

      const listener=section(
        root,t('Dinleme','Dinləmə')
      );

      button(
        listener,
        t('Sesi etkinleştir','Səsi aktiv et'),
        '▶',
        ()=>session()?.unlock()
      );

      const volume=el(
        'input','lr-volume'
      );

      volume.type='range';
      volume.min='0';
      volume.max='100';

      volume.value=String(
        Math.round(
          (session()?.status()?.volume??.7)*100
        )
      );

      volume.setAttribute(
        'aria-label',
        t('Müzik ses seviyesi','Musiqi səs səviyyəsi')
      );

      volume.oninput=()=>{
        session()?.setVolume(
          Number(volume.value)/100
        );
      };

      listener.append(volume);

      button(
        listener,
        t('Sesi kapat / aç','Səsi bağla / aç'),
        '♫',
        ()=>session()?.setMuted(
          !session()?.status()?.muted
        )
      );

      if(roles.controller){
        const controls=section(
          root,
          t('Yayın kontrolü','Yayım idarəsi')
        );

        const mic=button(
          controls,
          t('Mikrofonu aç','Mikrofonu aç'),
          '🎙',
          toggleMicrophone
        );

        mic.classList.add('lr-microphone');

        updateMicrophone();

        if(p.kind==='finite'
           &&p.state==='playing'){
          button(
            controls,
            t('Duraklat','Fasilə ver'),
            'Ⅱ',
            ()=>playback('pause')
          );
        }

        if(p.kind==='finite'
           &&p.state==='paused'){
          button(
            controls,
            t('Devam et','Davam et'),
            '▶',
            ()=>playback('resume')
          );
        }

        if(p.kind==='finite'
           &&['playing','paused'].includes(p.state)){
          for(const delta of [-15000,15000]){
            button(
              controls,
              (delta<0?'−15':'+15')
                +' '+t('sn','san'),
              delta<0?'◀':'▶',
              ()=>{
                const a=session()
                  ?.state()?.playback;

                if(a?.kind!=='finite')return;

                playback('seek',{
                  position_ms:Math.max(
                    0,
                    Math.min(
                      a.duration_ms-1,
                      a.effective_position_ms+delta
                    )
                  )
                });
              }
            );
          }
        }

        if(p.state!=='idle'){
          button(
            controls,
            t('Yayını durdur','Yayımı dayandır'),
            '■',
            ()=>playback('stop')
          );
        }

        for(const kind of ['finite','live']){
          const catalog=section(
            root,
            kind==='live'
              ?t('Radyo istasyonları','Radio stansiyaları')
              :t('Müzik kataloğu','Musiqi kataloqu')
          );

          const rows=(
            languageSources(state)
          ).filter(s=>s.kind===kind);

          if(!rows.length){
            catalog.append(
              el('small','lr-muted',t(
                'İzinli kaynak bulunmuyor.',
                'İcazəli mənbə yoxdur.'
              ))
            );
          }

          for(const source of rows){
            button(
              catalog,
              sourceLabel(source),
              '▶',
              ()=>playback('start',{
                source_id:source.id
              })
            );
          }
        }
      }

      const form=section(
        root,
        t('Şarkı isteği','Mahnı istəyi')
      );

      input(
        form,'title',
        t('Şarkı adı','Mahnının adı')
      );

      input(
        form,'artist',
        t('Sanatçı','İfaçı')
      );

      button(
        form,
        t('İstek gönder','İstək göndər'),
        '+',
        ()=>{
          if(!draft.title.trim())return;

          action('/requests','POST',{
            title:draft.title.trim(),
            artist:draft.artist.trim()
          });
        }
      );

      const pending=section(
        root,
        t('Bekleyen istekler','Gözləyən istəklər')
      );

      for(const row of state.pending||[]){
        const item=el('div','lr-request');

        item.append(
          el('strong','',sourceLabel(row))
        );

        if(roles.controller){
          button(
            item,
            t('Kabul et','Qəbul et'),
            '✓',
            ()=>decision(row.id,'approve')
          );

          button(
            item,
            t('Reddet','Rədd et'),
            '×',
            ()=>decision(row.id,'reject')
          );
        }else if(row.is_mine){
          button(
            item,
            t('İptal et','Ləğv et'),
            '×',
            ()=>decision(row.id,'cancel')
          );
        }

        pending.append(item);
      }

      const queue=section(
        root,
        t('Yayın kuyruğu','Yayım növbəsi')
      );

      if(!state.queue?.length){
        queue.append(
          el('small','lr-muted',t(
            'Kuyruk boş.','Növbə boşdur.'
          ))
        );
      }

      for(const [index,row] of (
        state.queue||[]
      ).entries()){
        const item=el('div','lr-request');

        item.append(
          el(
            'strong','',
            (index+1)+'. '+sourceLabel(row)
          )
        );

        if(roles.controller){
          button(
            item,
            t('Kaldır','Sil'),
            '×',
            ()=>decision(row.id,'cancel')
          );
        }

        if(roles.controller&&index===0){
          const tracks=state.catalog_available===true
            ?languageSources(state).filter(
              source=>source.kind==='finite'
            )
            :[];

          const match=el('div','lr-section');

          match.append(
            el('small','lr-muted',t(
              'İlk sıradaki şarkı isteği',
              'İlk sıradakı mahnı istəyi'
            ))
          );

          if(tracks.length){
            const select=el(
              'select','lr-input lr-match-select'
            );

            select.setAttribute(
              'aria-label',
              t('Parça seç','Mahnı seç')
            );

            const placeholder=el(
              'option','',
              t('Parça seç','Mahnı seç')
            );

            placeholder.value='';
            select.append(placeholder);

            for(const track of tracks){
              const option=el(
                'option','',sourceLabel(track)
              );

              option.value=track.id;
              select.append(option);
            }

            match.append(select);

            const dispatch=button(
              match,
              t('Yayına al','Yayıma al'),
              '▶',
              ()=>{
                const latest=session()?.state();

                if(!permissions(latest).controller
                   ||latest.catalog_available!==true
                   ||latest.queue?.[0]?.id!==row.id
                   ||!/^[a-f0-9]{32}$/.test(row.id)){
                  return;
                }

                const chosen=(
                  latest.sources||[]
                ).find(source=>
                  source.id===select.value
                  &&source.kind==='finite'
                );

                if(!chosen)return;

                return playback('start',{
                  source_id:chosen.id,
                  request_id:row.id
                });
              }
            );

            dispatch.disabled=true;

            select.onchange=()=>{
              dispatch.disabled=!!busy
                ||!tracks.some(
                  track=>track.id===select.value
                );
            };

          }else{
            match.append(
              el('small','lr-muted',t(
                'Eşleştirilecek izinli parça yok.',
                'Uyğunlaşdırılacaq icazəli mahnı yoxdur.'
              ))
            );
          }

          item.append(match);
        }

        queue.append(item);
      }

      if(roles.assign){
        const dj=section(
          root,
          t('DJ yönetimi','DJ idarəsi')
        );

        const selected=members.find(
          x=>x.user_id===state.dj_user_id
        );

        dj.append(
          el(
            'small','lr-muted',
            state.dj_user_id
              ?(selected?.nickname||
                t('DJ atanmış','DJ təyin edilib'))
              :t('DJ atanmadı','DJ təyin edilməyib')
          )
        );

        button(
          dj,
          t('Oda üyelerini getir','Otaq üzvlərini göstər'),
          '♙',
          loadMembers
        );

        for(const member of members){
          button(
            dj,
            String(member.nickname||'DJ'),
            '♫',
            ()=>action('/dj','PUT',{
              user_id:member.user_id
            })
          );
        }

        if(state.dj_user_id){
          button(
            dj,
            t('DJ yetkisini kaldır','DJ səlahiyyətini sil'),
            '×',
            ()=>action('/dj','PUT',{
              user_id:null
            })
          );
        }
      }

      if(roles.owner){
        button(
          root,
          t('Radyoyu kapat','Radionu bağla'),
          '■',
          ()=>mode(false)
        );
      }

      root.scrollTop=oldScroll;

      if(focusKey){
        for(const node of root.querySelectorAll('input')){
          if(node.placeholder===focusKey){
            node.focus();
            break;
          }
        }
      }
    }

    function update(next){
      const c=identity();

      if(!c||!next?.available
         ||next.room_id!==c.roomId){
        close();
        return;
      }

      if(!same(scope,c)){
        close();
        scope=c;
      }

      if(state?.session_id!==next.session_id){
        busy?.controller.abort();
        busy=null;
        error='';
        members=[];
        draft={title:'',artist:''};
      }

      if(!permissions(next).assign){
        members=[];
      }

      state=next;

      render();
    }

    async function mount(
      panel,validMenu,closeMenu
    ){
      const c=identity();

      if(!c)return;

      try{
        await session()?.refresh();

        if(!same(c,identity())
           ||!validMenu()
           ||!panel.isConnected)return;

        const s=session()?.state();

        if(!s?.available
           ||s.room_id!==c.roomId
           ||(!s.active&&!s.can_manage))return;

        const grid=panel.querySelector(
          '.room-center-grid'
        );

        if(!grid
           ||grid.querySelector('.lr-menu-entry'))return;

        const b=el(
          'button',
          'room-center-item lr-menu-entry'
        );

        b.type='button';

        b.append(
          el('b','',t(
            'DJ & Radyo','DJ və Radio'
          )),
          el('span','','♫')
        );

        b.lastElementChild.setAttribute(
          'aria-hidden','true'
        );

        b.onclick=()=>{
          if(!b.isConnected
             ||!same(c,identity())
             ||!validMenu())return;

          const latest=session()?.state();

          if(!latest?.available)return;

          closeMenu();

          update(latest);

          collapsed=false;
          render(true);
        };

        grid.append(b);

      }catch{}
    }

    win.addEventListener(
      'lidyachat:radio-state',
      event=>update(event.detail)
    );

    win.addEventListener(
      'erischat:room-audio-state',
      updateMicrophone
    );

    function updateLanguage(){
      for(const entry of doc.querySelectorAll(
        '#erisRoomSurface .lr-menu-entry'
      )){
        if(entry.firstElementChild){
          entry.firstElementChild.textContent=t(
            'DJ & Radyo','DJ və Radio'
          );
        }
      }

      render(true);
    }

    win.addEventListener(
      'lidyachat:language-change',
      updateLanguage
    );

    win.addEventListener(
      'erischat:room-closed',close
    );

    win.addEventListener(
      'erischat:room-opened',close
    );

    win.addEventListener(
      'pagehide',close
    );

    doc.addEventListener(
      'visibilitychange',
      ()=>{
        if(doc.hidden)close();
      }
    );

    return {mount,close};
  }

  return {
    install,
    normalizeLanguage,
    localizedSources,
    permissions,
    sessionPayload,
    modePayload,
    sourceLabel,
    formatTime
  };
});
