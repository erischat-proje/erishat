'use strict';

const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const test=require('node:test');

const source=fs.readFileSync(
 'frontend/vip-rewards-live.js','utf8'
);

const start=source.indexOf('function premiumProfileKey');
const end=source.indexOf('function paidProfile',start);

assert(start>=0&&end>start);

const ctx=vm.createContext({
 window:{
   ErisChatCosmetics:{
     assetUrl:key=>'https://www.lidyachat.com/welcome-wheel-v3/'+key+'.svg'
   }
 }
});

vm.runInContext(
 source.slice(start,end)+
 '\nthis.valid=premiumProfileKey;this.apply=applyWheelProfile;',
 ctx
);

const wheels=[
 'male_bronze','female_bronze',
 'male_silver','female_silver',
 'male_gold','female_gold',
 'male_dragon','female_phoenix',
 'male_conqueror','female_empress'
];

function mock(){
 const classes=new Set();
 const styles=new Map();

 const head={
   classList:{
     add:k=>classes.add(k),
     remove:k=>classes.delete(k)
   },
   style:{
     setProperty:(k,v)=>styles.set(k,v),
     removeProperty:k=>styles.delete(k)
   }
 };

 const card={
   querySelector:s=>s==='.eris-mini-head'?head:null,
   classList:{
     contains:()=>false,
     remove(){}
   }
 };

 return {card,classes,styles};
}

for(const wheel of wheels){
 test(wheel+' dynamic profile',()=>{
   const key=`welcome_wheel_${wheel}_profile_v1`;
   const {card,classes,styles}=mock();

   assert(ctx.valid(key));
   assert(ctx.apply(card,key));
   assert(classes.has('lidya-wheel-profile'));

   assert(styles.get('--wheel-profile-art')
     .includes(key+'.svg'));

   assert(fs.existsSync(
     'frontend/welcome-wheel-v3/'+key+'.svg'
   ));

   assert.equal(ctx.apply(card,null),false);
   assert(!classes.has('lidya-wheel-profile'));
   assert(!styles.has('--wheel-profile-art'));
 });
}

test('invalid profile identifiers rejected',()=>{
 for(const key of [
   'welcome_wheel_male_phoenix_profile_v1',
   'welcome_wheel_female_dragon_profile_v1',
   'welcome_wheel_male_gold_profile_v2',
   'welcome_wheel_male_gold_frame_v1',
   'https://invalid.example/profile.svg',
   '__proto__'
 ]){
   assert(!ctx.valid(key));
 }
});

for(const gender of ['male','female']){
  for(const tier of ['silver','gold']){
    test('Welcome package profile: '+gender+' '+tier,()=>{
      const {card,classes}=mock();
      assert.equal(
        ctx.apply(card,`welcome_${gender}_${tier}_profile_v1`),
        true
      );
      assert(classes.has('lidya-wheel-profile'));
      assert(classes.has('lidya-welcome-package-profile'));

      assert.equal(ctx.apply(card,''),false);
      assert(!classes.has('lidya-wheel-profile'));
      assert(!classes.has('lidya-welcome-package-profile'));
    });
  }
}

test('legacy profile keeps native layout',()=>{
  const {card,classes}=mock();
  for(const key of [
    '',
    'welcome_male_bronze_profile_v1',
    'welcome_female_bronze_profile_v1',
    'welcome_male_gold_profile_v2',
    '__proto__'
  ]){
    assert.equal(ctx.apply(card,key),false);
    assert(!classes.has('lidya-wheel-profile'));
  }
});

test('unsupported profile surface stays unchanged',()=>{
 assert.equal(ctx.apply({
   querySelector:()=>null
 },'welcome_wheel_male_gold_profile_v1'),false);
});
