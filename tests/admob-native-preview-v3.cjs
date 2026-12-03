const assert=require('node:assert/strict');
const fs=require('node:fs');

const base=
 'android-native/app/src/main/java/com/erischat/app/';

const preview=fs.readFileSync(
 base+'LidyaNativeAdPreview.java','utf8'
);

const session=fs.readFileSync(
 base+'LidyaNativeAdSession.java','utf8'
);

const activity=fs.readFileSync(
 base+'MainActivity.java','utf8'
);

const placement=fs.readFileSync(
 'frontend/lidya-native-placement-v3.js','utf8'
);

assert(
 preview.indexOf('webView.setVisibility(View.GONE)')
 <
 preview.indexOf('viewport.addView(')
);

assert(
 preview.indexOf('viewport.removeView(screen)')
 <
 preview.indexOf('webView.setVisibility(View.VISIBLE)')
);

for(const marker of [
 'preview.clear()',
 'preview.show(',
 'getPreparedView(id, page)',
 'dismissPreview()',
 'cancelTimeout()'
]){
 assert(session.includes(marker),marker);
}

assert(
 activity.includes(
  'lidyaNativeAdSession.dismissPreview()'
 )
);

for(const marker of [
 'policy.mode ===',
 "policy.mode === 'test'",
 'post.after(button)',
 'button.onclick=()=>startPreview(button)',
 'id!==active.id',
 'active.presenting=true',
 'releaseLidyaNativeAdV3',
 'showLidyaNativePreviewV3',
 'erischat:view-changed'
]){
 assert(placement.includes(marker),marker);
}

assert(!preview.includes('performClick('));
assert(!preview.includes('recordImpression('));

console.log(
 'PASS: Native preview surface and source guards'
);
