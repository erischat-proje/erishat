(()=>{
'use strict';
const catalog=window.LidyaArtCatalog;
if(!catalog||!window.LidyaI18n||!window.MutationObserver||!window.URL?.createObjectURL)return;
const base=new URL('./',document.baseURI), ns='http://www.w3.org/2000/svg';
const states=new WeakMap(), aliases=Object.create(null);
for(const [key,entry] of Object.entries(catalog)){
  aliases[key]=key;
  if(entry.azAlias)aliases[entry.azAlias]=key;
}
const lang=()=>window.LidyaI18n.language()==='az'?'az':'tr';
const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
function known(raw){
 if(typeof raw!=='string'||!raw)return null;
 try{
  const u=new URL(raw,base);
  if(u.origin!==base.origin||!['http:','https:'].includes(u.protocol)||u.username||u.password||u.hash||!u.pathname.startsWith(base.pathname))return null;
  const key=decodeURIComponent(u.pathname.slice(base.pathname.length));
  return own(aliases,key)?aliases[key]:null;
 }catch(_){return null;}
}
let running=0;const queue=[], inflight=new Map();
function pump(){while(running<4&&queue.length){running++;const job=queue.shift();job().finally(()=>{running--;pump();});}}
function source(key){
 if(inflight.has(key))return inflight.get(key);
 const p=new Promise((resolve,reject)=>{
  queue.push(async()=>{
   try{
    const url=new URL(key.split('/').map(encodeURIComponent).join('/'),base);
    url.searchParams.set('v','art-elegance-final1');
    const r=await fetch(url.href,{credentials:'same-origin',redirect:'error'});
    if(!r.ok)throw Error('Artwork HTTP '+r.status);
    resolve(await r.text());
   }catch(e){reject(e);}
  });pump();
 });
 inflight.set(key,p);p.then(()=>inflight.delete(key),()=>inflight.delete(key));return p;
}
const family='Noto Serif, Georgia, serif';
let ctx;
function measure(text,size,weight,style,font,spacing){
 try{
  ctx=ctx||document.createElement('canvas').getContext('2d');
  if(!ctx)return 0;
  ctx.font=`${style} ${weight} ${size}px ${font}`;
  return ctx.measureText(text).width+Math.max(0,Array.from(text).length-1)*spacing;
 }catch(_){return 0;}
}
function typography(node,slot,value){
 const a=slot.attributes;
 const size=/^([0-9]+(?:\.[0-9]+)?)(?:px)?$/.exec(a['font-size']||'');
 node.style.fontFamily=family;node.style.fontWeight='600';node.style.fontStyle='italic';
 if(size&&!node.hasAttribute('textLength')){
  const n=Number(size[1]), spacing=parseFloat(a['letter-spacing'])||0;
  const width=measure(slot.key,n,a['font-weight']||'400',a['font-style']||'normal',a['font-family']||'serif',spacing);
  const wanted=measure(value,n,'600','italic',family,spacing);
  if(width>0&&wanted>width){
   const fitted=Math.max(.1,n*width/wanted*.97);
   node.style.fontSize=fitted.toFixed(2)+'px';
   // Preserve the original horizontal text budget even with font fallback.
   node.setAttribute('textLength',width.toFixed(2));node.setAttribute('lengthAdjust','spacingAndGlyphs');
  }
 }
}
function render(raw,key,language){
 const doc=new DOMParser().parseFromString(raw,'image/svg+xml');
 if(doc.querySelector('parsererror')||doc.documentElement.namespaceURI!==ns)throw Error('SVG parse');
 const nodes=Array.from(doc.getElementsByTagNameNS(ns,'text')), slots=catalog[key].slots;
 if(nodes.length!==slots.length)throw Error('Artwork slot count changed');
 for(let i=0;i<nodes.length;i++){
  const node=nodes[i],slot=slots[i];
  if(node.children.length||node.textContent!==slot.key||Object.entries(slot.attributes).some(([k,v])=>node.getAttribute(k)!==v))throw Error('Artwork slot changed');
  const value=language==='az'?(typeof slot.az==='string'?slot.az:slot.key):slot.key;
  // Text-only assignment, never HTML or a user-supplied translation.
  node.textContent=value;typography(node,slot,value);
 }
 return new Blob([new XMLSerializer().serializeToString(doc)],{type:'image/svg+xml;charset=utf-8'});
}
function dispose(img,state,restore){
 states.delete(img);
 if(state.output){
  if(restore&&img.getAttribute('src')===state.output)img.setAttribute('src',state.raw);
  URL.revokeObjectURL(state.output);
 }
}
function update(img){
 if(!img.isConnected)return;
 let raw=img.getAttribute('src'),state=states.get(img);
 if(state&&raw!==state.raw&&raw!==state.output){dispose(img,state,false);state=null;}
 if(img.hasAttribute('srcset')||img.closest('picture')){if(state)dispose(img,state,true);return;}
 if(state)raw=state.raw;
 const key=known(raw);if(!key)return;
 const language=lang();if(state?.language===language)return;
 if(!state){state={raw,output:null,language:null,version:0};states.set(img,state);}
 state.language=language;const version=++state.version;
 // Keep the original asset available during load or failure.
 if(state.output){img.setAttribute('src',state.raw);URL.revokeObjectURL(state.output);state.output=null;}
 source(key).then(svg=>{
  if(states.get(img)!==state||version!==state.version||!img.isConnected||img.getAttribute('src')!==state.raw)return;
  const blob=render(svg,key,language),url=URL.createObjectURL(blob);
  if(states.get(img)!==state||version!==state.version){URL.revokeObjectURL(url);return;}
  state.output=url;img.setAttribute('src',url);
 }).catch(()=>{/* Original source remains visible; never blank the asset. */});
}
function visit(root,fn){if(root.nodeType===1&&root.matches('img'))fn(root);root.querySelectorAll?.('img').forEach(fn);}
function refresh(){visit(document,update);}
function start(){
 if(!document.body)return;
 new MutationObserver(records=>{
  for(const r of records){
   if(r.type==='attributes'){if(r.target.matches('img'))update(r.target);continue;}
   for(const n of r.removedNodes)visit(n,img=>{const s=states.get(img);if(s&&!img.isConnected)dispose(img,s,true);});
   for(const n of r.addedNodes)visit(n,update);
  }
 }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['src','srcset']});
 window.addEventListener('lidyachat:language-change',refresh);
 window.addEventListener('languagechange',refresh);
 // A WebView with blob images disabled must keep the normal asset visible.
 document.addEventListener('error',e=>{const img=e.target,s=states.get(img);if(s?.output&&img.getAttribute('src')===s.output){const old=s.output;s.output=null;img.setAttribute('src',s.raw);URL.revokeObjectURL(old);}},true);
 refresh();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
