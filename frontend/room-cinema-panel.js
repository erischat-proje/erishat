(() => {
  'use strict';

  const messages = Object.freeze({
    tr: {
      title: 'Sinema',
      close: 'Kapat',
      prepare: 'Oynatıcıyı hazırla',
      join: 'İzlemeye katıl',
      resync: 'Yeniden senkronize ol',
      leave: 'İzlemeyi bırak',
      refresh: 'Yenile',
      empty: 'Henüz video seçilmedi',
      playing: 'Ortak oynatma',
      paused: 'Video duraklatıldı',
      ended: 'Video sona erdi',
      connecting: 'Sinema bağlanıyor…',
      cinema_player_loading: 'Oynatıcı yükleniyor…',
      cinema_player_ready: 'Oynatıcı hazır',
      cinema_joined: 'İzlemeye katıldın',
      cinema_player_closed: 'İzleme kapatıldı',
      cinema_player_hidden: 'Arka planda izleme kapatıldı',
      cinema_tap_to_play: 'İzlemeye katıl düğmesine dokun',
      cinema_disabled: 'Sinema şu anda kullanılamıyor',
      cinema_access_denied: 'Sinema erişimi bulunmuyor',
      cinema_youtube_identity_required: 'YouTube oynatıcı kimliği doğrulanamadı',
      cinema_youtube_embedding_denied: 'Bu video burada oynatılamıyor',
      error: 'Sinema işlemi tamamlanamadı'
    },

    az: {
      title: 'Kino',
      close: 'Bağla',
      prepare: 'Pleyeri hazırla',
      join: 'İzləməyə qoşul',
      resync: 'Yenidən sinxronlaş',
      leave: 'İzləməni dayandır',
      refresh: 'Yenilə',
      empty: 'Hələ video seçilməyib',
      playing: 'Birgə oynatma',
      paused: 'Video dayandırılıb',
      ended: 'Video bitdi',
      connecting: 'Kino qoşulur…',
      cinema_player_loading: 'Pleyer yüklənir…',
      cinema_player_ready: 'Pleyer hazırdır',
      cinema_joined: 'İzləməyə qoşuldun',
      cinema_player_closed: 'İzləmə bağlandı',
      cinema_player_hidden: 'Arxa planda izləmə bağlandı',
      cinema_tap_to_play: 'İzləməyə qoşul düyməsinə toxun',
      cinema_disabled: 'Kino hazırda əlçatan deyil',
      cinema_access_denied: 'Kinoya giriş icazəsi yoxdur',
      cinema_youtube_identity_required: 'YouTube pleyerinin kimliyi təsdiqlənmədi',
      cinema_youtube_embedding_denied: 'Bu video burada oynadıla bilmir',
      error: 'Kino əməliyyatı tamamlanmadı'
    }
  });

  function translate(language, key) {
    const dict = messages[
      language === 'az' ? 'az' : 'tr'
    ];

    return dict[key] || dict.error;
  }

  function formatTime(value) {
    const n = Math.max(
      0, Math.floor(Number(value) || 0)
    );

    const h = Math.floor(n / 3600);
    const m = Math.floor(n % 3600 / 60);
    const s = n % 60;

    const pad = x =>
      String(x).padStart(2, '0');

    return h
      ? `${h}:${pad(m)}:${pad(s)}`
      : `${pad(m)}:${pad(s)}`;
  }

  function createPanel({
    roomId,
    win = window,
    doc = document,
    bridge = win.LidyaCinemaRoom,
    createView =
      win.LidyaCinemaView.createCinemaView
  }) {
    let disposed = false;
    let view = null;
    let searchPanel = null;
    let djPanel = null;
    let controlPanel = null;
    let state = null;
    let prepared = false;
    let joined = false;
    let clockTimer = null;
    let busy = false;
    let statusKey = 'connecting';

    const originalFocus = doc.activeElement;

    const root = doc.createElement('dialog');

    root.className = 'lidya-cinema-panel';

    root.setAttribute(
      'aria-labelledby',
      'lidya-cinema-title'
    );

    // Fixed trusted markup only.
    // Dynamic values use textContent.
    root.innerHTML = `
      <header class="lc-head">
        <div class="lc-head-copy">
          <span class="lc-brand">LİDYACHAT</span>
          <h2 class="lc-title"
              id="lidya-cinema-title"
              data-lc-text="title"></h2>
        </div>
        <button type="button"
                class="lc-button"
                data-lc-action="close">
          <span data-lc-text="close"></span>
          <span class="lc-icon"
                aria-hidden="true">×</span>
        </button>
      </header>

      <div class="lc-player">
        <div class="lc-mount"></div>
      </div>

      <div class="lc-details">
        <span class="lc-playback-label"></span>
        <span class="lc-time">00:00 / 00:00</span>
      </div>

      <div class="lc-actions">
        <button type="button"
                class="lc-button lc-primary"
                data-lc-action="prepare">
          <span data-lc-text="prepare"></span>
          <span class="lc-icon"
                aria-hidden="true">▶</span>
        </button>

        <button type="button"
                class="lc-button lc-primary"
                data-lc-action="join"
                hidden>
          <span data-lc-text="join"></span>
          <span class="lc-icon"
                aria-hidden="true">▶</span>
        </button>

        <button type="button"
                class="lc-button"
                data-lc-action="leave"
                hidden>
          <span data-lc-text="leave"></span>
          <span class="lc-icon"
                aria-hidden="true">■</span>
        </button>

        <button type="button"
                class="lc-button"
                data-lc-action="refresh">
          <span data-lc-text="refresh"></span>
          <span class="lc-icon"
                aria-hidden="true">↻</span>
        </button>
      </div>

      <div class="lc-extensions"></div>

      <p class="lc-status"
         role="status"
         aria-live="polite"></p>
    `;

    const get = selector =>
      root.querySelector(selector);

    const button = action =>
      get(`[data-lc-action="${action}"]`);

    const language = () =>
      win.LidyaI18n?.language?.() === 'az'
        ? 'az' : 'tr';

    const t = key =>
      translate(language(), key);

    const isActive = () =>
      !disposed &&
      root.isConnected &&
      root.open &&
      String(
        win.ErisCurrentRoomId || ''
      ) === String(roomId);

    function render() {
      if (disposed) return;

      for (const node of root.querySelectorAll(
        '[data-lc-text]'
      )) {
        node.textContent = t(
          node.dataset.lcText
        );
      }

      get('.lc-status').textContent =
        t(statusKey);

      renderClock();

      button('join').firstElementChild.textContent =
        t(joined ? 'resync' : 'join');

      const hasVideo = !!state?.video_id;

      button('prepare').hidden = prepared;

      button('prepare').disabled =
        busy || !hasVideo;

      button('join').hidden = !prepared;

      button('join').disabled =
        busy || !hasVideo;

      button('leave').hidden = !prepared;

      button('refresh').disabled = busy;
    }

    function renderClock() {
      if (disposed || !isActive() || doc.hidden)
        return;

      const latest =
        typeof view?.current === 'function'
          ? view.current()
          : state;

      get('.lc-playback-label').textContent =
        t(!latest?.video_id
          ? 'empty'
          : latest.ended
            ? 'ended'
            : latest.playing
              ? 'playing'
              : 'paused');

      get('.lc-time').textContent =
        formatTime(latest?.position) +
        ' / ' +
        formatTime(latest?.duration_seconds);
    }

    function onState(value) {
      if (disposed) return;

      const recovering = !state;
      state = value;

      if (!state) {
        statusKey = 'connecting';
      } else if (recovering) {
        statusKey = !state.video_id
          ? 'empty'
          : state.ended
            ? 'ended'
            : state.playing
              ? 'playing'
              : 'paused';
      }

      djPanel?.sync(value);

      if (!state) {
        prepared = false;
        joined = false;
        searchPanel?.invalidate();
      }

      controlPanel?.render();
      searchPanel?.render();
      render();
    }

    function onStatus(value) {
      if (disposed) return;

      statusKey = value;

      if (value === 'cinema_joined') {
        joined = true;
      } else if (value === 'cinema_tap_to_play') {
        joined = false;
      } else if (value === 'cinema_player_ready') {
        joined = false;
        prepared = true;
      } else if ([
        'cinema_player_closed',
        'cinema_player_hidden',
        'cinema_player_error',
        'cinema_access_denied',
        'cinema_disabled'
      ].includes(value) ||
      value.startsWith('cinema_youtube_')) {
        prepared = false;
        joined = false;
      }

      render();
    }

    function close() {
      if (disposed) return;

      disposed = true;

      if (clockTimer !== null) {
        win.clearInterval(clockTimer);
        clockTimer = null;
      }

      win.removeEventListener(
        'lidyachat:language-change',
        render
      );

      win.removeEventListener(
        'erischat:room-closed',
        close
      );

      win.removeEventListener(
        'erischat:room-opened',
        close
      );

      win.removeEventListener(
        'pagehide',
        close
      );

      controlPanel?.dispose();
      djPanel?.dispose();
      searchPanel?.dispose();
      view?.dispose();

      if (root.open)
        root.close();

      root.remove();

      if (originalFocus?.isConnected)
        originalFocus.focus?.();
    }

    root.addEventListener('cancel', event => {
      event.preventDefault();
      close();
    });

    root.addEventListener('close', close);

    doc.body.appendChild(root);

    try {
      root.showModal();

      view = createView({
        roomId,
        bridge,
        mount: get('.lc-mount'),
        win,
        doc,
        isActive,
        isVisible: isActive,
        onState,
        onStatus
      });

      if (win.LidyaCinemaSearch) {
        searchPanel = win.LidyaCinemaSearch.createSearch({
          mount: get('.lc-extensions'),
          view, win, doc, isActive,
          canSelect: () =>
            controlPanel?.canSelect() === true,
          onSelect: id => controlPanel?.run(
            'load', {video_id: id}
          )
        });
      }

      if (win.LidyaCinemaDJ) {
        djPanel = win.LidyaCinemaDJ.createDJ({
          mount: get('.lc-extensions'),
          view, win, doc, isActive,
          onChange: () => {
            controlPanel?.render();
            searchPanel?.render();
          }
        });
      }

      if (win.LidyaCinemaControls) {
        controlPanel =
          win.LidyaCinemaControls.createControls({
            mount: get('.lc-extensions'),
            view, win, doc, isActive,
            canControl: () =>
              djPanel?.canControl() === true,
            onChange: () => searchPanel?.render()
          });
      }

      djPanel?.sync(state);
      searchPanel?.render();

    } catch (error) {
      close();
      throw error;
    }

    button('close').onclick = close;

    button('prepare').onclick = async () => {
      if (busy || !isActive()) return;

      busy = true;
      render();

      try {
        prepared = await view.prepare();
      } catch {
        prepared = false;
        statusKey = 'error';
      } finally {
        busy = false;
        render();
      }
    };

    button('join').onclick = () => {
      if (!busy && isActive())
        view.join();
    };

    button('leave').onclick = () => {
      view.leavePlayback();
      prepared = false;
      joined = false;
      render();
    };

    button('refresh').onclick = async () => {
      if (busy || !isActive()) return;

      busy = true;
      render();

      try {
        await view.refresh();
      } catch {
        statusKey = 'error';
      } finally {
        busy = false;
        render();
      }
    };

    win.addEventListener(
      'lidyachat:language-change',
      render
    );

    win.addEventListener(
      'erischat:room-closed',
      close
    );

    win.addEventListener(
      'erischat:room-opened',
      close
    );

    win.addEventListener(
      'pagehide',
      close
    );

    render();

    clockTimer = win.setInterval(
      renderClock, 1000
    );

    const ready = Promise.resolve(
      view.ready
    ).then(value => {
      if (disposed) return null;

      const latest =
        typeof view.current === 'function'
          ? view.current()
          : value;

      onState(latest);

      return latest;
    }).catch(() => {
      if (!disposed) {
        statusKey = 'error';
        render();
      }

      return null;
    });

    return {
      root,
      view,
      ready,
      close,
      isActive,
      t,
      render,
      extensions: get('.lc-extensions')
    };
  }

  const exported = {
    translate,
    formatTime,
    createPanel
  };

  if (
    typeof module !== 'undefined' &&
    module.exports
  ) {
    module.exports = exported;
  } else {
    window.LidyaCinemaPanel = exported;
  }
})();
