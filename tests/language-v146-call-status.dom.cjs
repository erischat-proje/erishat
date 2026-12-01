const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM('<html><body></body></html>',{
    url:'https://eris.test',
    runScripts:'outside-only',
    pretendToBeVisual:true
  });

  const w=dom.window,d=w.document;
  const calls=[],toasts=[];

  let tick,current,result;

  w.toast=text=>toasts.push(text);

  w.ErisApiTransport={
    poll(fn){tick=fn}
  };

  w.ErisChatDM={load(){}};

  w.ErisPlatform={
    getAccessToken:()=>'fixture-token',

    async api(path,opts){
      calls.push([path,opts]);

      if(path==='/calls/active')return current;

      if(path.includes('/events?after='))
        return {
          call:{...current,status:result},
          cursor:0,
          events:[]
        };

      throw Error('Unexpected API: '+path);
    }
  };

  w.eval(fs.readFileSync(
    'frontend/lidya-i18n.js','utf8'
  ));

  w.eval(fs.readFileSync(
    'frontend/dm-calls.js','utf8'
  ));

  const scenarios=[
    ['reject','tr','Meşgul'],
    ['reject','az','Məşğuldur'],
    ['missed','tr','Ulaşılamıyor. 40 Lidya iade edildi.'],
    ['missed','az','Əlaqə qurulmadı. 40 Lidya geri qaytarıldı.'],
    ['ended','az','Əlaqə qurulmadı. 40 Lidya geri qaytarıldı.'],
    ['unavailable','tr','Şu anda müsait değil.'],
    ['unavailable','az','Hazırda müsait deyil.']
  ];

  for(const [index,[status,lang,expected]]
      of scenarios.entries()){

    current={
      id:'call-'+index,
      kind:'voice',
      status:'ringing',
      incoming:false,
      peer_name:'Test',
      peer_id:'peer'
    };

    result=status;

    w.LidyaI18n.setLanguage(lang);

    await tick();

    assert(d.querySelector('.eris-call'));

    await tick();

    assert.equal(toasts.at(-1),expected);
    assert.equal(d.querySelector('.eris-call'),null);

    console.log('PASS:',lang,status);
  }

  assert.equal(
    calls.filter(([,opts])=>opts.method==='POST').length,
    0
  );

  console.log('PASS: Result localization never issues a payment request');

  dom.window.close();
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
