const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');

const source=fs.readFileSync(
 'frontend/shop-expansion-live.js','utf8'
);

const start=source.indexOf(
 ' function rentalPayment(me,price)'
);

const end=source.indexOf(
 ' async function chooseRental(',start
);

assert(start>=0&&end>start);

const context=vm.createContext({});

vm.runInContext(
 source.slice(start,end),context
);

const payment=(normal,total,price)=>
 context.rentalPayment({
   lidya:normal,total_lidya:total
 },price);

const cases=[
 [2700,2705,2700,5],
 [2600,2700,2700,100],
 [2700,2700,2700,0],
 [0,2700,2700,2700],
 [100,105,2700,null],
 [100,90,50,null],
 [-1,100,50,null],
 [100,105,0,null],
 [100,105,5.5,null],
 [100,NaN,50,null]
];

for(const [normal,total,price,expected] of cases){
 const result=payment(normal,total,price);
 assert.equal(
  result===null?null:result.ad_reward_spend,
  expected
 );
}

console.log('PASS: 10 single-wallet payment scenarios');


// V15.1 Shop reward mount regression.
const mountStart=source.indexOf(
 ' function replaceShopContent('
);
const mountEnd=source.indexOf(
 ' async function render(){',mountStart
);

assert(mountStart>=0&&mountEnd>mountStart);

const header={id:'header'};
const body={id:'body'};
const reward={id:'lidyaAdmobRewardMount'};
const marker={
 nodeType:8,
 data:'admob-original-position'
};

context.document={
 createElement(){
  return {
   content:{childNodes:[header,body]}
  };
 }
};

vm.runInContext(
 source.slice(mountStart,mountEnd),
 context
);

const root={
 childNodes:[marker,reward],
 replaceChildren(...nodes){
  this.childNodes=nodes;
 }
};

context.replaceShopContent(root,'loading');

assert.deepEqual(
 Array.from(root.childNodes),
 [header,marker,reward,body]
);

context.replaceShopContent(root,'loaded');

assert.equal(root.childNodes[2],reward);

root.childNodes=[marker];

context.replaceShopContent(root,'modal');

assert.deepEqual(
 Array.from(root.childNodes),
 [header,marker,body]
);

