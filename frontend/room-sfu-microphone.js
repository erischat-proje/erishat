(() => {
  'use strict';

  async function capturePermissionFast(timeoutMs=180) {
    let timer;

    try {
      const permission=await Promise.race([
        Promise.resolve().then(()=>
          navigator.permissions?.query({
            name:'microphone'
          })
        ),
        new Promise(resolve=>{
          timer=setTimeout(
            ()=>resolve(null),timeoutMs
          );
        })
      ]);

      return permission?.state==='granted';
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }


  function microphonePermitted(participant) {
    const permission = participant?.permissions;

    if (permission?.canPublish !== true)
      return false;

    const sources = permission.canPublishSources;

    if (sources === undefined || sources === null)
      return true;

    if (!Array.isArray(sources))
      return false;

    if (sources.length === 0)
      return true;

    return sources.some(source =>
      source === 2 ||
      source === 'MICROPHONE' ||
      source === 'microphone'
    );
  }

  function createMicrophone({
    sdk, room, roomId, api,
    isActive = () => true,
    onState = () => {},
    onUnsafe = () => {},
    capturePermission = capturePermissionFast
  }) {

    let epoch = 0;
    let disposed = false;
    let track = null;
    let authorized = false;
    let published = false;
    let busy = false;
    let queue = Promise.resolve();
    let permissionWake = null;

    function state() {

      return {
        microphone: Boolean(
          published &&
          track &&
          !disposed
        ),
        pending: busy
      };
    }

    function notify() {

      try { onState(state()); } catch {}
    }

    function valid(ticket) {

      return (
        !disposed &&
        isActive() &&
        ticket === epoch
      );
    }

    // ROOM TURBO V2.3
    // React immediately to confirmed SFU permissions.
    // Keep polling as a compatibility fallback.
    function waitForPublish(ticket) {
      return new Promise(resolve=>{
        let finished=false;
        let timer=null;
        let listening=false;
        let attempts=0;

        const event=
          sdk.RoomEvent?.ParticipantPermissionsChanged;

        function finish(value){
          if(finished)return;
          finished=true;

          clearTimeout(timer);

          if(listening){
            try {
              room.off(event,onPermission);
            }catch{}
          }

          if(permissionWake===cancel)
            permissionWake=null;

          resolve(value);
        }

        function cancel(){
          finish(false);
        }

        function check(){
          if(!valid(ticket)){
            finish(false);
            return true;
          }

          if(microphonePermitted(room.localParticipant)){
            finish(true);
            return true;
          }

          return false;
        }

        function onPermission(_,participant){
          if(participant===room.localParticipant)
            check();
        }

        function poll(){
          if(finished||check())return;

          if(attempts++>=100){
            finish(false);
            return;
          }

          timer=setTimeout(poll,20);
        }

        permissionWake=cancel;

        if(check())return;

        if(event&&
           typeof room.on==='function'&&
           typeof room.off==='function'){
          try {
            room.on(event,onPermission);
            listening=true;
          }catch{}
        }

        poll();
      });
    }

    function silence() {

      if (track) {

        try {
          track.mediaStreamTrack.enabled = false;
        } catch {}

        try { track.stop(); } catch {}
      }

      published = false;
      notify();
    }

    async function permission(enabled) {

      const controller = new AbortController();

      const timer = setTimeout(
        () => controller.abort(), 12000
      );

      try {

        const result = await api(
          '/rooms/' +
          encodeURIComponent(roomId) +
          '/sfu-microphone',
          {
            method: 'POST',
            body: JSON.stringify({enabled}),
            signal: controller.signal
          }
        );

        if (
          result?.can_publish !== enabled ||
          result?.can_subscribe !== true
        ) {
          throw new Error(
            'Permission not confirmed'
          );
        }

      } finally {

        clearTimeout(timer);
      }
    }

    async function cleanup() {

      const previous = track;

      silence();
      track = null;

      let failed = false;

      if (previous) {

        try {

          await room.localParticipant.unpublishTrack(
            previous, true
          );

        } catch {

          failed = true;
        }
      }

      if (authorized && !disposed) {

        try {

          await permission(false);
          authorized = false;

        } catch {

          failed = true;
        }
      }

      if (failed && !disposed && isActive()) {

        disposed = true;
        epoch++;

        try { onUnsafe(); } catch {}

        throw new Error(
          'Voice permission cleanup failed'
        );
      }
    }

    function enqueue(job) {

      const next = queue.catch(
        () => {}
      ).then(job);

      queue = next;

      return next;
    }

    function stop() {

      epoch++;
      permissionWake?.();
      silence();

      return enqueue(async () => {

        try {

          await cleanup();

          return true;

        } finally {

          busy = false;
          notify();
        }
      });
    }

    function start() {

      if (
        disposed ||
        !isActive()
      ) return Promise.resolve(false);

      if (busy) return Promise.resolve(false);

      if (published) return Promise.resolve(true);

      const ticket = ++epoch;

      busy = true;
      notify();

      return enqueue(async () => {

        try {

          if (!valid(ticket)) return false;

          const fast=await capturePermission();

          if(!valid(ticket))return false;

          let abandoned=false;

          async function capture(){
            const captured=
              await sdk.createLocalAudioTrack({
                echoCancellation:true,
                noiseSuppression:true,
                autoGainControl:true,
                channelCount:1
              });

            captured.mediaStreamTrack.enabled=false;

            if(abandoned||!valid(ticket)){
              captured.stop();
              throw new Error('Capture cancelled');
            }

            track=captured;
          }

          async function grant(){
            authorized=true;
            await permission(true);
          }

          if(fast){
            let timer;

            try{
              const captureJob=Promise.race([
                capture(),
                new Promise((_,reject)=>{
                  timer=setTimeout(()=>{
                    abandoned=true;
                    reject(new Error('Capture timeout'));
                  },5000);
                })
              ]);

              const results=await Promise.allSettled([
                captureJob,
                grant()
              ]);

              if(!valid(ticket)){
                await cleanup();
                return false;
              }

              if(results.some(
                result=>result.status==='rejected'
              )){
                throw new Error('Microphone setup failed');
              }

            }finally{
              clearTimeout(timer);
            }

          }else{
            try{
              await capture();
            }catch(error){
              if(!valid(ticket))return false;
              throw error;
            }

            if(!valid(ticket)){
              await cleanup();
              return false;
            }

            await grant();
          }

          if(!valid(ticket)){
            await cleanup();
            return false;
          }

          const granted=await waitForPublish(ticket);

          if (!valid(ticket)) {

            await cleanup();

            return false;
          }

          if (
            !granted ||
            !microphonePermitted(room.localParticipant)
          ) {
            throw new Error(
              'Publication permission unavailable'
            );
          }

          await room.localParticipant.publishTrack(
            track,
            {
              source: sdk.Track.Source.Microphone
            }
          );

          if (!valid(ticket)) {

            await cleanup();

            return false;
          }

          // Permission may have changed while publishing.
          if(!microphonePermitted(room.localParticipant)){
            throw new Error(
              'Publication permission revoked'
            );
          }

          track.mediaStreamTrack.enabled = true;

          published = true;

          notify();

          return true;

        } catch {

          await cleanup();

          throw new Error(
            'Microphone unavailable'
          );

        } finally {

          busy = false;
          notify();
        }
      });
    }

    function dispose() {

      disposed = true;
      epoch++;
      permissionWake?.();
      silence();

      busy = false;
      notify();
    }

    return {
      start,
      stop,
      dispose,
      state
    };
  }

  const exported = {createMicrophone};

  if (
    typeof module !== 'undefined' &&
    module.exports
  ) {
    module.exports = exported;
  } else {
    window.LidyaSFUMicrophone = exported;
  }

})();
