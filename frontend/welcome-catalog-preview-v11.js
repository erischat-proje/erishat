/* V11: Read-only catalogue snapshot; never authorizes purchases. */
(()=>{
  'use strict';
  // V1412a: bind system-owned display text without touching purchase data.
  const wpTr=k=>window.LidyaI18n?.t(k)??k;
  function wpText(e,k,args=[],attr='textContent'){
    if(window.LidyaI18n?.bindText)return window.LidyaI18n.bindText(e,k,args,attr);
    const value=wpTr(k).replace(/\{(\d+)\}/g,(_,i)=>String((typeof args[Number(i)]==='function'?args[Number(i)]():args[Number(i)])??''));
    if(attr==='textContent')e.textContent=value;else e.setAttribute(attr,value);
  }

  const catalog = {
  "male": [
    {
      "tier": "bronze",
      "name": "Bronz Savaşçı",
      "lidya": 6000,
      "price": 9999,
      "days": 7,
      "rewards": [
        {
          "label": "Avatar çerçevesi",
          "asset": "welcome-premium-v3/welcome_male_bronze_frame_v1.svg"
        },
        {
          "label": "Sohbet balonu",
          "asset": "welcome-premium-v3/welcome_male_bronze_bubble_v1.svg"
        }
      ]
    },
    {
      "tier": "silver",
      "name": "Gümüş Hükümdar",
      "lidya": 14000,
      "price": 24999,
      "days": 15,
      "rewards": [
        {
          "label": "Avatar çerçevesi",
          "asset": "welcome-premium-v3/welcome_male_silver_frame_v1.svg"
        },
        {
          "label": "Sohbet balonu",
          "asset": "welcome-premium-v3/welcome_male_silver_bubble_v1.svg"
        },
        {
          "label": "Profil kartı",
          "asset": "welcome-premium-v3/welcome_male_silver_profile_v1.svg"
        },
        {
          "label": "Oda giriş efekti",
          "asset": "welcome-premium-v3/welcome_male_silver_entrance_v1.svg"
        }
      ]
    },
    {
      "tier": "gold",
      "name": "Altın İmparator",
      "lidya": 28000,
      "price": 49999,
      "days": 30,
      "rewards": [
        {
          "label": "Avatar çerçevesi",
          "asset": "welcome-premium-v3/welcome_male_gold_frame_v1.svg"
        },
        {
          "label": "Sohbet balonu",
          "asset": "welcome-premium-v3/welcome_male_gold_bubble_v1.svg"
        },
        {
          "label": "Profil kartı",
          "asset": "welcome-premium-v3/welcome_male_gold_profile_v1.svg"
        },
        {
          "label": "Oda giriş efekti",
          "asset": "welcome-premium-v3/welcome_male_gold_entrance_v1.svg"
        },
        {
          "label": "Özel ünvan",
          "asset": "welcome-premium-v3/welcome_male_gold_title_v1.svg"
        }
      ]
    }
  ],
  "female": [
    {
      "tier": "bronze",
      "name": "Bronz Zarafet",
      "lidya": 6000,
      "price": 9999,
      "days": 7,
      "rewards": [
        {
          "label": "Avatar çerçevesi",
          "asset": "welcome-premium-v3/welcome_female_bronze_frame_v1.svg"
        },
        {
          "label": "Sohbet balonu",
          "asset": "welcome-premium-v3/welcome_female_bronze_bubble_v1.svg"
        }
      ]
    },
    {
      "tier": "silver",
      "name": "Gümüş Prenses",
      "lidya": 14000,
      "price": 24999,
      "days": 15,
      "rewards": [
        {
          "label": "Avatar çerçevesi",
          "asset": "welcome-premium-v3/welcome_female_silver_frame_v1.svg"
        },
        {
          "label": "Sohbet balonu",
          "asset": "welcome-premium-v3/welcome_female_silver_bubble_v1.svg"
        },
        {
          "label": "Profil kartı",
          "asset": "welcome-premium-v3/welcome_female_silver_profile_v1.svg"
        },
        {
          "label": "Oda giriş efekti",
          "asset": "welcome-premium-v3/welcome_female_silver_entrance_v1.svg"
        }
      ]
    },
    {
      "tier": "gold",
      "name": "Altın Kraliçe",
      "lidya": 28000,
      "price": 49999,
      "days": 30,
      "rewards": [
        {
          "label": "Avatar çerçevesi",
          "asset": "welcome-premium-v3/welcome_female_gold_frame_v1.svg"
        },
        {
          "label": "Sohbet balonu",
          "asset": "welcome-premium-v3/welcome_female_gold_bubble_v1.svg"
        },
        {
          "label": "Profil kartı",
          "asset": "welcome-premium-v3/welcome_female_gold_profile_v1.svg"
        },
        {
          "label": "Oda giriş efekti",
          "asset": "welcome-premium-v3/welcome_female_gold_entrance_v1.svg"
        },
        {
          "label": "Özel ünvan",
          "asset": "welcome-premium-v3/welcome_female_gold_title_v1.svg"
        }
      ]
    }
  ]
};
  const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
  const lnode=(tag,cls,key,args=[])=>{const e=node(tag,cls);wpText(e,key,args);return e};
  const amount=n=>new Intl.NumberFormat('tr-TR').format(n);
  const price=n=>new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY'}).format(n/100);
  function render(parent){
    const shell=node('section','lwp-catalog-preview');
    wpText(shell,'Hoş geldin paket kataloğu',[],'aria-label');
    const text=lnode('p','lwp-note','Salt okunur katalog • Yeni üyeliğin ilk 7 günü için geçerli teklif. Katalog fiyatlarıdır; gerçek satış fiyatı ve uygunluk ayrıca doğrulanır.');
    const tabs=node('div','lwp-preview-tabs');tabs.setAttribute('role','group');wpText(tabs,'Koleksiyon seçimi',[],'aria-label');
    const cards=node('div','lwp-preview-cards');
    const buttons={};
    function select(gender){
      if(!Object.hasOwn(catalog,gender))return;
      for(const [key,button] of Object.entries(buttons))button.setAttribute('aria-pressed',String(key===gender));
      cards.replaceChildren();
      for(const p of catalog[gender]){
        const card=node('article','lwp-card');card.dataset.tier=p.tier;
        card.append(lnode('h3','',p.name),node('div','lwp-amount',amount(p.lidya)+' Lidya'),lnode('p','','{0} günlük özel görünüm hakkı',[p.days]));
        const rewards=node('div','lwp-rewards');
        for(const r of p.rewards){
          const figure=node('figure');const img=node('img');img.src='./'+r.asset;wpText(img,r.label,[],'alt');img.loading='lazy';
          img.onerror=()=>{img.hidden=true;figure.append(lnode('small','lwp-preview-missing','Görsel yüklenemedi'));};
          const preview=node('button','lwp-reward-preview');
preview.type='button';
wpText(preview,'{0} önizle',[()=>wpTr(r.label)],'aria-label');
preview.setAttribute('aria-expanded','false');
preview.append(img);
preview.onclick=()=>{
  const opened=figure.classList.toggle('expanded');
  preview.setAttribute('aria-expanded',String(opened));
};
const entryKey=String(r.asset).split('/').pop().replace(/\.svg$/,'');
    if(/^welcome_(male|female)_(silver|gold)_entrance_v1$/.test(entryKey)){
      const play=lnode('button','lwp-reward-preview','▶ Animasyonu izle');
      play.type='button';
      play.onclick=()=>{
        if(!window.ErisRoomEntrance?.previewWelcome(entryKey))
          alert(wpTr('Animasyon şu anda kullanılamıyor.'));
      };
      figure.append(play);
    }

    if(/^welcome_(male|female)_(silver|gold)_profile_v1$/.test(entryKey)){
      const profile=lnode('button','lwp-reward-preview','Profili önizle');
      profile.type='button';
      profile.onclick=()=>{
        if(!window.ErisChatVIP?.previewWelcomeProfile(entryKey))
          alert(wpTr('Profil önizlemesi kullanılamıyor.'));
      };
      figure.append(profile);
    }

    const rewardMatch=entryKey.match(
      /^welcome_(male|female)_(bronze|silver|gold)_(frame|bubble|title)_v1$/
    );
    if(rewardMatch){
      const kind=rewardMatch[3];
      const label={
        frame:'Avatar üzerinde gör',
        bubble:'Balonu önizle',
        title:'Unvanı önizle'
      }[kind];
      const demo=lnode('button','lwp-reward-preview',label);
      demo.type='button';
      demo.onclick=()=>{
        const shop=window.ErisChatLiveShop;
        if(typeof shop?.preview!=='function'){
          alert(wpTr('Önizleme kullanılamıyor.'));
          return;
        }
        shop.preview({
          type:kind,name:label,asset_key:entryKey
        });
      };
      figure.append(demo);
    }
figure.append(preview,lnode('figcaption','',r.label));rewards.append(figure);
        }
        card.append(rewards,node('strong','lwp-price',price(p.price)),lnode('p','lwp-preview-only','Önizleme • Satın alma işlemi yok'));cards.append(card);
      }
    }
    for(const [key,label] of [['male','Erkek koleksiyonu'],['female','Kadın koleksiyonu']]){
      const b=lnode('button','lwp-preview-tab',label);b.type='button';b.addEventListener('click',()=>select(key));tabs.append(b);buttons[key]=b;
    }
    shell.append(text,tabs,cards);parent.append(shell);select('male');return shell;
  }
  window.LidyaWelcomeCatalogPreview=Object.freeze({render});
})();
