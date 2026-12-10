(() => {
  'use strict';

  function installMenu(win,doc,{
    createAPI=options=>
      win.LidyaCinemaPlayer.createCinemaAPI(options),
    createPanel=options=>
      win.LidyaCinemaPanel.createPanel(options)
  }={}){
    let generation=0;
    let client=null;
    let entry=null;
    let activePanel=null;
    let sharedPanel=false;
    let roomTracker=null;
    let roomClosing=false;

    function closeStage(){
      const previous=activePanel;
      activePanel=null;
      sharedPanel=false;
      previous?.close();
    }

    function stopTracker(){
      const previous=roomTracker;
      roomTracker=null;

      if(!previous)return;

      win.clearTimeout(previous.timer);
      previous.observer?.disconnect();
      previous.api.dispose();
    }

    function trackerValid(t){
      return !roomClosing &&
        roomTracker===t &&
        doc.getElementById('erisRoomSurface')
          ?.classList.contains('show') &&
        sameIdentity(t);
    }

    function validMode(mode){
      if(!mode || typeof mode.room_id!=='string')
        return false;

      if(mode.available===false)return true;

      return mode.available===true &&
        typeof mode.active==='boolean' &&
        typeof mode.camera_active==='boolean' &&
        typeof mode.can_manage==='boolean' &&
        typeof mode.activation_epoch==='string' &&
        /^[A-Za-z0-9_-]{16,64}$/.test(
          mode.activation_epoch
        ) &&
        Number.isSafeInteger(mode.revision) &&
        mode.revision>=0;
    }

    function reconcile(t,mode){
      if(!trackerValid(t))return;

      if(mode?.available===true &&
         mode.can_manage!==true){
        entry?.remove();
        entry=null;
      }

      if(mode?.available!==true ||
         mode.active!==true ||
         mode.camera_active===true ||
         doc.hidden){
        if(sharedPanel)closeStage();
        return;
      }

      const surface=doc.getElementById(
        'erisRoomSurface'
      );

      if(!surface ||
         surface.dataset.cameraStage==='true'){
        if(sharedPanel)closeStage();
        return;
      }

      if(sharedPanel &&
         activePanel?.root?.isConnected &&
         activePanel?.isActive?.()){
        activePanel.setCanManage?.(
          mode.can_manage === true
        );
        return;
      }

      closeStage();

      try{
        activePanel=createPanel({
          roomId:t.roomId,
          win,doc,
          sharedMode:true,
          canManage:mode.can_manage===true,
          onCloseMode:()=>changeMode(t,false)
        });

        sharedPanel=true;
      }catch{}
    }

    function refreshMode(t){
      if(!trackerValid(t) || t.writing ||
         doc.hidden)
        return Promise.resolve(null);

      if(t.pending)return t.pending;

      const task=(async()=>{
        try{
          const mode=await t.api.mode();

          if(!trackerValid(t))return null;

          if(!validMode(mode))
            throw new Error('cinema_invalid_mode');

          t.mode=mode;
          reconcile(t,mode);

          return mode;
        }catch{
          if(trackerValid(t)){
            t.mode=null;
            if(sharedPanel)closeStage();
          }

          return null;
        }
      })();

      t.pending=task;

      task.finally(()=>{
        if(t.pending===task)t.pending=null;
      });

      return task;
    }

    async function pollMode(t){
      if(!trackerValid(t))return;

      await refreshMode(t);

      if(!trackerValid(t))return;

      t.timer=win.setTimeout(
        ()=>pollMode(t),
        t.mode?.available===false
          ?30000:8000
      );
    }

    function startTracker(ctx){
      if(roomTracker &&
         trackerValid(roomTracker))
        return roomTracker;

      stopTracker();

      if(!sameIdentity(ctx))return null;

      const api=createAPI({
        roomId:ctx.roomId,
        api:(path,options)=>
          ctx.platform.api(path,options)
      });

      if(typeof api.mode!=='function'){
        api.dispose();
        return null;
      }

      const t={
        ...ctx,api,
        timer:null,
        pending:null,
        writing:false,
        mode:null
      };

      roomTracker=t;

      const surface=doc.getElementById(
        'erisRoomSurface'
      );

      if(surface&&win.MutationObserver){
        t.observer=new win.MutationObserver(()=>{
          if(roomTracker===t&&
             (!surface.isConnected||
              !surface.classList.contains('show')||
              surface.hidden||
              surface.style.display==='none'))
            closeRoom();
        });

        t.observer.observe(surface,{
          attributes:true,
          attributeFilter:['class','style','hidden']
        });

        if(surface.parentElement)
          t.observer.observe(surface.parentElement,{
            childList:true
          });
      }

      pollMode(t);

      return t;
    }

    async function changeMode(t,desired){
      if(!trackerValid(t) || t.writing)
        return;

      t.writing=true;

      try{
        await t.pending;

        if(!trackerValid(t))return;

        const current=await t.api.mode();

        if(!trackerValid(t))return;

        if(!validMode(current) ||
           current.available!==true ||
           current.can_manage!==true ||
           (desired && current.camera_active))
          throw new Error('cinema_mode_denied');

        const result=current.active===desired
          ?current
          :await t.api.setMode(desired,current);

        if(!trackerValid(t))return;

        if(!validMode(result) ||
           result.available!==true ||
           result.room_id!==current.room_id ||
           result.active!==desired)
          throw new Error('cinema_mode_failed');

        t.mode=result;
        reconcile(t,result);
      }finally{
        t.writing=false;

        if(trackerValid(t))
          refreshMode(t);
      }
    }

    function roomOpened(){
      closeAll();
      roomClosing=false;

      const ctx=begin();
      if(ctx)startTracker(ctx);
    }

    function visibilityChanged(){
      const t=roomTracker;

      if(doc.hidden){
        if(sharedPanel)closeStage();
      }else if(t){
        refreshMode(t);
      }
    }


    function cancelMenu(){
      generation++;

      client?.dispose();
      client=null;

      entry?.remove();
      entry=null;
    }

    function closeAll(){
      cancelMenu();
      stopTracker();
      closeStage();
    }

    function closeRoom(){
      roomClosing=true;
      closeAll();
    }

    function begin(){
      cancelMenu();

      if(roomClosing)return null;

      const platform=win.ErisPlatform;
      const token=platform?.getAccessToken?.();
      const roomId=String(
        win.ErisCurrentRoomId||''
      );

      if(!token||!roomId||roomId.length>128)
        return null;

      return {
        generation,platform,token,roomId
      };
    }

    function sameIdentity(ctx){
      return !!ctx&&
        win.ErisPlatform===ctx.platform&&
        ctx.platform.getAccessToken?.()===ctx.token&&
        String(win.ErisCurrentRoomId||'')===
          ctx.roomId;
    }

    function valid(panel,ctx){
      return !roomClosing&&
        sameIdentity(ctx)&&
        ctx.generation===generation&&
        panel?.isConnected&&
        !!panel.closest('.room-v5-panel.show')&&
        !doc.hidden;
    }

    function localize(){
      if(!entry)return;

      const label=win.LidyaI18n?.language?.()==='az'
        ?'Kino':'Sinema';

      entry.querySelector('b').textContent=label;
      entry.setAttribute('aria-label',label);
    }

    async function mount(panel,ctx,closeMenu){
      if(!valid(panel,ctx))return false;

      let probe;

      try{
        probe=createAPI({
          roomId:ctx.roomId,
          api:(path,options)=>
            ctx.platform.api(path,options)
        });

        client=probe;

        const state=await probe.state();

        if(!valid(panel,ctx)||
           state?.enabled!==true||
           typeof state.room_id!=='string'||
           !state.room_id)
          return false;

        let mode=null;
        let tracker=null;

        if(typeof probe.mode==='function'){
          tracker=startTracker(ctx);

          if(!tracker)return false;

          mode=await refreshMode(tracker);

          if(!valid(panel,ctx) || !mode)
            return false;

          if(mode.available===true &&
             !mode.can_manage)
            return false;
        }

        const grid=panel.querySelector(
          '.room-center-grid'
        );

        if(!grid||entry)return false;

        const button=doc.createElement('button');

        button.type='button';
        button.className=
          'room-center-item lc-menu-entry';

        button.dataset.cinemaEntry='1';

        const text=doc.createElement('b');
        text.dataset.lidyaDynamic='1';

        const icon=doc.createElement('span');
        icon.textContent='🎬';
        icon.setAttribute('aria-hidden','true');

        button.append(text,icon);

        button.onclick=async()=>{
          if(!valid(panel,ctx)||button.disabled)
            return;

          button.disabled=true;

          try{
            closeMenu();

            if(!sameIdentity(ctx))return;

            if(mode?.available===true){
              if(mode.can_manage){
                await changeMode(
                  tracker,!mode.active
                );
              }else{
                await refreshMode(tracker);
              }

              return;
            }

            closeStage();

            activePanel=createPanel({
              roomId:ctx.roomId,
              win,doc
            });
          }catch{
            win.toast?.(
              win.LidyaI18n?.language?.()==='az'
                ?'Kino açıla bilmədi'
                :'Sinema açılamadı'
            );
          }
        };

        entry=button;
        grid.append(button);
        localize();

        return true;

      }catch{
        return false;

      }finally{
        if(client===probe){
          probe?.dispose();
          client=null;
        }
      }
    }

    for(const name of [
      'erischat:room-opened',
      'erischat:room-closing',
      'erischat:room-closed',
      'erischat:auth',
      'pagehide'
    ]){
      win.addEventListener(
        name,
        name==='erischat:room-opened'
          ?closeAll:closeRoom
      );
    }

    win.addEventListener(
      'lidyachat:language-change',localize
    );

    win.addEventListener(
      'erischat:room-opened',roomOpened
    );

    doc.addEventListener(
      'visibilitychange',visibilityChanged
    );

    return {
      begin,mount,cancelMenu,closeRoom,

      dispose(){
        closeAll();

        win.removeEventListener(
          'erischat:room-opened',roomOpened
        );

        doc.removeEventListener(
          'visibilitychange',visibilityChanged
        );


        for(const name of [
          'erischat:room-opened',
          'erischat:room-closing',
          'erischat:room-closed',
          'erischat:auth',
          'pagehide'
        ]){
          win.removeEventListener(
        name,
        name==='erischat:room-opened'
          ?closeAll:closeRoom
      );
        }

        win.removeEventListener(
          'lidyachat:language-change',localize
        );
      }
    };
  }

  if(typeof module!=='undefined'&&module.exports){
    module.exports={installMenu};
  }else{
    window.LidyaCinemaMenu=
      installMenu(window,document);
  }
})();
