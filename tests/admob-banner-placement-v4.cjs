const assert=require('node:assert/strict');
const fs=require('node:fs');

const p=require(
 '../frontend/lidya-banner-placement-v4.js'
);

const policy={
 enabled:true,
 mode:'test',
 placement:'explore',
 max_session_seconds:60
};

assert(p.policyAllowed(policy));

const livePolicy={
 ...policy, mode:'live',
 max_session_seconds:1800
};

assert(!p.policyAllowed(livePolicy));
assert(p.policyAllowed(livePolicy,true));
assert(!p.policyAllowed({
 ...livePolicy,enabled:false
},true));
assert(!p.policyAllowed({
 ...livePolicy,placement:'room'
},true));

for(const invalid of [
 null,
 {...policy,enabled:false},
 {...policy,mode:'live'},
 {...policy,placement:'room'},
 {...policy,max_session_seconds:120}
]){
 assert(!p.policyAllowed(invalid));
}

for(const mode of [
 'following','saved','dm','room',
 'family','profile','game'
]){
 assert(!p.eligible({
  mode,query:'',media:'all'
 }));
}

assert(p.eligible({
 mode:'for-you',query:'',media:'all'
}));

assert(p.eligible({
 mode:'recent',query:'',media:'all'
}));

assert(!p.eligible({
 mode:'recent',query:'test',media:'all'
}));

assert(!p.eligible({
 mode:'recent',query:'',media:'video'
}));

const java=fs.readFileSync(
 'android-native/app/src/main/java/com/erischat/app/LidyaBannerAds.java',
 'utf8'
);

for(const marker of [
 'LEASE_MS = 3500L',
 'SESSION_MS = 60000L',
 'now >= leaseUntil',
 'now >= sessionUntil',
 'handler.removeCallbacks(leaseCheck)',
 'id.equals(activeId)',
 'activeId = null',
 'Math.min('
]){
 assert(java.includes(marker),marker);
}

const activity=fs.readFileSync(
 'android-native/app/src/main/java/com/erischat/app/MainActivity.java',
 'utf8'
);

for(const marker of [
 'requestLidyaBannerV4(',
 'renewLidyaBannerV4(',
 'releaseLidyaBannerV4(',
 'lidyaBannerAds.request(id)',
 'lidyaBannerAds.renew(id)',
 'lidyaBannerAds.release(id)'
]){
 assert(activity.includes(marker),marker);
}

console.log(
 'PASS: Banner policy, placement and lease source guards'
);
