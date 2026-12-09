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

    function cancelMenu(){
      generation++;

      client?.dispose();
      client=null;

      entry?.remove();
      entry=null;
    }

    function closeAll(){
      cancelMenu();
      activePanel?.close();
      activePanel=null;
    }

    function begin(){
      cancelMenu();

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
      return sameIdentity(ctx)&&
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

        button.onclick=()=>{
          if(!valid(panel,ctx)||button.disabled)
            return;

          button.disabled=true;

          try{
            closeMenu();

            if(!sameIdentity(ctx))return;

            activePanel?.close();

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
      'erischat:room-closed',
      'erischat:auth',
      'pagehide'
    ]){
      win.addEventListener(name,closeAll);
    }

    win.addEventListener(
      'lidyachat:language-change',localize
    );

    return {
      begin,mount,cancelMenu,

      dispose(){
        closeAll();

        for(const name of [
          'erischat:room-opened',
          'erischat:room-closed',
          'erischat:auth',
          'pagehide'
        ]){
          win.removeEventListener(name,closeAll);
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
