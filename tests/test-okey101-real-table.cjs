const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const js=fs.readFileSync(
  'frontend/room-okey101.js','utf8'
);

const css=fs.readFileSync(
  'frontend/room-okey101.css','utf8'
).split('/* REAL_TABLE_V26')[1];

const controls=js.split(
  'const extraTools='
)[1].split('const rack=p')[0];

test('Scoped playing table layout',()=>{

  assert.ok(js.includes(
    "o101-content o101-game o101-table-v26"
  ));

  assert.ok(css.includes(
    '.o101-table-v26 .o101-premium-table'
  ));
});

test('All four spatial positions retained',()=>{

  for(const name of [
    'top','left','right','bottom'
  ]){

    assert.ok(css.includes(
      `article[data-position="${name}"]`
    ));

    assert.ok(css.includes(
      `.o101-discards>div[data-position="${name}"]`
    ));
  }
});

test('Indicator and stock remain visible',()=>{

  assert.ok(css.includes(
    '.o101-table-v26 .o101-deck'
  ));

  assert.ok(css.includes(
    'grid-row:1 / 3'
  ));

  assert.ok(js.includes(
    "tile(s.indicator)"
  ));
});

test('Central public meld area scrolls independently',()=>{

  assert.ok(css.includes(
    'grid-row:2 / 4'
  ));

  assert.ok(css.includes(
    'touch-action:pan-y'
  ));
});

test('Extra controls do not duplicate sorting',()=>{

  assert.ok(!controls.includes("'sort'"));
  assert.ok(!controls.includes("'sort-pairs'"));
  assert.ok(!controls.includes("'process'"));

  assert.ok(controls.includes(
    'o101-context-actions'
  ));
  assert.ok(!controls.includes(
    'o101-extra-menu'
  ));
  assert.ok(!js.includes(
    '<summary>Diğer işlemler</summary>'
  ));
});

test('Draw discard and manual actions preserved',()=>{

  for(const action of [
    'discard',
    'editor',
    'return-discard',
    'clear-selection'
  ]){

    assert.ok(controls.includes(
      "'"+action+"'"
    ));
  }
});

test('Opening target is contextual',()=>{

  assert.ok(js.includes(
    'mineTurn&&selected.length>=2'
  ));

  assert.ok(js.includes(
    'data-drop="open"'
  ));
});

test('Rack remains independent from central board',()=>{

  assert.ok(css.includes(
    '.o101-table-v26 .o101-rack-area'
  ));

  assert.ok(css.includes('flex:0 0 auto'));

  assert.ok(css.includes(
    '@media(max-width:360px)'
  ));
});


test('Opening target has dedicated board position',()=>{

  assert.ok(
    js.includes('FIXED_MELD_DROP_V210C5')
  );

  const fixed=css.split(
    '/* FIXED_MELD_DROP_V210C5 */'
  )[1];

  assert.ok(fixed);

  assert.ok(fixed.includes(
    '.o101-premium-table>.o101-open-drop'
  ));

  assert.ok(fixed.includes('grid-column:1;'));
  assert.ok(fixed.includes('grid-row:4;'));
  assert.ok(fixed.includes('pointer-events:auto;'));
  assert.ok(fixed.includes('touch-action:none;'));
});


test('Short screens prioritize the complete rack',()=>{

  const compact=css.split(
    '/* RESPONSIVE_RACK_V210C7 */'
  )[1];

  assert.ok(compact);

  for(const requirement of [
    '@media(max-height:700px)',
    'flex:1 1 176px;',
    'min-height:56px;',
    'overflow-y:auto;',
    'flex:0 0 auto;',
    'repeat(15,minmax(0,1fr))',
    'grid-template-rows:repeat(2,auto)',
    'min-height:34px!important;'
  ]){

    assert.ok(
      compact.includes(requirement),
      requirement
    );
  }
});


test('Narrow rack maximizes physical tile width',()=>{

  const narrow=css.split(
    '/* NARROW_RACK_V210C10 */'
  )[1];

  assert.ok(narrow);

  assert.ok(narrow.includes(
    '@media(max-width:360px)'
  ));

  assert.ok(narrow.includes(
    'column-gap:1px;'
  ));

  assert.ok(narrow.includes(
    'padding-inline:2px;'
  ));
});


test('Natural draw targets remain available',()=>{
  assert.ok(js.includes('data-action="draw-stock"'));
  assert.ok(js.includes('data-action="draw-discard"'));
  assert.ok(js.includes('data-drop="'));
});

test('Context actions stay in normal layout',()=>{
  const natural=css.split(
    '/* NATURAL_TABLE_V211A */'
  )[1];

  assert.ok(natural);
  assert.ok(natural.includes('position:static'));
  assert.ok(natural.includes('text-overflow:clip'));
  assert.ok(natural.includes('overflow-wrap:anywhere'));
  assert.ok(!controls.includes('<details'));
});

