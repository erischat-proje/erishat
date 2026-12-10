/* Real room, 101 renderer, full production CSS; transport is deterministic. */
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const frontend=path.resolve('frontend'),assets=path.resolve(process.env.ERIS_ASSET_ROOT||'frontend');
const html=fs.readFileSync(frontend+'/erischat-main.html','utf8');
const inline=[...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n');
const links=[...html.matchAll(/<link[^>]+href=["']([^"']+\.css(?:\?[^"']*)?)["']/g)].map(m=>`<link rel="stylesheet" href="${m[1]}">`).join('');
(async()=>{
 const server=http.createServer((req,res)=>{const name=decodeURIComponent(new URL(req.url,'http://local').pathname);if(name==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');return res.end('<!doctype html><html data-eris-theme="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+inline+'</style>'+links+'</head><body></body></html>');}const relative=name.replace(/^\//,'');let file=path.resolve(frontend,relative);if(!file.startsWith(frontend+'/'))return res.writeHead(403).end();if(!fs.existsSync(file))file=path.resolve(assets,relative);if(!fs.existsSync(file))return res.writeHead(404).end();res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':'image/png');fs.createReadStream(file).pipe(res);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:process.env.ERIS_CHROMIUM_EXECUTABLE,args:process.env.ERIS_SERVERLESS_CHROMIUM?['--no-sandbox','--no-zygote','--single-process','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'],headless:true});
 const page=await browser.newPage({viewport:{width:393,height:820},reducedMotion:'reduce'}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin);await page.evaluate(()=>{
  window.toast=()=>{};window.posts=[];window.failNext=false;window.holdPost=false;window.apiDelay=null;
  window.fixture={my_id:'u1',balance:5000,unlocked:true,can_manage:true,server_time:Date.now()/1000,seats:[1,2,3,4].map(n=>({seat:n,user_id:'u'+n,name:['Sen','Ayşe','Mehmet','Zeynep'][n-1]})),suggestions:[],pair_suggestions:[],lay_options:[],can_return_discard:false};
  fixture.state={round_id:'qa-101',version:1,status:'playing',mode:'solo',progressive:false,penalties:true,hand_number:1,hand_count:3,threshold:101,pair_threshold:5,host:'u1',pool:200,turn:1,phase:'discard',indicator:25,joker:[0,1],stock_count:20,deadline:Date.now()/1000+45,history:[],events:[],penalty_log:[],melds:[],discards:{1:[],2:[37],3:[60],4:[83]},players:fixture.seats.map(q=>({...q,stake:50,score:0,opened:null,hand_count:q.seat===1?22:21,...(q.seat===1?{hand:[0,1,2,3,4,5,26,27,28,29,30,52,53,54,55,56,78,79,80,81,104,105]}:{})}))};
  window.room={id:'qa-room',public_id:'123456789012',name:'Lidya 101 Masası',level:4,current_user_id:'u1',current_user_seat:1,is_owner:true,seat_count:12,seats:Array.from({length:12},(_,i)=>({seat_number:i+1,...(i<4?{user_id:'u'+(i+1),nickname:['Sen','Ayşe','Mehmet','Zeynep'][i]}:{})}))};
  window.ErisRoom={join:async()=>{},get:async()=>room,leave:async()=>{},leaveSeat:async()=>{}};
  window.ErisPlatform={getAccessToken:()=> 'qa-token',getRealtimeUrl:()=> 'ws://fixture',api:async(p,opts)=>{
   if(p.endsWith('/chat-history?before=1&limit=100'))return {messages:[{id:-1,nickname:'Önceki',text:'Geçmiş mesaj'}],has_more:false};
   if(!p.endsWith('/okey101'))return p.includes('blocks')?[]:{};
   if(opts){const body=JSON.parse(opts.body);posts.push(body);if(holdPost)await new Promise(r=>apiDelay=r);if(failNext){failNext=false;throw new Error('Bağlantı kesildi');}if(body.action==='create'||body.action==='restart'){fixture.state.round_id='qa-lobby';Object.assign(fixture.state,body,{status:'lobby',players:[]});}if(body.action==='ready'){fixture.state.players=[{seat:1,user_id:'u1',name:'Sen',stake:body.stake,score:0}];}if(body.action==='configure')Object.assign(fixture.state,body);if(body.action==='discard'){fixture.state.players[0].hand=fixture.state.players[0].hand.filter(t=>t!==body.tile);fixture.state.players[0].hand_count--;fixture.state.discards['1'].push(body.tile);fixture.state.phase='draw';fixture.state.turn=2;}if(body.action==='draw'){fixture.state.players[0].hand.push(32);fixture.state.players[0].hand_count++;fixture.state.stock_count--;fixture.state.phase='discard';}fixture.state.version++;}
   fixture.server_time=Date.now()/1000;return structuredClone(fixture);
  }};
  class Socket{constructor(){this.readyState=1;queueMicrotask(()=>this.onopen?.());}send(data){const d=JSON.parse(data);if(d.type==='room_chat')this.message({type:'room_chat',id:9000,nickname:'Sen',text:d.text});}close(){this.readyState=3;}message(d){this.onmessage?.({data:JSON.stringify(d)});}}window.WebSocket=Socket;Socket.OPEN=1;
 });
 for(const script of ['device-layout.js','room-live.js','room-reference-ui.js','room-screen-fit.js','room-modern-audio.js','room-okey101.js'])await page.addScriptTag({url:origin+'/'+script});
 await page.evaluate(()=>openRoom('qa-room','Lidya 101'));await page.waitForSelector('.o101-root[data-phase="playing"]');
 // Exercise all compose accessories, exactly as the room audio/emoji/gift modules add them.
 await page.evaluate(()=>{const row=document.querySelector('.eris-room-compose');for(const [id,label] of [['erisRoomEmojiButton','☺'],['erisRoomMicInline','♩'],['erisRoomAudioOutput','♫'],['erisRoomGiftInline','◇']])if(!document.getElementById(id)){const b=document.createElement('button');b.id=id;b.textContent=label;row.append(b);}__erisRoomSocket.message({type:'room_history',messages:Array.from({length:12},(_,i)=>({id:i+1,user_id:'u2',nickname:'Ayşe',text:'Mesaj '+(i+1)+' · Güzel bir oyun olsun.\nHepinize iyi şanslar.'}))});});
 let cases=0;
 for(const [width,height] of [[320,640],[360,740],[393,820],[430,932],[768,1024],[1024,768],[844,390],[640,360],[393,450]])for(const theme of ['light','dark']){
  await page.setViewportSize({width,height});await page.evaluate(theme=>document.documentElement.dataset.erisTheme=theme,theme);await page.waitForTimeout(80);
  const fit=await page.evaluate(()=>{const r=n=>n.getBoundingClientRect(),root=document.querySelector('.o101-root'),chat=document.querySelector('.eris-room-chat'),list=document.getElementById('erisLiveChat'),rack=document.querySelector('.o101-rack'),a=r(root),b=r(chat),l=r(list),row=r(document.querySelector('.eris-room-compose'));const intersection=Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));list.scrollTop=list.scrollHeight;return {intersection,chatWidth:b.width,listHeight:l.height,composeHeight:row.height,rootWidth:a.width,felt:getComputedStyle(document.querySelector('.o101-table')).backgroundImage,rackLabel:getComputedStyle(document.querySelector('.o101-rack-title')).color,rootOverflow:root.scrollWidth>root.clientWidth+1,rackOverflow:rack.scrollWidth>rack.clientWidth+1,twoMessages:[...list.children].filter(n=>!n.hidden&&r(n).top>=l.top-1&&r(n).bottom<=l.bottom+1).length,tiles:[...rack.querySelectorAll('button')].map(n=>({color:getComputedStyle(n).color,fill:getComputedStyle(n.querySelector('b')).webkitTextFillColor,suit:n.dataset.suit,w:r(n).width,h:r(n).height})),primaryVisible:[...document.querySelectorAll('.o101-primary-actions button')].every(n=>r(n).bottom<=a.bottom+1&&r(n).top>=a.top)};});


  /* OKEY_V210_THEME_EXPECTATIONS */
  assert(
    fit.felt.includes(
      theme==='light'
        ?'234, 217, 181'
        :'8, 100, 71'
    ),
    fit.felt
  );
  assert.equal(
    fit.rackLabel,
    theme==='light'
      ?'rgb(81, 55, 25)'
      :'rgb(249, 227, 180)'
  );assert.equal(fit.intersection,0,JSON.stringify({width,height,theme,fit}));assert(!fit.rootOverflow&&!fit.rackOverflow,JSON.stringify({width,height,theme,fit}));assert(fit.twoMessages>=2,JSON.stringify({width,height,theme,fit}));assert(fit.tiles.every(t=>t.color!=='rgb(255, 255, 255)'&&t.fill===t.color&&t.w>=18&&t.h>=34),JSON.stringify({width,height,theme,fit}));cases++;
 }
 await page.setViewportSize({width:393,height:820});await page.evaluate(()=>document.documentElement.dataset.erisTheme='dark');await page.waitForTimeout(100);await page.screenshot({path:'/tmp/lidya-101-dark.png'});
 await page.evaluate(()=>document.documentElement.dataset.erisTheme='light');await page.screenshot({path:'/tmp/lidya-101-light.png'});
 // Number colours are distinct, true/fake okey accessible labels survive global room CSS.
 const colors=await page.locator('.o101-rack [data-suit]').evaluateAll(nodes=>[...new Set(nodes.map(n=>getComputedStyle(n).color))]);assert.equal(colors.length,4);
 assert.equal(await page.locator('.o101-rack .fake').count(),2);assert((await page.locator('.o101-rack .wild').first().getAttribute('aria-label')).includes('gerçek okey'));
 // Single selection, touch-friendly reorder and multiple selection.
 await page.locator('.o101-rack [data-tile="1"]').click();assert.equal(await page.locator('.o101-rack [aria-pressed="true"]').count(),1);await page.locator('.o101-tools summary').click();assert(await page.locator('[data-action="discard"]').isEnabled());
 await page.locator('[data-action="move-right"]').click();assert.equal(await page.locator('.o101-rack button').nth(2).getAttribute('data-tile'),'1');assert(await page.locator('.o101-tools').evaluate(n=>n.open));
 await page.locator('.o101-rack [data-tile="2"]').click();assert(await page.locator('[data-action="discard"]').isDisabled());await page.locator('[data-action="clear-selection"]').click();assert.equal(await page.locator('.o101-rack [aria-pressed="true"]').count(),0);
 await page.locator('.o101-quick-tools [data-action="sort"]').click();await page.locator('.o101-tools summary').click();
 // A server update must retain the public table's scroll and must not alter room chat scroll.
 await page.evaluate(()=>{fixture.state.melds=Array.from({length:12},(_,i)=>({id:'m'+i,owner:2,kind:'run',tiles:[40,41,42],faces:[[1,2],[1,3],[1,4]]}));fixture.state.version++;});await page.waitForSelector('[data-meld="m11"]');
 const scroll=await page.evaluate(()=>{const t=document.querySelector('.o101-table-melds');t.scrollTop=100;return t.scrollTop;});await page.locator('.o101-rack [data-tile="1"]').click();assert.equal(await page.locator('.o101-table-melds').evaluate(n=>n.scrollTop),scroll);
 // New messages do not drag readers away from history. The unread button returns to latest.
 await page.locator('#erisLiveChat').evaluate(n=>n.scrollTop=0);await page.waitForTimeout(60);await page.evaluate(()=>__erisRoomSocket.message({type:'room_chat',id:100,nickname:'Mehmet',text:'Yeni gelen mesaj'}));assert.equal(await page.locator('#erisLiveChat').evaluate(n=>n.scrollTop),0);assert(await page.locator('[data-chat-latest]').isVisible());await page.locator('[data-chat-latest]').click();assert(await page.locator('[data-chat-latest]').isHidden());assert(await page.locator('#erisLiveChat').evaluate(n=>Math.abs(n.scrollHeight-n.clientHeight-n.scrollTop)<2));
 await page.locator('#erisLiveChat').evaluate(n=>n.scrollTop=0);await page.waitForTimeout(60);const before=await page.locator('#erisLiveChat .eris-chat-msg').first().evaluate(n=>n.getBoundingClientRect().top);await page.locator('[data-history-more]').click();const after=await page.locator('#erisLiveChat [data-message-id="1"]').evaluate(n=>n.getBoundingClientRect().top);assert(Math.abs(before-after)<2);assert(await page.locator('[data-history-more]').isHidden());
 await page.locator('#erisLiveInput').fill('Odadan gönderilen mesaj');await page.locator('#erisLiveSend').click();await page.waitForSelector('[data-message-id="9000"]');assert.equal(await page.locator('#erisLiveInput').inputValue(),'');
 // Rules and scores close correctly without covering chat.
 await page.locator('[data-action="rules"]').click();assert(await page.locator('.o101-rule-overlay').isVisible());await page.locator('[data-action="close-rules"]').click();await page.locator('[data-action="scores"]').click();assert(await page.locator('.o101-score-panel').isVisible());await page.locator('.o101-score-panel [data-action="scores"]').click();
 // In-flight duplicate clicks produce one mutation; failure retry reuses the request key.
 await page.evaluate(()=>{holdPost=true;failNext=true;});await page.locator('.o101-tools summary').click();await page.locator('[data-action="discard"]').click();await page.waitForFunction(()=>!!apiDelay);assert.equal(await page.locator('.o101-root').getAttribute('aria-busy'),'true');assert(await page.locator('[data-action="discard"]').isDisabled());await page.evaluate(()=>{holdPost=false;apiDelay();});await page.waitForSelector('[data-action="retry"]');const key=await page.evaluate(()=>posts.at(-1).request_key);await page.locator('[data-action="retry"]').click();await page.waitForFunction(()=>fixture.state.turn===2);assert.equal(await page.evaluate(()=>posts.at(-1).request_key),key);assert.equal(await page.locator('.o101-rack button').count(),21);
 // Spectators have no private rack; a new round resets selections and returns a full rack.
 await page.evaluate(()=>{fixture.my_id='spectator';fixture.state.players[0].hand=undefined;fixture.state.version++;});await page.waitForSelector('.o101-watch');assert(!(await page.locator('.o101-table-players').innerText()).includes('(Sen)'));assert.equal(await page.locator('.o101-rack [data-tile]').count(),0);
 await page.evaluate(()=>{fixture.my_id='u1';fixture.state.round_id='qa-102';fixture.state.version=1;fixture.state.turn=1;fixture.state.phase='draw';fixture.state.players[0].hand=[0,1,2,3,4,5,26,27,28,29,30,52,53,54,55,56,78,79,80,81,104];});await page.waitForSelector('.o101-rack');assert(await page.locator('.o101-stock-count').isEnabled());await page.locator('.o101-stock-count').click();await page.waitForFunction(()=>fixture.state.phase==='discard');assert.equal(await page.locator('.o101-rack button').count(),22);
 // Finished results return to a configurable lobby; stake changes retain mode/hand choices.
 await page.evaluate(()=>{Object.assign(fixture.state,{status:'finished',winners:[1],payouts:{1:200},version:fixture.state.version+1});});await page.waitForSelector('.o101-result');await page.locator('[data-action="menu"]').click();
 await page.locator('[data-config="mode"]').selectOption('paired');await page.locator('[data-config="handCount"]').selectOption('5');await page.locator('[data-action="stake"][data-stake="100"]').click();assert.equal(await page.locator('[data-config="mode"]').inputValue(),'paired');assert.equal(await page.locator('[data-config="handCount"]').inputValue(),'5');await page.locator('[data-action="create"]').click();await page.waitForFunction(()=>fixture.state.status==='lobby');assert.equal(await page.evaluate(()=>posts.at(-1).mode),'paired');assert.equal(await page.evaluate(()=>posts.at(-1).hand_count),5);await page.locator('[data-action="ready"]').click();await page.waitForFunction(()=>fixture.state.players.length===1);assert.equal(await page.evaluate(()=>posts.at(-1).stake),100);assert(await page.locator('[data-action="start"]').isDisabled());
 // Closing the game preserves the room. Reopening works; leaving removes game state.
 await page.locator('[data-action="hide"]').click();assert.equal(await page.locator('.o101-root').count(),0);assert(await page.locator('#erisRoomSurface').evaluate(n=>n.classList.contains('show')));await page.evaluate(()=>ErisOkey101.open());await page.waitForSelector('.o101-root');
 await page.setViewportSize({width:844,height:390});await page.waitForTimeout(100);await page.screenshot({path:'/tmp/lidya-101-landscape.png'});
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('erischat:room-closed')));assert.equal(await page.locator('.o101-root').count(),0);
 assert.deepEqual(errors,[]);console.log(`PASS: ${cases} viewport/theme cases; four tile colours; true/fake jokers; rack selection/reorder; draw/discard; duplicate prevention and idempotent retry; spectators; table scroll; two visible messages; history anchoring; unread navigation; send; dialogs; reopen/leave`);
 await browser.close();await new Promise(r=>server.close(r));
})().catch(e=>{console.error(e);process.exit(1)});
