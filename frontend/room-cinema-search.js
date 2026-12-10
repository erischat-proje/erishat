(() => {
  'use strict';

  const labels = {
    tr: {
      title: 'YouTube video arama',
      source: 'Kaynak: YouTube',
      placeholder: 'YouTube videosu ara…',
      search: 'Ara',
      select: 'Videoyu seç',
      all: 'Tümü',
      film: 'Film',
      music: 'Müzik',
      entertainment: 'Eğlence',
      loading: 'Videolar aranıyor…',
      empty: 'Video bulunamadı',
      invalid: 'En az 2 karakter gir',
      error: 'Video araması tamamlanamadı',
      ready: 'Arama sonuçları',
      offline: 'Sinema bağlantısı bekleniyor'
    },
    az: {
      title: 'YouTube video axtarışı',
      source: 'Mənbə: YouTube',
      placeholder: 'YouTube videosu axtar…',
      search: 'Axtar',
      select: 'Videonu seç',
      all: 'Hamısı',
      film: 'Film',
      music: 'Musiqi',
      entertainment: 'Əyləncə',
      loading: 'Videolar axtarılır…',
      empty: 'Video tapılmadı',
      invalid: 'Ən azı 2 simvol daxil et',
      error: 'Video axtarışı tamamlanmadı',
      ready: 'Axtarış nəticələri',
      offline: 'Kino bağlantısı gözlənilir'
    }
  };

  function normalizeResults(payload, roomId) {
    if (
      payload?.room_id !== roomId ||
      !Array.isArray(payload.results)
    ) {
      throw new Error('cinema_invalid_results');
    }

    const results = [];
    const seen = new Set();

    for (const item of payload.results.slice(0, 50)) {
      if (
        !item ||
        item.source !== 'youtube' ||
        typeof item.video_id !== 'string' ||
        !/^[A-Za-z0-9_-]{11}$/.test(item.video_id) ||
        typeof item.title !== 'string' ||
        !item.title.trim() ||
        typeof item.channel !== 'string' ||
        !Number.isInteger(item.duration_seconds) ||
        item.duration_seconds < 1 ||
        item.duration_seconds > 86400 ||
        seen.has(item.video_id)
      ) continue;

      seen.add(item.video_id);

      results.push(Object.freeze({
        video_id: item.video_id,
        title: item.title.slice(0, 500),
        channel: item.channel.slice(0, 250),
        duration_seconds: item.duration_seconds,
        thumbnail: 'https://i.ytimg.com/vi/' +
          item.video_id + '/hqdefault.jpg'
      }));
    }

    return results;
  }

  function createSearch({
    mount, view, win, doc, isActive,
    canSelect=()=>false,
    onSelect=()=>false
  }) {
    let disposed = false;
    let busy = false;
    let generation = 0;
    let status = '';
    let category = 'all';

    const root = doc.createElement('section');
    root.className = 'lc-search';

    root.innerHTML = `
      <h3 data-lcs="title"></h3>
      <form class="lc-search-form">
        <input type="search" maxlength="500">
        <button class="lc-button" type="submit">
          <span data-lcs="search"></span>
          <span class="lc-icon"
                aria-hidden="true">⌕</span>
        </button>
      </form>
      <div class="lc-categories"></div>
      <p class="lc-search-status"
         role="status"></p>
      <div class="lc-search-results"></div>
    `;

    const get = s => root.querySelector(s);
    const input = get('input');
    const results = get('.lc-search-results');

    const language = () =>
      win.LidyaI18n?.language?.() === 'az'
        ? 'az' : 'tr';

    for (const key of [
      'all', 'film', 'music', 'entertainment'
    ]) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'lc-button';
      b.dataset.category = key;

      const text = doc.createElement('span');
      text.dataset.lcs = key;

      const icon = doc.createElement('span');
      icon.className = 'lc-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = '›';

      b.append(text, icon);
      b.onclick = () => {
        if (busy || disposed) return;
        category = key;
        render();
      };

      get('.lc-categories').append(b);
    }

    function render() {
      if (disposed) return;

      const t = labels[language()];

      for (const node of root.querySelectorAll(
        '[data-lcs]'
      )) {
        node.textContent = t[node.dataset.lcs];
      }

      input.placeholder = t.placeholder;
      input.setAttribute('aria-label', t.title);

      get('.lc-search-status').textContent =
        t[status] || '';

      get('[type="submit"]').disabled = busy;

      for(const b of results.querySelectorAll(
        '[data-video-select]'
      )){
        b.hidden=!canSelect();
        b.disabled=busy||!canSelect();
      }

      for (const b of root.querySelectorAll(
        '[data-category]'
      )) {
        b.disabled = busy;
        b.setAttribute(
          'aria-pressed',
          String(b.dataset.category === category)
        );
      }
    }

    function addCard(item) {
      const card = doc.createElement('article');
      card.className = 'lc-video-card';

      const image = doc.createElement('img');
      image.src = item.thumbnail;
      image.alt = '';
      image.loading = 'lazy';
      image.referrerPolicy = 'no-referrer';

      const copy = doc.createElement('div');

      const title = doc.createElement('strong');
      title.textContent = item.title;

      const channel = doc.createElement('small');
      channel.textContent = item.channel;

      const duration = doc.createElement('small');
      const n = item.duration_seconds;
      duration.textContent =
        Math.floor(n / 60) + ':' +
        String(n % 60).padStart(2, '0');


      const source = doc.createElement('small');
      source.dataset.lcs = 'source';
      source.className = 'lc-result-source';

      copy.append(title, channel, duration, source);

      const choose=doc.createElement('button');
      choose.type='button';
      choose.className='lc-button lc-video-select';
      choose.dataset.videoSelect=item.video_id;

      const text=doc.createElement('span');
      text.dataset.lcs='select';

      const icon=doc.createElement('span');
      icon.className='lc-icon';
      icon.textContent='▶';
      icon.setAttribute('aria-hidden','true');

      choose.append(text,icon);

      choose.onclick=()=>{
        if(!disposed&&!busy&&isActive()&&canSelect())
          return onSelect(item.video_id);
      };

      copy.append(choose);
      card.append(image, copy);
      results.append(card);
    }

    async function search() {
      if (disposed || busy || !isActive())
        return;

      const roomId = view.current()?.room_id;
      const query = input.value.trim();

      if (!roomId) {
        status = 'offline';
        render();
        return;
      }

      if (query.length < 2 || query.length > 500) {
        status = 'invalid';
        render();
        return;
      }

      const stamp = ++generation;

      busy = true;
      status = 'loading';

      results.replaceChildren();
      render();

      try {
        const response = await view.search(
          query, category, language()
        );

        if (
          disposed ||
          stamp !== generation ||
          !isActive() ||
          view.current()?.room_id !== roomId
        ) return;

        const items = normalizeResults(
          response, roomId
        );

        for (const item of items)
          addCard(item);

        status = items.length
          ? 'ready' : 'empty';

      } catch {
        if (!disposed && stamp === generation)
          status = 'error';

      } finally {
        if (!disposed && stamp === generation) {
          busy = false;
          render();
        }
      }
    }

    get('form').onsubmit = event => {
      event.preventDefault();
      return search();
    };

    mount.append(root);

    win.addEventListener(
      'lidyachat:language-change', render
    );

    render();

    return {
      root, search, render,

      invalidate() {
        generation++;
        busy = false;
        status = 'offline';
        results.replaceChildren();
        render();
      },

      dispose() {
        if (disposed) return;
        disposed = true;
        generation++;

        win.removeEventListener(
          'lidyachat:language-change', render
        );

        root.remove();
      }
    };
  }

  const exported = {
    normalizeResults, createSearch
  };

  if (typeof module !== 'undefined' &&
      module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCinemaSearch = exported;
  }
})();
