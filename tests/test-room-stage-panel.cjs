const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');

const root=path.resolve(__dirname,'..');

function setup(){
  let now=1000;

  let source=fs.readFileSync(
    path.join(root,'frontend/room-stage-panel.js'),
    'utf8'
  );

  source=source.replace(/\}\)\(\);\s*$/,`
    window.stageTest={
      countdownText,
      setState(value,at){
        state=value;
        countdownStateAt=at;
      }
    };
  })();
  `);

  const sandbox={
    window:{addEventListener(){}},
    document:{addEventListener(){}},
    performance:{now:()=>now}
  };

  vm.createContext(sandbox);
  vm.runInContext(source,sandbox);

  return {
    api:sandbox.window.stageTest,
    setNow:value=>{now=value}
  };
}

test('Stage idle countdown',()=>{
  const {api}=setup();

  api.setState({duration_seconds:180},1000);

  assert.equal(api.countdownText(),'03:00');
});

test('Stage live countdown and deadline',()=>{
  const {api,setNow}=setup();

  api.setState({
    performance:{remaining_seconds:65}
  },1000);

  setNow(2000);
  assert.equal(api.countdownText(),'01:04');

  setNow(66000);
  assert.equal(api.countdownText(),'00:00');

  setNow(90000);
  assert.equal(api.countdownText(),'00:00');
});

test('Stage server resynchronization',()=>{
  const {api,setNow}=setup();

  setNow(90000);

  api.setState({
    performance:{remaining_seconds:30}
  },90000);

  assert.equal(api.countdownText(),'00:30');
});

test('Stage HTML assets connected once',()=>{
  const html=fs.readFileSync(
    path.join(root,'frontend/erischat-main.html'),
    'utf8'
  );

  for(const file of [
    'room-stage-panel.js',
    'room-stage-panel.css'
  ]){
    assert.equal(html.split('./'+file).length-1,1);
  }
});

// STAGE_FEATURE_TESTS_V12G1

function featureSetup(){
  const calls=[];

  function element(tag){
    return {
      tagName:tag,
      className:'',
      textContent:'',
      children:[],
      value:'',
      disabled:false,
      append(...nodes){
        this.children.push(...nodes);
      },
      setAttribute(key,value){
        this[key]=value;
      }
    };
  }

  const win={
    ErisCurrentRoomId:'room1',
    ErisCurrentUserId:'owner',
    ErisPlatform:{
      getAccessToken:()=> 'token1'
    },
    ErisRoom:{
      members:async()=>[
        {user_id:'owner',nickname:'Owner'},
        {user_id:'judge1',nickname:'Judge'},
        {user_id:'guest1',nickname:'Guest'}
      ]
    },
    addEventListener(){}
  };

  let source=fs.readFileSync(
    path.join(root,'frontend/room-stage-panel.js'),
    'utf8'
  );

  source=source.replace(/\}\)\(\);\s*$/,`
    ctx={
      platform:window.ErisPlatform,
      token:'token1',
      roomId:'room1',
      userId:'owner',
      requests:new Set()
    };

    state={
      active:true,
      session_id:'session1',
      can_manage:true,
      host_user_id:'owner',
      judges:[
        {slot:1,status:'empty'},
        {slot:2,status:'accepted',user_id:'judge1'},
        {slot:3,status:'empty'}
      ]
    };

    render=()=>{};

    act=(url,body,method)=>{
      calls.push({url,body,method});
    };

    window.featureTest={
      renderReactions,
      renderJuryPicker,
      openJuryPicker,
      renderRankings,
      loadRankings,
      context:ctx,
      setRequest(fn){request=fn},
      setManage(value){state.can_manage=value}
    };
  })();
  `);

  const sandbox={
    window:win,
    calls,
    document:{
      hidden:false,
      createElement:element,
      getElementById(){
        return {
          classList:{contains:()=>true}
        };
      },
      addEventListener(){}
    },
    performance:{now:()=>1000}
  };

  vm.createContext(sandbox);
  vm.runInContext(source,sandbox);

  return {
    api:win.featureTest,
    win,calls,element
  };
}

function stageNodes(node){
  return [
    node,
    ...node.children.flatMap(stageNodes)
  ];
}

function stageText(node){
  return stageNodes(node)
    .map(n=>n.textContent).join(' ');
}

test('Stage five-star voting payload',()=>{
  const x=featureSetup();
  const parent=x.element('div');

  x.api.renderReactions(parent,{
    entry_id:'entry1',
    can_vote:true
  },'session1',false);

  const buttons=stageNodes(parent)
    .filter(n=>n.tagName==='button');

  assert.equal(buttons.length,5);

  buttons[4].onclick();

  assert.equal(x.calls[0].url,'/vote');
  assert.equal(x.calls[0].body.score,5);
  assert.equal(
    x.calls[0].body.entry_id,'entry1'
  );
  assert.equal(
    x.calls[0].body.session_id,'session1'
  );
});

