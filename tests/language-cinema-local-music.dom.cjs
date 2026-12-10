const test=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');

const {install}=require(
  '../frontend/room-local-music.js'
);

const tick=()=>new Promise(
  resolve=>setImmediate(resolve)
);

async function fixture(permission='granted'){
  const dom=new JSDOM(`
    <div id="erisMusicPanel" style="display:flex">
      <div><header>Müzik</header><p>Oda kuyruğu</p></div>
    </div>
  `);

  const w=dom.window;
  const d=w.document;
  const calls=[];

  w.LidyaLocalMusic={
    postMessage(raw){
      const q=JSON.parse(raw);
      calls.push(q);

      const reply={
        id:q.id,status:'ok'
      };

      if(q.action==='status')
        reply.status=permission;

      if(q.action==='list')
        reply.tracks=[
          {id:'a',title:'Müzik A',artist:'Sanatçı',
           mime:'audio/mpeg',size:3},
          {id:'b',title:'Müzik B',artist:'Test'}
        ];

      if(q.action==='read_track'){
        reply.data='YWJj';
        reply.next_offset=3;
        reply.eof=true;
      }

      this.onmessage({
        data:JSON.stringify(reply)
      });
    }
  };

  const ui=install(w,d);

  ui.open(
    d.querySelector('#erisMusicPanel'),
    {id:'room-a',epoch:1,access:'test'},
    ()=>true
  );

  await tick();

  return {w,d,calls,ui};
}

test('Automatic personal music discovery',async()=>{
  const f=await fixture();
  try{
    assert.equal(
      f.d.querySelectorAll('.lm-track').length,2
    );
  }finally{f.w.close()}
});

test('Music search filters tracks',async()=>{
  const f=await fixture();
  try{
    const search=f.d.querySelector('.lm-search');
    search.value='Sanatçı';
    search.oninput();

    assert.equal(
      f.d.querySelectorAll('.lm-track').length,1
    );
  }finally{f.w.close()}
});

test('Permission required before scanning',async()=>{
  const f=await fixture('permission_required');
  try{
    assert.equal(
      f.calls.some(x=>x.action==='list'),false
    );
  }finally{f.w.close()}
});

test('Local playback uses personal handle',async()=>{
  const f=await fixture();
  try{
    f.d.querySelector('.lm-track button').click();
    await tick();

    assert.ok(f.calls.some(
      x=>x.action==='play'&&x.track_id==='a'
    ));
  }finally{f.w.close()}
});

test('Room reset clears personal library',async()=>{
  const f=await fixture();
  try{
    f.ui.reset();

    assert.equal(
      f.d.querySelectorAll('.lm-track').length,0
    );

    assert.ok(f.calls.some(
      x=>x.action==='clear'
    ));
  }finally{f.w.close()}
});

test('Old track cannot play after room reset',async()=>{
  const f=await fixture();

  try{
    const button=f.d.querySelector('.lm-track button');

    f.ui.reset();

    button.click();

    await tick();

    assert.equal(
      f.calls.some(x=>x.action==='play'),
      false
    );
  }finally{f.w.close()}
});

test('Room queue remains available',async()=>{
  const f=await fixture();

  try{
    f.d.querySelectorAll('.lm-tabs button')[1].click();

    assert.equal(
      f.d.querySelector('.lm-local').hidden,true
    );

    assert.equal(
      f.d.querySelector('.lm-queue').hidden,false
    );

    assert.match(
      f.d.querySelector('.lm-queue').textContent,
      /Oda kuyruğu/
    );
  }finally{f.w.close()}
});

test('Permission denial keeps library empty',async()=>{
  const f=await fixture('permission_required');

  try{
    assert.equal(
      f.d.querySelectorAll('.lm-track').length,0
    );

    assert.equal(
      f.calls.some(x=>x.action==='play'),false
    );
  }finally{f.w.close()}
});

test('Personal tracks never upload automatically',async()=>{
  const f=await fixture();

  try{
    assert.ok(f.calls.every(x=>
      ['clear','status','list','player_state']
        .includes(x.action)
    ));
  }finally{f.w.close()}
});

test('Unavailable upload blocks file reading',async()=>{
  const f=await fixture();

  try{
    f.w.confirm=()=>true;

    f.d.querySelectorAll(
      '.lm-track button'
    )[1].click();

    await tick();

    assert.equal(
      f.calls.some(x=>x.action==='read_track'),
      false
    );
  }finally{f.w.close()}
});

test('Cancelled selection blocks file reading',async()=>{
  const f=await fixture();

  try{
    const upload=f.d.createElement('div');
    upload.setAttribute('data-upload','');
    upload.style.pointerEvents='auto';

    f.d.querySelector('.lm-queue').append(upload);

    f.w.confirm=()=>false;

    f.d.querySelectorAll(
      '.lm-track button'
    )[1].click();

    await tick();

    assert.equal(
      f.calls.some(x=>x.action==='read_track'),
      false
    );
  }finally{f.w.close()}
});

