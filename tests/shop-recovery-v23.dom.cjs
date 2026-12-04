const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require(
 process.env.ERIS_JSDOM_MODULE||'jsdom'
);

(async()=>{
 const dom=new JSDOM(
  '<section id="shop"></section>',
  {url:'https://lidya.test',runScripts:'outside-only'}
 );
 const w=dom.window;
 const q=s=>w.document.querySelector(s);
 const tick=async()=>{
  for(let i=0;i<8;i++)
   await new Promise(r=>setImmediate(r));
 };

 let gender='female';
 let session='female-session';
 let optionalFailure=true;
 const posts=[];

 const items=[
  {type:'avatar',asset_key:'female-a',
   gender:'female',price:2700,name:'Female'},
  {type:'avatar',asset_key:'male-a',
   gender:'male',price:2700,name:'Male'}
 ];

 w.ErisPlatform={
  getAccessToken:()=>session,
  api:async(p,o)=>{
   if(o?.method==='POST'){
    posts.push([p,JSON.parse(o.body)]);
    return {ok:true};
   }
   if(p==='/cosmetics')
    return {items,rental_prices:{
     avatar:{1:2700,3:7500,6:14000,12:25000}
    }};
   if(p==='/me/cosmetics')return [];
   if(p==='/me')return {
    id:gender,gender,lidya:50000,total_lidya:50000
   };
   if(p==='/wallpapers'){
    if(optionalFailure)throw Error('Unavailable');
    return [];
   }
   if(p==='/me/vip/benefits/coupon'){
    if(optionalFailure)throw Error('Unavailable');
    return {percent:10};
   }
   throw Error(p);
  }
 };

 w.ErisChatCosmetics={
  assetUrl:k=>'/'+k,
  load:async()=>{}
 };

 w.eval(fs.readFileSync(
  'frontend/shop-expansion-live.js','utf8'
 ));
 await tick();

 assert.equal(q('.liveShopName').textContent,'Female');
 assert.equal(q('.liveShopAction').disabled,false);
 console.log('PASS: Female rental enabled');
 console.log('PASS: Optional service isolation');

 q('[data-gender="male"]').click();
 assert.equal(q('.liveShopAction').disabled,true);
 console.log('PASS: Gender restriction preserved');

 gender='male';
 session='male-session';
 optionalFailure=false;

 await w.ErisChatLiveShop.render();

 assert.equal(q('.liveShopName').textContent,'Male');
 assert.equal(q('.liveShopAction').disabled,false);
 console.log('PASS: Male account collection restored');

 q('.liveShopAction').click();
 await tick();

 const options=w.document.querySelectorAll(
  '.shop-rent-options button'
 );

 assert.equal(options.length,4);
 assert.equal(options[0].disabled,false);
 options[0].click();
 await tick();

 assert.equal(posts.length,1);
 assert.equal(posts[0][0],'/me/cosmetics/rent');
 assert.equal(posts[0][1].asset_key,'male-a');
 assert.equal(posts[0][1].expected_price,2430);

 console.log('PASS: Four rental durations');
 console.log('PASS: Correct rental endpoint');
 console.log('PASS: VIP discount preserved');

 dom.window.close();
})().catch(e=>{
 console.error(e);
 process.exit(1);
});
