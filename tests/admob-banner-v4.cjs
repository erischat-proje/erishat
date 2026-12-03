const fs=require('node:fs');
const assert=require('node:assert/strict');

const dir=
 'android-native/app/src/main/java/com/erischat/app/';

const banner=fs.readFileSync(
 dir+'LidyaBannerAds.java','utf8'
);

const activity=fs.readFileSync(
 dir+'MainActivity.java','utf8'
);

for(const marker of [
 '3940256099942544/9214589741',
 'getCurrentOrientationAnchoredAdaptiveBannerAdSize',
 'MIN_REQUEST_INTERVAL',
 'LOAD_TIMEOUT',
 'SystemClock.elapsedRealtime()',
 'allowed.getAsBoolean()',
 'generation == expected',
 'widthDp() != requestedWidth',
 'host.setVisibility(View.GONE)',
 'host.setVisibility(View.VISIBLE)',
 'previous.destroy()',
 'handler.removeCallbacks(timeout)',
 'removeOnLayoutChangeListener'
]){
 assert(banner.includes(marker),marker);
}

for(const marker of [
 '9842221080536523',
 'setOnClickListener(',
 'performClick(',
 'recordImpression(',
 'ServerSideVerificationOptions'
]){
 assert(!banner.includes(marker),marker);
}

for(const marker of [
 'LinearLayout webSurface',
 'webSurface.addView(',
 'lidyaBannerAds.clear()',
 'lidyaBannerAds.close()'
]){
 assert(activity.includes(marker),marker);
}

assert(
 activity.includes(
  'lidyaBannerAds.request(id)'
 )
);

assert.equal(
 (activity.match(
  /lidyaBannerAds\.clear\(\);/g
 )||[]).length,
 6
);

console.log(
 'PASS: Adaptive banner layout and lifecycle guards'
);

console.log(
 'PASS: Six required banner cleanup integration points'
);

assert(banner.includes('BuildConfig.LIDYA_BANNER_AD_UNIT'));
assert(banner.includes('BuildConfig.LIDYA_REAL_PASSIVE_ADS'));
assert(banner.includes('BuildConfig.DEBUG'));
assert(activity.includes('requestLidyaBannerV11'));
assert(activity.includes('lidyaBannerAds.request(id, true)'));

console.log(
 'PASS: Legacy test banner and guarded V11 production banner'
);


const nativeRequest=activity.split(
 'public void requestLidyaNativeAdV3('
)[1].split('@JavascriptInterface')[0];

const bannerRequest=activity.split(
 'public void requestLidyaBannerV4('
)[1].split('@JavascriptInterface')[0];

assert(!nativeRequest.includes('lidyaBannerAds.clear()'));
assert(!bannerRequest.includes('lidyaNativeAdSession.clear()'));

console.log('PASS: Independent passive ad sessions');
