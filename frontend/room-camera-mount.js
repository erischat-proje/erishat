(() => {
  'use strict';

  function mount({
    modules: m, roots, roomId, userId,
    api, rtc, translate, resolveName,
    isActive = () => true,
    onSlots = () => {},
    onState = () => {},
    onError = () => {}
  }) {
    let disposed = false;
    const active = () => !disposed && isActive();

    const fullscreen =
      m.LidyaCameraFullscreen.createFullscreen({
        root: roots.grid
      });

    const grid = m.LidyaCameraGrid.createGrid({
      root: roots.grid,
      layout: m.LidyaCameraLayout,
      fullscreen, resolveName, translate,
      getState: () => view.state(),
      onRemove: id => actions.remove(id),
      onError
    });

    const requests =
      m.LidyaCameraRequests.createRequests({
        api, userId, isActive: active
      });

    const refresh = () => sync.invalidate(false);

    const requestPanel =
      m.LidyaCameraRequestPanel.createPanel({
        root: roots.requests,
        requests, translate, resolveName,
        onDecision: refresh,
        onError
      });

    const view = m.LidyaCameraView.createView({
      roomId, userId,
      layout: m.LidyaCameraLayout,
      normalizeState:
        m.LidyaCameraContract.normalizeState,
      grid, requests, requestPanel, rtc,
      renderControls: () => controls.render(),
      onSlots
    });

    const actions =
      m.LidyaCameraActions.createActions({
        api, rtc, roomId, userId, refresh,
        pausePolling: () => sync.pause(),
        getState: view.state,
        getSlots: view.slots,
        isActive: active
      });

    const controls =
      m.LidyaCameraControls.createControls({
        root: roots.controls,
        translate, actions, onError,
        getState: () => ({
          ...view.state(),
          slots: view.slots().map(slot => ({
            ...slot,
            displayName: resolveName?.(slot.user_id)
          }))
        })
      });

    const sync = m.LidyaCameraState.createStateSync({
        idleIntervalMs: 30000,
      api,
      isActive: active,
      onState: raw => {
        view.apply(raw);
        onState(view.state(), requests.incoming());
      }
    });

    return {
      start: () => sync.start(),
      refresh,
      actions,
      state: view.state,
      slots: view.slots,
      getContainer: grid.getContainer,
      renderControls: controls.render,

      repaintLanguage() {
        if (disposed) return;

        controls.render();
        requestPanel.render();

        const state = view.state();

        if (state.enabled && state.mode === 'camera')
          grid.render(view.slots());
      },

      closeFullscreen: () => fullscreen.close(),

      dispose() {
        if (disposed) return;
        disposed = true;
        sync.dispose();
        view.dispose();
        controls.dispose();
        fullscreen.dispose();
      }
    };
  }

  const exported = {mount};

  if (typeof module !== 'undefined' && module.exports)
    module.exports = exported;
  else window.LidyaCameraMount = exported;
})();