assert.equal(
 (source.match(/replaceShopContent\(root,'/g)||[])
 .length,2
);

console.log('PASS: Reward card survives shop render');
console.log('PASS: Reward marker survives modal render');
console.log('PASS: Loading and loaded states protected');


// Follow Earn V1 shared reward route.
const feReward=fs.readFileSync('frontend/admob-rewards-v2.js','utf8');
const feHtml=fs.readFileSync('frontend/erischat-main.html','utf8');
const fePayment=fs.readFileSync('frontend/payment-assistance.js','utf8');
const feLang=fs.readFileSync('frontend/lidya-i18n.js','utf8');
const feCss=fs.readFileSync('frontend/follow-earn.css','utf8');
const feStart=feReward.indexOf('  function syncRewardLocation(');
const feEnd=feReward.indexOf('  function mount() {',feStart);
assert(feStart>=0&&feEnd>feStart);
const feShop={insertBefore(node){node.parentNode=this;}};
const feHost={isConnected:true,appendChild(node){node.parentNode=this;}};
const feCard={parentNode:feShop,activeReward:true};
const feMarker={parentNode:feShop,nextSibling:feCard};
const feContext=vm.createContext({document:{getElementById:id=>id==='lidyaFollowEarnRewardHost'?feHost:null}});
vm.runInContext(feReward.slice(feStart,feEnd),feContext);
const route=id=>feContext.syncRewardLocation(feCard,feMarker,id);
route('followEarn');
assert.equal(feCard.parentNode,feHost);
assert.equal(feCard.activeReward,true);
route('shop');
assert.equal(feCard.parentNode,feShop);
route('followEarn');
route('home');
assert.equal(feCard.parentNode,feShop);
feHost.isConnected=false;
route('followEarn');
assert.equal(feCard.parentNode,feShop);
assert.equal((feHtml.match(/id="lidyaAdmobRewardMount"/g)||[]).length,1);
assert.equal((feHtml.match(/id="lidyaFollowEarnRewardHost"/g)||[]).length,1);
assert(feHtml.includes("showView('followEarn')"));
assert(!fePayment.includes('pa-admob-topup'));
assert(!fePayment.includes('LidyaAdmobReward?.attachTo'));
assert(!fePayment.includes('LidyaAdmobReward?.restore'));
assert(feLang.includes('"Takip Et Kazan":"İzlə, qazan"'));
assert(feCss.includes('html[data-eris-theme="dark"]'));
assert(feCss.includes('grid-template-columns:minmax(0,53%) minmax(0,47%)'));
for(const theme of ['light','dark']){
 assert(fs.existsSync(`frontend/assets/lidya-follow-earn/${theme}.webp`));
}
console.log('PASS: Follow Earn and shop share the same reward card');
console.log('PASS: Payment modal no longer contains rewarded ads');
console.log('PASS: Two themes and TR/AZ label');

// Social Contact V2.1
for (const url of [
 "https://www.tiktok.com/@lidyachat",
 "https://www.instagram.com/lidyachat",
 "https://t.me/lidyachatsohbet",
 "https://wa.me/908502418453",
 "https://erischat-api-production.up.railway.app/contact/call",
 "https://erischat-api-production.up.railway.app/contact/website"
]) {
 assert(feHtml.includes('href="'+url+'"'),url);
}
assert(feHtml.includes('id="lidyaHomeContact"'));
assert(feHtml.includes('id="lidyaContact"'));
assert(feHtml.includes("showView('lidyaContact')"));
assert(feHtml.includes('data-l10n="Sosyal Medya"'));
assert(feCss.includes('.lidya-social-grid'));
assert.match(feCss,
 /#lidyaHomeFollowEarn \.follow-earn-art\s*\{\s*background:var\(--fe-art\)/);

assert.match(feCss,
 /#lidyaHomeContact \.contact-art\s*\{\s*background:none!important;\s*background-image:none!important;\s*display:block!important;/);

const contactCard=feHtml.split('id="lidyaHomeContact"')[1]
 .split('</button>')[0];

assert(contactCard.includes('follow-earn-art contact-art'));
assert(contactCard.includes('<svg'));
assert(contactCard.includes('<path'));

console.log('PASS: Contact phone SVG preserved');
console.log('PASS: Social artwork separated from contact');

console.log('PASS: Social and contact channels');
console.log('PASS: Fixed support phone number');
console.log('PASS: Shared reward card preserved');


// Social Reward V2.4 security and entry wiring.
const socialSource=fs.readFileSync(
 'frontend/social-rewards-live.js','utf8'
);

for(const channel of ['tiktok','instagram','telegram']){
 assert(feHtml.includes(
  'data-social-claim="'+channel+'"'
 ));
}

assert(feHtml.includes('id="socialRewardTotal"'));
assert(feHtml.includes('id="socialRewardStatus"'));
assert(feHtml.includes('social-rewards-live.js?v=2.5'));
assert(socialSource.includes('stateAuth !== token()'));
assert(socialSource.includes('auth !== token()'));
assert(socialSource.includes("'/claim/'+channel"));
assert(socialSource.includes('data.amount === 100'));

const socialAndroid=fs.readFileSync(
 'android-native/app/src/main/java/com/erischat/app/MainActivity.java',
 'utf8'
);

assert(socialAndroid.includes('Intent.ACTION_DIAL'));
assert(socialAndroid.includes('request.hasGesture()'));
assert(socialAndroid.includes('"tel:08502418453".equals(uri.toString())'));

console.log('PASS: Three independent promotional rewards');
console.log('PASS: Account-bound reward requests');
console.log('PASS: Server-confirmed reward amount');
console.log('PASS: Restricted support dialer');

assert(socialSource.includes("'/open/'+channel"));
assert(socialSource.includes(
  "state.channels[channel]?.opened !== true"
));
console.log('PASS: Social reward unlock guard');
