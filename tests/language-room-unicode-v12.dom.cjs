const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function setup(){
  const window={};

  const document={
    createElement:()=>({textContent:''}),
    head:{append(){}}
  };

  vm.runInNewContext(
    fs.readFileSync(
      'frontend/room-unicode-ui.js',
      'utf8'
    ),
    {window,document}
  );

  return window.LidyaRoomUnicode;
}

test('Decorative room names remain searchable',()=>{
  const u=setup();

  for(const [name,query] of [
    ['꧁𝓛𝓲𝓭𝔂𝓪꧂','Lidya'],
    ['♛ 𝕶𝖗𝖆𝖑𝖑ı𝖐 ♛','Krallık'],
    ['『𝐕𝐈𝐏』','VIP'],
    ['Ｓｏｈｂｅｔ','Sohbet'],
    ['♬ M̲ü̲z̲i̲k̲ ♬','Muzik'],
    ['Ⓔⓕⓢⓐⓝⓔ','Efsane'],
    ['🅻🅸🅳🆈🅰','Lidya'],
    ['ʟɪᴅʏᴀ','Lidya'],
    ['Azərbaycan','Azerbaycan'],
    ['👑💎','👑'],
    ['مرحبا','مرحبا'],
    ['日本語','日本']
  ]){
    assert(u.matches(name,query),name);
  }

  assert(!u.matches('Lidya','Efsane'));
  assert(!u.matches('Lidya','%%'));
  assert(u.matches('Lidya',''));
});

test('Room labels preserve raw Unicode and text direction',()=>{
  const u=setup();

  const original='𓆩♛ 𝓛𝓲𝓭𝔂𝓪 ♛𓆪';

  const attrs=new Map([
    ['data-l10n','Oda']
  ]);

  const classes=new Set();

  const node={
    textContent:original,
    removeAttribute:k=>attrs.delete(k),
    setAttribute:(k,v)=>attrs.set(k,v),
    classList:{add:k=>classes.add(k)}
  };

  assert.equal(u.mark(node),node);

  assert.equal(
    node.textContent,
    original
  );

  assert.equal(attrs.get('dir'),'auto');
  assert.equal(attrs.get('title'),original);
  assert(!attrs.has('data-l10n'));
  assert(classes.has('lidya-room-unicode-name'));
});

test('Unicode helper loads before room surfaces',()=>{
  const html=fs.readFileSync(
    'frontend/erischat-main.html','utf8'
  );

  const helper=html.indexOf(
    'room-unicode-ui.js?v=1.2'
  );

  assert(helper>=0);

  for(const name of [
    'room-live.js',
    'room-reference-ui.js',
    'discovery-live.js',
    'profile-lists-live.js',
    'home-rooms-strip-v1.js'
  ]){
    assert(html.indexOf(name)>helper,name);
  }
});
