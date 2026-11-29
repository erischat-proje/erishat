'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const source=fs.readFileSync(
  'frontend/vip-entrance.js','utf8'
);

const css=fs.readFileSync(
  'frontend/vip-entrance.css','utf8'
);

const start=source.indexOf(
  'const wheelSceneMotifs='
);
const end=source.indexOf(
  'function play(d,theme)',start
);

assert(start>=0&&end>start);

const document={
  createElementNS(ns,tag){
    return {
      ns,tag,attrs:{},children:[],
      setAttribute(k,v){
        this.attrs[k]=v;
      },
      append(el){
        this.children.push(el);
      }
    };
  }
};

const build=new Function(
  'document',
  source.slice(start,end)+
  '\nreturn wheelScene;'
)(document);

const collections=[
  'male_bronze','female_bronze',
  'male_silver','female_silver',
  'male_gold','female_gold',
  'male_dragon','female_phoenix',
  'male_conqueror','female_empress'
];

function flatten(el){
  return [
    el,
    ...el.children.flatMap(flatten)
  ];
}

const signatures=new Set();

for(const collection of collections){
  test('Motion scene: '+collection,()=>{
    const scene=build({
      collection,
      color:'#ffca88',
      metal:'#b58c45'
    });

    assert(scene);
    assert.equal(scene.tag,'svg');
    assert.equal(scene.attrs.viewBox,'0 0 720 520');
    assert.equal(scene.attrs['aria-hidden'],'true');

    const elements=flatten(scene);

    const paths=elements
      .filter(e=>e.tag==='path')
      .map(e=>e.attrs.d);

    assert(paths.length>=14);

    const signature=paths.slice(0,2).join('|');

    assert(!signatures.has(signature));
    signatures.add(signature);

    assert(elements.some(e=>
      e.attrs.class==='lidya-entry-wing-left'
    ));

    assert(elements.some(e=>
      e.attrs.class==='lidya-entry-wing-right'
    ));
  });
}

test('Invalid collection produces no scene',()=>{
  assert.equal(
    build({collection:'invalid'}),null
  );
});

test('Regular VIP does not get wheel artwork',()=>{
  assert.equal(build({level:12}),null);
});

test('Reduced motion bypasses custom scene',()=>{
  assert(source.includes(
    'if(theme.collection&&!reduced())'
  ));
});

test('Scene never intercepts room touches',()=>{
  const block=css.match(
    /\.lidya-wheel-entry-scene\{[^}]+\}/
  );
  assert(block);
  assert(block[0].includes(
    'pointer-events:none!important'
  ));
});

test('Collection scene uses bounded mobile width',()=>{
  assert(css.includes(
    'width:min(96vw,620px,130dvh)'
  ));
});

test('Preview is connected to both UI surfaces',()=>{
  for(const file of [
    'frontend/welcome-wheel-live.js',
    'frontend/appearance-inventory.js'
  ]){
    assert(fs.readFileSync(file,'utf8')
      .includes('?.previewWheel('));
  }
});
