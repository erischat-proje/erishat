(function(root,factory){
  'use strict';

  const api=factory();

  if(typeof module==='object'&&module.exports){
    module.exports=api;
  }else{
    root.LidyaRadioSession=api.install(root,root.document);
  }
})(globalThis,function(){
  'use strict';

  const ACTIVE_POLL_MS=3000;
  const IDLE_POLL_MS=8000;
  const REQUEST_TIMEOUT_MS=6000;
  const MEDIA_LEASE_MS=8000;

  function approvedMedia(state){
    const p=state?.playback;
    const m=state?.media;

    if(state?.catalog_available!==true
       || !p || !m
       || !['playing','paused'].includes(p.state)
       || m.id!==p.source_id
       || m.kind!==p.kind
       || typeof m.url!=='string'){
      return null;
    }

    try{
      const url=new URL(m.url);

      if(url.protocol!=='https:'
         || url.username
         || url.password
         || url.search
         || url.hash
         || (url.port&&url.port!=='443')){
        return null;
      }

      return {
        id:m.id,
        kind:m.kind,
        url:url.href
      };
    }catch{
      return null;
    }
  }

  function sameIdentity(a,b){
    return !!a&&!!b
      &&a.platform===b.platform
      &&a.roomId===b.roomId
      &&a.userId===b.userId
      &&a.token===b.token;
  }

  function create(options){
    const clock=options.now;
    const player=options.player;

    let ctx=null;
    let state=null;
    let media=null;
    let leaseUntil=0;

    function notify(){
      options.onChange?.(state);
    }

    function silence(){
      player.reset();
      media=null;
      leaseUntil=0;
    }

    function close(){
      const previous=ctx;

      ctx=null;

      previous?.flight?.controller.abort();

      silence();

      state=null;
      notify();
    }

    function valid(c){
      return ctx===c&&sameIdentity(
        c.identity,options.identity()
      );
    }

    function accept(c,data,rtt){
      if(!valid(c))return false;

      if(data?.available!==true){
        silence();
        state=null;
        notify();
        return true;
      }

      if(data.room_id!==c.identity.roomId
         || typeof data.active!=='boolean'
         || !Number.isSafeInteger(data.revision)
         || data.revision<0){
        throw Error('radio_invalid_state');
      }

      if(data.active){
        if(typeof data.session_id!=='string'
           || !/^[a-f0-9]{32}$/.test(data.session_id)
           || !options.validPlayback(data.playback)){
          throw Error('radio_invalid_session');
        }
      }

      const stamp=data.playback?.server_time_ms;

      if(c.last
         &&c.last.session===data.session_id
         &&(
           data.revision<c.last.revision
           ||(
             data.revision===c.last.revision
             &&Number.isFinite(stamp)
             &&stamp<c.last.stamp
           )
         )){
        return false;
      }

      c.last={
        session:data.session_id,
        revision:data.revision,
        stamp:Number.isFinite(stamp)?stamp:0
      };

      if(!data.active){
        silence();
        state=data;
        notify();
        return true;
      }

      const next=approvedMedia(data);

      if(!next){
        silence();
      }else{
        if(media&&(
          media.id!==next.id
          ||media.kind!==next.kind
          ||media.url!==next.url
        )){
          silence();
        }

        media=next;

        player.setScope(
          data.room_id,data.session_id
        );

        leaseUntil=clock()+MEDIA_LEASE_MS;

        if(!player.apply(data,rtt)){
          silence();
          throw Error('radio_snapshot_rejected');
        }
      }

      state=data;
      notify();
      return true;
    }

    function poll(c){
      if(!valid(c)||c.flight)return;

      const flight={
        controller:new AbortController(),
        started:clock()
      };

      c.flight=flight;

      const isCurrent=()=>valid(c)
        &&c.flight===flight
        &&!flight.controller.signal.aborted;

      const task=Promise.resolve().then(()=>{
        if(!isCurrent())return null;

        return options.request(
          c.identity,
          flight.controller.signal
        );
      }).then(data=>{
        if(!isCurrent())return;

        accept(
          c,data,
          Math.max(0,clock()-flight.started)
        );

      }).catch(()=>{
        if(!isCurrent())return;

        silence();
        state=null;
        notify();

      }).finally(()=>{
        if(ctx!==c||c.flight!==flight)return;

        c.flight=null;

        c.due=clock()+(
          state?.active
            ?ACTIVE_POLL_MS
            :IDLE_POLL_MS
        );
      });

      flight.task=task;

      return task;
    }

    function step(){
      const identity=options.identity();

      if(!identity){
        if(ctx||state||media)close();
        return;
      }

      if(!ctx||!sameIdentity(
        ctx.identity,identity
      )){
        close();

        ctx={
          identity,
          flight:null,
          due:0,
          last:null
        };
      }

      const c=ctx;
      const now=clock();

      if(media&&now>=leaseUntil){
        silence();
        state=null;
        notify();
      }

      if(c.flight&&
         now-c.flight.started>=REQUEST_TIMEOUT_MS){
        c.flight.controller.abort();
        c.flight=null;
        c.due=now+1000;

        silence();
        state=null;
        notify();
      }

      if(media)player.tick();

      if(!c.flight&&now>=c.due){
        return poll(c);
      }
    }

    function refresh(fresh=false){
      if(ctx&&valid(ctx)&&ctx.flight){
        if(!fresh)return ctx.flight.task;

        const old=ctx.flight;
        ctx.flight=null;
        old.controller.abort();
      }

      if(ctx)ctx.due=0;

      return step();
    }

    function mediaFor(id,kind){
      if(!ctx||!valid(ctx)
         ||clock()>=leaseUntil&&leaseUntil!==0
         ||!media
         ||media.id!==id
         ||media.kind!==kind){
        return null;
      }

      return {...media};
    }

    function unlock(){
      if(!ctx||!valid(ctx)
         ||!media
         ||clock()>=leaseUntil){
        close();
        return false;
      }

      return player.unlock();
    }

    return {
      step,
      close,
      refresh,
      mediaFor,
      unlock,
      state:()=>state,
      setVolume:value=>player.setVolume(value),
      setMuted:value=>player.setMuted(value),
      status:()=>player.status()
    };
  }

  function install(win,doc){
    let suspended=false;
    let session;

    function identity(){
      if(suspended||doc.hidden)return null;

      const platform=win.ErisPlatform;
      const token=platform?.getAccessToken?.();

      const roomId=String(
        win.ErisCurrentRoomId||''
      );

      const userId=String(
        win.ErisCurrentUserId||''
      );

      if(!token||!roomId||!userId
         ||!doc.getElementById('erisRoomSurface')
           ?.classList.contains('show')){
        return null;
      }

      return {platform,token,roomId,userId};
    }

    const player=win.LidyaRadioPlayer.create({
      now:()=>win.performance.now(),

      createMedia(id,kind){
        const source=session.mediaFor(id,kind);

        if(!source){
          throw Error('radio_unapproved_media');
        }

        const audio=doc.createElement('audio');

        audio.preload='auto';
        audio.crossOrigin='anonymous';
        audio.style.display='none';

        audio.src=source.url;

        doc.body.append(audio);

        return audio;
      },

      releaseMedia(audio){
        if(!audio)return;

        try{audio.pause();}catch{}
        try{audio.removeAttribute('src');}catch{}
        try{audio.load();}catch{}
        try{audio.remove();}catch{}
      }
    });

    session=create({
      now:()=>win.performance.now(),
      player,
      identity,
      validPlayback:win.LidyaRadioPlayer.validPlayback,

      request(c,signal){
        return c.platform.api(
          '/rooms/'+encodeURIComponent(c.roomId)+
          '/radio',
          {
            method:'GET',
            signal,
            cache:'no-store'
          }
        );
      },

      onChange(state){
        win.dispatchEvent(
          new win.CustomEvent(
            'lidyachat:radio-state',
            {detail:state}
          )
        );
      }
    });

    win.setInterval(
      ()=>session.step(),250
    );

    function suspend(){
      suspended=true;
      session.close();
    }

    function resume(){
      suspended=false;
      session.refresh();
    }

    win.addEventListener(
      'erischat:room-opened',
      ()=>{
        session.close();
        resume();
      }
    );

    win.addEventListener(
      'erischat:room-closed',suspend
    );

    win.addEventListener(
      'pagehide',suspend
    );

    win.addEventListener(
      'pageshow',resume
    );

    win.addEventListener(
      'focus',()=>session.refresh()
    );

    doc.addEventListener(
      'visibilitychange',()=>{
        if(doc.hidden){
          session.close();
        }else{
          session.refresh();
        }
      }
    );

    return session;
  }

  return {
    create,
    install,
    approvedMedia,
    sameIdentity
  };
});
