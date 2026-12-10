(()=>{
  'use strict';

  const BASE='/v1/admin/game-demo';

  // DEMO_UNO_V16
  const OKEY_ACTIONS=new Set([
    'draw','return_discard','open',
    'preview_lay','auto_lay','lay',
    'replace','discard','next_hand'
  ]);

  const UNO_ACTIONS=new Set([
    'play','draw','pass','color',
    'uno','catch','challenge',
    'accept4','next_hand'
  ]);

  // DEMO_LUDO_V17

  const LUDO_ACTIONS=new Set([
    'roll','move'
  ]);

  const FIELDS=[
    'source','tile','finish_tile',
    'groups','meld_id','end','face',
    'index','tiles','plan',
    'card','color','call_uno','target',
    'token','die'
  ];

  function createTransport(request,options={}){

    const game=options.game||'okey101';

    if(!['okey101','uno','ludo'].includes(game)){
      throw Error('Geçersiz demo oyunu.');
    }

    const actions={
      okey101:OKEY_ACTIONS,
      uno:UNO_ACTIONS,
      ludo:LUDO_ACTIONS
    }[game];

    let current=null;
    let closed=false;
    let chain=Promise.resolve();

    function run(fn){
      const result=chain.then(fn);
      chain=result.catch(()=>{});
      return result;
    }

    function verify(v){
      if(
        !v?.demo ||
        v.game!==game ||
        !/^[a-f0-9]{32}$/.test(v.demo_id) ||
        v.balance!==0 ||
        v.state?.pool!==0 ||
        !Array.isArray(v.seats) ||
        v.seats.length!==4 ||
        v.seats.some(p=>!p.user_id.startsWith('demo-'))
      ){
        throw Error('Demo güvenlik doğrulaması başarısız.');
      }

      return v;
    }

    function path(){
      if(!current)throw Error('Demo oturumu kapalı.');

      return BASE+'/sessions/'+
        encodeURIComponent(current.demo_id);
    }

    async function create(settings){
      if(closed)throw Error('Demo kapalı.');

      current=verify(await request(
        BASE+'/sessions','POST',{
          game,
          scenario:options.scenario||'normal',
          victory:settings.victory==='points'
            ?'points':'quick',
          mode:settings.mode==='paired'?'paired':'solo',
          hand_count:[1,3,5,7].includes(
            settings.hand_count
          )?settings.hand_count:3,
          progressive:settings.progressive===true,
          penalties:settings.penalties!==false
        }
      ));

      return view();
    }

    function view(){
      const result=JSON.parse(JSON.stringify(current));

      if(game==='okey101'&&result?.state){
        result.state.payouts={
          '1':0,'2':0,'3':0,'4':0
        };
      }

      return result;
    }

    async function refresh(){

      if(current?.state?.status==='closed'){
        return view();
      }

      current=verify(await request(
        path(),'GET'
      ));

      const s=current.state;

      if(
        game==='okey101' &&
        s.status==='hand_finished' &&
        Number.isFinite(s.next_hand_at) &&
        current.server_time>=s.next_hand_at
      ){
        current=verify(await request(
          path()+'/action','POST',{
            action:'next_hand',
            version:s.version
          }
        ));

      }else if(
        s.status==='playing' &&
        s.players.find(
          p=>p.seat===s.turn
        )?.bot
      ){
        current=verify(await request(
          path()+'/bots','POST',{
            version:s.version,
            limit:1
          }
        ));
      }

      return view();
    }

    return {

      start(){
        return run(()=>create(options));
      },

      handle(route,opts={}){
        return run(async()=>{

          if(closed||!current){
            throw Error('Demo oturumu kapalı.');
          }

          if(route!=='/rooms/demo/'+game){
            throw Error('Gerçek oda erişimi engellendi.');
          }

          const method=opts.method||'GET';

          if(method==='GET'){
            return refresh();
          }

          if(method!=='POST'){
            throw Error('Geçersiz demo işlemi.');
          }

          const body=JSON.parse(opts.body||'{}');
          const s=current.state;

          if(
            body.round_id!==s.round_id ||
            body.version!==s.version
          ){
            throw Error('Demo güncellendi; tekrar deneyin.');
          }

          if(
            body.action==='restart' ||
            body.action==='create'
          ){
            if(!['finished','closed'].includes(s.status)){
              throw Error('Önce mevcut demo tamamlanmalı.');
            }

            return create({
              mode:body.mode??s.mode,
              victory:body.victory??s.victory,
              hand_count:body.hand_count??s.hand_count,
              progressive:body.progressive??s.progressive,
              penalties:body.penalties??s.penalties
            });
          }

          if(['uno','ludo'].includes(game)&&body.action==='close'){

            if(s.status!=='closed'){
              await request(path(),'DELETE');

              current.state.status='closed';
              current.state.version++;
            }

            return view();
          }

          if(!actions.has(body.action)){
            throw Error('Bu işlem demo modunda kullanılamaz.');
          }

          const payload={
            action:body.action,
            version:body.version
          };

          for(const key of FIELDS){
            if(Object.hasOwn(body,key)){
              payload[key]=body[key];
            }
          }

          current=verify(await request(
            path()+'/action','POST',payload
          ));

          return view();
        });
      },

      close(){
        return run(async()=>{
          closed=true;

          if(!current)return;

          if(current.state.status==='closed'){
            current=null;
            return;
          }

          const target=path();
          current=null;

          await request(target,'DELETE');
        });
      }
    };
  }

  async function mountGame(
    container,request,options={},alive=()=>true
  ){

    const game=options.game||'okey101';

    const pages={
      okey101:'game-demo-okey.html',
      uno:'game-demo-uno.html',
      ludo:'game-demo-ludo.html'
    };

    if(!Object.hasOwn(pages,game)){
      throw Error('Geçersiz demo oyunu.');
    }

    const transport=createTransport(
      request,options
    );

    await transport.start();

    if(!alive()||!container.isConnected){
      await transport.close().catch(()=>{});
      return null;
    }

    const frame=document.createElement('iframe');

    frame.title={
      okey101:'101 Okey Demo',
      uno:'UNO Demo',
      ludo:'Ludo Demo'
    }[game];
    frame.className='lidya-game-demo-frame';

    frame.setAttribute(
      'sandbox','allow-scripts allow-modals'
    );

    frame.referrerPolicy='no-referrer';

    frame.style.cssText=
      'display:block;width:100%;height:100%;border:0;';


    // OKEY_WINDOW_TOGGLE_V212

    const originalStyle=container.getAttribute('style');

    const preference='lidya.okey.demo.expanded.v212';

    let expanded=false;
    let toggle=null;

    function restoreStyle(){

      if(originalStyle===null){
        container.removeAttribute('style');
      }else{
        container.setAttribute(
          'style',originalStyle
        );
      }
    }

    function setExpanded(value){

      if(game!=='okey101'||!toggle)return;

      expanded=!!value;

      restoreStyle();

      if(expanded){

        Object.assign(container.style,{
          position:'fixed',
          inset:'0',
          width:'100%',
          height:'100dvh',
          maxWidth:'100%',
          maxHeight:'100dvh',
          margin:'0',
          border:'0',
          borderRadius:'0',
          zIndex:'2147483647',
          overflow:'hidden',
          boxSizing:'border-box'
        });

      }else{

        container.style.position='relative';
      }

      container.dataset.okeyExpanded=
        String(expanded);

      const title=expanded?'Küçült':'Büyüt';

      toggle.textContent=expanded?'⤡':'⤢';

      toggle.title=title;
      toggle.setAttribute('aria-label',title);

      toggle.setAttribute(
        'aria-pressed',String(expanded)
      );

      try{
        localStorage.setItem(
          preference,String(expanded)
        );
      }catch{}
    }

    function mountWindowToggle(){

      if(game!=='okey101')return;

      toggle=document.createElement('button');

      toggle.type='button';

      toggle.className='lidya-okey-window-toggle';

      toggle.style.cssText=[
        'position:absolute',
        'top:2px',
        'right:3px',
        'z-index:10',
        'width:35px',
        'height:30px',
        'min-height:30px',
        'padding:0',
        'display:grid',
        'place-items:center',
        'border:1px solid #b18a4c',
        'border-radius:7px',
        'background:#064735',
        'color:#e7c782',
        'font:700 21px system-ui',
        'cursor:pointer',
        'touch-action:manipulation'
      ].join(';');

      toggle.onclick=()=>{
        setExpanded(!expanded);
      };

      container.append(toggle);

      let saved=false;

      try{
        saved=localStorage.getItem(
          preference
        )==='true';
      }catch{}

      setExpanded(saved);
    }

    // DEMO_SECURITY_V110A

    let disposed=false;
    let watchdog=null;

    function reply(message){
      if(!disposed){
        frame.contentWindow?.postMessage(
          message,'*'
        );
      }
    }


    // OKEY_THEME_SYNC_V27

    let lastTheme=null;

    function currentTheme(){

      return document.documentElement
        .getAttribute('data-eris-theme')==='dark'
        ?'dark'
        :'light';
    }

    function syncOkeyTheme(){

      if(game!=='okey101'||disposed)return;

      const theme=currentTheme();

      if(theme===lastTheme)return;

      lastTheme=theme;

      reply({
        scope:'lidya-game-demo',
        type:'theme',
        theme
      });
    }

    async function dispose(){
      if(disposed)return;

      disposed=true;

      window.removeEventListener(
        'message',receive
      );

      observer.disconnect();
      clearInterval(watchdog);

      if(toggle){

        toggle.remove();
        toggle=null;

        restoreStyle();

        delete container.dataset.okeyExpanded;
      }

      frame.remove();


      await transport.close().catch(()=>{});
    }

    async function receive(e){

      if(
        disposed ||
        e.source!==frame.contentWindow ||
        e.origin!=='null'
      )return;

      if(!alive()||!frame.isConnected){
        await dispose();
        return;
      }

      const m=e.data;

      if(!m||m.scope!=='lidya-game-demo')return;

      if(m.type==='ready'){
        reply({
          scope:'lidya-game-demo',
          type:'init',
          ...(game==='okey101'
            ?{theme:currentTheme()}
            :{})
        });

        if(game==='okey101'){
          lastTheme=currentTheme();
        }
        return;
      }

      if(
        m.type!=='request' ||
        !Number.isSafeInteger(m.id)
      )return;

      try{
        const value=await transport.handle(
          m.route,m.options
        );

        if(!alive()){
          await dispose();
          return;
        }

        reply({
          scope:'lidya-game-demo',
          type:'result',
          id:m.id,
          value
        });

      }catch(error){

        if([401,403,404].includes(error.status)){
          try{
            options.onDenied?.(error.message);
          }finally{
            await dispose();
          }

          return;
        }

        reply({
          scope:'lidya-game-demo',
          type:'error',
          id:m.id,
          message:String(
            error.message||'Demo hatası'
          ),
          status:error.status||400
        });
      }
    }

    const observer=new MutationObserver(()=>{
      if(!frame.isConnected||!alive()){
        dispose();
      }
    });

    window.addEventListener('message',receive);

    frame.src='./'+pages[game]+(game==='okey101'?'?v=212':'?v=3');


    container.replaceChildren(frame);

    mountWindowToggle();


    observer.observe(document.body,{
      childList:true,
      subtree:true
    });

    watchdog=setInterval(()=>{
      if(!frame.isConnected||!alive()){
        dispose();
        return;
      }

      syncOkeyTheme();

    },1000);

    return {frame,dispose};
  }

  window.LidyaGameDemoBridge={
    createTransport,
    mountGame,

    mountOkey(container,request,options={},alive){
      return mountGame(
        container,request,
        {...options,game:'okey101'},alive
      );
    },

    mountLudo(container,request,options={},alive){
      return mountGame(
        container,request,
        {...options,game:'ludo'},alive
      );
    },

    mountUno(container,request,options={},alive){
      return mountGame(
        container,request,
        {...options,game:'uno'},alive
      );
    }
  };

})();
