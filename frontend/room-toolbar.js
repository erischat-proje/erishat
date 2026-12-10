(() => {
  'use strict';

  const labels = {
    erisRoomPKButton:
      ['PK Hediye Savaşı','PK Hədiyyə Döyüşü','⚔'],
    'lrv-open':
      ['Yağmur','Yağış','🪙'],
    erisRoomWallpaper:
      ['Duvar kâğıdı','Divar kağızı','▧'],
    lidyaRoomCameraButton:
      ['Kameralı oda','Kameralı otaq','▣'],
    lidyaRoomFireControl:
      ['Oda Ateşi','Otaq alovu','♨']
  };

  function install(win,doc) {
    let context=null;
    let scheduled=false;
    let observer=null;

    const room=()=>doc.getElementById(
      'erisRoomSurface'
    );

    const az=()=>win.LidyaI18n?.language?.()==='az';
    const t=(tr,azText)=>az()?azText:tr;

    function available(button) {
      if(!button?.isConnected ||
         button.closest('[hidden]') ||
         button.style.display==='none')
        return false;

      const style=win.getComputedStyle(button);

      return style.display!=='none' &&
             style.visibility!=='hidden';
    }

    function sourceButtons(s) {
      const quick=s.querySelector(
        '.eris-room-quick-actions'
      );

      if(!quick)return [];

      return [
        ...quick.querySelectorAll(
          'button:not(#erisRoomGift):not(#lidyaRoomTools)'
        ),
        ...s.querySelectorAll('#lidyaRoomFireControl')
      ];
    }

    function description(button) {
      if(button.id==='lidyaRoomFireControl' &&
         button.dataset.kind==='member')
        return [
          t('Oda üyeleri','Otaq üzvləri'),'♙'
        ];

      const label=labels[button.id];

      if(label)
        return [label[az()?1:0],label[2]];

      return [
        button.getAttribute('aria-label') ||
        button.title ||
        button.textContent.trim(),
        '◇'
      ];
    }

    function updateMenu() {
      const s=room();
      const ctx=context;

      if(!ctx || !s?.classList.contains('show') ||
         !ctx.panel.isConnected ||
         ctx.panel.dataset.lrtMenu!=='tools' ||
         !ctx.panel.closest('.room-v5-panel')
           ?.classList.contains('show') ||
         !ctx.panel.querySelector(
           '.room-center-identity'
         ) ||
         ctx.roomId!==String(
           win.ErisCurrentRoomId||''
         )){
        context=null;
        return;
      }

      const entries=sourceButtons(s)
        .filter(b=>
          b.id!=='erisRoomMusic' &&
          available(b)
        ).map(button=>{
          const [label,icon]=description(button);

          return {
            button,label,icon,
            image:button.querySelector(
              'img.rp-icon,img'
            )?.src||'',
            disabled:button.disabled ||
              button.getAttribute('aria-disabled')
                ==='true'
          };
        }).filter(e=>e.label);

      const signature=JSON.stringify(
        entries.map(e=>[
          e.button.id,e.label,e.icon,
          e.image,e.disabled
        ])
      )+String(az());

      if(ctx.signature===signature &&
         ctx.section?.isConnected &&
         ctx.sources?.every(
           (b,i)=>b===entries[i]?.button
         ))return;

      ctx.signature=signature;
      ctx.sources=entries.map(e=>e.button);

      ctx.section?.remove();

      if(!entries.length)return;

      const section=doc.createElement('section');
      section.className=
        'room-center-section lrt-tools-section';

      section.dataset.lidyaDynamic='1';

      const title=doc.createElement('h3');

      title.textContent=t(
        'ODA ARAÇLARI','OTAQ ALƏTLƏRİ'
      );

      const grid=doc.createElement('div');
      grid.className='room-center-grid';

      for(const entry of entries){
        const button=doc.createElement('button');

        button.type='button';
        button.className='room-center-item lrt-card';
        button.dataset.lidyaDynamic='1';
        button.dataset.lrtSource=entry.button.id;
        button.disabled=entry.disabled;

        const text=doc.createElement('b');
        text.textContent=entry.label;

        const icon=doc.createElement('span');
        icon.className='lrt-card-icon';
        icon.setAttribute('aria-hidden','true');

        if(entry.image){
          const image=doc.createElement('img');
          image.src=entry.image;
          image.alt='';
          image.draggable=false;
          icon.append(image);
        }else{
          icon.textContent=entry.icon;
        }

        button.append(text,icon);

        button.onclick=()=>{
          const original=entry.button;

          if(context!==ctx ||
             ctx.panel.dataset.lrtMenu!=='tools' ||
             room()!==s ||
             !s.classList.contains('show') ||
             ctx.roomId!==String(
               win.ErisCurrentRoomId||''
             ) ||
             !ctx.panel.closest('.room-v5-panel')
               ?.classList.contains('show') ||
             !s.contains(original) ||
             !sourceButtons(s).includes(original) ||
             !available(original) ||
             original.disabled ||
             original.getAttribute(
               'aria-disabled'
             )==='true')
            return;

          ctx.closeMenu();

          // Preserve the existing action handler.
          original.click();
        };

        grid.append(button);
      }

      section.append(title,grid);

      const first=ctx.panel.querySelector(
        '.room-center-section'
      );

      if(first)first.before(section);
      else ctx.panel.append(section);

      ctx.section=section;
    }

    function refresh() {
      const s=room();

      if(!s?.classList.contains('show')){
        context=null;
        return;
      }

      const quick=s.querySelector(
        '.eris-room-quick-actions'
      );

      const gift=s.querySelector('#erisRoomGift');

      if(!quick || !gift ||
         !s.querySelector('#erisRoomContributionButton'))
        return;

      let tools=s.querySelector('#lidyaRoomTools');

      if(!tools){
        tools=doc.createElement('button');
        tools.id='lidyaRoomTools';
        tools.type='button';

        tools.dataset.lidyaDynamic='1';

        tools.innerHTML=
          '<b></b>';

        tools.onclick=()=>{
          if(room()===s &&
             s.classList.contains('show'))
            win.ErisRoomToolsMenu?.();
        };

        quick.append(tools);
      }

      const label=t('Araçlar','Alətlər');

      if(tools.firstElementChild.textContent!==label)
        tools.firstElementChild.textContent=label;

      for(const button of sourceButtons(s)){
        if(button.dataset.lrtOverflow!=='true'){
          button.dataset.lrtOverflow='true';
          button.tabIndex=-1;
          button.setAttribute('aria-hidden','true');
        }
      }

      const rain=s.querySelector('#lrv-wrap');

      if(rain)
        rain.dataset.lrtOverflow='true';

      const fire=s.querySelector('#lidyaRoomFireActive');

      if(fire)
        fire.dataset.lrtOverflow='true';

      const activeFire=s.querySelector(
        '#lidyaRoomFireActive,'+
        '#lidyaRoomFireControl[data-active-fire]'
      );

      const fireActive=!!activeFire;

      const rainTime=s.querySelector(
        '#lrv-timer'
      )?.textContent.trim()||'';

      const fireText=activeFire?.getAttribute(
        'aria-label'
      )||'';

      const activeStatus=[
        fireText,
        rainTime
          ?t('Yağmur','Yağış')+': '+rainTime
          :''
      ].filter(Boolean).join(' · ');

      const accessibleLabel=activeStatus
        ?label+' — '+activeStatus
        :label;

      if(tools.getAttribute('aria-label')
          !==accessibleLabel)
        tools.setAttribute(
          'aria-label',accessibleLabel
        );

      if(tools.title!==accessibleLabel)
        tools.title=accessibleLabel;

      const rainActive=String(!!rainTime);

      if(tools.dataset.rainActive!==rainActive)
        tools.dataset.rainActive=rainActive;

      if(tools.dataset.fireActive!==String(fireActive))
        tools.dataset.fireActive=String(fireActive);

      if(!s.classList.contains('lrt-ready'))
        s.classList.add('lrt-ready');

      updateMenu();

      if(context?.section?.isConnected){
        let status=context.section.querySelector(
          '.lrt-active-status'
        );

        if(!status){
          status=doc.createElement('p');
          status.className='lrt-active-status';
          status.setAttribute('role','status');

          context.section.querySelector('h3')
            .after(status);
        }

        if(status.textContent!==activeStatus)
          status.textContent=activeStatus;

        if(status.hidden===!!activeStatus)
          status.hidden=!activeStatus;
      }
    }

    function schedule(){
      if(scheduled)return;

      scheduled=true;

      win.requestAnimationFrame(()=>{
        scheduled=false;
        refresh();
      });
    }

    function mount(panel,closeMenu){
      context={
        panel,closeMenu,
        roomId:String(win.ErisCurrentRoomId||'')
      };

      refresh();
    }

    const clear=()=>{context=null};

    const events=[
      'erischat:room-opened',
      'erischat:room-state-updated',
      'lidyachat:language-change',
      'lidyachat:room-fire-state',
      'erischat:theme',
      'resize'
    ];

    for(const event of events)
      win.addEventListener(event,schedule);

    const closing=[
      'erischat:room-closing',
      'erischat:room-closed',
      'erischat:auth',
      'pagehide'
    ];

    for(const event of closing)
      win.addEventListener(event,clear);

    observer=new win.MutationObserver(records=>{
      if(records.some(r=>
        r.target===doc.body ||
        r.target.closest?.('#erisRoomSurface')
      ))schedule();
    });

    observer.observe(doc.body,{
      subtree:true,
      childList:true,
      attributes:true,
      attributeFilter:[
        'class','hidden','disabled','style',
        'data-kind','data-active-fire',
        'aria-disabled'
      ]
    });

    schedule();

    return {
      mount,refresh,unmount:clear,
      dispose(){
        observer.disconnect();
        clear();

        for(const event of events)
          win.removeEventListener(event,schedule);

        for(const event of closing)
          win.removeEventListener(event,clear);
      }
    };
  }

  if(typeof module!=='undefined'&&module.exports){
    module.exports={install};
  }else{
    window.LidyaRoomToolbar=install(window,document);
  }
})();
