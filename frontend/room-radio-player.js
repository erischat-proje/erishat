(function(root, factory){
  'use strict';

  const api = factory();

  if(typeof module === 'object' && module.exports){
    module.exports = api;
  }else{
    root.LidyaRadioPlayer = api;
  }
})(globalThis, function(){
  'use strict';

  const DRIFT_SECONDS = 0.75;

  function validPlayback(p){
    if(!p || typeof p !== 'object')return false;

    if(!Number.isSafeInteger(p.server_time_ms)
       || p.server_time_ms < 0)return false;

    if(p.state === 'idle')return true;

    if(p.kind === 'live'){
      return (
        p.state === 'playing'
        && typeof p.source_id === 'string'
        && /^[A-Za-z0-9_-]{1,128}$/.test(p.source_id)
        && p.duration_ms === null
        && p.effective_position_ms === 0
      );
    }

    if(p.kind !== undefined && p.kind !== 'finite'){
      return false;
    }

    return (
      ['playing','paused','ended'].includes(p.state)
      && typeof p.source_id === 'string'
      && /^[A-Za-z0-9_-]{1,128}$/.test(p.source_id)
      && Number.isSafeInteger(p.duration_ms)
      && p.duration_ms > 0
      && p.duration_ms <= 86400000
      && Number.isSafeInteger(p.effective_position_ms)
      && p.effective_position_ms >= 0
      && p.effective_position_ms <= p.duration_ms
    );
  }

  function targetPosition(p, elapsedMs, rttMs){
    if(p.kind === 'live')return null;

    const advance = p.state === 'playing'
      ? Math.max(0, elapsedMs)
        + Math.min(1000, Math.max(0, rttMs) / 2)
      : 0;

    return Math.min(
      p.duration_ms,
      Math.max(0, p.effective_position_ms + advance)
    ) / 1000;
  }

  function create(options = {}){
    if(typeof options.createMedia !== 'function'){
      throw new TypeError('Approved media factory required');
    }

    const clock = options.now
      || (() => performance.now());

    const releaseMedia = options.releaseMedia
      || (media => {
        media.removeAttribute?.('src');
        media.load?.();
        media.remove?.();
      });

    let scope = null;
    let snapshot = null;
    let revision = -1;
    let lastServerTime = -1;

    let receivedAt = 0;
    let latency = 0;
    let media = null;
    let source = null;
    let mediaKind = null;

    let generation = 0;
    let pending = null;
    let forceSeek = false;

    let blocked = false;
    let failed = false;
    let volume = 0.7;
    let muted = false;

    function release(){
      generation++;
      pending = null;

      const old = media;

      media = null;
      source = null;
      mediaKind = null;
      forceSeek = false;

      if(old){
        try{old.pause();}catch{}
        try{releaseMedia(old);}catch{}
      }
    }

    function reset(){
      release();

      scope = null;
      snapshot = null;

      revision = -1;
      lastServerTime = -1;

      blocked = false;
      failed = false;
    }

    function setScope(roomId, sessionId){
      if(!roomId || !sessionId){
        reset();
        return;
      }

      if(scope
         && scope.roomId === String(roomId)
         && scope.sessionId === String(sessionId)){
        return;
      }

      reset();

      scope = {
        roomId: String(roomId),
        sessionId: String(sessionId)
      };
    }

    function pause(){
      pending = null;
      if(media)media.pause();
    }

    function ensureMedia(id, kind = 'finite'){
      if(media && source === id
         && mediaKind === kind)return true;

      release();

      try{
        // Only the trusted catalogue adapter
        // may supply a media element.
        const next = options.createMedia(id, kind);

        if(!next
           || typeof next.play !== 'function'
           || typeof next.pause !== 'function'){
          throw new Error('Invalid approved media');
        }

        media = next;
        source = id;
        mediaKind = kind;

        media.pause();
        media.volume = volume;
        media.muted = muted;

        forceSeek = true;
        return true;
      }catch{
        release();
        failed = true;
        return false;
      }
    }

    function play(){
      if(!media || blocked || failed || pending
         || !media.paused)return;

      const player = media;
      const epoch = generation;
      const attempt = {};

      pending = attempt;

      const denied = error => {
        if(pending !== attempt
           || epoch !== generation
           || player !== media)return;

        pending = null;

        if(error?.name === 'NotAllowedError'){
          blocked = true;
        }else if(error?.name !== 'AbortError'){
          failed = true;
        }
      };

      try{
        Promise.resolve(player.play()).then(() => {
          if(player !== media
             || epoch !== generation){
            player.pause();
            return;
          }

          if(pending === attempt)pending = null;

          if(!snapshot
             || snapshot.state !== 'playing'){
            player.pause();
          }
        }, denied);
      }catch(error){
        denied(error);
      }
    }

    function tick(){
      if(!scope || !snapshot)return false;

      if(['idle','ended'].includes(snapshot.state)){
        release();
        return true;
      }

      if(snapshot.kind === 'live'){
        if(failed)return false;

        if(!ensureMedia(
          snapshot.source_id, 'live'
        ))return false;

        // Live streams have no shared seek position.
        // Playback starts at the station's live edge.
        play();
        return true;
      }

      const target = targetPosition(
        snapshot,
        clock() - receivedAt,
        latency
      );

      if(target >= snapshot.duration_ms / 1000){
        release();
        return true;
      }

      if(failed)return false;

      if(!ensureMedia(
        snapshot.source_id, 'finite'
      ))return false;

      if(snapshot.state === 'paused')pause();

      // Wait for metadata before seeking.
      if(media.readyState < 1)return false;

      if(!Number.isFinite(media.currentTime)
         || forceSeek
         || Math.abs(media.currentTime - target)
            > DRIFT_SECONDS){
        try{
          media.currentTime = target;
          forceSeek = false;
        }catch{
          return false;
        }
      }

      if(snapshot.state === 'playing')play();

      return true;
    }

    function apply(state, rttMs = 0){
      if(!scope || !state
         || state.room_id !== scope.roomId
         || state.session_id !== scope.sessionId){
        return false;
      }

      if(!Number.isSafeInteger(state.revision)
         || state.revision < 0
         || !validPlayback(state.playback)){
        return false;
      }

      if(state.revision < revision
         || (
           state.revision === revision
           && state.playback.server_time_ms < lastServerTime
         )){
        return false;
      }

      if(state.revision > revision){
        failed = false;
        forceSeek = true;
      }

      revision = state.revision;
      lastServerTime = state.playback.server_time_ms;

      snapshot = {...state.playback};

      receivedAt = clock();

      latency = Number.isFinite(rttMs)
        ? Math.max(0, rttMs)
        : 0;

      tick();

      return true;
    }

    function unlock(){
      blocked = false;
      failed = false;
      return tick();
    }

    function setVolume(value){
      if(typeof value !== 'number'
         || !Number.isFinite(value))return false;

      volume = Math.max(0, Math.min(1, value));

      if(media)media.volume = volume;

      return true;
    }

    function setMuted(value){
      if(typeof value !== 'boolean')return false;

      muted = value;
      if(media)media.muted = muted;

      return true;
    }

    function status(){
      return {
        scope: scope ? {...scope} : null,
        revision,
        source,
        mediaKind,
        blocked,
        failed,
        volume,
        muted
      };
    }

    return {
      setScope,
      apply,
      tick,
      unlock,
      reset,
      setVolume,
      setMuted,
      status
    };
  }

  return {
    create,
    validPlayback,
    targetPosition
  };
});
