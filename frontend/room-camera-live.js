(() => {
  'use strict';

  let current = null;

  function close() {
    const previous = current;
    current = null;

    if (!previous) return;

    previous.observer?.disconnect();
    previous.display?.dispose();
    previous.mount?.dispose();
    previous.panel.remove();
    previous.button.remove();
  }

  function open(room) {
    close();

    if (!room?.id || room.couple_id) return;

    const surface =
      document.getElementById('erisRoomSurface');

    const quick = surface?.querySelector(
      '.eris-room-quick-actions'
    );

    const stage = surface?.querySelector('#erisLiveSeats');

    if (!quick || !stage) return;

    const roomId = String(room.id);
    const userId = String(
      room.current_user_id || window.ErisCurrentUserId || ''
    );

    if (!userId) return;

    const panel = document.createElement('section');
    panel.id = 'lidyaRoomCameraPanel';
    panel.hidden = true;

    const roots = {};

    for (const name of ['controls','requests','grid']) {
      const el = document.createElement('div');
      el.className = 'lc-camera-' + name;
      el.hidden = true;
      roots[name] = el;
      panel.appendChild(el);
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'room-action';
    button.id = 'lidyaRoomCameraButton';
    button.hidden = true;

    button.textContent =
      window.LidyaI18n?.t('Kameralı oda') || 'Kameralı oda';

    function positionPanel() {
      const css = window.getComputedStyle?.(stage);
      const originalTop = parseFloat(css?.top);
      const top = Number.isFinite(originalTop)
        ? originalTop : stage.offsetTop;

      const available = Math.max(0,
        stage.offsetTop + stage.offsetHeight - top
      );

      const split = !panel.hidden && available >= 218;

      const height = split
        ? Math.min(Math.floor(available * 0.60),
                   available - 106)
        : available;

      panel.style.top = top + 'px';
      panel.style.maxHeight = height + 'px';
      panel.style.height = split ? height + 'px' : '';
      panel.dataset.split = String(split);

      surface.style?.setProperty?.(
        '--lc-camera-reserve',
        split ? (height + 6) + 'px' : '0px'
      );
    }

    button.onclick = () => {
      positionPanel();
      if (!panel.hidden)
        session.mount?.closeFullscreen?.();

      panel.hidden = !panel.hidden;
      positionPanel();
      refreshDisplay();
    };

    surface.appendChild(panel);
    quick.appendChild(button);

    current = {
      roomId, userId, surface,
      panel, button, roots, mount: null
    };

    const session = current;
    session.seenRequests = new Set();

    positionPanel();

    if (typeof ResizeObserver !== 'undefined') {
      session.observer = new ResizeObserver(positionPanel);
      session.observer.observe(stage);
    }

    const active = () =>
      current === session &&
      surface.classList.contains('show') &&
      surface.dataset.entranceRoomId === roomId &&
      String(window.ErisCurrentUserId) === userId;

    function refreshDisplay() {
      if (!active() || !session.mount) return;

      const state = session.mount.state();

      if (!state.enabled || state.mode !== 'camera') {
        session.display?.dispose();
        session.display = null;
        return;
      }

      if (session.display?.refresh()) return;

      session.display =
        window.ErisRoomRTC.cameraControls.bindDisplay(
          roomId,
          context =>
            window.LidyaCameraDisplay.createDisplay({
              ...context,
              modules: window,
              userId,
              getSlots: () => session.suspended || panel.hidden ||
                document.visibilityState !== 'visible'
                ? [] : session.mount.slots(),
              getContainer: session.mount.getContainer
            })
        );

      session.display?.refresh();
    }

    session.refreshDisplay = refreshDisplay;

    try {
      const api =
        window.LidyaCameraAPI.createCameraAPI({
          roomId,
          api: (path, options) =>
            window.ErisPlatform.api(path, options)
        });

      session.mount = window.LidyaCameraMount.mount({
        modules: window,
        roots, roomId, userId, api,
        rtc: {
          ...window.ErisRoomRTC.cameraControls,

          start: id => active() && nativeForeground && !session.suspended &&
            document.visibilityState === 'visible'
            ? window.ErisRoomRTC.cameraControls.start(id)
            : Promise.resolve(false),

          switchCamera: id =>
            active() && nativeForeground && !session.suspended &&
            document.visibilityState === 'visible'
              ? window.ErisRoomRTC.cameraControls.switchCamera(id)
              : Promise.resolve(false)
        },
        isActive: active,

        resolveName(id) {
          const seats = surface.querySelectorAll(
            '#erisLiveSeats [data-user-id]'
          );

          for (const seat of seats) {
            if (seat.dataset.userId === id &&
                seat.dataset.seatNickname)
              return seat.dataset.seatNickname;
          }

          const messages = surface.querySelectorAll(
            '#erisLiveChat [data-room-sender-id]:not([hidden])'
          );

          for (const msg of Array.from(messages).reverse()) {
            if (msg.dataset.roomSenderId === id) {
              const name = msg.querySelector(
                '.eris-chat-identity b'
              )?.textContent?.trim();

              if (name && name !== id) return name;
            }
          }

          return window.LidyaI18n?.t('Kullanıcı') ??
            'Kullanıcı';
        },

        translate: key =>
          window.LidyaI18n?.t(key) ?? key,

        onState(state, incoming = []) {
          if (!active()) return;

          button.hidden = !state.enabled;

          const requests =
            state.enabled && state.mode === 'camera'
              ? incoming : [];

          const label =
            window.LidyaI18n?.t('Kameralı oda') ??
            'Kameralı oda';

          button.textContent = requests.length
            ? label + ' (' + requests.length + ')  ▷'
            : label + '  ▷';

          button.dataset.pendingRequests =
            String(requests.length);

          if (document.visibilityState === 'visible') {
            for (const item of requests) {
              if (session.seenRequests.has(item.id))
                continue;

              session.seenRequests.add(item.id);

              const key = item.kind === 'invite'
                ? 'Kamera daveti'
                : 'Kamera katılım isteği';

              window.toast?.(
                window.LidyaI18n?.t(key) ?? key
              );
            }

            while (session.seenRequests.size > 120)
              session.seenRequests.delete(
                session.seenRequests.values().next().value
              );
          }

          if (!state.enabled)
            session.mount?.closeFullscreen?.();
            panel.hidden = true;

          if (state.enabled &&
              state.mode === 'camera' &&
              session.lastMode !== 'camera') {
            panel.hidden = false;
            positionPanel();
          }

          session.lastMode = state.mode;
          refreshDisplay();
        },

        onError() {
          if (active()) window.toast?.(
            window.LidyaI18n?.t(
              'Kamera işlemi başarısız'
            ) ?? 'Kamera işlemi başarısız'
          );
        }
      });

      session.mount.start().catch(() => {
        if (current === session) close();
      });

    } catch {
      close();
      return null;
    }

    return current;
  }

  function suspendCamera() {
    const session = current;
    if (!session) return;

    session.suspended = true;
    session.mount?.closeFullscreen?.();

    try { session.refreshDisplay?.(); } catch {}

    Promise.resolve(
      window.ErisRoomRTC?.cameraControls?.stop(
        session.roomId
      )
    ).catch(() => {});
  }

  let nativeForeground = true;

  function resumeCameraView() {
    if (!current || !nativeForeground ||
        document.visibilityState !== 'visible')
      return;

    current.suspended = false;
    current.mount?.refresh()?.catch(() => {});
    current.refreshDisplay?.();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible')
      suspendCamera();
    else
      resumeCameraView();
  });

  window.addEventListener('pagehide', suspendCamera);
  window.addEventListener('pageshow', resumeCameraView);

  window.addEventListener(
    'lidya:camera-native-pause', () => {
      nativeForeground = false;
      suspendCamera();
    }
  );

  window.addEventListener(
    'lidya:camera-native-resume', () => {
      nativeForeground = true;
      resumeCameraView();
    }
  );

  function repaintCameraLanguage() {
    const session = current;
    if (!session) return;

    const label =
      window.LidyaI18n?.t('Kameralı oda') ??
      'Kameralı oda';

    const count = Number(
      session.button.dataset.pendingRequests || 0
    );

    session.button.textContent = count > 0
      ? label + ' (' + count + ')  ▷'
      : label + '  ▷';

    session.mount?.repaintLanguage?.();
  }

  window.addEventListener(
    'lidyachat:language-change',
    repaintCameraLanguage
  );

  window.addEventListener(
    'languagechange',
    repaintCameraLanguage
  );

  window.LidyaCameraLive = Object.freeze({
    open,
    close,
    current: () => current
  });

  window.addEventListener(
    'erischat:room-opened',
    event => open(event.detail?.room)
  );

  window.addEventListener(
    'erischat:room-closed', close
  );
})();
