(() => {
  'use strict';

  const labels = {
    tr: {
      title:'DJ Yönetimi',
      owner:'Oda sahibi',
      moderator:'Oda moderatörü',
      dj:'DJ',
      viewer:'İzleyici',
      select:'Çevrimiçi kullanıcı seç',
      assign:'DJ olarak ata',
      revoke:'DJ yetkisini kaldır',
      refresh:'Yetkileri yenile',
      none:'DJ atanmadı',
      active:'Aktif DJ',
      loading:'Yetkiler doğrulanıyor…',
      success:'DJ yetkisi güncellendi',
      error:'DJ işlemi tamamlanamadı'
    },
    az: {
      title:'DJ idarəetməsi',
      owner:'Otaq sahibi',
      moderator:'Otaq moderatoru',
      dj:'DJ',
      viewer:'İzləyici',
      select:'Onlayn istifadəçi seç',
      assign:'DJ təyin et',
      revoke:'DJ səlahiyyətini ləğv et',
      refresh:'Səlahiyyətləri yenilə',
      none:'DJ təyin edilməyib',
      active:'Aktiv DJ',
      loading:'Səlahiyyətlər yoxlanılır…',
      success:'DJ səlahiyyəti yeniləndi',
      error:'DJ əməliyyatı tamamlanmadı'
    }
  };

  function normalizeRoles(v, roomId) {
    const shared = v &&
      Object.prototype.hasOwnProperty.call(
        v, 'is_moderator'
      );

    if (
      !v || v.room_id !== roomId ||
      typeof v.owner_id !== 'string' ||
      !v.owner_id ||
      !['is_owner','is_dj','can_control',
        'can_assign_dj'].every(
          k => typeof v[k] === 'boolean'
        ) ||
      (shared &&
        typeof v.is_moderator !== 'boolean') ||
      v.can_control !== (
        v.is_owner ||
        (shared ? v.is_moderator : v.is_dj)
      ) ||
      v.can_assign_dj !== v.is_owner ||
      !(v.dj_user_id === null ||
        typeof v.dj_user_id === 'string')
    ) throw new Error('cinema_invalid_roles');

    return Object.freeze({...v});
  }

  function normalizeMembers(rows, ownerId) {
    if (!Array.isArray(rows)) return [];

    const seen = new Set();

    return rows.filter(row => {
      const id = row?.user_id;

      if (
        typeof id !== 'string' ||
        !id || id.length > 64 ||
        id === ownerId || seen.has(id) ||
        row.ghost === true
      ) return false;

      seen.add(id);
      return true;
    }).map(row => ({
      id:row.user_id,
      name:typeof row.nickname === 'string'
        ? row.nickname.slice(0,250)
        : row.user_id
    }));
  }

  function createDJ({
    mount,view,win,doc,isActive,
    onlineMembers=id=>win.ErisRoom.onlineMembers(id),
    onChange=()=>{}
  }) {
    let disposed=false, busy=false;
    let generation=0, context=null;
    let role=null, members=[];
    let status='', lastRefresh=0;

    const root=doc.createElement('section');
    root.className='lc-dj';

    root.innerHTML=`
      <h3 data-lcd="title"></h3>
      <p class="lc-dj-role"></p>
      <p class="lc-dj-current"></p>
      <div class="lc-dj-owner" hidden>
        <select></select>
        <button type="button" class="lc-button" data-dj="assign">
          <span data-lcd="assign"></span>
          <span class="lc-icon" aria-hidden="true">＋</span>
        </button>
        <button type="button" class="lc-button" data-dj="revoke">
          <span data-lcd="revoke"></span>
          <span class="lc-icon" aria-hidden="true">×</span>
        </button>
      </div>
      <button type="button" class="lc-button" data-dj="refresh">
        <span data-lcd="refresh"></span>
        <span class="lc-icon" aria-hidden="true">↻</span>
      </button>
      <p class="lc-dj-status" role="status"></p>
    `;

    const get=s=>root.querySelector(s);
    const select=get('select');

    function key(state) {
      return state?.room_id && state?.activation_epoch
        ? JSON.stringify([
            state.room_id,state.activation_epoch
          ])
        : null;
    }

    function valid() {
      return !disposed && isActive() &&
        context!==null &&
        context===key(view.current());
    }

    function render() {
      if(disposed)return;

      const t=labels[
        win.LidyaI18n?.language?.()==='az'?'az':'tr'
      ];

      root.querySelectorAll('[data-lcd]').forEach(
        node=>node.textContent=t[node.dataset.lcd]
      );

      get('.lc-dj-role').textContent=role
        ? t[role.is_owner?'owner':
          role.is_moderator?'moderator':
          role.is_dj?'dj':'viewer']
        : '';

      const current=members.find(
        m=>m.id===role?.dj_user_id
      );

      get('.lc-dj-current').textContent=!role?''
        : role.dj_user_id
          ? t.active+(current?': '+current.name:'')
          : t.none;

      const owner=valid() &&
        role?.can_assign_dj===true;

      get('.lc-dj-owner').hidden=!owner;

      const selected=select.value;

      select.replaceChildren();

      const first=doc.createElement('option');
      first.value='';
      first.textContent=t.select;
      select.append(first);
      select.setAttribute('aria-label',t.select);

      for(const row of members){
        const opt=doc.createElement('option');
        opt.value=row.id;
        opt.textContent=row.name;
        select.append(opt);
      }

      select.value=members.some(m=>m.id===selected)
        ?selected:'';

      select.disabled=busy||!owner;

      get('[data-dj="assign"]').disabled=
        busy||!owner||!select.value;

      get('[data-dj="revoke"]').disabled=
        busy||!owner||!role?.dj_user_id;

      get('[data-dj="refresh"]').disabled=
        busy||!valid();

      get('.lc-dj-status').textContent=t[status]||'';
      try{onChange()}catch{}
    }

    function invalidate() {
      generation++;
      context=null;
      role=null;
      members=[];
      busy=false;
      status='';
      lastRefresh=0;
      render();
    }

    async function refresh() {
      if(!valid()||busy)return;

      const stamp=generation;
      const roomId=view.current().room_id;

      busy=true;
      role=null;
      status='loading';
      render();

      try{
        const next=normalizeRoles(
          await view.roles(),roomId
        );

        if(stamp!==generation||!valid())return;

        role=next;
        members=[];

        if(next.can_assign_dj){
          const rows=await onlineMembers(roomId);

          if(stamp!==generation||!valid())return;

          members=normalizeMembers(
            rows,next.owner_id
          );
        }

        lastRefresh=Date.now();
        status='';
      }catch{
        if(stamp===generation){
          role=null;
          members=[];
          status='error';
        }
      }finally{
        if(stamp===generation){
          busy=false;
          render();
        }
      }
    }

    function sync(state) {
      const next=key(state);

      if(!next){
        invalidate();
        return;
      }

      if(next!==context){
        invalidate();
        context=next;
        return refresh();
      }

      if(Date.now()-lastRefresh>=15000)
        return refresh();
    }

    async function assign(uid) {
      if(!valid()||busy||!role?.can_assign_dj)
        return false;

      if(uid!==null &&
         !members.some(m=>m.id===uid))
        return false;

      const stamp=generation;
      busy=true;
      render();

      let success=false;

      try{
        await view.setDJ(uid);
        success=true;
      }catch{}

      if(stamp!==generation||!valid())
        return false;

      busy=false;
      await refresh();

      if(stamp!==generation||!valid())
        return false;

      status=success&&role?'success':'error';
      render();

      return success&&!!role;
    }

    select.onchange=render;

    get('[data-dj="assign"]').onclick=
      ()=>assign(select.value);

    get('[data-dj="revoke"]').onclick=
      ()=>assign(null);

    get('[data-dj="refresh"]').onclick=refresh;

    mount.append(root);

    win.addEventListener(
      'lidyachat:language-change',render
    );

    render();

    return {
      root,sync,refresh,invalidate,

      canControl:()=>valid()&&!busy&&
        role?.can_control===true,

      dispose(){
        if(disposed)return;

        disposed=true;
        generation++;
        role=null;

        win.removeEventListener(
          'lidyachat:language-change',render
        );

        root.remove();
      }
    };
  }

  const exported={
    normalizeRoles,normalizeMembers,createDJ
  };

  if(typeof module!=='undefined'&&module.exports){
    module.exports=exported;
  }else{
    window.LidyaCinemaDJ=exported;
  }
})();
