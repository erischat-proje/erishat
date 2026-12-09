(() => {
  'use strict';

  function createPublisher({
    sdk, room, capture, authorize, waitForPermission,
    cameraPermitted,
    isActive = () => true
  }) {
    let epoch = 0;
    let disposed = false;
    let busy = false;
    let track = null;
    let attempted = false;
    let published = false;
    let armed = false;
    let facingMode = 'user';
    let switching = false;

    let queue = Promise.resolve();

    function enqueue(job) {
      const next = queue.catch(() => {}).then(job);
      queue = next;
      return next;
    }

    async function cleanup() {
      armed = false;
      capture.stop();

      let failed = false;
      const previous = track;

      track = null;
      published = false;

      if (previous) {
        try {
          await room.localParticipant.unpublishTrack(
            previous, true
          );
        } catch {
          failed = true;
        }
      }

      if (attempted) {
        try {
          if (!isActive()) throw new Error('Inactive');

          const result = await authorize(false);

          if (result?.camera_allowed !== false)
            throw new Error('Revocation unconfirmed');

        } catch {
          failed = true;
        }

        attempted = false;
      }

      if (failed) {
        disposed = true;
        capture.dispose();
        await room.disconnect();
        throw new Error('Camera cleanup failed');
      }
    }

    function stop() {
      armed = false;
      epoch++;
      capture.stop();
      published = false;
      return enqueue(cleanup);
    }

    function start(facing = 'user') {
      if (disposed || busy || switching || !isActive())
        return Promise.resolve(false);

      if (published) return Promise.resolve(true);

      const ticket = ++epoch;
      busy = true;

      const valid = () =>
        !disposed && isActive() && ticket === epoch;

      return enqueue(async () => {
        try {
          if (!valid()) return false;

          track = await capture.start(facing);

          if (!track || !valid()) {
            await cleanup();
            return false;
          }

          attempted = true;
          const result = await authorize(true);

          if (!valid() ||
              result?.camera_allowed !== true ||
              !await waitForPermission(valid) ||
              !valid()) {
            throw new Error('Camera permission denied');
          }

          if (!cameraPermitted(room.localParticipant))
            throw new Error('Camera permission revoked');

          armed = true;

          await room.localParticipant.publishTrack(
            track, {
              source: sdk.Track.Source.Camera,
              simulcast: true
            }
          );

          if (!valid() ||
              !cameraPermitted(room.localParticipant))
            throw new Error('Cancelled');

          track.mediaStreamTrack.enabled = true;
          facingMode = facing;
          published = true;

          return true;
        } catch {
          await cleanup();
          return false;
        } finally {
          busy = false;
        }
      });
    }

    const permissionEvent =
      sdk.RoomEvent.ParticipantPermissionsChanged;

    function onPermissionChanged(_, participant) {
      if (participant !== room.localParticipant)
        return;

      if (armed && !cameraPermitted(participant)) {
        stop().catch(() => {});
      }
    }

    room.on(permissionEvent, onPermissionChanged);

    const disconnectedEvent =
      sdk.RoomEvent.Disconnected;

    const reconnectingEvent =
      sdk.RoomEvent.Reconnecting;

    function onConnectionLost() {
      armed = false;
      epoch++;
      published = false;
      capture.stop();

      stop().catch(() => {});
    }

    if (disconnectedEvent)
      room.on(disconnectedEvent, onConnectionLost);

    if (reconnectingEvent)
      room.on(reconnectingEvent, onConnectionLost);


    async function switchCamera() {
      if (disposed || busy || switching ||
          !published || !isActive()) {
        return false;
      }

      switching = true;

      const next = facingMode === 'user'
        ? 'environment' : 'user';

      try {
        const stopped = stop();
        const ticket = epoch;

        await stopped;

        if (disposed || !isActive() ||
            ticket !== epoch) {
          return false;
        }

        switching = false;

        return await start(next);

      } finally {
        switching = false;
      }
    }

    return {
      start, stop, switchCamera,
      dispose() {
        disposed = true;
        room.off(permissionEvent, onPermissionChanged);

        if (disconnectedEvent)
          room.off(disconnectedEvent, onConnectionLost);

        if (reconnectingEvent)
          room.off(reconnectingEvent, onConnectionLost);

        return stop();
      },
      state: () => ({
        camera: published,
        pending: busy || switching,
        facing: facingMode
      })
    };
  }

  const exported = {createPublisher};

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraPublisher = exported;
  }
})();
