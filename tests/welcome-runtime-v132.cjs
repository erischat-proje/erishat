const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const document={baseURI:'https://example.test/',currentScript:{src:'https://example.test/visual-layout.js'},readyState:'loading',addEventListener(){}};
const window={ErisChatCosmetics:{assetUrl:key=>new URL(/^welcome_/.test(key)?'welcome-premium-v3/'+key+'.svg':key,document.baseURI).href}};
class Image{set src(v){this.naturalWidth=v.includes('_frame_')?512:640;this.naturalHeight=v.includes('_frame_')?512:v.includes('_bubble_')?240:360;queueMicrotask(()=>this.onload());}}
const context={window,document,URL,Image,fetch:async()=>({ok:true,json:async()=>({assets:{}})}),setTimeout,clearTimeout,queueMicrotask};
vm.runInNewContext(fs.readFileSync(process.argv[2]||'frontend/visual-layout.js','utf8'),context);
(async()=>{
 let count=0;
 for(const gender of ['male','female'])for(const tier of ['bronze','silver','gold']){
  const prefix=`welcome_${gender}_${tier}_`;
  const frame=await window.ErisVisualLayout.describe(prefix+'frame_v1');
  assert(frame.aperture&&frame.aperture.diameter>.5&&frame.aperture.diameter<.8); count++;
  const bubble=await window.ErisVisualLayout.describe(prefix+'bubble_v1');
  assert(bubble.fill&&bubble.ink===({
    male_bronze:'#432819',
    female_bronze:'#532b30',
    male_silver:'#263448',
    female_silver:'#493653',
    male_gold:'#57320b',
    female_gold:'#641d25'
  })[gender+'_'+tier]&&bubble.slice[0]+bubble.slice[2]<bubble.height&&bubble.slice[1]+bubble.slice[3]<bubble.width);count++;
  if(tier!=='bronze'){const profile=await window.ErisVisualLayout.describe(prefix+'profile_v1');assert(profile.fill===false&&profile.slice[0]+profile.slice[2]<profile.height&&profile.slice[1]+profile.slice[3]<profile.width);count++;}
 }
 console.log(`PASS: ${count} welcome geometry descriptions (mock image dimensions)`);
})().catch(e=>{console.error(e);process.exitCode=1});
