(() => {
  'use strict';

  const messages = Object.freeze({
    tr: {
      title: 'Sinema',
      source: 'Video kaynağı: YouTube',
      privacy: 'Gizlilik Politikası',
      fullscreen: 'Tam ekran',
      exit_fullscreen: 'Tam ekrandan çık',
      fullscreen_error: 'YouTube tam ekran düğmesini kullan',
      manage: 'Sinema yönetimi',
      hide_manage: 'Yönetimi gizle',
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
      cinema_tap_to_play: 'Oynatma engellendiyse videoya veya tam ekran düğmesine dokun',
      cinema_disabled: 'Sinema şu anda kullanılamıyor',
      cinema_access_denied: 'Sinema erişimi bulunmuyor',
      cinema_youtube_identity_required: 'YouTube oynatıcı kimliği doğrulanamadı',
      cinema_youtube_embedding_denied: 'Bu video burada oynatılamıyor',
      error: 'Sinema işlemi tamamlanamadı'
    },

    az: {
      title: 'Kino',
      source: 'Video mənbəyi: YouTube',
      privacy: 'Məxfilik Siyasəti',
      fullscreen: 'Tam ekran',
      exit_fullscreen: 'Tam ekrandan çıx',
      fullscreen_error: 'YouTube tam ekran düyməsini istifadə et',
      manage: 'Kino idarəetməsi',
      hide_manage: 'İdarəetməni gizlət',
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
      cinema_tap_to_play: 'Oynatma bloklanıbsa videoya və ya tam ekran düyməsinə toxun',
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
    sharedMode = false,
    canManage = false,
    onCloseMode = null,
    win = window,
    doc = document,
    bridge = win.LidyaCinemaRoom,
    createView =
      win.LidyaCinemaView.createCinemaView
  }) {
    let disposed = false;
    let closingMode = false;
    let manager = !sharedMode || canManage === true;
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

    const surface = doc.getElementById('erisRoomSurface');
    const stage = surface?.querySelector('#erisLiveSeats');

    if (!stage || surface.dataset.cameraStage === 'true' ||
        surface.dataset.cinemaStage === 'true')
      throw new Error('cinema_stage_unavailable');

    const root = doc.createElement('section');
    root.id = 'lidyaRoomCinemaPanel';

    let observer = null;
    let resizeObserver = null;
    let viewportObserver = null;
    let viewportTimer = null;
    let expanded = false;
    let autoAttempt = null;
    let autoAttemptAt = 0;
    let manualStopped = false;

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


      <div class="lc-source-row">
        <a class="lc-youtube-source"
           href="https://www.youtube.com/"
           target="_blank"
           rel="noopener noreferrer"
           data-lc-text="source"></a>
        <a class="lc-privacy-link"
           href="https://www.lidyachat.com/privacy.html"
           target="_blank"
           rel="noopener noreferrer"
           data-lc-text="privacy"></a>
      </div>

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

      <button type="button"
              class="lc-button lc-manage"
              data-lc-action="manage"
              aria-expanded="false"
              aria-controls="lidyaCinemaManagement">
        <span data-lc-text="manage"></span>
        <span class="lc-icon"
              aria-hidden="true">☷</span>
      </button>

      <button type="button"
              class="lc-button lc-fullscreen"
              data-lc-action="fullscreen">
        <span data-lc-text="fullscreen"></span>
        <span class="lc-icon"
              aria-hidden="true">⛶</span>
      </button>

      <div class="lc-extensions"
           id="lidyaCinemaManagement"
           hidden></div>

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
      surface.isConnected &&
      surface.classList.contains('show') &&
      surface.dataset.cinemaStage === 'true' &&
      surface.dataset.cameraStage !== 'true' &&
      String(
        win.ErisCurrentRoomId || ''
      ) === String(roomId);

    function canManagePanel() {
      return manager && isActive();
    }

    function setCanManage(value) {
      if (disposed || !sharedMode) return;

      const next = value === true;

      if (next === manager) return;

      manager = next;

      if (!manager) {
        get('.lc-extensions').hidden = true;
        manualStopped = false;
        autoAttempt = null;
        searchPanel?.invalidate();
        djPanel?.sync(null);
      } else {
        djPanel?.sync(state);
      }

      controlPanel?.render();
      searchPanel?.render();
      render();
      scheduleAutoPrepare();
    }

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


      get('.lc-privacy-link').href =
        language() === 'az'
          ? 'https://www.lidyachat.com/privacy-az.html'
          : 'https://www.lidyachat.com/privacy.html';

      renderClock();

      button('manage').firstElementChild.textContent =
        t(get('.lc-extensions').hidden
          ? 'manage' : 'hide_manage');

      button('join').firstElementChild.textContent =
        t(joined ? 'resync' : 'join');

      const hasVideo = !!state?.video_id;

      get('.lc-head').hidden = !manager;

      button('close').hidden = !manager;
      button('close').disabled = closingMode;
      get('.lc-details').hidden = !manager;
      get('.lc-actions').hidden = !manager;
      button('manage').hidden = !manager;

      get('.lc-status').hidden =
        !manager && statusKey !== 'cinema_tap_to_play';

      if (!manager) {
        get('.lc-extensions').hidden = true;
        button('manage').setAttribute(
          'aria-expanded', 'false'
        );
      }

      button('prepare').hidden =
        !manager || prepared;

      button('prepare').disabled =
        busy || !hasVideo;

      button('join').hidden =
        !manager || !prepared;

      button('join').disabled =
        busy || !hasVideo;

      button('leave').hidden =
        !manager || !prepared;

      button('refresh').hidden = !manager;
      button('refresh').disabled = busy || !manager;

      button('fullscreen').disabled =
        !expanded && (!prepared || !hasVideo || busy);

      button('fullscreen').setAttribute(
        'aria-pressed', String(expanded)
      );

      button('fullscreen').firstElementChild.textContent =
        t(expanded ? 'exit_fullscreen' : 'fullscreen');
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

      if (!state) autoAttempt = null;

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

      djPanel?.sync(manager ? value : null);

      if (!state) {
        prepared = false;
        joined = false;
        searchPanel?.invalidate();
      }

      controlPanel?.render();
      searchPanel?.render();
      render();
      scheduleAutoPrepare();
    }

    function onStatus(value) {
      if (disposed) return;

      statusKey = value;

      if (value === 'cinema_player_hidden')
        autoAttempt = null;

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

      doc.removeEventListener('keydown', onEscape);

      if (viewportTimer !== null)
        win.clearTimeout(viewportTimer);

      viewportTimer = null;
      expanded = false;
      root.classList.remove('lc-expanded');

      if (clockTimer !== null) {
        win.clearInterval(clockTimer);
        clockTimer = null;
      }

      win.removeEventListener(
        'lidyachat:language-change',
        render
      );

      win.removeEventListener(
        'erischat:room-closing',
        close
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

      try { view?.dispose(); } catch {}

      get('.lc-mount')?.replaceChildren();

      for (const panel of [
        controlPanel, djPanel, searchPanel
      ]) {
        try { panel?.dispose(); } catch {}
      }

      observer?.disconnect();
      resizeObserver?.disconnect();
      viewportObserver?.disconnect();
      win.removeEventListener('resize', positionStage);
      win.removeEventListener('erischat:auth', close);
      delete surface.dataset.cinemaStage;

      root.remove();

      if (!sharedMode && originalFocus?.isConnected)
        originalFocus.focus?.();
    }

    function playerVisible() {
      if (!isActive() || doc.hidden)
        return false;

      const r = get('.lc-mount').getBoundingClientRect();
      const bounds = root.getBoundingClientRect();

      const h = Math.max(0,
        Math.min(r.bottom, bounds.bottom, win.innerHeight) -
        Math.max(r.top, bounds.top, 0)
      );

      const w = Math.max(0,
        Math.min(r.right, bounds.right, win.innerWidth) -
        Math.max(r.left, bounds.left, 0)
      );

      return r.height >= 200 &&
        r.width >= 200 &&
        h * w > r.height * r.width * 0.5;
    }

    function scheduleViewportCheck() {
      scheduleAutoPrepare();

      if (disposed || !prepared ||
          viewportTimer !== null)
        return;

      viewportTimer = win.setTimeout(() => {
        viewportTimer = null;

        if (!disposed && prepared &&
            !playerVisible()) {
          autoAttempt = null;
          view?.leavePlayback();
        }
      }, 160);
    }

    function scheduleAutoPrepare() {
      if (!sharedMode || disposed ||
          manualStopped || busy ||
          prepared || !state?.video_id)
        return;

      Promise.resolve().then(() => {
        if (disposed || busy || prepared ||
            manualStopped ||
            !state?.video_id ||
            !playerVisible() ||
            (
              autoAttempt === state.video_id &&
              Date.now() - autoAttemptAt < 8000
            ))
          return;

        autoAttempt = state.video_id;
        autoAttemptAt = Date.now();
        preparePlayer();
      });
    }

    function setExpanded(value) {
      if (!isActive() || doc.hidden) return;

      expanded = value;
      root.classList.toggle('lc-expanded', value);
      root.scrollTop = 0;

      render();
      scheduleViewportCheck();
    }

    function onEscape(event) {
      if (expanded && event.key === 'Escape') {
        event.preventDefault();
        setExpanded(false);
      }
    }

    function positionStage() {
      if (disposed) return;
      root.style.top = stage.offsetTop + 'px';
      root.style.height = stage.offsetHeight + 'px';

      scheduleViewportCheck();
    }

    surface.appendChild(root);
    surface.dataset.cinemaStage = 'true';

    try {
      positionStage();

      if (win.MutationObserver) {
        observer = new win.MutationObserver(() => {
          if (surface.dataset.cameraStage === 'true' ||
              !surface.classList.contains('show'))
            close();
        });

        observer.observe(surface, {
          attributes: true,
          attributeFilter: ['data-camera-stage', 'class']
        });
      }

      if (win.ResizeObserver) {
        resizeObserver = new win.ResizeObserver(positionStage);
        resizeObserver.observe(stage);
        resizeObserver.observe(surface);
      }

      win.addEventListener('resize', positionStage);
      win.addEventListener('erischat:auth', close);

      view = createView({
        roomId,
        bridge,
        mount: get('.lc-mount'),
        win,
        doc,
        isActive,
        isVisible: playerVisible,
        autoWatch: sharedMode,
        onState,
        onStatus
      });

      if (win.LidyaCinemaSearch) {
        searchPanel = win.LidyaCinemaSearch.createSearch({
          mount: get('.lc-extensions'),
          view, win, doc, isActive: canManagePanel,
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
          view, win, doc, isActive: canManagePanel,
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
            view, win, doc, isActive: canManagePanel,
            canControl: () =>
              djPanel?.canControl() === true,
            onChange: () => searchPanel?.render()
          });
      }

      if (win.IntersectionObserver) {
        viewportObserver = new win.IntersectionObserver(
          () => scheduleViewportCheck(),
          {threshold: [0, 0.5, 1]}
        );

        viewportObserver.observe(get('.lc-mount'));
      }

      djPanel?.sync(manager ? state : null);
      searchPanel?.render();

    } catch (error) {
      close();
      throw error;
    }

    button('fullscreen').onclick = () => {
      if (!isActive()) return;
      if (!expanded && !prepared) return;

      if (sharedMode &&
          statusKey === 'cinema_tap_to_play')
        view.join();

      setExpanded(!expanded);
    };

    doc.addEventListener('keydown', onEscape);

    button('manage').onclick = () => {
      if (!canManagePanel()) return;

      const management = get('.lc-extensions');

      management.hidden = !management.hidden;

      button('manage').setAttribute(
        'aria-expanded',
        String(!management.hidden)
      );

      render();
    };

    button('close').onclick = async () => {
      if (!canManagePanel() || closingMode)
        return;

      if (!sharedMode) {
        close();
        return;
      }

      if (typeof onCloseMode !== 'function')
        return;

      closingMode = true;
      render();

      try {
        await onCloseMode();
      } catch {
        win.toast?.(
          win.LidyaI18n?.language?.()==='az'
            ? 'Kino bağlana bilmədi'
            : 'Sinema kapatılamadı'
        );
      } finally {
        closingMode = false;
        render();
      }
    };

    async function preparePlayer() {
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
    }

    button('prepare').onclick = () => {
      if (!canManagePanel()) return;
      manualStopped = false;
      autoAttempt = state?.video_id || null;
      return preparePlayer();
    };

    button('join').onclick = () => {
      if (!busy && canManagePanel())
        view.join();
    };

    button('leave').onclick = () => {
      if (!canManagePanel()) return;
      manualStopped = true;
      view.leavePlayback();
      prepared = false;
      joined = false;
      render();
    };

    button('refresh').onclick = async () => {
      if (busy || !canManagePanel()) return;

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
      'erischat:room-closing',
      close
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
      setCanManage,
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
