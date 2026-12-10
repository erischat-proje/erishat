(() => {
  'use strict';

  let ctx=null;
  let root=null;
  let state=null;
  let timer=null;
  let countdownTimer=null;
  let countdownStateAt=0;
  let pending=null;
  let writing=false;
  let collapsed=false;
  let bootTimer=null; // STAGE_VISIBILITY_BOOT_V115A


  const surface=()=>document.getElementById(
    'erisRoomSurface'
  );

  const az=()=>window.LidyaI18n?.language?.()==='az';
  const t=(tr,other)=>az()?other:tr;

  function identity(){
    const platform=window.ErisPlatform;
    const token=platform?.getAccessToken?.();
    const roomId=String(window.ErisCurrentRoomId||'');
    const userId=String(window.ErisCurrentUserId||'');

    if(!token||!roomId||!userId)return null;

    return {platform,token,roomId,userId};
  }

  function valid(c){
    return !!c && ctx===c &&
      window.ErisPlatform===c.platform &&
      c.platform.getAccessToken?.()===c.token &&
      String(window.ErisCurrentRoomId||'')===c.roomId &&
      String(window.ErisCurrentUserId||'')===c.userId &&
      surface()?.classList.contains('show');
  }

  function stopCountdown(){
    clearInterval(countdownTimer);
    countdownTimer=null;
  }

  function countdownText(){
    const p=state?.performance;
    const base=Number(
      p?p.remaining_seconds:state?.duration_seconds
    )||0;

    const elapsed=p
      ?Math.max(0,performance.now()-countdownStateAt)/1000
      :0;

    const n=Math.max(0,Math.ceil(base-elapsed));

    return String(Math.floor(n/60)).padStart(2,'0')
      +':'+String(n%60).padStart(2,'0');
  }

  function updateCountdown(){
    if(!valid(ctx)||document.hidden||!state?.active){
      stopCountdown();
      return;
    }

    const node=root?.querySelector('.lst-time');

    if(!node){
      stopCountdown();
      return;
    }

    const value=countdownText();

    if(node.textContent!==value){
      node.textContent=value;
    }
  }

  function startCountdown(){
    updateCountdown();

    if(countdownTimer===null){
      countdownTimer=setInterval(
        updateCountdown,250
      );
    }
  }

  // STAGE_LAYOUT_V115B

  function bootStage(delay=0,attempt=0){
    clearTimeout(bootTimer);

    bootTimer=setTimeout(()=>{
      bootTimer=null;

      if(document.hidden)return;

      const surf=surface();

      if(!surf?.classList.contains('show')||
         !identity()){
        if(attempt<20)
          bootStage(300,attempt+1);
        return;
      }

      start();
    },delay);
  }

  function layoutStage(){
    const surf=surface();

    if(!root||!surf||!root.style)return;

    const bounds=surf.getBoundingClientRect();

    const top=surf.querySelector(
      '.eris-room-top'
    )?.getBoundingClientRect();

    const chat=surf.querySelector(
      '.eris-room-chat'
    )?.getBoundingClientRect();

    const area=surf.querySelector(
      '.eris-room-stage'
    )?.getBoundingClientRect();

    const activity=surf.querySelector(
      '#erisRoomActivity'
    )?.getBoundingClientRect();

    const upper=Math.max(
      bounds.top,
      top?.bottom??bounds.top+76,
      area?.top??bounds.top+76
    )+6;

    let lower=Math.min(
      bounds.bottom,
      chat?.top??bounds.bottom-196,
      area?.bottom??bounds.bottom
    );

    if(activity&&activity.height>0&&
       activity.top>upper+100){
      lower=Math.min(lower,activity.top);
    }

    const height=Math.max(
      0,Math.floor(lower-upper-6)
    );

    root.style.setProperty(
      '--lst-top',
      Math.ceil(upper-bounds.top)+'px'
    );

    root.style.setProperty(
      '--lst-height',
      height+'px'
    );
  }

  function close(){
    clearTimeout(bootTimer);
    bootTimer=null;
    stopCountdown();
    if(ctx){
      for(const controller of ctx.requests)
        controller.abort();
    }

    clearTimeout(timer);
    root?.remove();

    ctx=null;
    root=null;
    state=null;
    pending=null;
    writing=false;
    collapsed=false;
  }

  async function request(c,path='',method='GET',body){
    if(!valid(c))throw Error('stage_closed');

    const controller=new AbortController();
    c.requests.add(controller);

    const timeout=setTimeout(
      ()=>controller.abort(),15000
    );

    try{
      const result=await c.platform.api(
        '/rooms/'+encodeURIComponent(c.roomId)+
        '/stage'+path,
        {
          method,
          signal:controller.signal,
          ...(body===undefined?{}:{
            body:JSON.stringify(body)
          })
        }
      );

      if(!valid(c)||controller.signal.aborted)
        throw Error('stage_closed');

      return result;

    }finally{
      clearTimeout(timeout);
      c.requests.delete(controller);
    }
  }

  function el(tag,cls,text){
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text!==undefined)node.textContent=text;
    return node;
  }

  function button(parent,label,icon,action){
    const b=el('button','lst-button');
    b.type='button';
    b.append(
      el('span','',label),
      el('span','lst-icon',icon)
    );
    b.disabled=writing;
    b.onclick=action;
    parent.append(b);
    return b;
  }

  function avatarNode(id,fallback='♙'){
    const node=el('div','lst-avatar',fallback);
    const data=state?.avatars?.[id];

    if(!data)return node;

    const raw=data.avatar_asset||data.avatar;

    if(typeof raw!=='string'||!raw.trim())
      return node;

    try{
      const resolved=/^https?:[/][/]/i.test(raw)
        ?raw
        :(window.ErisChatCosmetics?.assetUrl?.(raw)||raw);

      const url=new URL(resolved,document.baseURI);

      if(url.username||url.password)return node;

      if(url.protocol!=='https:'&&!(
        url.protocol==='http:'&&
        url.origin===location.origin
      ))return node;

      const img=document.createElement('img');
      img.alt='';
      img.decoding='async';
      img.referrerPolicy='no-referrer';

      img.onload=()=>{
        node.replaceChildren(img);
      };

      img.onerror=()=>{
        node.textContent=fallback;
      };

      img.src=url.href;

    }catch{}

    return node;
  }

  function name(id){
    return state?.names?.[id] || t(
      'Katılımcı','İştirakçı'
    );
  }

  async function refresh(c){
    if(!valid(c)||document.hidden)return null;
    if(pending)return pending;

    const task=(async()=>{
      const next=await request(c);

      if(!valid(c))return null;

      if(next?.available!==true){
        state=null;
      }else{
        state=next;
          countdownStateAt=performance.now();
      }

      render();
      return state;
    })();

    pending=task;

    try{
      return await task;
    }finally{
      if(pending===task)pending=null;
    }
  }

  async function act(path,body,method='POST'){
    const c=ctx;

    if(!valid(c)||writing)return;

    writing=true;

    try{
      await pending;
      if(!valid(c))return;

      render();

      await request(c,path,method,body);
      if(valid(c))await refresh(c);

    }catch{
      if(valid(c)){
        window.toast?.(t(
          'Sahne işlemi tamamlanamadı.',
          'Səhnə əməliyyatı tamamlanmadı.'
        ));

        try{await refresh(c)}catch{}
      }
    }finally{
      if(valid(c)){
        writing=false;
        render();
      }
    }
  }

  function changeMode(active){
    if(!state?.can_manage)return;

    return act('/mode',{
      active,
      expected_epoch:state.activation_epoch,
      expected_revision:state.revision
    },'PUT');
  }

  function renderReactions(parent,r,sid,recent){
    if(!r?.entry_id)return;

    const section=el('section','lst-reactions');

    section.append(el(
      'strong','lst-heading',
      recent
        ?t('Önceki performans','Əvvəlki ifa')
        :t('Performansı değerlendir','İfanı qiymətləndir')
    ));

    section.append(el(
      'small','',
      '👏 '+String(r.applause_count||0)
      +' · ⭐ '+String(r.vote_count||0)
      +' '+t('oy','səs')
    ));

    const actions=el('div','lst-actions');

    if(r.can_vote===true){
      for(let score=1;score<=5;score++){
        button(
          actions,
          String(score),'⭐',
          ()=>act('/vote',{
            session_id:sid,
            entry_id:r.entry_id,
            score
          })
        );
      }
    }

    if(r.my_vote!=null){
      section.append(el(
        'small','',
        t('Verdiğin puan','Verdiyin xal')
        +': '+String(r.my_vote)+'/5'
      ));
    }

    if(r.can_applaud===true){
      button(
        actions,
        t('Alkışla','Alqışla'),
        '👏',
        ()=>act('/applause',{
          session_id:sid,
          entry_id:r.entry_id
        })
      );
    }else if(r.applauded){
      section.append(el(
        'small','',
        t('Alkışladın','Alqışladın')+' ✓'
      ));
    }

    if(r.results_final===true){
      section.append(el(
        'strong','lst-heading',
        t('Kesinleşen sonuç','Yekun nəticə')+' ✓'
      ));
    }

    if(r.results_final===true &&
       r.average_score==null){
      section.append(el(
        'small','',
        t('Oy kullanılmadı','Səs verilmədi')
      ));
    }

    if(r.results_final===true &&
       r.average_score!=null){
      section.append(el(
        'strong','',
        t('Ortalama puan','Orta xal')
        +': '+String(r.average_score)+'/5'
      ));
    }

    section.append(actions);
    parent.append(section);
  }

  async function openJuryPicker(c,sid,slot){
    if(!valid(c)||!state?.can_manage||writing)
      return;

    const picker={
      sid,slot,loading:true,rows:[],
      selected:'',error:false
    };

    c.stagePicker=picker;
    render();

    try{
      const rows=await window.ErisRoom.members(
        c.roomId
      );

      if(!valid(c)||
         state?.session_id!==sid||
         c.stagePicker!==picker)return;

      picker.rows=(Array.isArray(rows)?rows:[])
        .filter(r=>
          typeof r.user_id==='string'&&
          r.user_id!==c.userId&&
          r.user_id!==state.host_user_id
        );

    }catch{
      picker.error=true;
    }finally{
      if(valid(c)&&
         state?.session_id===sid&&
         c.stagePicker===picker){
        picker.loading=false;
        render();
      }
    }
  }

  function renderJuryPicker(parent,c,sid){
    const p=c.stagePicker;

    if(!p||p.sid!==sid||!state.can_manage)
      return;

    const slot=(state.judges||[])
      .find(j=>j.slot===p.slot);

    if(slot?.status!=='empty'){
      c.stagePicker=null;
      return;
    }

    const box=el('section','lst-extra');

    box.append(el(
      'strong','',
      t('Jüri seç','Münsif seç')+' '+p.slot
    ));

    button(box,t('Kapat','Bağla'),'×',()=>{
      c.stagePicker=null;
      render();
    });

    if(p.loading){
      box.append(el('small','',
        t('Yükleniyor...','Yüklənir...')
      ));
    }else if(p.error){
      button(
        box,t('Tekrar dene','Yenidən yoxla'),'↻',
        ()=>openJuryPicker(c,sid,p.slot)
      );
    }else{
      const select=el('select','lst-member-select');

      const placeholder=el(
        'option','',
        t('Kullanıcı seç','İstifadəçi seç')
      );

      placeholder.value='';
      select.append(placeholder);

      const occupied=new Set(
        (state.judges||[])
          .map(j=>j.user_id)
          .filter(Boolean)
      );

      for(const r of p.rows){
        if(occupied.has(r.user_id))continue;

        const option=el(
          'option','',
          r.nickname||t('Katılımcı','İştirakçı')
        );

        option.value=r.user_id;
        select.append(option);
      }

      select.value=p.selected;
      select.disabled=writing;

      box.append(select);

      const invite=button(
        box,t('Davet gönder','Dəvət göndər'),'✉',
        ()=>{
          if(!valid(c)||writing||
             !state.can_manage||
             state.session_id!==sid||
             c.stagePicker!==p||
             !select.value)return;

          const current=(state.judges||[])
            .find(j=>j.slot===p.slot);

          if(current?.status!=='empty')return;

          const userId=select.value;

          c.stagePicker=null;

          return act('/judges/invite',{
            session_id:sid,
            slot:p.slot,
            user_id:userId
          });
        }
      );

      invite.disabled=writing||!select.value;

      select.onchange=()=>{
        p.selected=select.value;
        invite.disabled=writing||!p.selected;
      };
    }

    parent.append(box);
  }

  async function loadRankings(c,sid,period){
    if(!valid(c)||
       state?.session_id!==sid||
       !['daily','weekly','monthly']
         .includes(period))return;

    const ranking={
      sid,period,loading:true,
      rows:[],error:false
    };

    c.stageRanking=ranking;
    render();

    try{
      const result=await request(
        c,'/rankings?period='+period
      );

      if(!valid(c)||
         state?.session_id!==sid||
         c.stageRanking!==ranking)return;

      ranking.rows=Array.isArray(result?.rankings)
        ?result.rankings.slice(0,50):[];

    }catch{
      ranking.error=true;
    }finally{
      if(valid(c)&&
         state?.session_id===sid&&
         c.stageRanking===ranking){
        ranking.loading=false;
        render();
      }
    }
  }

  function renderRankings(parent,c,sid){
    const section=el('section','lst-extra');

    const ranking=c.stageRanking;

    if(!ranking||ranking.sid!==sid){
      button(
        section,
        t('Sahne sıralaması','Səhnə sıralaması'),
        '🏆',
        ()=>loadRankings(c,sid,'daily')
      );

      parent.append(section);
      return;
    }

    section.append(el(
      'strong','','TOP 50'
    ));

    const tabs=el('div','lst-actions');

    for(const [period,label] of [
      ['daily',t('Günlük','Gündəlik')],
      ['weekly',t('Haftalık','Həftəlik')],
      ['monthly',t('Aylık','Aylıq')]
    ]){
      const b=button(
        tabs,label,
        ranking.period===period?'✓':'›',
        ()=>loadRankings(c,sid,period)
      );

      b.setAttribute(
        'aria-pressed',
        String(ranking.period===period)
      );
    }

    section.append(tabs);

    button(section,t('Kapat','Bağla'),'×',()=>{
      c.stageRanking=null;
      render();
    });

    if(ranking.loading){
      section.append(el('small','',
        t('Yükleniyor...','Yüklənir...')
      ));
    }else if(ranking.error){
      button(
        section,t('Tekrar dene','Yenidən yoxla'),'↻',
        ()=>loadRankings(c,sid,ranking.period)
      );
    }else if(!ranking.rows.length){
      section.append(el('small','',
        t('Henüz sıralama yok','Hələ sıralama yoxdur')
      ));
    }else{
      const list=el('div','lst-ranking-list');

      for(const r of ranking.rows){
        const row=el('div','lst-ranking-row');

        row.append(
          el('b','',String(r.rank)),
          el('span','',String(r.nickname||'—')),
          el('strong','',
            '⭐ '+String(r.average_score)
          ),
          el('small','',
            String(r.vote_count)+' '+t('oy','səs')
          )
        );

        list.append(row);
      }

      section.append(list);
    }

    parent.append(section);
  }

  function render(){
    const c=ctx;

    if(!valid(c)||document.hidden||
       !state?.active||
       state.camera_active||
       state.cinema_active){

      root?.remove();
      root=null;
      return;
    }

    const s=surface();

    if(!root){
      root=el('section','lidya-stage-panel');
      root.dataset.lidyaDynamic='1';
      root.setAttribute('role','region');
      s.append(root);
    }

    root.setAttribute('aria-label',t('Sahne','Səhnə'));
    const savedScroll=root.scrollTop||0;
    root.replaceChildren();
    layoutStage();
    root.classList.toggle('lst-collapsed',collapsed);
    root.classList.toggle('lst-can-manage',!!state?.can_manage);
    root.classList.toggle('lst-stage-active',!!state?.active);

    const header=el('header','lst-header');

    header.append(el('strong','','LİDYA '+t(
      'SAHNE','SƏHNƏ'
    )));

    button(
      header,
      collapsed?t('Aç','Aç'):t('Küçült','Kiçilt'),
      collapsed?'⌄':'⌃',
      ()=>{
        collapsed=!collapsed;
        render();
      }
    );

    root.append(header);

    if(collapsed){
      stopCountdown();
      return;
    }

    const sid=state.session_id;
    const p=state.performance;

    const hero=el('div','lst-hero');
    hero.append(
      p
        ?avatarNode(p.user_id,'🎙️')
        :el('div','lst-emblem','🎙️'),
      el('strong','',p?name(p.user_id):t(
        'Sanatçı bekleniyor',
        'İfaçı gözlənilir'
      ))
    );

    hero.append(
      el('div','lst-time',countdownText())
    );

    root.append(hero);
    startCountdown();

    const jury=el('div','lst-jury');

    for(const j of state.judges||[]){
      const cell=el('div','lst-judge');

      cell.append(
        j.status==='accepted'
          ?avatarNode(j.user_id)
          :el('div','lst-avatar','♙'),
        el('small','',t('Jüri','Münsif')+' '+j.slot),
        el('small','',j.status==='accepted'
          ?name(j.user_id):'—')
      );

      // STAGE_JURY_ACTIONS_V1

      if(
        j.status==='pending' &&
        j.user_id===c.userId &&
        j.invite_id
      ){
        for(const accept of [true,false]){
          button(
            cell,
            accept
              ?t('Kabul et','Qəbul et')
              :t('Reddet','Rədd et'),
            accept?'✓':'×',
            ()=>act('/judges/respond',{
              session_id:sid,
              slot:j.slot,
              invite_id:j.invite_id,
              accept
            })
          );
        }
      }

      if(
        (
          state.can_manage &&
          ['pending','accepted','unavailable']
            .includes(j.status)
        ) ||
        (
          j.status==='accepted' &&
          j.user_id===c.userId
        )
      ){
        button(
          cell,
          state.can_manage
            ?t('Çıkar','Çıxar')
            :t('Ayrıl','Ayrıl'),
          '×',
          ()=>act('/judges/remove',{
            session_id:sid,
            slot:j.slot,
            expected_revision:state.revision
          })
        );
      }

      if(state.can_manage&&j.status==='empty'){
        button(
          cell,t('Davet et','Dəvət et'),'＋',
          ()=>openJuryPicker(c,sid,j.slot)
        );
      }

      jury.append(cell);
    }

    root.append(jury);
    renderJuryPicker(root,c,sid);

    const actions=el('div','lst-actions');
    const rows=Array.isArray(state.queue)?state.queue:[];
    const own=rows.find(r=>r.user_id===c.userId);

    if(!own){
      button(actions,t(
        'Sahneye başvur','Səhnəyə müraciət et'
      ),'🎤',()=>act('/apply',{session_id:sid}));
    }

    if(state.can_manage){
      button(actions,t(
        'Sıradakini başlat','Növbətini başlat'
      ),'▶',()=>act('/performance/start',{
        session_id:sid,
        expected_revision:state.revision
      }));

      button(actions,t(
        'Sahneyi kapat','Səhnəni bağla'
      ),'×',()=>changeMode(false));
    }

    if(p&&(state.can_manage||p.user_id===c.userId)){
      button(actions,t(
        'Performansı bitir','İfanı bitir'
      ),'■',()=>act('/performance/finish',{
        session_id:sid,
        entry_id:p.entry_id
      }));
    }

    root.append(actions);

    renderReactions(
      root,state.reactions,sid,false
    );

    if(
      state.recent_voting &&
      state.recent_voting.entry_id!==
        state.reactions?.entry_id
    ){
      renderReactions(
        root,state.recent_voting,sid,true
      );
    }

    root.append(el('strong','lst-heading',t(
      'Performans sırası','İfa növbəsi'
    )));

    const queue=el('div','lst-queue');

    for(const entry of rows){
      if(!['pending','accepted','performing']
        .includes(entry.status))continue;

      const row=el('div','lst-row');

      const status={
        pending:t('Onay bekliyor','Təsdiq gözləyir'),
        accepted:t('Sırada','Növbədə'),
        performing:t('Sahnede','Səhnədə')
      };

      row.append(
        avatarNode(entry.user_id),
        el('span','',name(entry.user_id)),
        el('small','',status[entry.status])
      );

      if(state.can_manage&&entry.status==='pending'){
        for(const accept of [true,false]){
          button(row,accept?t('Kabul','Qəbul'):t(
            'Reddet','Rədd et'
          ),accept?'✓':'×',()=>act('/decision',{
            session_id:sid,
            entry_id:entry.id,
            accept
          }));
        }
      }

      queue.append(row);
    }

    root.append(queue);
    renderRankings(root,c,sid);
    root.scrollTop=savedScroll;
  }

  async function poll(c){
    if(!valid(c)){
      if(ctx===c)close();
      return;
    }

    try{
      if(!writing&&!document.hidden)
        await refresh(c);
    }catch{
      if(valid(c)){
        state=null;
        render();
      }
    }

    if(valid(c))
      timer=setTimeout(
        ()=>poll(c),state?.active?3000:5000
      );
  }

  function start(){
    const i=identity();
    if(!i||
       !surface()?.classList.contains('show'))
      return null;

    if(valid(ctx))return ctx;

    close();

    ctx={...i,requests:new Set()};
    poll(ctx);

    return ctx;
  }

  async function mount(panel,validMenu,closeMenu){
    const c=start();
    if(!c)return;

    try{
      const data=await refresh(c);

      if(!valid(c)||!validMenu()||
         !panel.isConnected||
         !data?.available||
         (!data.can_manage&&!data.active))
        return;

      const grid=panel.querySelector(
        '.room-center-grid'
      );

      if(!grid||grid.querySelector('.lst-menu-entry'))
        return;

      const b=el(
        'button','room-center-item lst-menu-entry'
      );

      b.type='button';

      b.append(
        el('b','',t('Sahne','Səhnə')),
        el('span','','🎤')
      );

      b.onclick=async()=>{
        if(!valid(c)||!validMenu())return;

        closeMenu();

        if(!state?.active){
          await changeMode(true);
        }

        if(valid(c)){
          collapsed=false;
          render();
        }
      };

      grid.append(b);

    }catch{}
  }

  window.addEventListener('erischat:room-opened',()=>{
    close();
    bootStage(150);
  });

  window.addEventListener('focus',()=>{
    if(!ctx)bootStage(0);
  });

  window.addEventListener('pageshow',()=>{
    if(!ctx)bootStage(0);
  });

  window.addEventListener('erischat:room-closed',close);
  window.addEventListener('pagehide',close);

  window.addEventListener(
    'lidyachat:language-change',render
  );

  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      stopCountdown();
      root?.remove();
      root=null;
    }else if(valid(ctx)){
      refresh(ctx).catch(()=>{});
    }else{
      bootStage(0);
    }
  });

  window.addEventListener(
    'resize',layoutStage
  );

  window.visualViewport?.addEventListener(
    'resize',layoutStage
  );

  window.addEventListener(
    'orientationchange',layoutStage
  );

  window.LidyaStageMenu={mount,close};

})();
