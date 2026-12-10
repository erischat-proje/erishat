const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const read=name=>fs.readFileSync(
  'frontend/'+name,'utf8'
);

const js=read('room-okey101.js');

const css=read('room-okey101.css')
  .split('/* EMERALD_PREMIUM_V27 */')[1];

const bridge=read('game-demo-bridge.js');
const frame=read('game-demo-frame.js');
const html=read('game-demo-okey.html');

const code=js.split(
  '// PREMIUM_AVATAR_V27_BEGIN'
)[1].split(
  '// PREMIUM_AVATAR_V27_END'
)[0];

const safe=vm.runInNewContext(
  code+'\nsafePlayerAvatar;',
  {URL}
);

const base='https://www.lidyachat.com/';

test('Emerald dark theme colors',()=>{

  assert.ok(css.includes('--o101-bg:#062c23'));
  assert.ok(css.includes('--o101-felt:#086447'));
  assert.ok(css.includes('--o101-panel:#064735'));
});

test('Cream and gold light theme colors',()=>{

  assert.ok(css.includes('--o101-bg:#f8f2e4'));
  assert.ok(css.includes('--o101-felt:#ead9b5'));
  assert.ok(css.includes('--o101-gold:#8c6428'));
});

test('Physical tile suit colors preserved',()=>{

  assert.ok(css.includes(
    'color:var(--tile-color)'
  ));
});

test('Valid HTTPS avatar accepted',()=>{

  assert.equal(
    safe(
      'https://www.lidyachat.com/avatar.webp',
      base
    ),
    base+'avatar.webp'
  );
});

test('Relative avatar asset resolved',()=>{

  assert.equal(
    safe('/assets/avatar.webp',base),
    base+'assets/avatar.webp'
  );
});

test('Unsafe avatar URLs rejected',()=>{

  for(const value of [
    'javascript:alert(1)',
    'data:image/svg+xml,abc',
    'http://example.com/a.png',
    '//example.com/a.png',
    'https://user:pass@example.com/a.png',
    'blob:https://example.com/a',
    '',
    null
  ]){

    assert.equal(safe(value,base),'');
  }
});

test('Profile image fallback retained',()=>{

  assert.ok(js.includes('playerAvatar(q)'));

  assert.ok(js.includes('img.naturalWidth'));

  assert.ok(js.includes('img.remove()'));
});

test('Demo theme restricted to Okey',()=>{

  assert.ok(bridge.includes(
    "if(game!=='okey101'||disposed)return;"
  ));

  assert.ok(frame.includes(
    "['light','dark'].includes(m.theme)"
  ));
});

test('Original sandbox isolation retained',()=>{

  assert.ok(bridge.includes(
    "'sandbox','allow-scripts allow-modals'"
  ));

  assert.ok(bridge.includes(
    "e.origin!=='null'"
  ));

  assert.ok(frame.includes(
    'e.source!==window.parent'
  ));

  assert.ok(html.includes(
    "connect-src 'none'"
  ));
});

test('Okey demo assets use fresh version',()=>{

  assert.ok(html.includes('room-okey101.js?v=211'));
  assert.ok(html.includes('room-okey101.css?v=211'));
  assert.ok(html.includes('game-demo-frame.js?v=27'));
});


test('Okey compact frame cache updated',()=>{

  assert.ok(html.includes(
    'game-demo-frame.css?v=3-okeyv212'
  ));

  assert.ok(html.includes(
    'game-demo-frame.js?v=27-okeyv212'
  ));

  assert.ok(bridge.includes(
    "'?v=212':'?v=3'"
  ));
});

test('Okey fullscreen preference scoped to demo',()=>{

  assert.ok(bridge.includes(
    'OKEY_WINDOW_TOGGLE_V212'
  ));

  assert.ok(bridge.includes(
    'lidya.okey.demo.expanded.v212'
  ));

  assert.ok(bridge.includes(
    "if(game!=='okey101')return;"
  ));

  assert.ok(bridge.includes(
    'restoreStyle()'
  ));
});
