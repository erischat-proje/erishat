(() => {
  'use strict';

  let current = null;

  function close() {
    const previous = current;
    current = null;

    if (!previous) return;

    window.ErisRoomRTC?.cameraControls
      ?.updateMicrophoneState?.(
        previous.roomId, null
      );

    previous.observer?.disconnect();
    previous.display?.dispose();
    previous.mount?.dispose();
    delete previous.surface.dataset.cameraStage;

    previous.surface.style?.setProperty?.(
      '--lc-camera-reserve', '0px'
    );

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

    for (const name of ['grid','controls','requests']) {
      const el = document.createElement('div');
      el.className = 'lc-camera-' + name;
      el.hidden = true;
      roots[name] = el;
      panel.appendChild(el);
    }

    const primary = document.createElement('button');
    primary.type = 'button';
    primary.className = 'lc-camera-primary';
    primary.hidden = true;

    panel.appendChild(primary);

    const flip = document.createElement('button');
    flip.type = 'button';
    flip.className =
      'lc-camera-primary lc-camera-flip';
    flip.hidden = true;

    panel.appendChild(flip);

    function isolateCameraTouch(control) {
      const stop = event =>
        event?.stopPropagation?.();

      control.onpointerdown = stop;
      control.onpointerup = stop;
      control.ontouchstart = stop;
      control.ontouchend = stop;
    }

    isolateCameraTouch(primary);
    isolateCameraTouch(flip);

    const seatDock = document.createElement('div');
    seatDock.className = 'lc-camera-seat-dock';
    seatDock.hidden = true;

    panel.appendChild(seatDock);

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

      const available = Math.max(
        0,
        stage.offsetTop + stage.offsetHeight - top
      );

      const broadcast =
        surface.dataset.cameraStage === 'true';

      panel.style.top = top + 'px';
      panel.style.maxHeight = available + 'px';
      panel.style.height = broadcast
        ? available + 'px' : '';

      panel.dataset.split = 'false';

      surface.style?.setProperty?.(
        '--lc-camera-reserve', '0px'
      );
    }

    button.onclick = () => {
      if (!session.mount?.state().enabled) return;

      const broadcast =
        surface.dataset.cameraStage === 'true';

      if (broadcast) {
        panel.hidden = false;

        panel.dataset.menu = String(
          panel.dataset.menu !== 'true'
        );
      } else {
        panel.hidden = !panel.hidden;
        panel.dataset.menu = String(!panel.hidden);
      }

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
    session.primary = primary;
    session.flip = flip;
    session.seatDock = seatDock;

    let dockBusy = false;
    let dockRevision = 0;

    function paintSeatDock(state) {
      const revision = ++dockRevision;

      seatDock.replaceChildren();

      seatDock.hidden = true;

      if (!state?.enabled ||
          state.mode !== 'camera')
        return;

      function add(label, action, danger=false) {
        const control =
          document.createElement('button');

        control.type = 'button';
        control.className =
          'lc-camera-seat-action' +
          (danger ? ' lc-camera-seat-danger' : '');

        control.textContent = label;

        control.disabled =
          dockBusy || primaryBusy ||
          state.pending === true;

        isolateCameraTouch(control);

        control.onclick = async event => {
          event?.preventDefault?.();
          event?.stopPropagation?.();
          event?.stopImmediatePropagation?.();

          if (!active() ||
              revision !== dockRevision ||
              dockBusy || primaryBusy ||
              control.disabled ||
              session.suspended ||
              !nativeForeground ||
              document.visibilityState !== 'visible')
            return;

          dockBusy = true;
          paintSeatDock(session.mount.state());

          try {
            const result = await action();

            if (result === false)
              throw new Error('Seat action denied');

          } catch {
            if (active()) window.toast?.(
              window.LidyaI18n?.t(
                'Kamera işlemi başarısız'
              ) ?? 'Kamera işlemi başarısız'
            );

          } finally {
            dockBusy = false;

            if (active()) {
              session.repaintPrimary();
              refreshDisplay();
            }
          }
        };

        seatDock.appendChild(control);
        seatDock.hidden = false;
      }

      const tr = key =>
        window.LidyaI18n?.t(key) ?? key;

      // Guests may leave even with the camera off.
      if (state.hasSlot && !state.canManage) {
        add(
          tr('Mikten çık') + '  ↪',
          () => session.mount.actions.leave()
        );
      }

      // Audio-only guests have no video tile.
      // Keep their removal directly accessible.
      if (state.canManage) {
        for (const slot of session.mount.slots()) {
          if (slot.is_host ||
              slot.camera_enabled === true)
            continue;

          add(
            tr('Konuk') + ' ' +
            slot.slot_number + ' · ' +
            tr('Mikten at') + '  ×',
            () => session.mount.actions.remove(
              slot.user_id
            ),
            true
          );
        }
      }
    }

    let primaryBusy = false;

    function primaryModel(state) {
      if (!state?.enabled ||
          state.mode !== 'camera')
        return null;

      if (state.hasSlot) {
        return {
          label: state.camera
            ? 'Kamera kapat' : 'Kamera aç',
          action: state.camera ? 'stop' : 'start',
          disabled: state.pending === true
        };
      }

      if (state.canManage) {
        return {
          label: 'Kamera aç',
          action: 'startHost',
          disabled: state.pending === true
        };
      }

      return {
        label: state.joinPending
          ? 'İstek bekliyor'
          : 'Kamera isteği gönder',
        action: 'joinRequest',
        disabled: state.joinPending === true ||
          state.canRequest !== true
      };
    }

    function paintPrimary(state) {
      const model = primaryModel(state);

      paintSeatDock(state);

      primary.hidden = !model;

      flip.hidden = !(
        state?.enabled === true &&
        state.mode === 'camera' &&
        state.hasSlot === true &&
        state.camera === true
      );

      flip.textContent =
        (window.LidyaI18n?.t('Kamera değiştir') ??
          'Kamera değiştir') + '  ⇄';

      flip.disabled =
        primaryBusy ||
        state?.pending === true;

      if (!model) return;

      primary.textContent =
        window.LidyaI18n?.t(model.label) ??
        model.label;

      primary.disabled =
        primaryBusy || model.disabled;
    }

    session.repaintPrimary = () =>
      paintPrimary(session.mount?.state());

    flip.onclick = async event => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      const state = session.mount?.state();

      if (!active() || primaryBusy ||
          flip.hidden || flip.disabled ||
          !state?.enabled ||
          state.mode !== 'camera' ||
          !state.hasSlot || !state.camera ||
          state.pending ||
          session.suspended ||
          !nativeForeground ||
          document.visibilityState !== 'visible')
        return;

      primaryBusy = true;
      session.repaintPrimary();

      try {
        const result =
          await session.mount.actions.switchCamera();

        if (result === false)
          throw new Error('Camera switch failed');

      } catch {
        if (active()) window.toast?.(
          window.LidyaI18n?.t(
            'Kamera işlemi başarısız'
          ) ?? 'Kamera işlemi başarısız'
        );
      } finally {
        primaryBusy = false;

        if (active()) {
          session.repaintPrimary();
          refreshDisplay();
        }
      }
    };

    primary.onclick = async event => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      if (!active() || primaryBusy ||
          primary.disabled ||
          session.suspended ||
          !nativeForeground ||
          document.visibilityState !== 'visible')
        return;

      const model = primaryModel(
        session.mount?.state()
      );

      if (!model || model.disabled) return;

      const action =
        session.mount?.actions?.[model.action];

      if (typeof action !== 'function') return;

      primaryBusy = true;
      session.repaintPrimary();

      try {
        const result = await action();

        if (result === false)
          throw new Error('Camera action failed');

        if (active()) {
          panel.dataset.menu = 'false';
          positionPanel();
        }

      } catch {
        if (active()) window.toast?.(
          window.LidyaI18n?.t(
            'Kamera işlemi başarısız'
          ) ?? 'Kamera işlemi başarısız'
        );

      } finally {
        primaryBusy = false;

        if (active())
          session.repaintPrimary();
      }
    };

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

      // CAMERA V1.18A
      // Broadcast visibility must not depend on
      // the management button.

      surface.dataset.cameraStage = 'true';
      panel.dataset.mode = 'camera';
      panel.hidden = false;

      positionPanel();

      if (session.suspended ||
          !nativeForeground ||
          document.visibilityState !== 'visible') {
        session.display?.refresh();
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
              getSlots: () =>
                !active() ||
                session.suspended ||
                !nativeForeground ||
                document.visibilityState !== 'visible'
                  ? []
                  : session.mount.slots(),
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

          stopMicrophone: id =>
            active() && id === roomId
              ? window.ErisRoomRTC.stop?.()
              : Promise.resolve(false),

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

          window.ErisRoomRTC?.cameraControls
            ?.updateMicrophoneState?.(
              roomId, state
            );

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

          const broadcast =
            state.enabled && state.mode === 'camera';

          if (broadcast) {
            surface.dataset.cameraStage = 'true';
            panel.dataset.mode = 'camera';
            panel.hidden = false;

            if (session.lastMode !== 'camera') {
              panel.dataset.menu = String(
                state.canManage === true &&
                state.hasSlot !== true
              );
            }
          } else {
            delete surface.dataset.cameraStage;
            panel.dataset.mode = 'voice';

            if (!state.enabled ||
                session.lastMode === 'camera') {
              session.mount?.closeFullscreen?.();
              panel.dataset.menu = 'false';
              panel.hidden = true;
            }
          }

          positionPanel();

          if (broadcast) {
            if (state.camera === true &&
                session.lastCamera !== true)
              panel.dataset.menu = 'false';
          }

          session.lastMode = state.mode;
          session.lastCamera = state.camera === true;

          paintPrimary(state);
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
    session.repaintPrimary?.();
  }

  window.addEventListener(
    'lidyachat:language-change',
    repaintCameraLanguage
  );

  window.addEventListener(
    'languagechange',
    repaintCameraLanguage
  );

  let displayRefreshQueued = false;

  function scheduleBroadcastRefresh() {
    const session = current;

    if (!session || displayRefreshQueued ||
        session.suspended ||
        !nativeForeground ||
        document.visibilityState !== 'visible')
      return;

    displayRefreshQueued = true;

    Promise.resolve().then(() => {
      displayRefreshQueued = false;

      if (current !== session) return;

      const state = session.mount?.state();

      if (state?.enabled &&
          state.mode === 'camera') {
        session.refreshDisplay?.();
        session.repaintPrimary?.();
      }
    }).catch(() => {});
  }

  window.addEventListener(
    'erischat:room-audio-state',
    scheduleBroadcastRefresh
  );

  window.addEventListener(
    'erischat:room-state-updated',
    scheduleBroadcastRefresh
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
