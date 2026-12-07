/* LidyaChat approved universal button art V2: display only. */
(()=>{'use strict';
const catalog=window.LidyaButtonCatalog;
if(!catalog||!window.LidyaButtonSupplement)return;
const {designs,labels}=catalog;
const own=(obj,key)=>Object.hasOwn(obj,key);
const pick=id=>own(designs,id)?id:null;
const homeKeys={messages:'messages',explore:'explore',profile:'profile',shop:'shop',vip:'vip',privacy:'privacy','anon-voice':'anon-voice','anon-video':'anon-video',voice:'location-voice',video:'location-video',admin:'admin',family:'family',security:'security',support:'support'};
const homeLabels={'Mesajlar':'messages','Keşfet':'explore','Profilim':'profile','Lidya mağazası':'shop','VIP merkezi':'vip','Gizlilik':'privacy','Anonim Sesli Arama':'anon-voice','Anonim Görüntülü Arama':'anon-video','Konuma Göre Sesli':'location-voice','Konuma Göre Görüntülü':'location-video','Yönetim Merkezi':'admin','Aile':'family','Güvenlik':'security','Destek taleplerim':'support'};
const homeIds={lidyaHomeWheel:'home-wheel',lidyaWelcomePackages:'home-welcome',lidyaWelcomeHistory:'home-welcome-history',lidyaHomeCreateRoom:'home-room-create',lidyaHomeMyRoom:'home-my-room'};
const familyKeys=new Set(['members','chat','invite','applications','manage','donate','leave']);
const roomKeys={info:'home',users:'users',guests:'users',staff:'shield',moderators:'crown',promote:'plus',gifts:'gift',music:'music',report:'shield',adminroomban:'ban',bans:'ban',mutes:'mute',settings:'settings',theme:'image',ludo:'dice',okey101:'tiles',uno:'cards'};
const adminAliases={payments:'admin-topup','welcome-premium':'home-welcome','welcome-wheel':'welcome-wheel','lm-woocommerce':'payments-orders','bayi-ara':'admin-lookup',bayi:'admin-roles',security:'management-command'};
const navKeys={home:'nav-home',messages:'nav-messages',explore:'nav-explore',games:'nav-games',profile:'nav-profile'};
const exact=(obj,key)=>own(obj,key)?obj[key]:null;
function resolve(b){
 if(b.closest('#home')){
  if(exact(homeIds,b.id))return [homeIds[b.id],b.classList.contains('homeMenuItem')?'home':b.id.startsWith('lidyaWelcome')?'welcome':'action'];
  if(b.classList.contains('homeMenuItem')){
   const key=b.classList.contains('eris-admin-menu')?'admin':exact(homeKeys,b.dataset.lmKey)||exact(homeLabels,b.querySelector('strong[data-l10n]')?.dataset.l10n);
   if(key)return ['home-'+key,'home'];
  }
  if(b.hasAttribute('data-room-all'))return ['home-see-all','action'];
 }
 if(b.matches('.app>.nav button[data-lm-nav]'))return [exact(navKeys,b.dataset.lmNav),'nav'];
 if(b.matches('.app>.top button.icon')&&b.getAttribute('data-l10n-aria-label')==='Oda veya kullanıcı ara')return ['home-search','icon'];
 if(b.closest('#profile #erisProfileHub .eph-tabs')){
  if(b.hasAttribute('data-payment-history'))return ['payments-history','profile'];
  if(b.hasAttribute('data-referral-open'))return ['profile-referral','profile'];
  if(b.dataset.tab==='gift-bag')return ['profile-gifts','profile'];
  if(b.dataset.tab==='nobility')return ['nobility-privileges','profile'];
  const key=b.dataset.pngProfile||b.dataset.tab||b.dataset.modernMenu||(b.dataset.accountAction==='switch'?'account':b.dataset.accountAction==='logout'?'logout':null);
  if(key)return ['profile-'+key,'profile'];
 }
 if(b.closest('.eris-admin-overlay')&&b.classList.contains('ea-png-button')&&b.dataset.a){
  const key=b.dataset.a;return [exact(adminAliases,key)||(key.startsWith('lm-')?'management-'+key.slice(3):'admin-'+key),'admin'];
 }
 if(b.closest('.eh-family-shell,.ef4-operations')&&b.classList.contains('ef4-operation-card')){
  if(familyKeys.has(b.dataset.action))return ['family-'+b.dataset.action,'family'];
  if(b.dataset.action==='close')return ['common-delete','family'];
 }
 if(b.closest('#erisRoomSurface')&&b.classList.contains('room-center-item')&&b.dataset.v5){const key=exact(roomKeys,b.dataset.v5);if(key)return ['room-'+key,'room'];}
 if(b.matches('#games .eg-launcher-card[data-game]')&&b.querySelector('.lgm-copy,.eg-lc-title'))return ['games-'+b.dataset.game,'game'];
 // Only explicit first-party localization metadata, never arbitrary displayed text.
 // Do not touch custom icon, avatar, price, media, or compound controls.
 if(!b.children.length&&!b.matches('[data-lidya-dynamic], [aria-pressed], [aria-expanded]')){
  const key=b.getAttribute('data-l10n');const options=key&&exact(labels,key);
  if(options){const common=options.find(id=>id.startsWith('common-'));const id=common||(options.length===1?options[0]:null);if(id&&designs[id].format!=='icon')return [id,'generic'];}
 }
 if(!b.children.length&&/^[×✕✖⌕‹›←→⋯…＋+−−]$/u.test(b.textContent.trim())){const key=b.getAttribute('data-l10n-aria-label');const ids=key&&exact(labels,key);const id=ids?.find?.(x=>designs[x].format==='icon');if(id)return [id,'icon'];}
 return null;
}
function assign(el,key){if(el.getAttribute('data-l10n')!==key)el.setAttribute('data-l10n',key);}
function translateLeaf(el){if(!el||el.children.length||el.hasAttribute('data-lidya-dynamic'))return;const key=el.getAttribute('data-l10n');if(key===null)return;const value=window.LidyaI18n?.t?.(key);if(typeof value==='string'&&el.textContent!==value)el.textContent=value;}
function localizeKnown(b,kind){
 // Game renderer currently resets these static labels when changing theme.
 if(kind==='game')for(const el of b.querySelectorAll('.eg-lc-title[data-l10n],.eg-lc-desc[data-l10n],.eg-lc-play [data-l10n]'))translateLeaf(el);
 // Admin artwork builder creates first-party title/hint nodes without metadata.
 if(kind==='admin')for(const el of b.querySelectorAll('.ea-png-copy>b,.ea-png-copy>small')){
  if(el.children.length||el.hasAttribute('data-lidya-dynamic'))continue;
  const key=el.getAttribute('data-l10n')||el.textContent.trim();if(!key)continue;assign(el,key);translateLeaf(el);
 }
 if(kind==='admin'){
  const title=b.querySelector('.ea-png-copy>b');const key=title?.getAttribute('data-l10n');if(key){if(b.getAttribute('data-l10n-aria-label')!==key)b.setAttribute('data-l10n-aria-label',key);const text=window.LidyaI18n?.t?.(key)||key;if(b.getAttribute('aria-label')!==text)b.setAttribute('aria-label',text);}
 }
 // Home uses canonical data-l10n labels; never replace the source key.
 if(kind==='home'&&b.classList.contains('eris-admin-menu')){for(const el of b.querySelectorAll('.homeMenuCopy>strong,.homeMenuCopy>small')){const value=el.textContent.trim();if(['LidyaChat Yönetim','Güvenlik, destek ve hesap araçları'].includes(value))assign(el,value);}}
 if(kind==='home'||kind==='welcome'||kind==='nav'||kind==='profile')for(const el of b.querySelectorAll('[data-l10n]'))translateLeaf(el);
}

/* V2.1: additional approved plates and icons. No action handlers are changed. */
const supplement=window.LidyaButtonSupplement;
const extraOwn=(o,k)=>o&&typeof k==='string'&&Object.hasOwn(o,k)?o[k]:null;
const iconNames=new Set(supplement.icons);
const iconOnly=b=>!b.hasAttribute('data-lidya-dynamic')&&
 !b.querySelector('img,video,audio,input,canvas,[data-l10n],small,[data-mini-time]')&&
 [...b.children].every(c=>c.matches('svg,[aria-hidden="true"]')&&!c.textContent.trim())&&
 (!b.textContent.trim()||/^[\p{S}\p{P}\s\uFE0F\u200D]+$/u.test(b.textContent.trim()));
function chooseDesign(key,kind){
 const alias=extraOwn(supplement.aliases,key);if(alias&&designs[alias])return alias;
 const list=extraOwn(labels,key)||[];
 return list.find(id=>id.startsWith('common-')&&designs[id].format!=='icon')||
 (list.length===1?list[0]:null)||list.find(id=>designs[id].format!=='icon')||null;
}
const LG23_GAME_IDS=new Set(["wheel","crash","blackjack","slot","horse_race","vault","chess","dede","seker","balikci","prenses","dogparty","candy","kovboy","bastet","altin","kure","firavun","aztek","ares"]);
function resolveExtended(b){
 if(b.id==='lidyaGlobalBag'||
    b.id==='lidyaHomeSearch')return null;
 if(b.matches('#games .eg-launcher-card[data-game][data-lg23]')&&LG23_GAME_IDS.has(b.dataset.game))return null;
 const old=resolve(b);
 if(old&&pick(old[0]))return {id:old[0],kind:old[1],extra:old[1]==='generic',textNode:old[1]==='generic'?b:null};
 // Known semantic controls, including buttons created after the initial page load.
 if(b.matches('#home #lidyaHomeCreateRoom,#home #lidyaHomeMyRoom'))return null;
 if(b.matches('#erisRoomSurface button[data-room-png]')&&iconOnly(b)){
  const k=b.dataset.roomPng;const id='room-'+k;
  if(pick(id))return {id,kind:'icon',extra:true,motif:extraOwn(supplement.motifs,id)};
 }
 // Existing localization metadata is the authority. User names, prices, media, dynamic values are not guessed.
 const key=b.getAttribute('data-l10n');
 const aria=b.getAttribute('data-l10n-aria-label')||b.getAttribute('aria-label');
 const matches=aria?Object.keys(supplement.aria).filter(k=>window.LidyaI18n?.t?.(k)===aria):[];
 const mappedMotifs=new Set(matches.map(k=>supplement.aria[k]));
 const motif=extraOwn(supplement.aria,aria)||(mappedMotifs.size===1?[...mappedMotifs][0]:null);
 if(motif&&iconNames.has(motif)&&iconOnly(b)){
  return {id:'common-close',kind:'icon',extra:true,motif};
 }
 if(b.hasAttribute('data-lidya-dynamic')||b.querySelector('img,video,audio,canvas,input,select'))return null;
 // Only leaf buttons, or a single explicitly localized text wrapper plus decorative SVG.
 const leaf=!b.children.length?b:null;
 const wrappers=[...b.children].filter(c=>c.hasAttribute('data-l10n')&&!c.children.length);
 const wrapper=wrappers.length===1&&[...b.children].every(c=>c===wrappers[0]||c.matches('svg[aria-hidden="true"],[aria-hidden="true"]')&&!c.querySelector('[data-l10n],img'))&&
  [...b.childNodes].every(n=>n.nodeType!==3||!n.textContent.trim())?wrappers[0]:null;
 const textNode=leaf||wrapper;
 const canonical=textNode?.getAttribute('data-l10n');
 if(!canonical||textNode.hasAttribute('data-lidya-dynamic'))return null;
 const id=chooseDesign(canonical);
 if(id&&pick(id))return {id,kind:'generic',extra:true,motif:extraOwn(supplement.motifs,id),textNode};
 // Only literal labels identified in entry-referenced source audit, not arbitrary metadata.
 if(supplement.auditKeys.includes(canonical))return {id:'common-primary',kind:'generic',extra:true,motif:'none',textNode};
 return null;
}
function extraMark(b,c){
 for(const [k,v] of Object.entries({lubFormat:c?c.kind==='icon'?'icon':c.kind==='nav'?'nav':c.extra?(c.kind==='generic'&&b.matches('[role="tab"],[aria-selected]')?'tab':'action'):designs[c.id].format:null,lubMotif:c?(c.motif||extraOwn(supplement.motifs,c.id)||'none'):null,lubExtra:c?.extra?'1':null})){
  if(v===null){if(b.dataset[k]!==undefined)delete b.dataset[k];}else if(b.dataset[k]!==v)b.dataset[k]=v;
 }
 // Purely decorative background; leave actual accessible text and button node in place.
 if(c?.textNode)translateLeaf(c.textNode);
}

function decorate(b){
 if(!b.isConnected||b.tagName!=='BUTTON')return;
 const candidate=resolveExtended(b);const id=candidate&&pick(candidate.id);
 extraMark(b,id?candidate:null);
 if(!id){if(b.hasAttribute('data-lub-art')){b.removeAttribute('data-lub-art');b.removeAttribute('data-lub-kind');}return;}
 const kind=candidate.kind;if(b.dataset.lubArt!==id)b.dataset.lubArt=id;if(b.dataset.lubKind!==kind)b.dataset.lubKind=kind;
 localizeKnown(b,kind);
 if(kind==='generic'&&!b.children.length)translateLeaf(b);
}
function scan(root=document){if(root.nodeType===1){if(root.matches('button'))decorate(root);else{const parent=root.closest('button');if(parent)decorate(parent);}}for(const b of root.querySelectorAll?.('button')||[])decorate(b);}
const pending=new Set();let scheduled=false;
function queue(root){if(!root)return;pending.add(root);if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;const jobs=[...pending];pending.clear();if(jobs.includes(document))scan();else jobs.forEach(scan);});}
function start(){scan();new MutationObserver(records=>{for(const record of records){if(record.type==='attributes'){queue(record.target.closest?.('button'));continue;}const parent=record.target.nodeType===1?record.target.closest('button'):null;if(parent)queue(parent);for(const node of record.addedNodes){if(node.nodeType===1)queue(node);}}}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-l10n','data-lm-key','data-lm-nav','data-png-profile','data-tab','data-modern-menu','data-account-action','data-referral-open','data-payment-history','data-a','data-action','data-game','data-lg23','data-v5','class','data-room-png','data-l10n-aria-label','aria-label','aria-pressed','aria-selected','aria-expanded','data-lidya-dynamic']});}
for(const event of ['erischat:theme','lidyachat:language-change','languagechange'])window.addEventListener(event,()=>queue(document));
window.LidyaButtonArt=Object.freeze({refresh:()=>scan(),coverage:()=>({mapped:document.querySelectorAll('button[data-lub-art]').length,total:document.querySelectorAll('button').length,unmapped:[...document.querySelectorAll('button:not([data-lub-art])')].map(b=>({id:b.id||'',key:b.getAttribute('data-l10n')||b.getAttribute('data-l10n-aria-label')||'',className:typeof b.className==='string'?b.className:''}))})});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
