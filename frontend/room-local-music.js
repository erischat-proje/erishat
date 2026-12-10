(() => {
  'use strict';

  function createTransport(win){
    let serial=0;
    const pending=new Map();
    let bound=null;

    function request(action,fields={}){
      return new Promise((resolve,reject)=>{
        const bridge=win.LidyaLocalMusic;

        if(!bridge?.postMessage){
          reject(Error('unsupported'));
          return;
        }

        if(bound!==bridge){
          bound=bridge;

          bridge.onmessage=event=>{
            let data;

            try{
              data=JSON.parse(event.data);
            }catch{
              return;
            }

            const item=pending.get(data.id);

            if(!item)return;

            pending.delete(data.id);
            win.clearTimeout(item.timer);
            item.resolve(data);
          };
        }

        const id='music_'+(++serial);

        const timer=win.setTimeout(()=>{
          pending.delete(id);
          reject(Error('timeout'));
        },12000);

        pending.set(id,{resolve,reject,timer});

        try{
          bridge.postMessage(JSON.stringify({
            ...fields,id,action
          }));
        }catch(error){
          pending.delete(id);
          win.clearTimeout(timer);
          reject(error);
        }
      });
    }

    return {request};
  }

  function install(win,doc){
    const bridge=createTransport(win);

    let ui=null;
    let context=null;
    let generation=0;
    let tracks=[];
    let scanned=false;
    let scanning=false;
    let polling=false;
    let roomPlaying=false;
    let limit=100;
    let selectedTab='local';
    let state={state:'idle'};

    const az=()=>win.LidyaI18n?.language?.()==='az';
    const t=(tr,a)=>az()?a:tr;

    const supported=()=>
      typeof win.LidyaLocalMusic?.postMessage==='function';

    const valid=stamp=>
      !!context &&
      stamp===generation &&
      context.valid(context.scope);

    const visible=()=>
      ui &&
      ui.panel.style.display==='flex' &&
      selectedTab==='local';

    function element(tag,cls,text){
      const node=doc.createElement(tag);

      if(cls)node.className=cls;
      if(text!==undefined)node.textContent=text;

      return node;
    }

    function button(text,handler){
      const node=element('button','lm-button',text);

      node.type='button';
      node.onclick=handler;

      return node;
    }

    function duration(ms){
      const seconds=Math.floor(
        Math.max(0,Number(ms)||0)/1000
      );

      return Math.floor(seconds/60)+':'+
        String(seconds%60).padStart(2,'0');
    }

    function status(text){
      if(ui)ui.status.textContent=text;
    }


    let uploading=false;
    let transferEpoch=0;

    function close(){
      transferEpoch++;
    }

    async function addToRoom(track){
      const stamp=generation;
      const transfer=transferEpoch;

      const transferValid=()=>
        valid(stamp)&&visible()&&
        transfer===transferEpoch;

      if(uploading||!valid(stamp)||
         !visible()||
         !tracks.includes(track))return;

      const access=ui.panel.querySelector(
        '[data-upload]'
      );

      if(access?.style.pointerEvents!=='auto'){
        status(t(
          'Müzik erişimi kullanılamıyor.',
          'Musiqi girişi əlçatan deyil.'
        ));
        return;
      }

      const maximum=8*1024*1024;

      if(track.size>maximum){
        status(t(
          'Müzik en fazla 8 MB olabilir.',
          'Musiqi maksimum 8 MB ola bilər.'
        ));
        return;
      }

      if(!win.confirm(t(
        'Bu müzik oda kuyruğuna eklensin mi?',
        'Bu musiqi otaq növbəsinə əlavə edilsin?'
      )))return;

      uploading=true;

      status(t(
        'Müzik hazırlanıyor…',
        'Musiqi hazırlanır…'
      ));

      try{
        const chunks=[];
        let offset=0;
        let complete=false;

        while(transferValid()&&
              offset<=maximum){
          const reply=await bridge.request(
            'read_track',{
              track_id:track.id,offset
            }
          );

          if(!valid(stamp))return;

          if(reply.status!=='ok'||
             typeof reply.data!=='string')
            throw Error('read_failed');

          if(reply.data.length>180000)
            throw Error('invalid_chunk');

          const raw=win.atob(reply.data);

          const bytes=Uint8Array.from(
            raw,c=>c.charCodeAt(0)
          );

          if(offset+bytes.length>maximum||
             reply.next_offset!==offset+bytes.length)
            throw Error('invalid_size');

          chunks.push(bytes);

          offset+=bytes.length;

          if(reply.eof===true){
            complete=true;
            break;
          }

          if(!bytes.length)
            throw Error('empty_chunk');
        }

        if(!valid(stamp))return;

        if(!transferValid())return;

        if(!complete||!offset)
          throw Error('incomplete_file');

        const extensions={
          'audio/mpeg':'mp3',
          'audio/mp4':'m4a',
          'audio/ogg':'ogg',
          'audio/flac':'flac',
          'audio/wav':'wav',
          'audio/x-wav':'wav',
          'audio/x-flac':'flac'
        };

        const extension=extensions[track.mime];

        if(!extension)
          throw Error('unsupported_format');

        const file=new win.File(
          chunks,
          'music.'+extension,
          {type:track.mime}
        );

        const upload=ui.panel.querySelector(
          '[data-upload]'
        );

        const input=ui.panel.querySelector(
          '[data-file]'
        );

        const title=ui.panel.querySelector(
          '[data-title]'
        );

        const add=ui.panel.querySelector(
          '[data-add]'
        );

        if(!upload||!input||!title||!add||
           add.disabled||
           upload.style.pointerEvents!=='auto')
          throw Error('upload_unavailable');

        const transfer=new win.DataTransfer();

        transfer.items.add(file);

        input.files=transfer.files;
        title.value=track.title.slice(0,128);

        select('queue');

        status(t(
          'Müzik hazır. Odaya ekle düğmesine bas.',
          'Musiqi hazırdır. Otağa əlavə et.'
        ));

      }catch{
        if(valid(stamp))
          status(t(
            'Müzik eklenemedi.',
            'Musiqi əlavə edilmədi.'
          ));
      }finally{
        uploading=false;
      }
    }

    function render(){
      if(!ui)return;

      const query=ui.search.value
        .trim().toLocaleLowerCase(az()?'az':'tr');

      const rows=tracks.filter(track=>
        (track.title+' '+track.artist)
          .toLocaleLowerCase(az()?'az':'tr')
          .includes(query)
      );

      const fragment=doc.createDocumentFragment();

      for(const track of rows.slice(0,limit)){
        const row=element('div','lm-track');

        const icon=element('span','lm-icon','♫');
        icon.setAttribute('aria-hidden','true');

        const info=element('div','lm-info');

        info.append(
          element('b','lm-title',
            track.title ||
              t('İsimsiz parça','Adsız musiqi')
          ),
          element('small','lm-detail',
            [track.artist,duration(
              track.duration_ms
            )].filter(Boolean).join(' · ')
          )
        );

        const play=button('▶',()=>{
          if(!tracks.includes(track))return;

          action('play',{track_id:track.id});
        });

        play.setAttribute('aria-label',
          t('Oynat','Oynat')+' '+track.title
        );


        const add=button('＋',()=>{
          addToRoom(track);
        });

        add.setAttribute(
          'aria-label',
          t('Odaya ekle','Otağa əlavə et')
        );

        row.append(icon,info,play,add);
        fragment.append(row);
      }

      ui.list.replaceChildren(fragment);

      ui.more.hidden=rows.length<=limit;

      ui.count.textContent=
        rows.length+' / '+tracks.length+' '+
        t('parça','musiqi');

      if(scanned&&!rows.length)
        ui.list.append(element('p','lm-empty',
          query
            ?t('Sonuç bulunamadı','Nəticə tapılmadı')
            :t('Müzik bulunamadı','Musiqi tapılmadı')
        ));

      renderPlayer();
    }

    function renderPlayer(){
      if(!ui)return;

      const track=tracks.find(
        x=>x.id===state.track_id
      );

      ui.now.textContent=track?.title||
        t('Çalan parça yok','Musiqi səslənmir');

      const running=state.state==='playing' ||
                    state.state==='preparing';

      ui.toggle.textContent=running?'⏸':'▶';

      ui.toggle.setAttribute('aria-label',
        running
          ?t('Duraklat','Fasilə ver')
          :t('Oynat','Oynat')
      );

      ui.progress.max=String(
        Math.max(1,state.duration_ms||0)
      );

      if(!ui.progress.matches(':active'))
        ui.progress.value=String(
          state.position_ms||0
        );

      ui.time.textContent=
        duration(state.position_ms)+' / '+
        duration(state.duration_ms);

      if(Number.isFinite(state.volume) &&
         !ui.volume.matches(':active'))
        ui.volume.value=String(state.volume);
    }

    async function action(name,fields={}){
      const stamp=generation;

      if(!valid(stamp))return;

      if(!visible()&&
         ['play','resume','seek'].includes(name))
        return;

      if(roomPlaying&&
         ['play','resume'].includes(name)){
        status(t(
          'Oda müziği oynatılıyor.',
          'Otaq musiqisi səslənir.'
        ));
        return;
      }

      try{
        const reply=await bridge.request(
          name,fields
        );

        if(!valid(stamp))return;

        if(reply.status!=='ok'){
          status(t(
            'Müzik açılamadı. Listeyi yenile.',
            'Musiqi açılmadı. Siyahını yenilə.'
          ));
          return;
        }

        state=reply;
        renderPlayer();

      }catch{
        if(valid(stamp))
          status(t(
            'Oynatıcıya ulaşılamadı.',
            'Pleyer əlçatan deyil.'
          ));
      }
    }

    async function scan(force=false){
      const stamp=generation;

      if(!supported()||!valid(stamp)||
         scanning||(scanned&&!force))
        return;

      scanning=true;
      ui.permission.hidden=true;
      ui.refresh.disabled=true;

      status(t(
        'Müzikler aranıyor…',
        'Musiqilər axtarılır…'
      ));

      try{
        const permission=await bridge.request(
          'status'
        );

        if(!valid(stamp))return;

        if(permission.status!=='granted'){
          tracks=[];
          scanned=false;

          ui.permission.hidden=false;

          status(t(
            'Müziklerin için erişim izni gerekli.',
            'Musiqilər üçün giriş icazəsi lazımdır.'
          ));

          render();
          return;
        }

        const found=[];
        const ids=new Set();

        let offset=0;

        while(valid(stamp)&&offset<5000){
          let reply=await bridge.request(
            'list',{offset}
          );

          for(let retry=0;
              reply.status==='busy' &&
              retry<5 &&
              valid(stamp);
              retry++){

            await new Promise(resolve=>
              win.setTimeout(resolve,250)
            );

            if(!valid(stamp))return;

            reply=await bridge.request(
              'list',{offset}
            );
          }

          if(!valid(stamp))return;

          if(reply.status!=='ok' ||
             !Array.isArray(reply.tracks))
            throw Error('scan_failed');

          for(const row of reply.tracks.slice(0,100)){
            if(typeof row.id!=='string' ||
               ids.has(row.id))continue;

            ids.add(row.id);

            found.push({
              id:row.id,
              title:String(row.title||'').slice(0,256),
              artist:String(row.artist||'').slice(0,256),
              duration_ms:Number(row.duration_ms)||0,
              mime:String(row.mime||''),
              size:Number(row.size)||0
            });
          }

          if(reply.has_more!==true)break;

          if(reply.next_offset!==offset+100)
            throw Error('invalid_offset');

          offset=reply.next_offset;
        }

        if(!valid(stamp))return;

        tracks=found.slice(0,5000);
        scanned=true;
        limit=100;
        state={state:'idle'};

        status(tracks.length
          ?t('Telefonundaki müzikler hazır.',
              'Telefonundakı musiqilər hazırdır.')
          :t('Cihazda müzik bulunamadı.',
              'Cihazda musiqi tapılmadı.')
        );

        render();

      }catch{
        if(valid(stamp)){
          tracks=[];
          scanned=false;
          render();

          status(t(
            'Müzikler bulunamadı. Yeniden dene.',
            'Musiqilər tapılmadı. Yenidən yoxla.'
          ));
        }
      }finally{
        if(valid(stamp)){
          scanning=false;
          ui.refresh.disabled=false;
        }
      }
    }

    async function askPermission(){
      const stamp=generation;

      if(!valid(stamp))return;

      try{
        const reply=await bridge.request(
          'permission'
        );

        if(!valid(stamp))return;

        if(reply.status==='granted'){
          await scan(true);
          return;
        }

        status(t(
          'Android müzik iznini onayla.',
          'Android musiqi icazəsini təsdiqlə.'
        ));

      }catch{
        if(valid(stamp))
          status(t(
            'İzin açılamadı.',
            'İcazə açıla bilmədi.'
          ));
      }
    }

    function select(tab){
      if(!ui)return;

      if(selectedTab!==tab)close();
      selectedTab=tab;

      ui.local.hidden=tab!=='local';
      ui.queue.hidden=tab!=='queue';

      ui.localTab.setAttribute(
        'aria-selected',String(tab==='local')
      );

      ui.queueTab.setAttribute(
        'aria-selected',String(tab==='queue')
      );

      if(tab==='local')scan();
    }

    function skip(step){
      if(!tracks.length)return;

      const index=tracks.findIndex(
        x=>x.id===state.track_id
      );

      const next=index<0
        ?(step<0?tracks.length-1:0)
        :(index+step+tracks.length)%tracks.length;

      action('play',{track_id:tracks[next].id});
    }

    function localize(){
      if(!ui)return;

      ui.localTab.textContent=t(
        'Telefonum','Telefonum'
      );

      ui.queueTab.textContent=t(
        'Oda kuyruğu','Otaq növbəsi'
      );

      ui.permission.textContent=t(
        'Müzik erişimine izin ver',
        'Musiqiyə giriş icazəsi ver'
      );

      ui.refresh.textContent=t(
        'Yenile','Yenilə'
      );

      ui.more.textContent=t(
        'Daha fazla göster','Daha çox göstər'
      );

      ui.progress.setAttribute(
        'aria-label',
        t('Parçada ilerle','Musiqidə irəlilə')
      );

      ui.volume.setAttribute(
        'aria-label',
        t('Müzik ses düzeyi','Musiqinin səs səviyyəsi')
      );

      ui.search.placeholder=t(
        'Müzik veya sanatçı ara…',
        'Musiqi və ya ifaçı axtar…'
      );

      render();
    }

    function mount(panel){
      if(ui||!panel||!supported())return;

      const shell=panel.firstElementChild;
      const header=shell.firstElementChild;

      const tabs=element('div','lm-tabs');

      const local=element('section','lm-local');
      const queue=element('div','lm-queue');

      for(const node of [...shell.children]){
        if(node!==header)queue.append(node);
      }

      const localTab=button('',()=>select('local'));
      const queueTab=button('',()=>select('queue'));

      tabs.setAttribute('role','tablist');

      localTab.setAttribute('role','tab');
      queueTab.setAttribute('role','tab');

      tabs.append(localTab,queueTab);

      const search=element('input','lm-search');
      search.type='search';
      search.oninput=()=>{
        limit=100;
        render();
      };

      const controls=element('div','lm-controls');

      const permission=button('',askPermission);
      const refresh=button('',()=>scan(true));

      controls.append(permission,refresh);

      const note=element('p','lm-status');
      note.setAttribute('role','status');

      const count=element('small','lm-count');
      const list=element('div','lm-list');

      const more=button('',()=>{
        limit+=100;
        render();
      });

      const player=element('section','lm-player');

      const now=element('b','lm-now');

      const progress=element('input','lm-progress');
      progress.type='range';
      progress.min='0';
      progress.max='1';
      progress.value='0';

      progress.onchange=()=>action('seek',{
        position_ms:Number(progress.value)
      });

      const time=element('small','lm-time');

      const playback=element('div','lm-controls');

      const toggle=button('▶',()=>{
        if(state.state==='playing'||
           state.state==='preparing')
          action('pause');

        else if(state.state==='paused')
          action('resume');

        else{
          const track=tracks.find(
            x=>x.id===state.track_id
          )||tracks[0];

          if(track)action('play',{
            track_id:track.id
          });
        }
      });

      playback.append(
        button('⏮',()=>skip(-1)),
        toggle,
        button('⏹',()=>action('stop')),
        button('⏭',()=>skip(1))
      );

      const volume=element('input','lm-volume');
      volume.type='range';
      volume.min='0';
      volume.max='100';
      volume.value='70';

      volume.onchange=()=>action('volume',{
        volume:Number(volume.value)
      });

      player.append(
        now,progress,time,playback,volume
      );

      local.append(
        search,controls,note,count,
        list,more,player
      );

      shell.append(tabs,local,queue);

      ui={
        panel,local,queue,localTab,queueTab,
        search,permission,refresh,
        status:note,count,list,more,
        now,progress,time,toggle,volume
      };

      localize();
      select('local');
    }

    function setRoomPlayback(active){
      const next=active===true;

      if(roomPlaying===next)return;

      roomPlaying=next;

      if(next&&context)
        action('stop');
    }

    function reset(){
      close();
      roomPlaying=false;
      generation++;
      context=null;
      tracks=[];
      scanned=false;
      scanning=false;
      state={state:'idle'};
      limit=100;

      if(supported())
        bridge.request('clear').catch(()=>{});

      if(ui){
        ui.search.value='';
        ui.refresh.disabled=false;
        status('');
        render();
      }
    }

    function open(panel,scope,isValid){
      if(!supported())return;

      mount(panel);

      const same=context &&
        context.scope.id===scope.id &&
        context.scope.epoch===scope.epoch &&
        context.scope.access===scope.access;

      if(!same)reset();

      context={scope,valid:isValid};

      localize();
      select('local');
    }

    function resume(){
      if(!context)return;

      generation++;
      scanned=false;
      scanning=false;
      tracks=[];
      state={state:'idle'};

      render();

      if(visible())scan(true);
    }

    win.addEventListener(
      'lidya:local-music-resume',resume
    );

    win.addEventListener(
      'lidyachat:language-change',localize
    );

    win.setInterval(async()=>{
      if(!context||!visible()||polling)return;

      const stamp=generation;

      if(!valid(stamp)||!scanned)return;

      polling=true;

      try{
        const reply=await bridge.request(
          'player_state'
        );

        if(valid(stamp)&&reply.status==='ok'){
          state=reply;
          renderPlayer();
        }

        if(valid(stamp)&&
           reply.status==='permission_required'){
          resume();
        }
      }catch{}finally{
        polling=false;
      }
    },1000);

    return {mount,open,reset,close,setRoomPlayback};
  }

  if(typeof module!=='undefined'&&module.exports)
    module.exports={createTransport,install};
  else
    window.LidyaLocalMusicUI=install(window,document);
})();
