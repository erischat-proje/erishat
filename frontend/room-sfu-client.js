(() => {
  'use strict';

  function validateAdmission(value) {

    if (
      !value ||
      value.provider !== 'livekit' ||
      value.can_publish !== false ||
      typeof value.token !== 'string' ||
      !value.token ||
      value.token.length > 8192 ||
      typeof value.url !== 'string' ||
      !Number.isInteger(value.expires_in) ||
      value.expires_in < 1 ||
      value.expires_in > 45
    ) {
      throw new Error('Invalid voice admission');
    }

    const url = new URL(value.url);

    if (
      url.protocol !== 'wss:' ||
      !url.hostname.endsWith('.up.railway.app') ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      throw new Error('Invalid voice endpoint');
    }

    return value;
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

  function createClient({
    sdk,
    api,
    audioHost,
    makeAudio = () => document.createElement('audio'),
    isBlocked = () => false,
    onState = () => {},
    outputEnabled = true,
    microphoneFactory = null,
    cameraFactory = null,
    onSpeakers = () => {}
  }) {

    let generation = 0;
    let current = null;
    let output = outputEnabled === true;
    let status = 'idle';

    function notify(value) {

      status = value;

      try {
        onState({
          status,
          output,
          blocked: Boolean(
            output && current?.blocked.size
          ),
          microphone:
            current?.microphone?.state()
              .microphone === true,
          pending:
            current?.microphone?.state()
              .pending === true
        });
      } catch {}
    }

    function valid(session) {
      return (
        current === session &&
        session.generation === generation
      );
    }

    function detach(session, track) {

      const item = session.audio.get(track);

      if (!item) return;

      session.audio.delete(track);
      session.blocked.delete(item.element);

      try { item.element.muted = true; } catch {}
      try { item.element.pause(); } catch {}
      try { track.detach(item.element); } catch {}
      try { item.element.srcObject = null; } catch {}
      try { item.element.remove(); } catch {}
    }

    function syncAudio(session,only=null) {

      if (!valid(session)) return;

      const items=only
        ?[only]
        :session.audio.values();

      for (const item of items) {

        if(session.audio.get(item.track)!==item)
          continue;

        item.element.muted = (
          !output || isBlocked(item.identity)
        );

        if (!item.element.muted) {
          Promise.resolve()
            .then(() => {
              if (
                valid(session) &&
                !item.element.muted &&
                session.audio.get(item.track) === item
              ) return item.element.play();
            })
            .then(() => {
              if (
                valid(session) &&
                session.blocked.delete(item.element)
              ) notify(status);
            })
            .catch(() => {
              if (
                valid(session) &&
                !item.element.muted &&
                session.audio.get(item.track) === item
              ) {
                session.blocked.add(item.element);
                notify(status);
              }
            });
        }
      }
    }

    function subscribeAudio(session, publication) {
      if (!valid(session) ||
          publication?.kind !== 'audio')
        return;

      if (publication.isDesired !== true &&
          typeof publication.setSubscribed === 'function')
        publication.setSubscribed(true);
    }

    function syncAudioSubscriptions(session) {
      if (!valid(session)) return;

      for (const person of
        session.room.remoteParticipants?.values() || []) {
        for (const pub of
          person.trackPublications?.values() || []) {
          subscribeAudio(session, pub);
        }
      }
    }

    function detachAll(session) {

      for (const track of session.audio.keys()) {
        detach(session, track);
      }
    }

    function disposeCamera(session) {
      const camera = session?.camera;

      if (!camera) return;

      session.camera = null;

      try {
        Promise.resolve(camera.dispose())
          .catch(() => {});
      } catch {}
    }

    function disposeCameraDisplay(session) {
      const display = session?.cameraDisplay;
      if (!display) return;

      session.cameraDisplay = null;

      try { display.dispose(); } catch {}
    }

    function bindCameraDisplay(roomId, factory) {
      const session = current;

      if (!session ||
          session.id !== roomId ||
          status !== 'connected' ||
          typeof factory !== 'function')
        return null;

      disposeCameraDisplay(session);

      const display = factory({
        sdk,
        room: session.room,
        isBlocked,
        isActive: () => valid(session)
      });

      if (!display ||
          typeof display.refresh !== 'function' ||
          typeof display.dispose !== 'function')
        return null;

      session.cameraDisplay = display;

      return {
        refresh() {
          if (!valid(session) ||
              session.cameraDisplay !== display)
            return false;

          display.refresh();
          return true;
        },

        dispose() {
          if (session.cameraDisplay === display)
            disposeCameraDisplay(session);
        }
      };
    }

    async function destroy(session) {

      if (!session) return;

      disposeCameraDisplay(session); session.microphone?.dispose();

      disposeCamera(session);
      detachAll(session);

      try {
        session.room.removeAllListeners();
      } catch {}

      await session.room.disconnect(true);
    }

    async function close() {

      generation++;

      const old = current;

      current = null;

      notify('idle');

      await destroy(old);
    }

    async function connect(roomId) {

      const id = String(roomId || '');

      if (!id || id.length > 128) {
        throw new Error('Invalid room');
      }

      const ticket = ++generation;
      const previous = current;

      current = null;

      notify('connecting');

      let session = null;

      try {

        await destroy(previous);

        if (ticket !== generation) return false;

        const admission = validateAdmission(
          await api(
            '/rooms/' +
            encodeURIComponent(id) +
            '/sfu-admission',
            {method: 'POST'}
          )
        );

        if (ticket !== generation) return false;

        const room = new sdk.Room();

        session = {
          room,
          id,
          generation: ticket,
          audio: new Map(),
          blocked: new Set()
        };

        current = session;

        if (microphoneFactory) {

          session.microphone = microphoneFactory({
            sdk,
            room,
            roomId: id,
            api,
            isActive: () => valid(session),
            onState: () => {
              if (valid(session)) notify(status);
            },
            onUnsafe: () => {
              if (valid(session)) {
                close().catch(() => {});
              }
            }
          });
        }

        const events = sdk.RoomEvent;

        if (events.TrackPublished) {
          room.on(events.TrackPublished, pub => {
            subscribeAudio(session, pub);
          });
        }

        if (events.ParticipantConnected) {
          room.on(events.ParticipantConnected, () => {
            syncAudioSubscriptions(session);
          });
        }


        if (events.ActiveSpeakersChanged) {

          room.on(
            events.ActiveSpeakersChanged,
            speakers => {

              if (!valid(session)) return;

              onSpeakers(
                speakers.map(person => ({
                  identity: String(person.identity),
                  level: Number(person.audioLevel) || 0
                }))
              );
            }
          );
        }

        room.on(
          events.TrackSubscribed,
          (track, publication, participant) => {

            if (
              !valid(session) ||
              track.kind !== 'audio' ||
              !participant?.identity ||
              session.audio.has(track)
            ) return;

            const element = makeAudio();

            element.autoplay = true;
            element.playsInline = true;
            element.muted = true;

            session.audio.set(track, {
              element,
              track,
              identity: String(participant.identity)
            });

            try {

              track.attach(element);
              audioHost.appendChild(element);

              // Start only the newly subscribed track.
              syncAudio(session,session.audio.get(track));

            } catch {

              detach(session, track);
            }
          }
        );

        room.on(
          events.TrackUnsubscribed,
          track => detach(session, track)
        );

        room.on(
          events.ParticipantDisconnected,
          participant => {

            for (
              const [track, item] of session.audio
            ) {

              if (
                item.identity ===
                String(participant.identity)
              ) {
                detach(session, track);
              }
            }
          }
        );

        room.on(
          events.Reconnecting,
          () => {
            if (valid(session)) {
              onSpeakers([]);
              notify('reconnecting');

              session.microphone?.stop()
                .catch(() => {});
            }
          }
        );

        room.on(
          events.Reconnected,
          () => {
            if (valid(session)) {
              syncAudioSubscriptions(session);
              notify('connected');
              syncAudio(session);
            }
          }
        );

        room.on(
          events.Disconnected,
          () => {

            disposeCameraDisplay(session); session.microphone?.dispose();
            disposeCamera(session);

            detachAll(session);

            if (valid(session)) {

              current = null;
              generation++;

              onSpeakers([]);
              notify('disconnected');
            }
          }
        );

        if (
          events.ParticipantPermissionsChanged
        ) {

          room.on(
            events.ParticipantPermissionsChanged,
            (_, participant) => {

              if (
                valid(session) &&
                participant === room.localParticipant &&
                !microphonePermitted(participant) &&
                session.microphone?.state().microphone
              ) {

                session.microphone.stop()
                  .catch(() => {});
              }
            }
          );
        }

        await room.connect(
          admission.url,
          admission.token,
          {autoSubscribe: false}
        );

        if (!valid(session)) {

          await destroy(session);

          return false;
        }

        syncAudioSubscriptions(session);
        notify('connected');

        return true;

      } catch {

        if (session) {

          if (current === session) {
            current = null;
          }

          try {
            await destroy(session);
          } catch {}
        }

        if (ticket !== generation) return false;

        notify('error');

        // Do not expose credentials or SDK errors.
        throw new Error('Voice connection unavailable');
      }
    }

    async function startCamera(facing = 'user') {
      const session = current;

      if (!session || status !== 'connected' ||
          !cameraFactory) return false;

      if (!session.camera) {
        session.camera = cameraFactory({
          sdk,
          room: session.room,
          roomId: session.id,
          api,
          // Cleanup must remain available during reconnect.
          // New capture is gated by the connected-state controls.
          isActive: () => valid(session)
        });
      }

      return session.camera.start(facing);
    }

    function setOutput(enabled) {

      output = enabled === true;

      if (current) syncAudio(current);

      notify(status);
    }

    function refreshBlocks() {

      if (current) {
        syncAudio(current);
        current.cameraDisplay?.refresh();
      }
    }

    async function unlockAudio() {

      const session = current;

      if (!session || !output) return;

      await session.room.startAudio();

      if (valid(session)) syncAudio(session);
    }

    return {
      connect,
      close,
      bindCameraDisplay,

      startCamera,

      stopCamera: () =>
        current?.camera?.stop() ||
        Promise.resolve(true),

      switchCamera: () =>
        status === 'connected'
          ? current?.camera?.switchCamera() ||
            Promise.resolve(false)
          : Promise.resolve(false),

      cameraState: () =>
        current?.camera?.state() ||
        {camera: false, pending: false},

      startMicrophone: () => {

        if (
          status !== 'connected' ||
          !current?.microphone
        ) return Promise.resolve(false);

        return current.microphone.start();
      },

      stopMicrophone: () => (
        current?.microphone?.stop() ||
        Promise.resolve(true)
      ),

      setOutput,
      refreshBlocks,
      unlockAudio,
      state: () => ({
        status,
        output,
        blocked: Boolean(
          output && current?.blocked.size
        ),
        microphone:
          current?.microphone?.state()
            .microphone === true,
        pending:
          current?.microphone?.state()
            .pending === true,
        room: current?.id || null
      })
    };
  }

  const exported = {
    createClient,
    validateAdmission
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaSFUClient = exported;
  }

})();
