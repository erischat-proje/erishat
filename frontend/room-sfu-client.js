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

  function createClient({
    sdk,
    api,
    audioHost,
    makeAudio = () => document.createElement('audio'),
    isBlocked = () => false,
    onState = () => {},
    outputEnabled = true,
    microphoneFactory = null,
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

    function detachAll(session) {

      for (const track of session.audio.keys()) {
        detach(session, track);
      }
    }

    async function destroy(session) {

      if (!session) return;

      session.microphone?.dispose();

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
              notify('connected');
              syncAudio(session);
            }
          }
        );

        room.on(
          events.Disconnected,
          () => {

            session.microphone?.dispose();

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
                participant.permissions
                  ?.canPublish === false &&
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
          {autoSubscribe: true}
        );

        if (!valid(session)) {

          await destroy(session);

          return false;
        }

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

    function setOutput(enabled) {

      output = enabled === true;

      if (current) syncAudio(current);

      notify(status);
    }

    function refreshBlocks() {

      if (current) syncAudio(current);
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
