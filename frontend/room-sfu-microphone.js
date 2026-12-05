(() => {
  'use strict';

  function createMicrophone({
    sdk, room, roomId, api,
    isActive = () => true,
    onState = () => {},
    onUnsafe = () => {}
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

          const captured =
            await sdk.createLocalAudioTrack({
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: 1
            });

          if (!valid(ticket)) {

            captured.stop();

            return false;
          }

          track = captured;

          track.mediaStreamTrack.enabled = false;

          // A failed response may still have granted
          // permission on the server.
          authorized = true;

          await permission(true);

          if (!valid(ticket)) {

            await cleanup();

            return false;
          }

          // Wait for LiveKit's permission update.
          for (let attempt = 0;
               attempt < 40;
               attempt++) {

            if (!valid(ticket)) break;

            if (
              room.localParticipant.permissions
                ?.canPublish === true
            ) break;

            await new Promise(
              resolve => setTimeout(resolve, 50)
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
