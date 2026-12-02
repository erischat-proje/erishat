/* ErisChat room-specific ban management bridge. */
(() => {
  const banTr=key=>window.LidyaI18n?.t(key)??key;
  function banText(node,key,args=[],attr='textContent'){
    if(!node)return;
    if(window.LidyaI18n?.bindText){window.LidyaI18n.bindText(node,key,args,attr);return;}
    const value=banTr(key).replace(/[{]([0-9]+)[}]/g,(_,i)=>{
      const arg=args[Number(i)];return String((typeof arg==='function'?arg():arg)??'');
    });
    if(attr==='textContent')node.textContent=value;else node.setAttribute(attr,value);
  }
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const toast = message => typeof window.toast === 'function' ? window.toast(banTr(message)) : console.warn(banTr(message));

  function ensurePanel() {
    let panel = document.getElementById('erischatBanPanel');
    if (panel) return panel;
    panel = document.createElement('div');
    panel.id = 'erischatBanPanel';
    panel.setAttribute('role','dialog');
    panel.setAttribute('aria-modal','true');
    panel.style.cssText = "position:fixed;inset:0;z-index:180;background:var(--ui-overlay);display:none;align-items:flex-end;";
    panel.innerHTML = "<div style=\"width:min(520px,100%);max-height:82vh;overflow:auto;background:var(--ui-panel);border:1px solid var(--ui-line);border-radius:26px 26px 0 0;padding:16px;color:var(--ui-ink)\"><div style=\"display:flex;align-items:center;justify-content:space-between;gap:10px\"><div><b style=\"font-size:16px\" data-l10n=\"🚫 Oda’dan Atılanlar\">🚫 Oda’dan Atılanlar</b><div id=\"erischatBanStatus\" style=\"font-size:9px;color:var(--ui-ink);margin-top:4px\">Oda bazlı engelleme listesi</div></div><button id=\"erischatBanClose\" style=\"border:0;background:color-mix(in srgb, var(--ui-panel) 4%, transparent);color:var(--ui-ink);width:35px;height:35px;border-radius:11px\">✕</button></div><div id=\"erischatBanList\" style=\"display:grid;gap:8px;margin-top:14px\"></div></div>";
    document.body.appendChild(panel);window.LidyaI18n?.apply(panel);banText(panel.querySelector('#erischatBanStatus'),'Oda bazlı engelleme listesi');banText(panel.querySelector('#erischatBanClose'),'Kapat',[],'aria-label');
    banText(panel.querySelector('#erischatBanClose'),'Kapat',[],'title');
    banText(panel,'🚫 Oda’dan Atılanlar',[],'aria-label');
    panel.querySelector('#erischatBanClose').onclick = () => { panel.style.display = 'none'; };
    panel.addEventListener('click', event => { if (event.target === panel) panel.style.display = 'none'; });
    return panel;
  }

  async function openRoomBanManager(roomId) {
    if (!roomId || !window.ErisRoom || typeof window.ErisRoom.bans !== 'function') {
      toast('Oda ban sistemi henüz hazır değil.');
      return;
    }
    const panel = ensurePanel();
    const list = panel.querySelector('#erischatBanList');
    const status = panel.querySelector('#erischatBanStatus');
    panel.style.display = 'flex';
    banText(status,'Liste yükleniyor…');
    list.innerHTML = "<div style=\"padding:16px;text-align:center;color:var(--ui-ink);font-size:10px\" data-l10n=\"Liste yükleniyor…\">Liste yükleniyor…</div>";window.LidyaI18n?.apply(list);
    try {
      const data = await window.ErisRoom.bans(roomId);
      const bans = Array.isArray(data) ? data : (data.bans || data.items || []);
      let remaining=bans.length;banText(status,'{0} kullanıcı bu odaya giremiyor',[remaining]);
      if (!bans.length) {
        list.innerHTML = "<div style=\"padding:16px;text-align:center;color:var(--ui-ink);font-size:10px\" data-l10n=\"Bu odada atılan kullanıcı yok.\">Bu odada atılan kullanıcı yok.</div>";window.LidyaI18n?.apply(list);
        return;
      }
      list.innerHTML = '';
      bans.forEach(item => {
        const userId = item.user_id || item.id;
        const displayName = item.display_name || item.nickname || item.public_id || userId;
        const row = document.createElement('div');
        row.style.cssText = "display:flex;align-items:center;gap:10px;padding:11px;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 2%, transparent);border-radius:15px;";
        row.innerHTML = `<div style="width:38px;height:38px;border-radius:12px;display:grid;place-items:center;background:color-mix(in srgb, var(--ui-danger-bg) 9%, transparent)">🚫</div><div style="flex:1;min-width:0"><b style="font-size:10px">${esc(displayName)}</b><small style="display:block;color:var(--ui-ink);font-size:8px;margin-top:3px">${esc(userId)}</small></div><button data-user="${esc(userId)}" style="border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-danger-bg) 7%, transparent);color:var(--ui-danger);border-radius:10px;padding:8px 10px;font-size:9px">Yasağı kaldır</button>`;
        banText(row.querySelector('button'),'Yasağı kaldır');
        row.querySelector('button').onclick = async () => {
          const button = row.querySelector('button');
          button.disabled = true;
          try {
            await window.ErisRoom.unban(roomId, userId);
            row.remove();
            remaining=Math.max(0,remaining-1);banText(status,'{0} kullanıcı bu odaya giremiyor',[remaining]);
            toast('Kullanıcının oda yasağı kaldırıldı.');
          } catch (error) {
            button.disabled = false;
            toast(error?.message || 'Yasak kaldırılamadı.');
          }
        };
        list.appendChild(row);
      });
    } catch (error) {
      list.innerHTML = "<div style=\"padding:16px;text-align:center;color:var(--ui-danger);font-size:10px\" data-l10n=\"Atılanlar listesi alınamadı.\">Atılanlar listesi alınamadı.</div>";window.LidyaI18n?.apply(list);
      banText(status,'Liste alınamadı');
      console.warn('[LidyaChat] ban list unavailable', error);
    }
  }

  window.openRoomBanManager = openRoomBanManager;
  window.dispatchEvent(new CustomEvent('erischat:room-ban-ui-ready'));
})();
