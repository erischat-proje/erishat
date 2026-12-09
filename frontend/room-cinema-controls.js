(() => {
  'use strict';

  const labels = {
    tr: {
      title:'Ortak video kontrolü',
      play:'Oynat',
      pause:'Duraklat',
      back:'10 saniye geri',
      forward:'10 saniye ileri',
      seek:'Konuma git',
      position:'Video konumu (saniye)',
      clear:'Videoyu kaldır',
      working:'Komut uygulanıyor…',
      success:'Video durumu güncellendi',
      error:'Video işlemi tamamlanamadı'
    },
    az: {
      title:'Birgə video idarəetməsi',
      play:'Oynat',
      pause:'Fasilə ver',
      back:'10 saniyə geri',
      forward:'10 saniyə irəli',
      seek:'Mövqeyə keç',
      position:'Video mövqeyi (saniyə)',
      clear:'Videonu sil',
      working:'Əmr icra olunur…',
      success:'Video vəziyyəti yeniləndi',
      error:'Video əməliyyatı tamamlanmadı'
    }
  };

  function resolveCommand(action,state,fields={}) {
    if(!state)
      throw new Error('cinema_sync_required');

    if(action==='load'){
      if(typeof fields.video_id!=='string' ||
         !/^[A-Za-z0-9_-]{11}$/.test(fields.video_id))
        throw new Error('cinema_invalid_video');

      return {
        action:'load',
        fields:{video_id:fields.video_id}
      };
    }

    if(!state.video_id ||
       !Number.isFinite(state.position) ||
       !Number.isInteger(state.duration_seconds))
      throw new Error('cinema_no_video');

    if(action==='back'||action==='forward'){
      return {
        action:'seek',
        fields:{
          position:Math.min(
            state.duration_seconds,
            Math.max(0,state.position+
              (action==='back'?-10:10))
          )
        }
      };
    }

    if(action==='seek'){
      const p=fields.position;

      if(!Number.isFinite(p)||p<0||
         p>state.duration_seconds)
        throw new Error('cinema_invalid_position');

      return {
        action:'seek',fields:{position:p}
      };
    }

    if(['play','pause','clear'].includes(action))
      return {action,fields:{}};

    throw new Error('cinema_invalid_action');
  }

  function createControls({
    mount,view,win,doc,isActive,canControl,
    onChange=()=>{}
  }){
    let disposed=false,busy=false,status='';
    let lastKey=null;

    const root=doc.createElement('section');
    root.className='lc-controls';

    root.innerHTML=`
      <h3 data-lcc="title"></h3>
      <div class="lc-control-grid"></div>
      <div class="lc-seek">
        <label data-lcc="position"></label>
        <input type="number" min="0" step="1">
      </div>
      <p class="lc-control-status" role="status"></p>
    `;

    const get=s=>root.querySelector(s);
    const input=get('input');

    for(const [key,icon] of [
      ['play','▶'],['pause','Ⅱ'],
      ['back','↶'],['forward','↷'],
      ['seek','›'],['clear','×']
    ]){
      const button=doc.createElement('button');
      button.type='button';
      button.className='lc-button';
      button.dataset.command=key;

      const text=doc.createElement('span');
      text.dataset.lcc=key;

      const mark=doc.createElement('span');
      mark.className='lc-icon';
      mark.textContent=icon;
      mark.setAttribute('aria-hidden','true');

      button.append(text,mark);

      button.onclick=()=>run(
        key,key==='seek'?{
          position:input.value.trim()===''
            ?NaN:Number(input.value)
        }:{}
      );

      get('.lc-control-grid').append(button);
    }

    function allowed(){
      return !disposed&&isActive()&&
        canControl()&&!!view.current();
    }

    function render(){
      if(disposed)return;

      const state=view.current();
      const authorized=allowed();

      const t=labels[
        win.LidyaI18n?.language?.()==='az'
          ?'az':'tr'
      ];

      root.hidden=!authorized;

      for(const node of
        root.querySelectorAll('[data-lcc]')){
        node.textContent=t[node.dataset.lcc];
      }

      input.setAttribute('aria-label',t.position);

      input.max=state?.duration_seconds||0;

      const key=JSON.stringify([
        state?.activation_epoch,
        state?.revision,
        state?.video_id
      ]);

      if(key!==lastKey){
        input.value=Math.floor(state?.position||0);
        lastKey=key;
      }

      input.disabled=busy||!authorized||
        !state?.video_id;

      for(const b of
        root.querySelectorAll('[data-command]')){
        b.disabled=busy||!authorized||
          !state?.video_id;
      }

      get('[data-command="pause"]').disabled||=
        !state?.playing;

      get('[data-command="play"]').disabled||=
        !!state?.playing;

      get('.lc-control-status').textContent=
        t[status]||'';
    }

    function update(){
      render();
      try{onChange()}catch{}
    }

    async function run(action,fields={}){
      if(!allowed()||busy)return false;

      const state=view.current();
      let command;

      try{
        command=resolveCommand(
          action,state,fields
        );
      }catch{
        status='error';
        update();
        return false;
      }

      busy=true;
      status='working';
      update();

      try{
        const result=await view.command(
          command.action,command.fields
        );

        if(!allowed()||!result||
           result.room_id!==state.room_id||
           result.activation_epoch!==
             state.activation_epoch)
          return false;

        status='success';
        return true;

      }catch{
        status='error';
        return false;

      }finally{
        busy=false;

        if(!allowed())status='';

        update();
      }
    }

    mount.append(root);

    win.addEventListener(
      'lidyachat:language-change',render
    );

    render();

    return {
      root,render,run,

      canSelect:()=>allowed()&&!busy,

      dispose(){
        if(disposed)return;

        disposed=true;

        win.removeEventListener(
          'lidyachat:language-change',render
        );

        root.remove();
      }
    };
  }

  const exported={
    resolveCommand,createControls
  };

  if(typeof module!=='undefined'&&module.exports){
    module.exports=exported;
  }else{
    window.LidyaCinemaControls=exported;
  }
})();
