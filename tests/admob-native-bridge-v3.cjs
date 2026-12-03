const fs=require('node:fs');
const assert=require('node:assert/strict');

const dir=
 'android-native/app/src/main/java/com/erischat/app/';

const read=name=>
 fs.readFileSync(dir+name+'.java','utf8');

const session=read('LidyaNativeAdSession');
const card=read('LidyaNativeAdCard');
const activity=read('MainActivity');
const rewarded=read('LidyaRewardedAds');

for(const marker of [
 'LOAD_TIMEOUT = 15000L',
 'READY_TIMEOUT = 30000L',
 'REQUEST_INTERVAL = 30000L',
 'SystemClock.elapsedRealtime()',
 'page == pageGeneration.getAsInt()',
 'allowed.getAsBoolean()',
 'trusted.getAsBoolean()',
 'handler.removeCallbacks(timeout)',
 'activeId = null',
 'preparedView = null',
 'card.clear()',
 'card.close()',
 'JSONObject.quote(id)',
 'JSONObject.quote(status)',
 '[A-Za-z0-9_-]{16,64}'
]){
 assert(session.includes(marker),marker);
}

for(const marker of [
 'requestLidyaNativeAdV3(',
 'releaseLidyaNativeAdV3(',
 'lidyaRewardedAds.canRequestPassiveAds()',
 'page != pageGeneration',
 'lidyaNativeAdSession.clear()',
 'lidyaNativeAdSession.close()'
]){
 assert(activity.includes(marker),marker);
}

assert(
 rewarded.includes('consent.canRequestAds()')
);

assert(
 card.includes('3940256099942544/2247696110')
);

assert(
 !card.includes('9842221080536523')
);

for(const marker of [
 'addView(',
 'performClick(',
 'recordImpression(',
 'setOnClickListener(',
 'reward_pending_ssv',
 'ServerSideVerificationOptions'
]){
 assert(!session.includes(marker),marker);
}

console.log(
 'PASS: Native bridge static lifecycle and trust guards'
);


for(const marker of [
 'BuildConfig.LIDYA_REAL_PASSIVE_ADS',
 'BuildConfig.DEBUG',
 'BuildConfig.LIDYA_NATIVE_AD_UNIT',
 'load(dark, az, false, onReady, onUnavailable)',
 'view.setNativeAd(ad)',
 'view.setMediaView(media)',
 'view.setCallToActionView(cta)'
]){
 assert(card.includes(marker),marker);
}

assert(!card.includes('performClick('));
assert(!card.includes('recordImpression('));

console.log('PASS: V11 native production guards');


assert(activity.includes(
 'supportsLidyaLiveNativeV12()'
));

assert(activity.includes(
 'requestLidyaNativeAdV12('
));

assert(session.includes(
 'request(id,dark,az,page,false)'
));

assert(session.includes(
 'if (activeLive || view == null'
));

assert(session.includes(
 'activeLive=false'
));

assert(activity.includes(
 'id,dark,az,page,true'
));

console.log('PASS: V12 live native bridge');
console.log('PASS: Legacy native stays test-only');
console.log('PASS: Live preview prohibited');
