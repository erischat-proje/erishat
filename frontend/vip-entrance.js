/* Twelve original motion scenes. Live events come only from the room socket. */
(() => {
  'use strict';
  const queue=[],seen=new Set();let active=null,epoch=0,pumping=false;
  let shopThemes={};const shopReady=fetch(new URL('shop-lydia/entrances.json?v=lydia-shop-20261011',document.currentScript.src),{signal:AbortSignal.timeout(8000)}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(x=>{shopThemes=x}).catch(()=>{});
  const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
  const asset=key=>window.ErisChatCosmetics?.assetUrl?.(key)||key;
  function finish(){if(!active)return;const a=active;active=null;clearTimeout(a.timer);clearTimeout(a.loadTimer);cancelAnimationFrame(a.raf);a.el.remove();a.resolve();}
  function clear(){epoch++;
    window.LidyaNobilityEntrance?.close?.();pumping=false;queue.length=0;finish();window.ErisRelationshipEntrance?.clear?.();}
  function paint(canvas,theme,duration,holder){
    const c=canvas.getContext('2d');if(!c)return;
    const w=Math.min(innerWidth,900),h=Math.min(innerHeight,1100),ratio=Math.min(devicePixelRatio||1,1.5);
    canvas.width=w*ratio;canvas.height=h*ratio;c.scale(ratio,ratio);
    const start=performance.now(),count=Math.min(88,26+theme.level*5);
    const particles=Array.from({length:count},(_,i)=>({a:i/count*Math.PI*2,r:.2+(i*37%101)/140,s:2+i%4,offset:i*.037}));
    function frame(now){
      if(active!==holder)return;const t=(now-start)/1000,p=t/(duration/1000);c.clearRect(0,0,w,h);
      const alpha=Math.min(1,p*6,(1-p)*5);if(alpha<=0&&p>=1)return;
      c.globalAlpha=Math.max(0,alpha);const cx=w/2,cy=h*.42,radius=Math.min(w*.43,h*.3),mode=theme.motion;
      for(let i=0;i<particles.length;i++){
        const z=particles[i],a=z.a+t*(mode==='comet'?1.7:.35),r=radius*z.r;let x=cx+Math.cos(a)*r,y=cy+Math.sin(a)*r*.6;
        if(mode==='crystal'||mode==='prism'){x=cx+Math.cos(z.a)*r*(.4+p*1.4);y=cy+Math.sin(z.a)*r*(.4+p*1.4);}
        if(mode==='moon'){x=cx+Math.cos(a)*radius*.85;y=cy+Math.sin(a)*radius*.7;}
        if(mode==='laurel'){x=cx+(i%2?1:-1)*Math.sin(p*Math.PI)*radius*(.5+z.r*.45);y=cy+((i/count)-.5)*radius*1.6;}
        if(mode==='phoenix'){x=cx+(i%2?1:-1)*r*(.5+Math.sin(t)*.2);y=cy-r*Math.sin(p*Math.PI)*1.2+Math.sin(a)*20;}
        if(mode==='rose'||mode==='iris'){x=cx+Math.sin(a)*r;y=cy-radius*.6+((t*50+i*17)%(radius*1.5));}
        if(mode==='flame'){x=cx+Math.sin(a*3+t)*r*.7;y=cy+radius*.5-((t*100+i*23)%(radius*1.6));}
        if(mode==='sun'){x=cx+Math.cos(z.a)*r*(.5+p);y=cy+Math.sin(z.a)*r*(.5+p);}
        if(mode==='eclipse'){x=cx+Math.cos(a)*radius*.9;y=cy+Math.sin(a)*radius*.9;}
        if(mode==='imperial'){x=cx+Math.sin(a)*r*1.1;y=cy+Math.cos(a*2)*r*.55-Math.sin(p*Math.PI)*25;}
        c.save();c.translate(x,y);c.rotate(a);c.fillStyle=i%3?theme.color:theme.metal;c.shadowColor=theme.color;c.shadowBlur=i%4===0?10:0;c.globalAlpha=Math.max(0,alpha)*(.3+.7*Math.abs(Math.sin(t+z.offset)));
        if(String(mode||'').startsWith('lydia-')){c.fillStyle=theme.metal;if(mode==='lydia-seal'||mode==='lydia-coin'){c.beginPath();c.arc(0,0,z.s*2.2,0,Math.PI*2);c.fill();c.strokeStyle=theme.color;c.lineWidth=1;c.beginPath();c.arc(0,0,z.s*1.4,0,Math.PI*2);c.stroke()}else{for(let leaf=0;leaf<3;leaf++){c.save();c.rotate((leaf-1)*.6);c.beginPath();c.ellipse(0,-z.s,z.s*.75,z.s*2.3,0,0,Math.PI*2);c.fill();c.restore()}}c.restore();continue;}
        c.beginPath();
        if(['rose','iris','laurel'].includes(mode)){c.ellipse(0,0,z.s,z.s*2.4,.4,0,Math.PI*2);}
        else if(mode==='sun'||mode==='phoenix'||mode==='comet'){c.moveTo(-z.s*5,0);c.lineTo(z.s,1);c.lineTo(z.s,-1);}
        else{c.moveTo(0,-z.s*1.8);c.lineTo(z.s,0);c.lineTo(0,z.s*1.8);c.lineTo(-z.s,0);}c.closePath();c.fill();c.restore();
      }
      if(['moon','eclipse','imperial','sun'].includes(mode)){
        c.globalAlpha=Math.max(0,alpha)*.45;c.strokeStyle=theme.metal;c.lineWidth=1.5;c.beginPath();c.arc(cx,cy,radius*.8,-t*.25,Math.PI*1.7-t*.25);c.stroke();
      }
      c.globalAlpha=1;holder.raf=requestAnimationFrame(frame);
    }
    holder.raf=requestAnimationFrame(frame);
  }
  function play(d,theme){return new Promise(resolve=>{
    const el=document.createElement('section');el.className='eris-vip-entrance';el.dataset.motion=theme.motion;el.dataset.level=String(theme.level);el.dataset.preview=String(!!d.preview);if(d.shop_entry)el.dataset.shop="true";
    el.style.setProperty('--entry-accent',theme.color);el.style.setProperty('--entry-metal',theme.metal);el.style.setProperty('--entry-duration',theme.duration+'ms');
    el.dataset.userId=String(d.user_id||'');
    el.setAttribute('aria-live','polite');el.setAttribute('aria-label',theme.level?'VIP '+theme.level+' oda girişi':'Normal oda girişi');
    const canvas=document.createElement('canvas');canvas.setAttribute('aria-hidden','true');el.append(canvas);
    const stage=document.createElement('div');stage.className='eris-vip-entry-stage';el.append(stage);
    const banner=document.createElement('div');banner.className='eris-vip-entry-banner';stage.append(banner);
    const artwork=document.createElement('img');artwork.className='eris-vip-entry-frame';artwork.alt='';banner.append(artwork);
    const content=document.createElement('div');content.className='eris-vip-entry-content';banner.append(content);
    const portrait=document.createElement('span');portrait.className='eris-vip-entry-portrait';
    const face=document.createElement('span');face.className='eris-vip-entry-face';portrait.append(face);
    if(d.avatar_asset){const image=document.createElement('img');image.src=asset(d.avatar_asset);image.alt='';image.onerror=()=>{face.textContent=d.avatar||'👤'};face.append(image)}else face.textContent=d.avatar||'👤';
    if(d.frame_asset){const frame=document.createElement('img');frame.className='eris-vip-entry-avatar-frame';frame.src=asset(d.frame_asset);frame.alt='';frame.onerror=()=>{frame.remove();portrait.classList.remove('has-frame')};portrait.append(frame);portrait.classList.add('has-frame')}
    content.append(portrait);
    const identity=document.createElement('div');identity.className='eris-vip-entry-identity';
    const tag=document.createElement('small');tag.textContent=(theme.level?'VIP '+theme.level+' · ':'')+theme.name;
    const name=document.createElement('strong');name.textContent=String(d.nickname||'Kullanıcı').slice(0,120);window.ErisRoleBadges?.bind(name,d.preview?window.ErisAuth?.user:d.user_id);
    const note=document.createElement('span');note.textContent=d.preview?'Oda girişi önizlemesi':'Odaya katıldı';identity.append(tag,name,note);content.append(identity);
    const layout=d.shop_entry&&window.ErisLidyaPremium?.describe(d.shop_entry);
    if(layout?.avatar&&layout?.name_box){
      el.dataset.premium='true';banner.dataset.measured='true';banner.style.aspectRatio=layout.width+'/'+layout.height;
      content.style.cssText='position:absolute;inset:0;display:block';
      const a=layout.avatar,box=layout.name_box,diameter=a.diameter*layout.height/layout.width;
      portrait.style.cssText='position:absolute;left:'+((a.x-diameter/2)*100)+'%;top:'+((a.y-a.diameter/2)*100)+'%;width:'+(diameter*100)+'%;height:auto;max-height:none';
      identity.style.cssText='position:absolute;left:'+(box.x*100)+'%;top:'+(box.y*100)+'%;width:'+(box.width*100)+'%;height:'+(box.height*100)+'%;display:flex;flex-direction:column;justify-content:center;gap:2px;overflow:hidden';
      tag.hidden=true;note.hidden=true;name.title=name.textContent;
    }
    window.ErisVIPPrivileges?.entry(el,d);
    if(d.preview||d.vip_benefits?.cinematic){const close=document.createElement('button');close.type='button';close.className='eris-vip-entry-dismiss';close.textContent=d.preview?'Önizlemeyi kapat ×':'Geç ×';close.onclick=finish;stage.append(close);el.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();finish()}})}
    const holder={el,resolve,timer:null,loadTimer:null,raf:null,started:false};active=holder;
    function start(){if(active!==holder||holder.started)return;holder.started=true;clearTimeout(holder.loadTimer);document.body.append(el);if(!reduced())paint(canvas,theme,theme.duration,holder);holder.timer=setTimeout(finish,reduced()?2200:theme.duration)}
    artwork.onload=()=>{if(active!==holder)return;banner.classList.add('has-art');start()};
    artwork.onerror=()=>{if(active!==holder)return;if(theme.still&&artwork.src!==theme.still){artwork.src=theme.still;return}artwork.hidden=true;start()};
    holder.loadTimer=setTimeout(start,1200);artwork.src=theme.still?theme.entryFrame:d.vip_benefits?.level_entry_frame?window.ErisVIPPrivileges.assetUrl(d.vip_benefits.level_entry_frame.asset):theme.entryFrame;
  });}
  const wheelEntryThemes=Object.freeze({
    male_bronze:['Bronz Savaşçı','laurel','#f0ad68','#a16d43'],
    female_bronze:['Bronz Zarafet','rose','#ffd0d8','#c48288'],
    male_silver:['Gümüş Hükümdar','crystal','#d6edff','#9aafc2'],
    female_silver:['Gümüş Prenses','moon','#eef4ff','#b9a6bd'],
    male_gold:['Altın İmparator','imperial','#ffe195','#ce9a31'],
    female_gold:['Altın Kraliçe','sun','#ffd77a','#d8ac45'],
    male_dragon:['Ejderha Efsanesi','flame','#ff7940','#ba3932'],
    female_phoenix:['Anka Tanrıçası','phoenix','#ffb449','#e07936'],
    male_conqueror:['Lidya Fatihi','laurel','#ffe19b','#997a39'],
    female_empress:['Lidya İmparatoriçesi','prism','#fff0d8','#d6b97e']
  });

  function welcomeTheme(d){
    const key=String(d?.welcome_entry||'');
    const match=key.match(/^welcome_wheel_(male_(?:bronze|silver|gold|dragon|conqueror)|female_(?:bronze|silver|gold|phoenix|empress))_entrance_v1$/);

    if(match){
      const [name,motion,color,metal]=wheelEntryThemes[match[1]];
      const still=asset(key);

      if(!still)return null;

      return {
        level:0,
        name,
        motion,
        color,
        metal,
        duration:3200,
        entryFrame:still,
        still
      };
    }
    if(!/^welcome_(male|female)_(silver|gold)_entrance_v1$/.test(key))return null;
    const gold=key.includes('_gold_');
    const still=asset(key);
    return {level:0,name:gold?'Altın Hoş Geldin':'Gümüş Hoş Geldin',motion:gold?'imperial':'prism',color:gold?'#f6d57a':'#c9d4e7',metal:gold?'#c99335':'#a7b7ca',duration:2400,entryFrame:reduced()?still:new URL('welcome-premium-v3/'+key+'.webp',document.baseURI).href,still};
  }
  function nobilityRank(d){
    const n=d?.nobility;
    return !d?.preview &&
      Number.isInteger(n?.rank) &&
      n.rank>=1 && n.rank<=4 &&
      Array.isArray(n.privileges) &&
      n.privileges.includes('entrance')
      ? n.rank : 0;
  }

  async function next(){
    if(pumping||active||!queue.length)return;const ticket=epoch,d=queue.shift();
    if(document.hidden||(!d.preview&&window.ErisRoomBlocks?.has?.(d.user_id))){next();return}
    pumping=true;if(d.shop_entry)await shopReady;if(ticket!==epoch)return;const custom=shopThemes[d.shop_entry];const theme=welcomeTheme(d)||(custom?{...custom,entryFrame:asset(custom.entryFrame)}:d.normal_entry?window.ErisVIPDesigns?.normal:window.ErisVIPDesigns?.get(d.vip_entry_level,d.vip_entry_style));
    if(theme)await play(d,theme);
    if(ticket!==epoch)return;
    if(!d.preview&&d.entrance_asset)await window.ErisRelationshipEntrance?.show?.(d);
    if(ticket!==epoch)return;
    const rank=nobilityRank(d);
    if(rank&&!document.hidden&&
       !window.ErisRoomBlocks?.has?.(d.user_id)){
      await window.LidyaNobilityEntrance?.show?.(
        rank,d.nickname,{
          live:true,
          userId:d.user_id
        }
      );
    }
    if(ticket===epoch){pumping=false;next()}
  }
  function show(d){
    if(!d||document.hidden||window.ErisRoomBlocks?.has?.(d.user_id))return;
    if(!welcomeTheme(d)&&!d.shop_entry&&!d.normal_entry&&!window.ErisVIPDesigns?.get(d.vip_entry_level)&&!d.entrance_asset&&!nobilityRank(d))return;
    if(d.event_id){if(seen.has(d.event_id))return;seen.add(d.event_id);if(seen.size>120)seen.delete(seen.values().next().value)}
    if(queue.length<8){queue.push({...d});next()}
  }
  function preview(level,style){const user=window.ErisAuth?.user||{};style=style||user.gender;const theme=Number(level)===0?window.ErisVIPDesigns?.normal:window.ErisVIPDesigns?.get(level,style);if(!theme)return;
    queue.unshift({preview:true,normal_entry:theme.level===0,vip_entry_level:theme.level,vip_entry_style:style,nickname:user.nickname||'VIP misafiri',avatar_asset:user.avatar_asset,avatar:user.avatar,frame_asset:user.frame_asset});if(queue.length>8)queue.pop();next();
  }
  async function previewAsset(key){await shopReady;if(!shopThemes[key])return;const user=window.ErisAuth?.user||{};queue.unshift({preview:true,shop_entry:key,nickname:user.nickname||'LidyaChat misafiri',avatar_asset:user.avatar_asset,avatar:user.avatar,frame_asset:user.frame_asset});if(queue.length>8)queue.pop();next();}
  window.ErisRoomEntrance={show,clear,preview,previewAsset};
  window.addEventListener('erischat:room-closed',clear);
  window.addEventListener('erischat:auth',e=>{if(e.detail?.state!=='ready'){clear();seen.clear()}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clear()});
  window.addEventListener('erischat:user-block-changed',e=>{if(e.detail?.blocked&&String(e.detail.userId)===String(active?.el.dataset.userId))finish()});
})();
