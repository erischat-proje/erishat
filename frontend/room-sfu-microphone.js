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

          // Wait for LiveKit's permission update.
          for (let attempt = 0;
               attempt < 100;
               attempt++) {

            if (!valid(ticket)) break;

            if (
              room.localParticipant.permissions
                ?.canPublish === true
            ) break;

            await new Promise(
              resolve => setTimeout(resolve, 20)
            );
          }

          if (!valid(ticket)) {

            await cleanup();

            return false;
          }

          if (
            room.localParticipant.permissions
              ?.canPublish !== true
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
