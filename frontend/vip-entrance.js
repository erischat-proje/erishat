/* Twelve original motion scenes. Live events come only from the room socket. */
(() => {
  'use strict';
 // V1410_BATCH_UI: bind system labels only; never translate catalog/user values.
 const uiTr=k=>window.LidyaI18n?.t(k)??k;
 const uiFmt=(k,a=[])=>window.LidyaI18n?.format(k,a)??uiTr(k).replace(/[{]([0-9]+)[}]/g,(_,i)=>{const v=a[Number(i)];return String((typeof v==='function'?v():v)??'')});
 const uiText=(n,k,a=[],attr='textContent')=>{if(!n)return;if(window.LidyaI18n?.bindText)return window.LidyaI18n.bindText(n,k,a,attr);const v=uiFmt(k,a);if(attr==='textContent')n.textContent=v;else n.setAttribute(attr,v)};
 const uiRaw=(n,v,attr='textContent')=>{if(window.LidyaI18n?.rawText)return window.LidyaI18n.rawText(n,v,attr);if(attr==='textContent')n.textContent=v;else n.setAttribute(attr,v)};
 const uiError=(n,e,k)=>e?.message?uiRaw(n,e.message):uiText(n,k);
 const uiApply=n=>window.LidyaI18n?.apply?.(n);
 const uiDate=v=>()=>new Date(v).toLocaleDateString(window.LidyaI18n?.language()==='az'?'az-AZ':'tr-TR',{timeZone:'Europe/Istanbul'});

  const queue=[],seen=new Set();let active=null,epoch=0,pumping=false,entryTimer=null;
  let shopThemes={};const shopReady=fetch(new URL('shop-lydia/entrances.json?v=lydia-shop-20261011',document.currentScript.src),{signal:AbortSignal.timeout(8000)}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(x=>{shopThemes=x}).catch(()=>{});
  const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
  const asset=key=>window.ErisChatCosmetics?.assetUrl?.(key)||key;
  function finish(){if(!active)return;const a=active;active=null;clearTimeout(a.timer);clearTimeout(a.loadTimer);cancelAnimationFrame(a.raf);a.el.remove();a.resolve();}
  function clear(){epoch++;
    if(entryTimer!==null){
      clearTimeout(entryTimer);
      entryTimer=null;
    }
    window.LidyaNobilityEntrance?.close?.();pumping=false;queue.length=0;finish();window.ErisRelationshipEntrance?.clear?.();}
  // ROOM TURBO V2.1
  function entryCanvasRatio(w,h,dpr,memory){
    const low=Number(memory)>0&&Number(memory)<=4;
    const pixels=low?420000:700000;
    return Math.min(
      Number(dpr)||1,
      low?1:1.5,
      Math.sqrt(pixels/Math.max(1,w*h))
    );
  }

  function entryFrameDue(budget,now){
    const interval=budget.slow?1000/30:1000/60;
    if(now-budget.last<interval-1)return false;
    budget.last=now;
    return true;
  }

  function entryFrameCost(budget,cost){
    budget.expensive=cost>8
      ?budget.expensive+1
      :Math.max(0,budget.expensive-1);

    if(budget.expensive>=3)budget.slow=true;
  }

  function paint(canvas,theme,duration,holder){
    const c=canvas.getContext('2d');if(!c)return;
    const w=Math.max(1,Math.min(innerWidth,900));
    const h=Math.max(1,Math.min(innerHeight,1100));
    const ratio=entryCanvasRatio(
      w,h,devicePixelRatio,
      navigator.deviceMemory
    );

    canvas.width=Math.max(1,Math.floor(w*ratio));
    canvas.height=Math.max(1,Math.floor(h*ratio));

    c.scale(canvas.width/w,canvas.height/h);

    const budget={
      last:-Infinity,
      expensive:0,
      slow:false
    };
    const start=performance.now(),count=theme.collection
      ?(theme.duration>=5000?64:44)
      :Math.min(88,26+theme.level*5);
    const particles=Array.from({length:count},(_,i)=>({a:i/count*Math.PI*2,r:.2+(i*37%101)/140,s:2+i%4,offset:i*.037}));
    function frame(now){
      if(active!==holder||document.hidden)return;

      const t=(now-start)/1000;
      const p=t/(duration/1000);

      if(p>=1)return;

      if(!entryFrameDue(budget,now)){
        holder.raf=requestAnimationFrame(frame);
        return;
      }

      const drawStarted=performance.now();

      c.clearRect(0,0,w,h);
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
      c.globalAlpha=1;

      entryFrameCost(
        budget,performance.now()-drawStarted
      );

      holder.raf=requestAnimationFrame(frame);
    }
    holder.raf=requestAnimationFrame(frame);
  }
  const wheelSceneMotifs=Object.freeze({
    male_bronze:[
      'M-30 -35 H30 V8 Q20 30 0 42 Q-20 30 -30 8Z',
      'M-42 35 L38 -45 M42 35 L-38 -45'
    ],
    female_bronze:[
      'M0 40 C-65 10 -40 -55 0 -20 C40 -55 65 10 0 40Z',
      'M0 0 C-35 -45 -55 5 0 30 C55 5 35 -45 0 0Z'
    ],
    male_silver:[
      'M0 -50 L32 -10 L18 42 H-18 L-32 -10Z',
      'M0 -50 V42 M-32 -10 H32'
    ],
    female_silver:[
      'M20 -45 A48 48 0 1 0 20 45 A38 38 0 0 1 20 -45Z',
      'M42 -35 V5 M22 -15 H62'
    ],
    male_gold:[
      'M-48 -28 L-24 0 L0 -45 L24 0 L48 -28 L35 32 H-35Z',
      'M-35 18 H35'
    ],
    female_gold:[
      'M0 -45 L12 -15 L45 0 L12 15 L0 45 L-12 15 L-45 0 L-12 -15Z',
      'M0 -62 V-49 M0 49 V62 M-62 0 H-49 M49 0 H62'
    ],
    male_dragon:[
      'M-38 45 Q-60 0 -22 -22 L-40 -48 L-5 -35 L12 -55 L24 -27 L48 -14 L12 5 Q-15 0 -20 25 Q-8 45 30 40',
      'M-25 38 Q-5 10 10 35 Q25 5 42 40'
    ],
    female_phoenix:[
      'M0 45 Q-10 5 -48 -8 L-60 -48 Q-20 -30 0 0 Q20 -30 60 -48 L48 -8 Q10 5 0 45Z',
      'M0 5 L-8 -25 L12 -42 M0 15 L-34 -20 M0 15 L34 -20'
    ],
    male_conqueror:[
      'M0 45 Q-50 5 -35 -45 M0 45 Q50 5 35 -45',
      'M-25 20 L-52 0 M-32 -8 L-50 -30 M25 20 L52 0 M32 -8 L50 -30'
    ],
    female_empress:[
      'M-50 -15 L-28 -42 H28 L50 -15 L0 48Z',
      'M-50 -15 H50 M-28 -42 L0 48 L28 -42'
    ]
  });

  function wheelScene(theme){
    const motif=wheelSceneMotifs[theme.collection];

    if(!motif)return null;

    const ns='http://www.w3.org/2000/svg';

    function shape(tag,attrs,parent){
      const el=document.createElementNS(ns,tag);

      for(const [key,value] of Object.entries(attrs))
        el.setAttribute(key,String(value));

      if(parent)parent.append(el);
      return el;
    }

    const svg=shape('svg',{
      viewBox:'0 0 720 520',
      class:'lidya-wheel-entry-scene',
      'aria-hidden':'true',
      focusable:'false'
    });

    const crest=shape('g',{
      transform:'translate(360 95)'
    },svg);

    const emblem=shape('g',{
      class:'lidya-entry-emblem',
      fill:'none',
      stroke:theme.color,
      'stroke-width':3,
      'stroke-linecap':'round',
      'stroke-linejoin':'round'
    },crest);

    shape('circle',{
      r:65,
      stroke:theme.metal,
      opacity:.8
    },emblem);

    shape('circle',{
      r:56,
      'stroke-dasharray':'3 8'
    },emblem);

    for(const d of motif)
      shape('path',{d},emblem);

    for(const side of [-1,1]){
      const anchor=shape('g',{
        transform:'translate('+
          (360+side*195)+' 205)'
      },svg);

      const wing=shape('g',{
        class:side<0
          ?'lidya-entry-wing-left'
          :'lidya-entry-wing-right',
        fill:'none',
        stroke:theme.color,
        'stroke-width':2.5,
        'stroke-linecap':'round'
      },anchor);

      const mirrored=shape('g',{
        transform:'scale('+side+' 1)'
      },wing);

      for(let n=0;n<6;n++){
        shape('path',{
          d:'M0 0 Q'+(25+n*8)+' '+
            (-35-n*12)+' '+(45+n*9)+' '+
            (-85-n*10),
          opacity:1-n*.12
        },mirrored);
      }
    }

    const sparks=shape('g',{
      class:'lidya-entry-sparks',
      fill:theme.color
    },svg);

    for(let n=0;n<16;n++){
      shape('circle',{
        cx:65+(n*103)%590,
        cy:40+(n*79)%420,
        r:1.5+n%3,
        opacity:.3+(n%5)*.14
      },sparks);
    }

    return svg;
  }

  function inlineWheelDetails(d){
    const details=d.wheel_identity||{};
    const parts=[];
    if(typeof details.public_id==='string'&&/^[0-9]{10}$/.test(details.public_id))parts.push('ID: '+details.public_id);
    if(Number.isInteger(details.age)&&details.age>=0&&details.age<=120)parts.push(details.age+' yaş');
    const title=typeof details.title_asset==='string'&&/^welcome_wheel_(?:male_(?:bronze|silver|gold|dragon|conqueror)|female_(?:bronze|silver|gold|phoenix|empress))_title_v1$/.test(details.title_asset)?details.title_asset:'';
    return {parts,title};
  }

  function play(d,theme){return new Promise(resolve=>{
    const el=document.createElement('section');el.className='eris-vip-entrance';el.dataset.motion=theme.motion;el.dataset.level=String(theme.level);el.dataset.preview=String(!!d.preview);if(d.shop_entry)el.dataset.shop="true";
    el.style.setProperty('--entry-accent',theme.color);el.style.setProperty('--entry-metal',theme.metal);el.style.setProperty('--entry-duration',theme.duration+'ms');
    el.dataset.userId=String(d.user_id||'');
    if(theme.packageCollection){
      el.dataset.packageCollection=theme.packageCollection;
      el.dataset.welcomePackage="true";
    }
    if(theme.collection){
      el.dataset.wheelCollection=theme.collection;
      el.dataset.inlineWheel="true";
    }
    el.setAttribute('aria-live','polite');if(theme.collection||theme.welcomePackage)uiText(el,'{0} oda girişi',[()=>uiTr(theme.name)],'aria-label');else if(theme.level)uiText(el,'VIP {0} oda girişi',[theme.level],'aria-label');else uiText(el,'Normal oda girişi',[],'aria-label');
    const canvas=document.createElement('canvas');canvas.setAttribute('aria-hidden','true');el.append(canvas);
    if(theme.collection&&!reduced()){
      const scene=wheelScene(theme);
      if(scene)el.append(scene);
    }

    const stage=document.createElement('div');stage.className='eris-vip-entry-stage';el.append(stage);
    let packageMotion=null;
    if(theme.welcomePackage&&theme.entryFrame){
      packageMotion=document.createElement('img');
      packageMotion.className='welcome-package-motion';
      packageMotion.alt='';
      packageMotion.setAttribute('aria-hidden','true');
      packageMotion.onerror=()=>{
        packageMotion.onerror=()=>packageMotion.remove();
        if(theme.still)packageMotion.src=theme.still;
        else packageMotion.remove();
      };
      packageMotion.src=theme.entryFrame;
      stage.append(packageMotion);
    }
    const banner=document.createElement('div');banner.className='eris-vip-entry-banner';stage.append(banner);
    const artwork=document.createElement('img');artwork.decoding='async';artwork.className='eris-vip-entry-frame';artwork.alt='';banner.append(artwork);
    const content=document.createElement('div');content.className='eris-vip-entry-content';banner.append(content);
    const portrait=document.createElement('span');portrait.className='eris-vip-entry-portrait';
    const face=document.createElement('span');face.className='eris-vip-entry-face';portrait.append(face);
    if(d.avatar_asset){const image=document.createElement('img');image.decoding='async';image.src=asset(d.avatar_asset);image.alt='';image.onerror=()=>{face.textContent=d.avatar||'👤'};face.append(image)}else face.textContent=d.avatar||'👤';
    if(d.frame_asset){const frame=document.createElement('img');frame.decoding='async';frame.className='eris-vip-entry-avatar-frame';frame.src=asset(d.frame_asset);frame.alt='';frame.onerror=()=>{frame.remove();portrait.classList.remove('has-frame')};portrait.append(frame);portrait.classList.add('has-frame')}
    content.append(portrait);
    const identity=document.createElement('div');identity.className='eris-vip-entry-identity';
    const tag=document.createElement('small');if(theme.collection||theme.welcomePackage)uiText(tag,theme.name);else tag.textContent=(theme.level?'VIP '+theme.level+' · ':'')+theme.name;
    const name=document.createElement('strong');name.textContent=String(d.nickname||'Kullanıcı').slice(0,120);window.ErisRoleBadges?.bind(name,d.preview?window.ErisAuth?.user:d.user_id);
    const note=document.createElement('span');uiText(note,d.preview?'Oda girişi önizlemesi':'Odaya katıldı');identity.append(tag,name,note);content.append(identity);
    const originalNote=d.preview?'Oda girişi önizlemesi':'Odaya katıldı';
    if(theme.collection){
      const details=inlineWheelDetails(d);
      const meta=document.createElement('span');meta.className='inline-meta';
      meta.textContent=details.parts.join(' · ');meta.hidden=!details.parts.length;
      uiText(note,d.preview?'Oda girişi önizlemesi':'Odaya katıldı');
      const foot=document.createElement('div');foot.className='inline-foot';foot.append(note);identity.replaceChildren(name,meta,foot);
      if(details.title){const title=document.createElement('img');title.className='inline-title';uiText(title,'Özel unvan',[],'alt');title.src=asset(details.title);title.onerror=()=>title.remove();foot.append(title);}
    }
    const layout=!theme.welcomePackage&&!theme.collection&&d.shop_entry&&window.ErisLidyaPremium?.describe(d.shop_entry);
    if(layout?.avatar&&layout?.name_box){
      el.dataset.premium='true';banner.dataset.measured='true';banner.style.aspectRatio=layout.width+'/'+layout.height;
      content.style.cssText='position:absolute;inset:0;display:block';
      const a=layout.avatar,box=layout.name_box,diameter=a.diameter*layout.height/layout.width;
      portrait.style.cssText='position:absolute;left:'+((a.x-diameter/2)*100)+'%;top:'+((a.y-a.diameter/2)*100)+'%;width:'+(diameter*100)+'%;height:auto;max-height:none';
      identity.style.cssText='position:absolute;left:'+(box.x*100)+'%;top:'+(box.y*100)+'%;width:'+(box.width*100)+'%;height:'+(box.height*100)+'%;display:flex;flex-direction:column;justify-content:center;gap:2px;overflow:hidden';
      tag.hidden=true;note.hidden=true;name.title=name.textContent;
    }
    window.ErisVIPPrivileges?.entry(el,d);
    if(d.preview||d.vip_benefits?.cinematic){const close=document.createElement('button');close.type='button';close.className='eris-vip-entry-dismiss';uiText(close,d.preview?'Önizlemeyi kapat ×':'Geç ×');close.onclick=finish;stage.append(close);el.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();finish()}})}
    const holder={el,resolve,timer:null,loadTimer:null,raf:null,started:false};active=holder;
    function start(){if(active!==holder||holder.started)return;holder.started=true;clearTimeout(holder.loadTimer);const host=d.preview?document.body:roomHost(d);
    if(!host||document.hidden||
       (!d.preview&&window.ErisRoomBlocks?.has?.(d.user_id))){
      finish();return;
    }
    host.append(el);if(!reduced())paint(canvas,theme,theme.duration,holder);holder.timer=setTimeout(finish,reduced()?2200:theme.duration)}
    artwork.onload=()=>{if(active!==holder)return;banner.classList.add('has-art');start()};
    artwork.onerror=()=>{if(active!==holder)return;
      if(el.dataset.packageCollection){
        delete el.dataset.packageCollection;
        packageMotion?.remove();
        artwork.src=theme.entryFrame;
        return;
      }

      if(theme.collection){
        if(el.dataset.inlineWheel==='true'){
          delete el.dataset.inlineWheel;uiText(note,originalNote);identity.replaceChildren(tag,name,note);artwork.src=theme.entryFrame;return;
        }
        artwork.hidden=true;start();return;
      }
      if(theme.still&&artwork.src!==theme.still){artwork.src=theme.still;return}artwork.hidden=true;start()};
    holder.loadTimer=setTimeout(start,1200);artwork.src=theme.inlineFrame|| (theme.still?theme.entryFrame:d.vip_benefits?.level_entry_frame?window.ErisVIPPrivileges.assetUrl(d.vip_benefits.level_entry_frame.asset):theme.entryFrame);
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
        duration:({
          male_bronze:4000,
          female_bronze:4000,
          male_silver:4200,
          female_silver:4200,
          male_gold:4500,
          female_gold:4500,
          male_dragon:5000,
          female_phoenix:5000,
          male_conqueror:5000,
          female_empress:5000
        })[match[1]],
        collection:match[1],
        entryFrame:still,
        inlineFrame:asset(key.replace(/_entrance_v1$/,"_bubble_v1")),
        still
      };
    }
    if(!/^welcome_(male|female)_(silver|gold)_entrance_v1$/.test(key))return null;
    const gold=key.includes('_gold_');
    const still=asset(key);
    return {level:0,welcomePackage:true,
    packageCollection:key.replace('welcome_','').replace('_entrance_v1',''),
    inlineFrame:asset(key.replace('_entrance_v1','_bubble_v1')),
    name:key.includes('_female_')
    ?(gold?'Altın Kraliçe':'Gümüş Prenses')
    :(gold?'Altın İmparator':'Gümüş Hükümdar'),motion:gold?'imperial':'prism',color:gold?'#f6d57a':'#c9d4e7',metal:gold?'#c99335':'#a7b7ca',duration:gold?4500:4200,entryFrame:reduced()?still:new URL('welcome-premium-v3/'+key+'.webp',document.baseURI).href,still};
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

  function scheduleEntry(){
    if(entryTimer!==null||pumping||active||!queue.length)return;
    entryTimer=setTimeout(()=>{
      entryTimer=null;
      next();
    },0);
  }

  async function next(){
    if(pumping||active||!queue.length)return;const ticket=epoch,d=queue.shift();
    if(document.hidden||(!d.preview&&window.ErisRoomBlocks?.has?.(d.user_id))){next();return}
    pumping=true;
    if(d.shop_entry)await shopReady;
    if(ticket!==epoch)return;

    if(document.hidden||
       (!d.preview&&(
         !roomHost(d)||
         window.ErisRoomBlocks?.has?.(d.user_id)
       ))){
      pumping=false;
      scheduleEntry();
      return;
    }

    const custom=shopThemes[d.shop_entry];const theme=welcomeTheme(d)||(custom?{...custom,entryFrame:asset(custom.entryFrame)}:d.normal_entry?window.ErisVIPDesigns?.normal:window.ErisVIPDesigns?.get(d.vip_entry_level,d.vip_entry_style));
    if(theme&&(d.preview||roomHost(d)))await play(d,theme);
    if(ticket!==epoch)return;
    if(!theme?.welcomePackage&&!d.preview&&roomHost(d)&&d.entrance_asset)await window.ErisRelationshipEntrance?.show?.(d);
    if(ticket!==epoch)return;
    const rank=nobilityRank(d);
    if(rank&&!theme?.welcomePackage&&(d.preview||roomHost(d))&&!document.hidden&&
       !window.ErisRoomBlocks?.has?.(d.user_id)){
      await window.LidyaNobilityEntrance?.show?.(
        rank,d.nickname,{
          live:true,
          userId:d.user_id
        }
      );
    }
    if(ticket===epoch){pumping=false;scheduleEntry()}
  }
  function roomHost(d){
    const host=document.querySelector('#erisRoomSurface.show');
    return host&&d?.room_id&&window.ErisCurrentRoomId&&
      String(d.room_id)===host.dataset.entranceRoomId?host:null;
  }
  function show(d){
    if(!roomHost(d))return;
    if(!window.ErisCurrentRoomId)return;
    if(!d||document.hidden||window.ErisRoomBlocks?.has?.(d.user_id))return;
    if(!welcomeTheme(d)&&!d.shop_entry&&!d.normal_entry&&!window.ErisVIPDesigns?.get(d.vip_entry_level)&&!d.entrance_asset&&!nobilityRank(d))return;
    if(d.event_id){if(seen.has(d.event_id))return;seen.add(d.event_id);if(seen.size>120)seen.delete(seen.values().next().value)}
    if(queue.length<8){queue.push({...d});scheduleEntry()}
  }
  function preview(level,style){const user=window.ErisAuth?.user||{};style=style||user.gender;const theme=Number(level)===0?window.ErisVIPDesigns?.normal:window.ErisVIPDesigns?.get(level,style);if(!theme)return;
    queue.unshift({preview:true,normal_entry:theme.level===0,vip_entry_level:theme.level,vip_entry_style:style,nickname:user.nickname||'VIP misafiri',avatar_asset:user.avatar_asset,avatar:user.avatar,frame_asset:user.frame_asset});if(queue.length>8)queue.pop();next();
  }
  async function previewAsset(key){await shopReady;if(!shopThemes[key])return;const user=window.ErisAuth?.user||{};queue.unshift({preview:true,shop_entry:key,nickname:user.nickname||'LidyaChat misafiri',avatar_asset:user.avatar_asset,avatar:user.avatar,frame_asset:user.frame_asset});if(queue.length>8)queue.pop();next();}
  function previewWheel(key){
    const theme=welcomeTheme({welcome_entry:key});

    if(!theme?.collection)return false;

    const user=window.ErisAuth?.user||{};

    queue.unshift({
      preview:true,
      welcome_entry:key,
      wheel_identity:{public_id:typeof user.public_id==='string'?user.public_id:'',age:Number.isInteger(user.age)?user.age:null,title_asset:key.replace(/_entrance_v1$/,'_title_v1')},
      nickname:user.nickname||'LidyaChat misafiri',
      avatar_asset:user.avatar_asset,
      avatar:user.avatar,
      frame_asset:user.frame_asset
    });

    if(queue.length>8)queue.pop();

    next();
    return true;
  }

  function previewWelcome(key){
    if(!/^welcome_(male|female)_(silver|gold)_entrance_v1$/.test(key))return false;
    const user=window.ErisAuth?.user||{};
    queue.unshift({
      preview:true,welcome_entry:key,
      nickname:user.nickname||'LidyaChat misafiri',
      avatar:user.avatar,
      avatar_asset:user.avatar_asset,
      frame_asset:user.frame_asset
    });
    if(queue.length>8)queue.pop();
    next();
    return true;
  }

  window.ErisRoomEntrance={
    show,clear,preview,previewAsset,previewWheel,previewWelcome
  };
  window.addEventListener('erischat:room-closed',clear);
  window.addEventListener('erischat:auth',e=>{if(e.detail?.state!=='ready'){clear();seen.clear()}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clear()});
  window.addEventListener('erischat:user-block-changed',e=>{if(e.detail?.blocked&&String(e.detail.userId)===String(active?.el.dataset.userId))finish()});
})();
