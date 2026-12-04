/* ErisChat cosmetics integration layer. */
(() => {
  'use strict';
  const API = () => window.ERIS_API || 'https://erischat-api-production.up.railway.app/v1';
  const token = () => localStorage.getItem('erischat_access_token') || localStorage.getItem('erischat.accessToken.v1') || localStorage.getItem('token') || '';
  const api = async (path, options = {}) => {
    const headers = new Headers(options.headers || {});
    headers.set('Accept', 'application/json');
    if (options.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    const value = token();
    if (value) headers.set('Authorization', `Bearer ${value}`);
    const response = await fetch(`${API()}${path}`, {...options, headers});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || `HTTP ${response.status}`);
    return data;
  };
  const state = {catalog: [], wallpapers: [], owned: [], user: null, prices: {standard: 1000, vip: 5000}};
  const list = value => Array.isArray(value) ? value : value?.items || value?.cosmetics || value?.data || [];
  const emit = () => window.dispatchEvent(new CustomEvent('erischat:cosmetics-updated', {detail: state}));

  // The new avatar and wallpaper collection lives at the repository root.
  // Frames and earlier non-replaced assets live under Gereken_icerikler.
  const premiumAssets = new Set(["shop-expansion/bubble-female-01.svg", "shop-expansion/bubble-female-02.svg", "shop-expansion/bubble-female-03.svg", "shop-expansion/bubble-female-04.svg", "shop-expansion/bubble-female-05.svg", "shop-expansion/bubble-female-08.svg", "shop-expansion/entrance-female-01.svg", "shop-expansion/entrance-female-02.svg", "shop-expansion/entrance-female-03.svg", "shop-expansion/entrance-female-04.svg", "shop-expansion/entrance-female-05.svg", "shop-expansion/entrance-female-08.svg", "shop-expansion/frame-female-01.svg", "shop-expansion/frame-female-02.svg", "shop-expansion/frame-female-03.svg", "shop-expansion/frame-female-04.svg", "shop-expansion/frame-female-07.svg", "shop-expansion/bubble-male-01.svg", "shop-expansion/bubble-male-02.svg", "shop-expansion/bubble-male-03.svg", "shop-expansion/bubble-male-04.svg", "shop-expansion/bubble-male-05.svg", "shop-expansion/bubble-male-08.svg", "shop-expansion/entrance-male-01.svg", "shop-expansion/entrance-male-02.svg", "shop-expansion/entrance-male-03.svg", "shop-expansion/entrance-male-04.svg", "shop-expansion/entrance-male-05.svg", "shop-expansion/entrance-male-07.svg", "shop-expansion/frame-male-02.svg", "shop-expansion/profile-female-01.svg", "shop-expansion/profile-female-02.svg", "shop-expansion/profile-female-03.svg", "shop-expansion/profile-female-04.svg", "shop-expansion/profile-female-05.svg", "shop-expansion/profile-female-08.svg", "shop-expansion/profile-male-01.svg", "shop-expansion/profile-male-02.svg", "shop-expansion/profile-male-03.svg", "shop-expansion/profile-male-04.svg", "shop-expansion/profile-male-08.svg"]);
  const wheelKeyPattern = /^welcome_wheel_(male_(?:bronze|silver|gold|dragon|conqueror)|female_(?:bronze|silver|gold|phoenix|empress))_(frame|bubble|profile|entrance|title)_v1$/;

  const assetUrl = key => {
    if (!key) return '';
    // Welcome identifiers are server-issued keys, not relative shop paths.
    if (typeof key==='string' && key.startsWith('welcome_wheel_')) {
      if (!wheelKeyPattern.test(key)) return '';
      key='welcome-wheel-v3/'+key+'.svg';
    }

    if (typeof key==='string' && key.startsWith('welcome_')) {
      if (!/^welcome_(male|female)_(?:bronze_(?:frame|bubble)|silver_(?:frame|bubble|profile|entrance)|gold_(?:frame|bubble|profile|entrance|title))_v1$/.test(key)) return '';
      key='welcome-premium-v3/'+key+'.svg';
    }
    if (String(key).includes('/role-icons/management-v1/')) return window.ErisStaffIdentity?.asset(key)||key;
    key=window.ErisShopArt?.resolve(key)||key;
    if (/^(https?:|data:|blob:|\/)/.test(key)) return key;
    let clean = String(key).replace(/^\.\//, '');
    clean = window.ErisShopArt?.resolve(clean) || clean;
    clean = window.ErisVIPArt?.resolve(clean) || clean;
    if (premiumAssets.has(clean)) clean = clean.replace('shop-expansion/', 'shop-premium-v2/').replace(/\.svg$/, '.webp');
    if (clean.startsWith('welcome-wheel-v3/')) {
      const match=clean.match(/^welcome-wheel-v3\/([^/]+)\.svg$/);
      if (!match || !wheelKeyPattern.test(match[1])) return '';
    }
    if (!/^(welcome-wheel-v3|welcome-premium-v3|shop-lydia-premium|shop-lydia|shop-premium-v2|Gereken_icerikler|avatarveduvarkağıdı|vip-assets|vip-designs|shop-expansion|relationship-assets|anonymous-assets|fan-levels|hediyesistemi|assets)\//.test(clean)) clean = `Gereken_icerikler/${clean}`;
    const encodedPath = clean.split('/').map(encodeURIComponent).join('/');
    const result = new URL(`./${encodedPath}`, document.baseURI);
    if (/^(?:shop-expansion|shop-premium-v2)\/(?:frame|bubble|entrance|profile|title)-/.test(clean)) result.searchParams.set('v', 'premium720-20261004');
    return result.href;
  };

  async function load() {
    const sessionToken = token();
    if (!sessionToken) return state;
    try {
      const [catalog, owned, user, wallpapers] = await Promise.all([api('/cosmetics'), api('/me/cosmetics'), api('/me'), api('/wallpapers').catch(() => ({items: []}))]);
      if(token() !== sessionToken)return state;
      state.catalog = list(catalog);
      state.wallpapers = list(wallpapers);
      state.owned = list(owned);
      state.user = user;
      state.prices = {
        standard: Number(catalog?.price) || 1000,
        vip: Number(catalog?.vip_price) || 5000,
      };
      emit();
      applyAppearance();
      return state;
    } catch (error) {
      console.warn('[LidyaChat cosmetics] yüklenemedi:', error.message);
      return state;
    }
  }

  async function purchase(cosmeticType, assetKey) {
    const result = await api('/me/cosmetics/purchase', {method:'POST', body:JSON.stringify({cosmetic_type:cosmeticType, asset_key:assetKey})});
    await load();
    return result;
  }

  async function apply(cosmeticType, assetKey) {
    if (['avatar','frame'].includes(cosmeticType) && window.ErisStaffIdentity?.isStaff(state.user||window.ErisAuth?.user)) throw new Error('Yönetim avatarı ve çerçevesi sabittir.');
    const result = await api('/me/cosmetics/apply', {method:'POST', body:JSON.stringify({cosmetic_type:cosmeticType, asset_key:assetKey})});
    await load();
    return result;
  }

  const assetValue = (value, fallback = '') => {
    if (!value) return fallback;
    if (typeof value === 'string') return value;
    return value.url || value.src || value.asset_url || value.path || value.asset_key || fallback;
  };

  function applyAppearance(root = document, user = state.user) {
    if (!user) return;
    const avatarKey = assetValue(user.avatar_asset, '');
    const frameKey = assetValue(user.frame_asset, '');
    const wallpaperKey = assetValue(user.wallpaper_asset, '');
    const superAvatar =
      (window.ErisStaffIdentity?.isStaff(user) ||
       /\/v1\/custom-avatar\/image\/[0-9a-f-]{36}$/.test(
         avatarKey
       ))
      ? null
      : window.LidyaNobilityAppearance?.superAvatar(
          user.nobility
        );

    const avatar = superAvatar || assetUrl(avatarKey);
    const nobilityFrame =
      window.ErisStaffIdentity?.isStaff(user)
      ? null
      : window.LidyaNobilityAppearance?.resolve(
          user.nobility,'frame'
        );

    const frame = window.LidyaNobilityAppearance
      ?.hasEmbeddedFrame?.(user.nobility,superAvatar)
      ? ''
      : nobilityFrame || assetUrl(frameKey);
    const wallpaper = assetUrl(state.wallpapers.find(item => item.key === wallpaperKey)?.asset);
    if (wallpaper) { document.documentElement.style.setProperty('--eris-wallpaper', `url("${wallpaper}")`); document.body.style.backgroundImage = `linear-gradient(#05030aa8,#05030ad9), url("${wallpaper}")`; document.body.style.backgroundSize = 'cover'; document.body.style.backgroundAttachment = 'fixed'; } else { document.documentElement.style.removeProperty('--eris-wallpaper'); document.body.style.backgroundImage = ''; }
    root.querySelectorAll('[data-user-avatar], .profile .face, .user-avatar').forEach(el => {
      window.LidyaNobilityAppearance
        ?.watchKingExpiryFor?.(el,user.nobility,user.id||user.user_id,()=>{
          const normal=assetUrl(avatarKey);

          el.style.backgroundImage=normal
            ? `url("${normal}")` : '';

          el.textContent=normal
            ? '' : (user.avatar||'👤');
        });

      if (!avatar) {el.style.backgroundImage='';el.textContent=typeof user.avatar==='string'?user.avatar:'👤';return;}
      el.style.backgroundImage = `url("${avatar}")`;
      el.style.backgroundSize = 'cover';
      el.style.backgroundPosition = 'center';
      el.style.backgroundRepeat = 'no-repeat';
      el.textContent = '';
    });
    root.querySelectorAll('[data-user-frame], .profile .frameImg, .user-frame').forEach(el => {
      window.LidyaNobilityAppearance
        ?.watchKingExpiryFor?.(el,user.nobility,user.id||user.user_id,()=>{
          const normal=assetUrl(frameKey);

          if(el.tagName==='IMG'){
            if(normal)el.src=normal;
            else el.removeAttribute('src');
            el.hidden=!normal;
          }else{
            el.style.backgroundImage=normal
              ? `url("${normal}")` : '';
          }

          if(!normal){
            el.parentElement?.classList.remove(
              'visual-portrait'
            );
          }
        });

      if (!frame) {if(el.tagName==='IMG'){el.removeAttribute('src');el.hidden=true;}else el.style.backgroundImage='';el.parentElement?.classList.remove('visual-portrait');return;}
      el.hidden=false;
      if (el.tagName === 'IMG') el.src = frame;
      else {
        el.style.backgroundImage = `url("${frame}")`;
        el.style.backgroundSize = 'contain';
        el.style.backgroundPosition = 'center';
        el.style.backgroundRepeat = 'no-repeat';
      }
      el.style.display = '';
    });
  }

  const get = (type, vip = null) => state.catalog.filter(item => item.type === type && (vip === null || Boolean(item.vip) === vip));
  const owned = (type, key) => state.owned.some(item => item.cosmetic_type === type && item.asset_key === key);

  window.ErisChatCosmetics = {load, purchase, apply, state, get, owned, assetUrl, applyAppearance};
  window.addEventListener('erischat:auth', event => {
    if (event.detail?.state === 'ready') load();
  });
  window.addEventListener('erischat:profile', () => load());
  window.addEventListener('erischat:cosmetics-updated', () => applyAppearance());
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load, {once:true});
  else load();
})();