test('Stage applause payload',()=>{
  const x=featureSetup();
  const parent=x.element('div');

  x.api.renderReactions(parent,{
    entry_id:'entry1',
    can_applaud:true
  },'session1',false);

  const b=stageNodes(parent)
    .find(n=>n.tagName==='button');

  b.onclick();

  assert.equal(x.calls[0].url,'/applause');
  assert.equal(
    x.calls[0].body.entry_id,'entry1'
  );
});

test('Stage duplicate reactions hidden',()=>{
  const x=featureSetup();
  const parent=x.element('div');

  x.api.renderReactions(parent,{
    entry_id:'entry1',
    can_vote:false,
    can_applaud:false,
    my_vote:5,
    applauded:true
  },'session1',false);

  assert.equal(
    stageNodes(parent)
      .filter(n=>n.tagName==='button').length,
    0
  );

  assert.match(stageText(parent),/5\/5/);
  assert.match(stageText(parent),/Alkışladın/);
});

test('Stage unfinished scores stay hidden',()=>{
  const x=featureSetup();
  const parent=x.element('div');

  x.api.renderReactions(parent,{
    entry_id:'entry1',
    results_final:false,
    average_score:4.75
  },'session1',false);

  assert.ok(
    !stageText(parent).includes('4.75')
  );
});

test('Stage finalized score visible',()=>{
  const x=featureSetup();
  const parent=x.element('div');

  x.api.renderReactions(parent,{
    entry_id:'entry1',
    results_final:true,
    average_score:4.75
  },'session1',true);

  assert.match(stageText(parent),/4.75/);
  assert.match(
    stageText(parent),/Kesinleşen sonuç/
  );
});

test('Stage zero-vote result',()=>{
  const x=featureSetup();
  const parent=x.element('div');

  x.api.renderReactions(parent,{
    entry_id:'entry1',
    results_final:true,
    average_score:null
  },'session1',true);

  assert.match(
    stageText(parent),/Oy kullanılmadı/
  );
});

test('Stage jury member filtering',async()=>{
  const x=featureSetup();
  const parent=x.element('div');

  await x.api.openJuryPicker(
    x.api.context,'session1',1
  );

  x.api.renderJuryPicker(
    parent,x.api.context,'session1'
  );

  const select=stageNodes(parent)
    .find(n=>n.tagName==='select');

  assert.ok(select);

  const ids=select.children.map(n=>n.value);

  assert.ok(ids.includes('guest1'));
  assert.ok(!ids.includes('owner'));
  assert.ok(!ids.includes('judge1'));
});

test('Stage unauthorized jury picker',async()=>{
  const x=featureSetup();

  x.api.setManage(false);

  await x.api.openJuryPicker(
    x.api.context,'session1',1
  );

  assert.equal(
    x.api.context.stagePicker,undefined
  );
});

test('Stage jury invitation payload',async()=>{
  const x=featureSetup();
  const parent=x.element('div');

  await x.api.openJuryPicker(
    x.api.context,'session1',3
  );

  x.api.renderJuryPicker(
    parent,x.api.context,'session1'
  );

  const select=stageNodes(parent)
    .find(n=>n.tagName==='select');

  select.value='guest1';
  select.onchange();

  const invite=stageNodes(parent).find(n=>
    n.tagName==='button'&&
    stageText(n).includes('Davet gönder')
  );

  assert.equal(invite.disabled,false);

  invite.onclick();

  assert.equal(x.calls[0].url,'/judges/invite');
  assert.equal(x.calls[0].body.slot,3);
  assert.equal(
    x.calls[0].body.user_id,'guest1'
  );
});

test('Stage rankings maximum 50',async()=>{
  const x=featureSetup();

  x.api.setRequest(async(c,url)=>{
    assert.equal(url,'/rankings?period=daily');

    return {
      rankings:Array.from({length:75},(_,i)=>({
        rank:i+1,
        nickname:'Artist '+(i+1),
        average_score:5,
        vote_count:10
      }))
    };
  });

  await x.api.loadRankings(
    x.api.context,'session1','daily'
  );

  assert.equal(
    x.api.context.stageRanking.rows.length,50
  );
});

test('Stage rankings period validation',async()=>{
  const x=featureSetup();

  x.api.setRequest(async()=>{
    throw Error('Invalid request');
  });

  await x.api.loadRankings(
    x.api.context,'session1','invalid'
  );

  assert.equal(
    x.api.context.stageRanking,undefined
  );
});

test('Stage stale ranking response rejected',async()=>{
  const x=featureSetup();
  let resolve;

  x.api.setRequest(
    ()=>new Promise(r=>{resolve=r})
  );

  const pending=x.api.loadRankings(
    x.api.context,'session1','weekly'
  );

  x.win.ErisCurrentRoomId='room2';

  resolve({
    rankings:[{rank:1,nickname:'Old room'}]
  });

  await pending;

  assert.equal(
    x.api.context.stageRanking.rows.length,0
  );
});
