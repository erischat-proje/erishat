const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const root=path.join(__dirname,'..');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('explicit PK wallet and bag share the same scoped gift route and stable request ID',()=>{
 const pk=read('frontend/room-pk-live.js'),gift=read('frontend/room-gift-ui-live.js'),bag=read('frontend/profile-gift-bag-v1.js');
 assert.match(pk,/sessionStorage\.getItem\(k\)/);assert.match(pk,/pk_battle_id:scope\.id,pk_request_id:request/);assert.match(pk,/bag_request_id:request/);
 assert.match(gift,/openForPK\(room,recipient,scope\)/);assert.match(gift,/state\.recipients=\[\{id:pkScope\.uid/);assert.match(gift,/scope\.request\('wallet',key\(g\),quantity\)/);assert.match(gift,/scope\.valid\(\)/);
 assert.match(bag,/openPKBag\?\.\(\)/);
});
test('scoped support validates before debit and finishes within canonical event transaction',()=>{
 const source=read('backend/app/room_routes.py');const s=source.slice(source.indexOf('async def send_gift('),source.indexOf('    @router.get("/{room_id}/gift-catalog")'));
 assert(s.indexOf('room_pk_support.validate_window')<s.indexOf('charged = db.execute'));
 assert(s.indexOf('room_pk_service.credit_room_gift')<s.indexOf('room_pk_support.complete(pk_request, response)'));
 assert(s.indexOf('room_pk_support.complete(pk_request, response)')<s.lastIndexOf('db.commit(); refresh_level'));
 assert.match(s,/recipient_percent=0 if room_pk_support\.self_support/);assert.match(s,/not scoped_pk and not recipient_ids\.issubset\(active_ids\)/);
});
