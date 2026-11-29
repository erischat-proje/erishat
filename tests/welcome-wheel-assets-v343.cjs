'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');

const wheels=[
 'male_bronze','female_bronze',
 'male_silver','female_silver',
 'male_gold','female_gold',
 'male_dragon','female_phoenix',
 'male_conqueror','female_empress'
];

const kinds=[
 'frame','bubble','profile','entrance','title'
];

const context=vm.createContext({
 URL,
 window:{addEventListener(){}},
 document:{
   baseURI:'https://www.lidyachat.com/',
   readyState:'loading',
   addEventListener(){}
 }
});

vm.runInContext(
 fs.readFileSync('frontend/cosmetics.js','utf8'),
 context
);

const resolve=context.window.ErisChatCosmetics.assetUrl;

for(const wheel of wheels){
 for(const kind of kinds){
   test(wheel+' '+kind,()=>{
     const key=`welcome_wheel_${wheel}_${kind}_v1`;
     const path=`welcome-wheel-v3/${key}.svg`;
     const url='https://www.lidyachat.com/'+path;

     assert.equal(resolve(key),url);
     assert.equal(resolve(path),url);
     assert.equal(resolve('./'+path),url);
     assert(fs.existsSync('frontend/'+path));
   });
 }
}

test('invalid premium keys rejected',()=>{
 for(const key of [
   'welcome_wheel_male_phoenix_frame_v1',
   'welcome_wheel_female_dragon_frame_v1',
   'welcome_wheel_male_unknown_frame_v1',
   'welcome_wheel_male_gold_vip_v1',
   'welcome_wheel_male_gold_frame_v2',
   'welcome-wheel-v3/../private.svg',
   'welcome-wheel-v3/unknown.svg',
   'welcome_wheel_male_gold_frame_v1.svg'
 ]){
   assert.equal(resolve(key),'',key);
 }
});

test('legacy assets unchanged',()=>{
 assert.equal(
   resolve('welcome_male_gold_frame_v1'),
   'https://www.lidyachat.com/welcome-premium-v3/welcome_male_gold_frame_v1.svg'
 );
 assert.equal(
   resolve('welcome_female_bronze_title_v1'),
   ''
 );
});

const source=fs.readFileSync(
 'frontend/vip-entrance.js','utf8'
);

const start=source.indexOf('const wheelEntryThemes=');
const end=source.indexOf('function nobilityRank',start);

assert(start>=0&&end>start);

const entryContext=vm.createContext({
 asset:resolve,
 reduced:()=>true,
 URL,
 document:{
   baseURI:'https://www.lidyachat.com/'
 }
});

vm.runInContext(
 source.slice(start,end)+'\nthis.theme=welcomeTheme;',
 entryContext
);

for(const wheel of wheels){
 test(wheel+' entrance theme',()=>{
   const key=`welcome_wheel_${wheel}_entrance_v1`;
   const theme=entryContext.theme({
     welcome_entry:key
   });

   assert(theme);
   assert.equal(theme.entryFrame,resolve(key));
   assert.equal(theme.duration,({
     male_bronze:4000,
     female_bronze:4000,
     male_silver:4200,
     female_silver:4200,
     male_gold:4500,
     female_gold:4500,
     male_dragon:5000,
     female_phoenix:5000,
     male_conqueror:5000,
     female_empress:5000
   })[wheel]);
   assert.equal(theme.collection,wheel);
   assert(theme.name);
   assert(theme.motion);
 });
}

test('invalid entrance rejected',()=>{
 assert.equal(entryContext.theme({
   welcome_entry:'welcome_wheel_male_phoenix_entrance_v1'
 }),null);
});

test('legacy entrance preserved',()=>{
 assert(entryContext.theme({
   welcome_entry:'welcome_male_gold_entrance_v1'
 }));
});