test('Closed music panel rejects upload',async()=>{
  const f=await fixture();

  try{
    const add=f.d.querySelectorAll(
      '.lm-track button'
    )[1];

    f.d.querySelector(
      '#erisMusicPanel'
    ).style.display='none';

    add.click();

    await tick();

    assert.equal(
      f.calls.some(x=>x.action==='read_track'),
      false
    );
  }finally{f.w.close()}
});

test('Selected music prepares existing upload',async()=>{
  const f=await fixture();

  try{
    const upload=f.d.createElement('div');
    upload.setAttribute('data-upload','');
    upload.style.pointerEvents='auto';

    upload.innerHTML=`
      <input data-file type="file">
      <input data-title>
      <button data-add>Upload</button>
    `;

    f.d.querySelector('.lm-queue').append(upload);

    const input=upload.querySelector('[data-file]');

    let selected=[];
    let uploads=0;

    Object.defineProperty(input,'files',{
      get:()=>selected,
      set:value=>{selected=value}
    });

    f.w.DataTransfer=class {
      constructor(){
        this.files=[];
        this.items={
          add:file=>this.files.push(file)
        };
      }
    };

    upload.querySelector('[data-add]').onclick=()=>{
      uploads++;
    };

    f.w.confirm=()=>true;

    f.d.querySelectorAll(
      '.lm-track button'
    )[1].click();

    await tick();

    assert.equal(selected.length,1);
    assert.equal(selected[0].size,3);
    assert.equal(selected[0].type,'audio/mpeg');

    assert.equal(
      upload.querySelector('[data-title]').value,
      'Müzik A'
    );

    assert.equal(
      f.d.querySelector('.lm-queue').hidden,false
    );

    assert.equal(uploads,0);

    assert.ok(f.calls.some(
      x=>x.action==='read_track'&&x.track_id==='a'
    ));

  }finally{f.w.close()}
});

test('Shared music stops personal playback',async()=>{
  const f=await fixture();
  try{
    f.ui.setRoomPlayback(true);
    await tick();

    assert.ok(f.calls.some(
      x=>x.action==='stop'
    ));

    f.d.querySelector('.lm-track button').click();
    await tick();

    assert.equal(f.calls.some(
      x=>x.action==='play'
    ),false);

    f.ui.setRoomPlayback(false);

    f.d.querySelector('.lm-track button').click();
    await tick();

    assert.ok(f.calls.some(
      x=>x.action==='play'
    ));
  }finally{f.w.close()}
});

test('Old Android version preserves room music',()=>{
  const dom=new JSDOM(`
    <div id="erisMusicPanel">
      <div><header>Music</header><p>Queue</p></div>
    </div>
  `);

  const w=dom.window;

  try{
    const ui=install(w,w.document);
    const panel=w.document.querySelector('#erisMusicPanel');

    ui.mount(panel);

    assert.equal(
      panel.querySelector('.lm-tabs'),null
    );

    assert.match(panel.textContent,/Queue/);

  }finally{w.close()}
});

test('Azerbaijani music interface',async()=>{
  const f=await fixture();

  try{
    f.w.LidyaI18n={language:()=> 'az'};

    f.w.dispatchEvent(
      new f.w.Event('lidyachat:language-change')
    );

    assert.equal(
      f.d.querySelectorAll('.lm-tabs button')[1].textContent,
      'Otaq növbəsi'
    );

    assert.match(
      f.d.querySelector('.lm-search').placeholder,
      /Musiqi/
    );

  }finally{f.w.close()}
});

test('Closed panel rejects stale play button',async()=>{
  const f=await fixture();

  try{
    const play=f.d.querySelector('.lm-track button');

    f.d.querySelector('#erisMusicPanel')
      .style.display='none';

    play.click();
    await tick();

    assert.equal(f.calls.some(
      x=>x.action==='play'
    ),false);

  }finally{f.w.close()}
});

test('Reopened panel rejects old file transfer',async()=>{
  const f=await fixture();

  try{
    const upload=f.d.createElement('div');

    upload.setAttribute('data-upload','');
    upload.style.pointerEvents='auto';

    upload.innerHTML=`
      <input data-file type="file">
      <input data-title>
      <button data-add>Upload</button>
    `;

    f.d.querySelector('.lm-queue').append(upload);

    const bridge=f.w.LidyaLocalMusic;
    const original=bridge.postMessage.bind(bridge);

    let delayed=null;

    bridge.postMessage=raw=>{
      const q=JSON.parse(raw);

      if(q.action==='read_track'){
        delayed=()=>original(raw);
        return;
      }

      original(raw);
    };

    f.w.confirm=()=>true;

    f.d.querySelectorAll(
      '.lm-track button'
    )[1].click();

    assert.equal(typeof delayed,'function');

    const panel=f.d.querySelector('#erisMusicPanel');

    f.ui.close();
    panel.style.display='none';
    panel.style.display='flex';

    delayed();
    await tick();

    assert.equal(
      upload.querySelector('[data-title]').value,''
    );

    assert.equal(
      upload.querySelector('[data-file]').files.length,0
    );

    assert.equal(
      f.d.querySelector('.lm-local').hidden,false
    );

  }finally{f.w.close()}
});
