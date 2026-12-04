(() => {
  'use strict';
  const api = () => window.ErisPlatform;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const token = () => api()?.getAccessToken?.() || localStorage.getItem('erischat_access_token') || localStorage.getItem('token') || '';
  const feedTr=key=>window.LidyaI18n?.t(key)??key;
  function feedText(node,key,args=[],attr='textContent'){
    if(!node)return;
    if(window.LidyaI18n?.bindText){window.LidyaI18n.bindText(node,key,args,attr);return;}
    const value=feedTr(key).replace(/[{]([0-9]+)[}]/g,(_,i)=>String((typeof args[Number(i)]==='function'?args[Number(i)]():args[Number(i)])??''));
    if(attr==='textContent')node.textContent=value;else node.setAttribute(attr,value);
  }
  function feedRaw(node,value){
    if(window.LidyaI18n?.rawText)window.LidyaI18n.rawText(node,String(value??''));
    else node.textContent=String(value??'');
  }
  function feedOwnerLabel(button,key,title=key){
    button.dataset.ownerLabel=key;
    feedText(button,key,[],'aria-label');
    feedText(button,title,[],'title');
    const label=button.querySelector('span[data-owner-caption]');
    if(label)feedText(label,key);
  }
  function feedState(root,key){
    const span=document.createElement('span');feedText(span,key);root.replaceChildren(span);
  }
  function feedError(root,error,key){
    if(error?.message)root.textContent=error.message;
    else feedState(root,key);
  }
  const objectUrls = new Set();
  let mode = 'for-you';
  let feedRevision=0, feedCursor=null, feedLoading=false, feedQuery='', feedMedia='all', feedSession='';
  const seenPosts=new Set();
  const style = document.createElement('style');
  style.textContent = `
    #explore>.title{font-size:27px;margin:0 0 4px}#explore>.eyebrow{margin-top:0}
    .ec-explore-subnav{display:flex;gap:8px;margin:2px 0 10px;padding:3px 0}.ec-explore-subnav button{flex:1;border:1px solid var(--ui-line);border-radius:12px;background:color-mix(in srgb, var(--ui-raised) 2%, transparent);color:var(--ui-ink);padding:9px 12px;font-size:12px;font-weight:700}.ec-explore-subnav button[aria-selected=true]{border-color:var(--ui-line);background:color-mix(in srgb, var(--ui-button) 13%, transparent);color:var(--ui-ink)}.ec-social-directory{margin-top:2px}.ec-social-directory[hidden],.ec-social[hidden]{display:none!important}
    .ec-social{margin:0 0 15px;padding:0 0 8px;border:0;border-radius:0;background:transparent;color:var(--ui-ink)}
    .ec-social-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 9px}.ec-social-head h2{font-size:15px;margin:0}.ec-social-head small{display:none}
    .ec-social-create-wrap{display:flex;align-items:center;gap:8px}.ec-social-create{width:100%;display:flex;align-items:center;gap:10px;text-align:left;padding:9px;border:1px solid var(--ui-line);border-radius:14px;background:color-mix(in srgb, var(--ui-primary) 2%, transparent);color:var(--ui-primary-ink)}.ec-social-create b{color:var(--ui-primary-ink);font-size:12px;font-weight:600}.ec-social-photo-action{flex:0 0 43px;width:43px;height:43px;border:1px solid var(--ui-line);border-radius:14px;background:color-mix(in srgb, var(--ui-panel) 3%, transparent);color:var(--ui-ink);font-size:18px}
    .ec-social-modes{display:flex;gap:16px;overflow:auto;margin:10px 0 4px;padding:0 2px 7px;border-bottom:1px solid var(--ui-line);scrollbar-width:none}.ec-social-modes button{white-space:nowrap;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--ui-ink);padding:8px 0;font-size:12px}.ec-social-modes button[aria-selected=true]{color:var(--ui-ink);border-bottom-color:var(--ui-line)}
    .ec-social-profile-link{border:0;background:transparent;color:inherit;padding:0;cursor:pointer;text-align:left;display:inline-flex;align-items:center}.ec-social-profile-link:focus-visible{outline:2px solid var(--ui-line);outline-offset:3px;border-radius:8px}.ec-social-post{padding:12px 0;border-top:1px solid var(--ui-line)}.ec-social-author{display:flex;align-items:center;gap:9px}.ec-social-avatar{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(140deg,var(--ui-button),var(--ui-danger-bg));overflow:hidden;font-size:16px}.ec-social-author .ec-social-avatar img{width:100%;height:100%;object-fit:cover}.ec-social-author b{font-size:12px}.ec-social-date{display:block;color:var(--ui-ink);font-size:10px;margin-top:2px}.ec-social-menu{margin-left:auto;position:relative}.ec-social-menu summary{list-style:none;cursor:pointer;color:var(--ui-ink);padding:5px 8px}.ec-social-menu[open] button{position:absolute;right:0;top:28px;z-index:3;width:max-content;background:var(--ui-raised);border:1px solid var(--ui-line);color:var(--ui-ink);border-radius:10px;padding:9px 12px}.ec-social-caption{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.48;margin:10px 0}.ec-social-photo{display:block;width:100%;max-height:min(78vh,850px);object-fit:contain;border-radius:12px;background:var(--ui-panel)}.ec-social-empty{text-align:center;color:var(--ui-ink);font-size:12px;padding:20px 8px}.ec-social-modal{position:fixed;inset:0;z-index:21010;background:var(--ui-overlay);display:grid;place-items:center;padding:16px}.ec-social-modal section{width:min(500px,100%);max-height:90vh;overflow:auto;padding:16px;border:1px solid var(--ui-line);border-radius:22px;background:var(--ui-panel);color:var(--ui-ink)}.ec-social-modal textarea{width:100%;box-sizing:border-box;min-height:120px;resize:vertical;margin:12px 0;padding:12px;border:1px solid var(--ui-line);border-radius:13px;background:color-mix(in srgb, var(--ui-panel) 3%, transparent);color:var(--ui-ink);font:inherit;font-size:12px}.ec-social-modal button{border:1px solid var(--ui-line);border-radius:11px;padding:10px 12px;background:color-mix(in srgb, var(--ui-raised) 3%, transparent);color:var(--ui-ink)}.ec-social-modal .ec-primary{border:0;background:linear-gradient(120deg,var(--ui-primary),var(--ui-danger-bg));font-weight:800}.ec-social-modal [data-preview]{display:block;max-width:100%;max-height:230px;margin:8px auto;border-radius:12px}
    #erisProfileHub .eph-tabs{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:8px!important}
    #erisProfileHub .eph-tabs button{display:flex;align-items:center;justify-content:flex-start;text-align:left;min-height:48px;padding:11px 13px!important;border-radius:14px!important;background:linear-gradient(145deg,var(--ui-raised),var(--ui-raised))!important;border-color:var(--ui-line)!important;color:var(--ui-ink)!important;font-size:12px!important}
    #erisProfileHub .eph-tabs button[aria-selected=true]{background:color-mix(in srgb, var(--ui-button) 14%, transparent)!important;border-color:var(--ui-line)!important;color:var(--ui-ink)!important;box-shadow:inset 3px 0 var(--ui-shadow)!important}
    @media(max-width:360px){#erisProfileHub .eph-tabs button{font-size:11px!important;padding:9px!important}}
  `;
  style.textContent += `
    .ec-post-engagement{display:flex;gap:18px;padding:12px 0 5px}
    .ec-post-engagement button,.ec-comment-controls button{border:0;background:none;color:var(--ui-ink);cursor:pointer;font:inherit}
    .ec-post-engagement button{display:flex;align-items:center;gap:6px;font-size:20px}
    .ec-post-engagement button span{font-size:12px}
    .ec-post-engagement button[aria-pressed=true],.ec-comment-controls button[aria-pressed=true]{color:var(--ui-danger)}
    .ec-post-comments[hidden]{display:none}
    .ec-post-comments{padding:5px 0 12px}
    .ec-post-comment{display:flex;gap:9px;padding:9px 0}
    .ec-post-reply{margin-left:35px}
    .ec-comment-avatar{width:32px;height:32px;min-width:32px;border-radius:50%;overflow:hidden}
    .ec-comment-avatar img{width:100%;height:100%;object-fit:cover}
    .ec-comment-content{min-width:0;flex:1}
    .ec-comment-name{font-size:12px;font-weight:700}
    .ec-comment-content p{margin:3px 0 4px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}
    .ec-comment-controls{display:flex;gap:15px}
    .ec-comment-controls button{padding:2px 0;font-size:11px}
    .ec-comment-empty{color:var(--ui-ink);font-size:12px}
    .ec-comment-composer{display:flex;gap:8px;margin-top:8px}
    .ec-comment-composer input{min-width:0;flex:1;border:1px solid var(--ui-line);border-radius:13px;background:color-mix(in srgb, var(--ui-panel) 4%, transparent);color:var(--ui-ink);padding:11px;font:inherit;font-size:12px}
    .ec-comment-composer button{border:0;border-radius:12px;background:linear-gradient(120deg,var(--ui-button),var(--ui-danger-bg));color:var(--ui-ink);padding:10px 13px;font-weight:700}
    [data-reply-label]{display:block;color:var(--ui-gold);font-size:11px}
    [data-reply-label][hidden]{display:none}
    [data-reply-label] button{border:0;background:none;color:var(--ui-muted);text-decoration:underline}
  `;
  document.head.append(style);style.textContent += ".ec-social-modal [hidden]{display:none!important}.ec-social-video{display:block;width:100%;max-height:min(78vh,850px);border-radius:12px;background:var(--ui-panel)}";
  style.textContent += ".ec-social-post,.ec-post-comment{position:relative}.ec-hold-actions{position:absolute;right:3px;top:3px;display:flex;gap:5px;z-index:2}.ec-hold-actions button{width:31px;height:31px;display:grid;place-items:center;border:1px solid var(--ui-line);border-radius:50%;background:color-mix(in srgb, var(--ui-raised) 91%, transparent);color:var(--ui-ink);font-size:16px}.ec-hold-actions[hidden],.ec-hold-actions button[hidden]{display:none}.ec-post-pin{position:absolute;right:42px;top:9px;color:var(--ui-gold);font-size:16px}.ec-pin-marker{position:absolute;right:6px;top:5px;font-size:14px;color:var(--ui-gold)}.ec-post-comment .ec-hold-actions{top:4px}.ec-social-post.ec-actions-open,.ec-post-comment.ec-actions-open{background:color-mix(in srgb, var(--ui-button) 5%, transparent)}.ec-report-preview{display:flex;gap:10px;align-items:center;padding:10px;margin:12px 0;border:1px solid var(--ui-line);border-radius:12px}.ec-report-preview img,.ec-report-preview video{width:72px;height:72px;object-fit:cover;border-radius:9px}.ec-report-preview p{margin:0;overflow-wrap:anywhere}.ec-social-modal input[type=file]{max-width:100%;color:var(--ui-ink)}.ec-social-menu{display:flex;align-items:center;gap:5px;margin-left:0!important}.ec-social-menu button{position:static!important;width:33px!important;height:33px!important;min-height:33px!important;padding:0!important;border:1px solid var(--ui-line)!important;border-radius:11px!important;background:var(--ui-raised)!important;color:var(--ui-ink)!important;font-size:18px!important;display:grid;place-items:center}.ec-visibility-toggle{margin-left:auto;width:33px;height:33px;border:1px solid var(--ui-line);border-radius:11px;background:var(--ui-panel);color:var(--ui-ink);display:grid;place-items:center}.ec-visibility-toggle svg{width:18px;height:18px}.ec-visibility-toggle[aria-pressed=true] svg{opacity:.55}.eph-overlay .ec-social-post .ec-social-profile-link,.eph-overlay .ec-social-post .ec-post-engagement button,.eph-overlay .ec-social-post .ec-comment-controls button{min-height:0!important;padding:0!important;background:transparent!important;border:0!important;border-radius:0!important;font-size:inherit!important}.eph-overlay .ec-social-post .ec-hold-actions button{width:31px!important;height:31px!important;min-height:31px!important;padding:0!important;border-radius:50%!important;background:color-mix(in srgb, var(--ui-raised) 91%, transparent)!important}.eph-overlay .ec-social-post .ec-social-menu button,.eph-overlay .ec-social-post .ec-visibility-toggle{min-height:33px!important;padding:5px!important}.eph-overlay .ec-social-post{padding:13px 0!important;background:transparent!important;border-radius:0!important;box-shadow:none!important}.eph-overlay .ec-social-avatar{width:38px!important;height:38px!important;min-height:38px!important;border-radius:50%!important;padding:0!important}.eph-overlay .ec-post-comment{padding:9px 0!important}";
  style.textContent += ".ec-social-post .ec-hold-actions,.ec-post-comment .ec-hold-actions{top:8px;right:8px;gap:5px;padding:3px;border:1px solid var(--ui-line);border-radius:13px;background:color-mix(in srgb, var(--ui-panel) 91%, transparent);backdrop-filter:blur(12px)}.ec-social-post .ec-hold-actions button,.ec-post-comment .ec-hold-actions button,.eph-overlay .ec-social-post .ec-hold-actions button{width:30px!important;height:30px!important;min-height:30px!important;padding:0!important;border:1px solid var(--ui-line)!important;border-radius:9px!important;background:var(--ui-raised)!important;color:var(--ui-gold)!important;font-size:15px!important}.ec-comment-report{margin-left:auto;align-self:start}.ec-comment-report button{width:28px;height:28px;border:1px solid var(--ui-line);border-radius:9px;background:var(--ui-raised);color:var(--ui-ink)}.ec-post-comment .ec-comment-content{padding-right:30px}.ec-post-comment.ec-actions-open .ec-comment-content{padding-top:31px}.ec-social-post.ec-actions-open>.ec-social-author{padding-top:35px}";
  style.textContent += ".ec-social-post .ec-social-author{position:relative;min-width:0}.ec-social-post .ec-social-author>span:not(.ec-social-menu){min-width:0;flex:1;overflow-wrap:anywhere}.ec-social-post .ec-social-menu{position:relative;margin-left:auto!important;display:flex;align-self:flex-start;flex:none;z-index:4}.ec-social-post .ec-social-menu [data-post-options][hidden]{display:none!important}.ec-social-post .ec-social-menu [data-post-options]{position:absolute;right:0;top:39px;display:grid;grid-template-columns:repeat(2,33px);gap:5px;padding:6px;border:1px solid var(--ui-line);border-radius:13px;background:color-mix(in srgb, var(--ui-panel) 95%, transparent);box-shadow:0 8px 24px var(--ui-shadow)}.ec-social-post .ec-social-menu [data-post-options] button{width:33px!important;height:33px!important;min-height:33px!important;padding:5px!important}.ec-social-post .ec-social-menu [data-post-options] .ec-visibility-toggle{margin-left:0}.ec-social-post.ec-post-options-open .ec-social-author{padding-bottom:83px}.ec-social-post .ec-post-pin{right:43px;top:9px}.ec-social-post.ec-post-options-open>.ec-post-pin{display:none}.eph-overlay .ec-social-post .ec-social-menu [data-post-options] button{min-height:33px!important;padding:5px!important}";

  function holdActions(target,actions){
    let timer,startX=0,startY=0;
    const cancel=()=>{clearTimeout(timer);timer=null};
    const open=()=>{document.querySelectorAll('.ec-hold-actions').forEach(other=>{if(other!==actions){other.hidden=true;other.closest('.ec-actions-open')?.classList.remove('ec-actions-open')}});actions.hidden=false;target.classList.add('ec-actions-open')};
    target.addEventListener('pointerdown',e=>{if(e.target.closest('button,input,video,summary,.ec-post-comment')&&target.classList.contains('ec-social-post'))return;if(e.target.closest('button,input,video,summary'))return;e.stopPropagation();startX=e.clientX;startY=e.clientY;cancel();timer=setTimeout(()=>{open();timer=null},550)});
    target.addEventListener('pointermove',e=>{if(Math.abs(e.clientX-startX)>12||Math.abs(e.clientY-startY)>12)cancel()});
    for(const type of ['pointerup','pointercancel','pointerleave'])target.addEventListener(type,cancel);
    target.addEventListener('contextmenu',e=>{if(target.classList.contains('ec-social-post')&&e.target.closest('.ec-post-comment'))return;e.preventDefault();e.stopPropagation();cancel();open()});
  }
  document.addEventListener('pointerdown',e=>{if(e.target.closest('.ec-hold-actions'))return;document.querySelectorAll('.ec-hold-actions:not([hidden])').forEach(actions=>{actions.hidden=true;actions.closest('.ec-actions-open')?.classList.remove('ec-actions-open')})},true);
  function confirmDelete(kind){
    return new Promise(resolve=>{
      const modal=document.createElement('div');modal.className='ec-social-modal';
      modal.innerHTML='<section role="alertdialog" aria-modal="true"><b data-l10n="Silme onayı">Silme onayı</b><p data-delete-question></p><div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" data-no data-l10n="Reddet">Reddet</button><button type="button" class="ec-primary" data-yes data-l10n="Kabul et">Kabul et</button></div></section>';
      document.body.append(modal);window.LidyaI18n?.apply?.(modal);feedText(modal.querySelector('[data-delete-question]'),kind==='yorum'?'Bu yorumu ve altındaki yanıtları silmek istediğine emin misin?':'Bu gönderiyi silmek istediğine emin misin?');const done=value=>{modal.remove();resolve(value)};
      modal.querySelector('[data-no]').onclick=()=>done(false);modal.querySelector('[data-yes]').onclick=()=>done(true);
      modal.onclick=e=>{if(e.target===modal)done(false)};
    });
  }
  function captureSnapshot(post,card,comment){
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=460;
    const c=canvas.getContext('2d');if(!c)throw Object.assign(new Error('Ekran görüntüsü oluşturulamadı.'),{reportKey:'Ekran görüntüsü oluşturulamadı.'});
    c.fillStyle='#100b1b';c.fillRect(0,0,640,460);
    c.fillStyle='#261835';c.fillRect(16,16,608,428);c.strokeStyle='#b996dc';c.strokeRect(16,16,608,428);
    c.fillStyle='#fff';c.font='bold 25px system-ui';c.fillText(String(post.nickname||'LidyaChat kullanıcısı').slice(0,32),38,57);
    c.font='16px system-ui';c.fillStyle='#bcb0ca';c.fillText(formatDate(post.created_at,'tr-TR'),38,83);
    const wrap=(value,x,y,maxWidth,lineHeight,maxLines)=>{
      const words=String(value||'').split(/\s+/);let line='',lines=0;
      for(const word of words){const next=(line?line+' ':'')+word;if(c.measureText(next).width>maxWidth&&line){c.fillText(line,x,y);y+=lineHeight;lines++;line=word;if(lines>=maxLines)return y}else line=next}
      if(line&&lines<maxLines){c.fillText(line,x,y);y+=lineHeight}return y;
    };
    c.fillStyle='#fff';c.font='20px system-ui';let y=wrap(post.caption||'Medya gönderisi',38,126,562,29,3);
    const media=card.querySelector('.ec-social-photo,.ec-social-video');
    if(media&&((media.tagName==='IMG'&&media.complete&&media.naturalWidth)||(media.tagName==='VIDEO'&&media.readyState>=2))){
      const width=media.videoWidth||media.naturalWidth,height=media.videoHeight||media.naturalHeight;
      const boxW=220,boxH=comment?90:160,scale=Math.min(boxW/width,boxH/height);
      try{c.drawImage(media,38,Math.min(y+5,comment?248:350),width*scale,height*scale);y+=comment?100:170}catch(_){}
    }
    if(comment){const top=Math.min(Math.max(y+8,282),305);c.fillStyle='#a777e4';c.fillRect(30,top,580,105);c.fillStyle='#fff';c.font='bold 18px system-ui';c.fillText('Yorum · '+String(comment.nickname||'Kullanıcı').slice(0,30),42,top+23);c.font='18px system-ui';wrap(comment.body,42,top+53,550,24,2)}
    c.font='13px system-ui';c.fillStyle='#aa94c9';c.fillText('Gönderi #'+post.id+(comment?' · Yorum #'+comment.id:''),38,423);
    try{return canvas.toDataURL('image/jpeg',.72)}catch(_){
      const fallback=document.createElement('canvas');fallback.width=640;fallback.height=460;
      const fc=fallback.getContext('2d');fc.fillStyle='#100b1b';fc.fillRect(0,0,640,460);fc.fillStyle='#fff';fc.font='bold 24px system-ui';fc.fillText(String(post.nickname||'LidyaChat kullanıcısı').slice(0,32),38,57);
      fc.font='16px system-ui';fc.fillText(formatDate(post.created_at,'tr-TR'),38,83);fc.font='20px system-ui';
      const lines=(value,start)=>{let line=0;for(const part of String(value||'').match(/.{1,50}/g)||[]){if(line>=4)break;fc.fillText(part,38,start+line*29);line++}};
      lines(post.caption||'Medya gönderisi',126);
      if(comment){fc.fillStyle='#a777e4';fc.fillRect(30,282,580,105);fc.fillStyle='#fff';fc.font='bold 18px system-ui';fc.fillText('Yorum · '+String(comment.nickname||'Kullanıcı').slice(0,30),42,305);fc.font='18px system-ui';lines(comment.body,335)}
      fc.font='13px system-ui';fc.fillText('Gönderi #'+post.id+(comment?' · Yorum #'+comment.id:''),38,423);
      return fallback.toDataURL('image/jpeg',.72);
    }
  }

  async function attachDAModeration(modal,post,card){
    const session=token();

    if(!session || post.is_mine)return;

    let access;

    try{
      access=await api().api('/admin/explore/moderation');
    }catch(_){
      return;
    }

    if(token()!==session || !modal.isConnected ||
       access?.can_remove_post!==true)return;

    const section=modal.querySelector('section');
    const panel=document.createElement('div');

    panel.style.cssText=
      'margin-top:18px;padding-top:14px;'+
      'border-top:1px solid var(--ui-line)';

    const title=document.createElement('b');
    feedText(title,'DA yönetim işlemleri');

    const remove=document.createElement('button');
    remove.type='button';
    remove.dataset.daRemovePost='';
    feedText(remove,'Gönderiyi doğrudan sil');

    remove.style.cssText=
      'display:block;width:100%;margin-top:10px;'+
      'padding:14px;background:#a52525;color:#fff;'+
      'border:1px solid #d05757;font-weight:800;'+
      'border-radius:12px';

    panel.append(title,remove);
    section.append(panel);

    remove.onclick=async()=>{
      if(remove.disabled || token()!==session)return;

      const submit=modal.querySelector('[data-submit]');
      const error=modal.querySelector('[data-error]');

      if(submit.disabled)return;

      remove.disabled=true;
      submit.disabled=true;
      feedRaw(error,'');

      try{
        if(!await confirmDelete('gönderi'))return;

        if(token()!==session || !modal.isConnected)return;

        const reason=modal.querySelector('[data-reason]')
          .value.trim() || 'Uygunsuz içerik';

        const result=await api().api(
          '/admin/explore/posts/'+
          encodeURIComponent(post.id)+'/remove',
          {
            method:'POST',
            body:JSON.stringify({reason})
          }
        );

        if(result?.deleted!==true){
          throw Object.assign(Error('Silme işlemi doğrulanamadı.'),{reportKey:'Silme işlemi doğrulanamadı.'});
        }

        if(token()!==session)return;

        document.querySelectorAll(
          '.ec-social-post[data-post-id]'
        ).forEach(item=>{
          if(item.dataset.postId===String(post.id)){
            releaseMedia(item);
            item.remove();
          }
        });

        modal.remove();
        window.toast?.(feedTr('Gönderi DA tarafından kaldırıldı.'));

      }catch(err){
        if(token()===session){
          if(err.reportKey)feedText(error,err.reportKey);else if(err.message)feedRaw(error,err.message);else feedText(error,'Gönderi silinemedi.');
        }
      }finally{
        remove.disabled=false;
        submit.disabled=false;
      }
    };
  }

  function reportPost(post,card,comment=null){
    const session=token();if(!session)return;
    const reportTitle=comment?'Yorumu bildir':'Gönderiyi bildir';
    const modal=document.createElement('div');modal.className='ec-social-modal';
    modal.innerHTML='<section role="dialog" aria-modal="true" aria-label="'+(comment?'Yorumu':'Gönderiyi')+' bildir"><header style="display:flex;justify-content:space-between;align-items:center"><b>'+(comment?'Yorumu':'Gönderiyi')+" bildir</b><button type=\"button\" data-close aria-label=\"Kapat\">×</button></header><div class=\"ec-report-preview\"></div><p style=\"font-size:12px;color:var(--ui-ink)\">Şikâyet nedenini ve ek kanıtlarını ilet.</p><textarea data-reason minlength=\"3\" maxlength=\"2000\" placeholder=\"Şikâyet nedenini yaz\"></textarea><label>Ek kanıt (en fazla 3 fotoğraf veya 1 video)<input type=\"file\" data-evidence accept=\"image/jpeg,image/png,image/webp,video/mp4,video/webm\" multiple></label><p data-error role=\"alert\" style=\"color:var(--ui-danger)\"></p><button type=\"button\" class=\"ec-primary\" data-submit>Desteğe gönder</button></section>";
    document.body.append(modal);const preview=modal.querySelector('.ec-report-preview');
    feedText(modal.querySelector('section'),reportTitle,[],'aria-label');
    feedText(modal.querySelector('header b'),reportTitle);
    feedText(modal.querySelector('[data-close]'),'Kapat',[],'aria-label');
    feedText(preview.nextElementSibling,'Şikâyet nedenini ve ek kanıtlarını ilet.');
    const reasonInput=modal.querySelector('[data-reason]');
    feedText(reasonInput,'Şikâyet nedenini yaz',[],'placeholder');
    feedText(reasonInput,'Şikâyet nedenini yaz',[],'aria-label');
    const evidence=modal.querySelector('[data-evidence]');
    const evidenceLabel=evidence.parentElement;
    const label=document.createElement('span');feedText(label,'Ek kanıt (en fazla 3 fotoğraf veya 1 video)');
    evidenceLabel.replaceChildren(label,evidence);
    feedText(modal.querySelector('[data-submit]'),'Desteğe gönder');
    if(!comment && card.closest('[data-feed]')){
      attachDAModeration(modal,post,card);
    }

    let screenshot='';try{screenshot=captureSnapshot(post,card,comment)}catch(error){const note=modal.querySelector('[data-error]');if(error.reportKey)feedText(note,error.reportKey);else feedRaw(note,error.message)}

    const meta=document.createElement('p');feedText(meta,'{0} · {1}',[()=>formatDate(comment?.created_at||post.created_at),()=>String(comment?.body||post.caption||feedTr('Medya gönderisi')).slice(0,110)]);preview.append(meta);
    const close=()=>modal.remove();modal.querySelector('[data-close]').onclick=close;modal.onclick=e=>{if(e.target===modal)close()};
    modal.querySelector('[data-submit]').onclick=async e=>{
      const button=e.currentTarget,error=modal.querySelector('[data-error]');if(button.disabled||!modal.isConnected||token()!==session)return;feedRaw(error,'');
      const reason=modal.querySelector('[data-reason]').value.trim(),files=[...modal.querySelector('[data-evidence]').files];
      const videos=files.filter(file=>file.type.startsWith('video/'));
      if(!screenshot){feedText(error,'Şikâyet kaydı hazırlanamadı. Tekrar dene.');return}
      if(reason.length<3){feedText(error,'Şikâyet nedenini yaz.');return}
      if(files.length>3||videos.length&&(videos.length!==1||files.length!==1)||files.some(file=>!['image/jpeg','image/png','image/webp','video/mp4','video/webm'].includes(file.type)||file.size>(file.type.startsWith('video/')?8*1024*1024:1500000))){feedText(error,'En fazla 3 fotoğraf (1,5 MB) veya 1 video (8 MB) ekle.');return}
      button.disabled=true;
      try{const extra=await Promise.all(files.map(file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file)})));
        if(token()!==session||!modal.isConnected)return;const attachments=extra;
        await api().api('/support/tickets',{method:'POST',body:JSON.stringify({category:comment?'comment_report':'post_report',subject:(comment?'Yorum':'Gönderi')+' şikâyeti #'+(comment?.id||post.id),message:'Gönderi ID: '+post.id+(comment?'\nYorum ID: '+comment.id:'')+'\nGönderen: '+(comment?.user_id||post.user_id)+'\nTarih: '+formatDate(comment?.created_at||post.created_at,'tr-TR')+'\nŞikâyet: '+reason,attachments,security_snapshot:screenshot,context_post_id:post.id,context_comment_id:comment?.id||null})});
        if(token()!==session||!modal.isConnected)return;close();window.toast?.(feedTr('Şikâyetin desteğe iletildi.'));
      }catch(err){if(token()!==session||!modal.isConnected)return;if(err.message)feedRaw(error,err.message);else feedText(error,'Şikâyet gönderilemedi.');button.disabled=false}
    };
  }

  function cleanupUrls(){ for(const url of objectUrls) URL.revokeObjectURL(url); objectUrls.clear(); }
  function ensureExploreLayout(view,root){
    if(!view.querySelector('.ec-explore-intro')){const intro=document.createElement('p');intro.className='ec-explore-intro';intro.textContent='Yeni insanlar. Gerçek sohbetler. Senin dünyan.';intro.dataset.l10n='Yeni insanlar. Gerçek sohbetler. Senin dünyan.';view.querySelector('.title')?.after(intro);}
    let menu=view.querySelector('.ec-explore-subnav');
    if(!menu){menu=document.createElement('nav');menu.className='ec-explore-subnav';menu.setAttribute('aria-label','Keşfet bölümleri');menu.setAttribute('data-l10n-aria-label','Keşfet bölümleri');menu.innerHTML='<button type="button" data-pane="feed" aria-selected="true" data-l10n="Akış">Akış</button><button type="button" data-pane="social" aria-selected="false" data-l10n="Sosyal">Sosyal</button>';menu.querySelectorAll('[data-pane]').forEach(button=>button.onclick=()=>setPane(view,button.dataset.pane));}
    const story=view.querySelector('[data-eris-stories]');
    if(story?.nextElementSibling!==menu)view.insertBefore(menu,story?.nextSibling||root);
    const labels=[['room','Odalar'],['people','İnsanlar'],['people','Takip ettiklerim']];view.querySelectorAll('.tabs .tab').forEach((b,i)=>{if(labels[i]&&!b.dataset.polished){b.innerHTML=window.ErisSocialMedia.icon(labels[i][0])+'<span data-l10n="'+labels[i][1]+'">'+labels[i][1]+'</span>';b.removeAttribute('data-l10n');b.dataset.polished='true'}});
    let directory=view.querySelector('[data-social-directory]');
    if(!directory){directory=document.createElement('div');directory.className='ec-social-directory';directory.dataset.socialDirectory='';directory.hidden=true;}
    for(const selector of ['.tabs','#rooms','#people','#followingRooms','#erisDiscoverySettings']){const node=view.querySelector(selector);if(node&&node.parentElement!==directory)directory.append(node)}
    if(root.nextElementSibling!==directory)view.insertBefore(directory,root.nextSibling);
    if(!menu.dataset.bound){menu.querySelectorAll('[data-pane]').forEach(button=>button.onclick=()=>setPane(view,button.dataset.pane));menu.dataset.bound='true'}
    if(!view.dataset.explorePane)view.dataset.explorePane='feed';
    window.LidyaI18n?.apply(view);
    setPane(view,view.dataset.explorePane);
  }
  function setPane(view,pane){
    const previous=view.dataset.explorePane;

    if(previous!==pane&&pane!=='feed'){
      window.LidyaBannerPlacement?.reset();
      window.LidyaNativePlacement?.reset();
      window.LidyaNativeInlineV11?.reset();
    }

    view.dataset.explorePane=pane;
    const root=view.querySelector('[data-ec-social]'),directory=view.querySelector('[data-social-directory]');
    if(pane!=='feed')root?.querySelectorAll('video').forEach(v=>v.pause());
    if(root)root.hidden=pane!=='feed';if(directory)directory.hidden=pane!=='social';
    view.querySelectorAll('.ec-explore-subnav [data-pane]').forEach(button=>button.setAttribute('aria-selected',String(button.dataset.pane===pane)));
    if(previous==='social'&&pane==='feed'&&root&&token()){
      loadFeed(root);
    }
  }
  async function imageUrl(path,signal){
    const response=await fetch(api().postMediaUrl(path),{headers:token()?{Authorization:'Bearer '+token()}: {},cache:'no-store',signal});
    if(!response.ok)throw new Error('Medya yüklenemedi.');
    const url=URL.createObjectURL(await response.blob());objectUrls.add(url);return url;
  }


  let adDiagnosticsRevision=0;

  async function diagnosticPolicy(kind){
    let timer;
    try{
      return await Promise.race([
        api().api('/admob/'+kind+'/policy',{
          cache:'no-store'
        }),
        new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(
            new Error('timeout')
          ),4000);
        })
      ]);
    }catch(_){
      return null;
    }finally{
      clearTimeout(timer);
    }
  }

  async function refreshAdDiagnostics(root,valid){
    if(new URLSearchParams(window.location.search)
        .get('ad_debug')!=='1')return;

    if(!token() || !window.ErisChatAndroid)return;

    const allowed=await Promise.all([
      diagnosticPolicy('native'),
      diagnosticPolicy('banner')
    ]);

    if(!valid() || root.hidden ||
       !document.getElementById('explore')
          ?.classList.contains('show'))return;

    if(allowed.some(p=>
      p?.enabled===true && p.mode==='test'
    )){
      mountAdDiagnostics(root);
    }
  }

  function mountAdDiagnostics(root){
    if(root.querySelector('[data-ad-diagnostics]'))return;

    const panel=document.createElement('details');
    panel.dataset.adDiagnostics='true';
    panel.style.cssText='margin:8px 0;padding:10px;border:1px solid var(--ui-line);border-radius:12px';

    const az=window.LidyaI18n?.language?.()==='az';
    const T=(tr,a)=>az?a:tr;

    const summary=document.createElement('summary');
    summary.textContent=T('Reklam teşhisi','Reklam diaqnostikası');

    const button=document.createElement('button');
    button.type='button';
    button.textContent=T('Teşhisi çalıştır','Diaqnostikanı başlat');

    const out=document.createElement('pre');
    out.dataset.adDiagOutput='true';
    out.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px';

    panel.append(summary,button,out);

    const hint=root.querySelector('[data-feed-hint]');
    if(hint)hint.after(panel);
    else root.append(panel);


    button.onclick=async()=>{
      const session=token();
      if(!session)return;

      const rev=feedRevision;
      const bridge=window.ErisChatAndroid;
      const target=root.querySelector('[data-feed]');
      const posts=target?Array.from(target.children)
        .filter(n=>n.matches('article.ec-social-post[data-post-id]')):[];

      const has=names=>names.every(
        name=>typeof bridge?.[name]==='function'
      );

      const lines=[
        'Android bridge: '+Boolean(bridge),
        'Native bridge: '+has([
          'requestLidyaNativeAdV3',
          'showLidyaNativePreviewV3',
          'releaseLidyaNativeAdV3'
        ]),
        'Banner bridge: '+has([
          'requestLidyaBannerV4',
          'renewLidyaBannerV4',
          'releaseLidyaBannerV4'
        ]),
        'Native module: '+Boolean(window.LidyaNativePlacement),
        'Banner module: '+Boolean(window.LidyaBannerPlacement),
        'Explore visible: '+Boolean(document.getElementById('explore')?.classList.contains('show')),
        'Feed visible: '+(!root.hidden),
        'Mode: '+mode,
        'Media: '+feedMedia,
        'Search empty: '+(feedQuery===''),
        'Unique posts: '+new Set(posts.map(n=>n.dataset.postId)).size,
        'Native control: '+Boolean(root.querySelector('.lidya-native-test-control')),
        'Banner control: '+Boolean(root.querySelector('.lidya-banner-test-control'))
      ];

      button.disabled=true;
      out.textContent=lines.join('\n');

      try{
        for(const kind of ['native','banner']){
          let timer;
          try{
            const policy=await Promise.race([
              api().api('/admob/'+kind+'/policy',{cache:'no-store'}),
              new Promise((_,reject)=>{
                timer=setTimeout(()=>reject(new Error('timeout')),5000)
              })
            ]);

            lines.push(kind.toUpperCase()+
              ' enabled: '+(policy?.enabled===true)+
              ' / mode: '+(policy?.mode==='test'?'test':'disabled'));

          }catch(_){
            lines.push(kind.toUpperCase()+' policy request: FAILED');
          }finally{
            clearTimeout(timer);
          }
        }

        if(session===token()&&rev===feedRevision&&panel.isConnected&&panel.open){
          out.textContent=lines.join('\n');
        }
      }finally{
        button.disabled=false;
      }
    };
  }

  function mount(){
    const view=document.getElementById('explore');if(!view)return null;
    let root=view.querySelector('[data-ec-social]');
    if(!root){root=document.createElement('section');root.className='ec-social';root.dataset.ecSocial='';
      root.innerHTML='<div class="ec-social-head"><div><h2 data-l10n="Gönderiler">Gönderiler</h2><small data-l10n="Topluluktan paylaşımlar">Topluluktan paylaşımlar</small></div></div><div class="ec-social-create-wrap"><button type="button" class="ec-social-create" data-compose><span class="ec-social-avatar">'+window.ErisSocialMedia.icon('plus')+'</span><b data-l10n="Bir gönderi paylaş…">Bir gönderi paylaş…</b></button><button type="button" class="ec-social-photo-action" data-compose-photo aria-label="Fotoğraf paylaş" data-l10n-aria-label="Fotoğraf paylaş">' +window.ErisSocialMedia.icon('image')+ '</button></div><div class="ec-social-modes" role="tablist" aria-label="Gönderi akışı" data-l10n-aria-label="Gönderi akışı"><button type="button" data-mode="following" data-l10n="Takip edilen">Takip edilen</button><button type="button" data-mode="for-you" data-l10n="Senin için">Senin için</button><button type="button" data-mode="recent" data-l10n="En son">En son</button><button type="button" data-mode="saved" data-l10n="Kaydedilenler">Kaydedilenler</button></div><form class="ec-feed-tools" data-feed-search role="search"><input type="search" maxlength="100" data-query aria-label="Gönderi veya kişi ara" data-l10n-aria-label="Gönderi veya kişi ara" placeholder="Gönderi veya kişi ara" data-l10n-placeholder="Gönderi veya kişi ara"><select data-media aria-label="Medya türü" data-l10n-aria-label="Medya türü"><option value="all" data-l10n="Tüm paylaşımlar">Tüm paylaşımlar</option><option value="text" data-l10n="Yazılar">Yazılar</option><option value="image" data-l10n="Fotoğraflar">Fotoğraflar</option><option value="video" data-l10n="Videolar">Videolar</option></select><button type="submit" data-l10n="Ara">Ara</button><button type="button" data-refresh data-l10n="Yenile">Yenile</button><button type="button" data-preferences data-l10n="Akış tercihlerim">Akış tercihlerim</button></form><p class="ec-feed-hint" data-feed-hint role="status"></p><div data-feed><div class="ec-social-empty" data-l10n="Gönderiler yükleniyor…">Gönderiler yükleniyor…</div></div>';
      root.querySelector('[data-compose]').onclick=()=>compose();
      root.querySelector('[data-compose-photo]').onclick=()=>compose(null,true);
      root.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>{mode=button.dataset.mode;loadFeed(root)});
    }
    if(!root.dataset.toolsBound){root.dataset.toolsBound='true';root.querySelector('[data-feed-search]').onsubmit=e=>{e.preventDefault();feedQuery=root.querySelector('[data-query]').value.trim();feedMedia=root.querySelector('[data-media]').value;loadFeed(root)};root.querySelector('[data-media]').onchange=()=>root.querySelector('[data-feed-search]').requestSubmit();root.querySelector('[data-refresh]').onclick=()=>loadFeed(root);root.querySelector('[data-preferences]').onclick=preferences;}
    const story=view.querySelector('[data-eris-stories]');
    if(story&&story.nextElementSibling!==root)view.insertBefore(root,story.nextSibling);
    else if(!root.parentElement){const tabs=view.querySelector('.tabs');view.insertBefore(root,tabs||view.firstChild)}
    ensureExploreLayout(view,root);
    window.LidyaI18n?.apply?.(root);
    return root;
  }
  function formatDate(value,locale=window.LidyaI18n?.language?.()==='az'?'az-AZ':'tr-TR'){try{return new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value))}catch(_){return ''}}

  function attachPostEngagement(card,post){
    if(window.ErisExploreComments)return window.ErisExploreComments.attach(card,post,{report:row=>reportPost(post,card,row),confirmDelete});
    const id=encodeURIComponent(post.id);
    const actions=document.createElement('div');
    actions.className='ec-post-engagement';
    actions.innerHTML='<button type="button" data-like aria-label="Gönderiyi beğen" data-l10n-aria-label="Gönderiyi beğen">♡ <span>0</span></button>'
      +'<button type="button" data-comments-button aria-label="Yorumları aç" data-l10n-aria-label="Yorumları aç">◯ <span>0</span></button>';
    const panel=document.createElement('section');
    panel.className='ec-post-comments';
    panel.hidden=true;
    panel.innerHTML='<div data-comment-list></div><form data-comment-form>'
      +'<label data-reply-label hidden></label>'
      +'<div class="ec-comment-composer"><input maxlength="1000" required placeholder="Yorum yaz..." data-l10n-placeholder="Yorum yaz..." aria-label="Yorum yaz" data-l10n-aria-label="Yorum yaz"><button type="submit" data-l10n="Gönder">Gönder</button></div></form>';
    card.append(actions,panel);window.LidyaI18n?.apply?.(actions);window.LidyaI18n?.apply?.(panel);
    const like=actions.querySelector('[data-like]');
    const commentsButton=actions.querySelector('[data-comments-button]');
    const list=panel.querySelector('[data-comment-list]');
    const form=panel.querySelector('[data-comment-form]');
    const input=form.querySelector('input');
    const replyLabel=form.querySelector('[data-reply-label]');
    let replyTo=null;
    let liked=false;

    function paintCounts(data){
      liked=Boolean(data.liked_by_me);
      like.querySelector('span').textContent=String(data.like_count||0);
      like.setAttribute('aria-pressed',String(liked));
      like.firstChild.textContent=liked?'♥ ':'♡ ';
      commentsButton.querySelector('span').textContent=String(data.comment_count||0);
    }
    async function refreshCounts(){
      paintCounts(await api().api('/posts/'+id+'/engagement'));
    }
    if(typeof post.like_count==='number')paintCounts(post);else refreshCounts().catch(()=>{});

    like.onclick=async()=>{
      like.disabled=true;
      try{
        const data=await api().api('/posts/'+id+'/like',{method:liked?'DELETE':'POST'});
        paintCounts({...data,comment_count:Number(commentsButton.querySelector('span').textContent||0)});
      }catch(error){window.toast?.(error.message||feedTr('Beğeni kaydedilemedi.'))}
      finally{like.disabled=false}
    };

    function avatarFor(row){
      const fallback=String(row.gender||row.avatar||'').toLowerCase().includes('kad')
        ? 'avatarveduvarkağıdı/BİTMİŞ AVATAR/STANDART KADIN AVATAR/1.png'
        : 'avatarveduvarkağıdı/BİTMİŞ AVATAR/STANDART ERKEK AVATAR/1.png';
      const royal=window.LidyaNobilityAppearance
        ?.royalPortrait?.(row);

      const source=royal?.avatar||row.avatar_asset||fallback;

      return window.ErisChatCosmetics?.assetUrl?.(source)||source;
    }
    function renderComment(row,children=[]){
      const item=document.createElement('div');
      item.className='ec-post-comment';
      if(row.parent_id&&!row.is_pinned)item.classList.add('ec-post-reply');
      const avatar=document.createElement('button');
      avatar.type='button';avatar.className='ec-social-profile-link ec-comment-avatar';
      avatar.dataset.userId=String(row.user_id);
      feedText(avatar,'{0} profilini aç',[()=>row.nickname||feedTr('Kullanıcı')],'aria-label');
      const img=document.createElement('img');img.src=avatarFor(row);img.alt='';
      img.onerror=()=>{img.remove();avatar.textContent='👤'};
      avatar.append(img);
      addRoyalFrame(avatar,row);

      window.LidyaNobilityAppearance
        ?.watchKingExpiryFor?.(avatar,row.nobility,row.user_id,()=>{
            avatar.classList.remove(
              'lidya-social-royal-portrait'
            );

            const image=document.createElement('img');
            image.src=avatarFor(row);
            image.alt='';

            avatar.replaceChildren(image);
          }
        );
      const content=document.createElement('div');content.className='ec-comment-content';
      const name=document.createElement('button');
      name.type='button';name.className='ec-social-profile-link ec-comment-name';
      name.dataset.userId=String(row.user_id);if(row.nickname)name.textContent=row.nickname;else feedText(name,'Kullanıcı');window.ErisRoleBadges?.bind(name,row);
      const body=document.createElement('p');body.textContent=row.body||'';
      const controls=document.createElement('div');controls.className='ec-comment-controls';
      const likeComment=document.createElement('button');
      likeComment.type='button';
      const paintComment=updated=>{
        likeComment.textContent=(updated.liked_by_me?'♥':'♡')+' '+String(updated.like_count||0);
        likeComment.setAttribute('aria-pressed',String(Boolean(updated.liked_by_me)));
      };
      paintComment(row);
      likeComment.onclick=async()=>{
        likeComment.disabled=true;
        try{
          const method=likeComment.getAttribute('aria-pressed')==='true'?'DELETE':'POST';
          const updated=await api().api('/posts/'+id+'/comments/'+row.id+'/like',{method});
          paintComment(updated);
        }catch(error){window.toast?.(error.message||feedTr('Yorum beğenilemedi.'))}
        finally{likeComment.disabled=false}
      };
      const reply=document.createElement('button');reply.type='button';feedText(reply,'Yanıtla');
      reply.onclick=()=>{
        replyTo=row.parent_id||row.id;
        replyLabel.hidden=false;
        const note=document.createElement('span');feedText(note,'{0} kullanıcısına yanıt',[()=>row.nickname||feedTr('Kullanıcı')]);replyLabel.replaceChildren(note,document.createTextNode(' · '));
        const cancel=document.createElement('button');
        cancel.type='button';feedText(cancel,'Vazgeç');
        cancel.onclick=()=>{replyTo=null;replyLabel.hidden=true;replyLabel.replaceChildren()};
        replyLabel.append(cancel);
        input.focus();
      };
      controls.append(likeComment,reply);
      if(row.is_pinned){const marker=document.createElement('span');marker.className='ec-pin-marker';marker.textContent='📌';feedText(marker,'Sabit yorum',[],'title');content.append(marker)}
      if(row.is_mine){
        const tools=document.createElement('div');tools.className='ec-hold-actions';tools.hidden=true;
        tools.innerHTML=(post.is_mine?'<button type="button" data-pin aria-label="'+(row.is_pinned?'Sabitlemeyi kaldır':'Yorumu sabitle')+'">📌</button>':'')+(row.is_mine?'<button type="button" data-edit-comment aria-label="Yorumu düzenle" data-l10n-aria-label="Yorumu düzenle">✎</button>':'')+'<button type="button" data-report aria-label="Yorumu bildir" data-l10n-aria-label="Yorumu bildir">!</button><button type="button" data-remove aria-label="Yorumu sil" data-l10n-aria-label="Yorumu sil">−</button>';
        const pin=tools.querySelector('[data-pin]');if(pin)feedText(pin,row.is_pinned?'Sabitlemeyi kaldır':'Yorumu sabitle',[],'aria-label');window.LidyaI18n?.apply?.(tools);
        const remove=tools.querySelector('[data-remove]');remove.hidden=!!row.is_pinned;
        holdActions(item,tools);
        if(post.is_mine)tools.querySelector('[data-pin]').onclick=async()=>{try{await api().api('/posts/'+id+'/comments/'+row.id+'/pin',{method:row.is_pinned?'DELETE':'PUT'});await refreshComments()}catch(error){window.toast?.(error.message||feedTr('Yorum sabitlenemedi.'))}};
        if(row.is_mine)tools.querySelector('[data-edit-comment]').onclick=async()=>{const modal=document.createElement('div');modal.className='ec-social-modal';modal.innerHTML='<section role="dialog" aria-modal="true"><header style="display:flex;justify-content:space-between;align-items:center"><b data-l10n="Yorumu düzenle">Yorumu düzenle</b><button type="button" data-close>×</button></header><textarea data-body maxlength="1000"></textarea><button type="button" class="ec-primary" data-save data-l10n="Kaydet">Kaydet</button></section>';document.body.append(modal);window.LidyaI18n?.apply?.(modal);modal.querySelector('[data-body]').value=row.body;modal.querySelector('[data-close]').onclick=()=>modal.remove();modal.querySelector('[data-save]').onclick=async()=>{const value=modal.querySelector('[data-body]').value.trim();if(!value)return;try{await api().api('/posts/'+id+'/comments/'+row.id,{method:'PATCH',body:JSON.stringify({body:value})});modal.remove();await refreshComments()}catch(error){window.toast?.(error.message||feedTr('Yorum düzenlenemedi.'))}}};
        tools.querySelector('[data-report]').onclick=()=>reportPost(post,card,row);
        remove.onclick=async()=>{if(!await confirmDelete('yorum'))return;remove.disabled=true;try{await api().api('/posts/'+id+'/comments/'+row.id,{method:'DELETE'});await refreshComments()}catch(error){remove.disabled=false;window.toast?.(error.message||feedTr('Yorum silinemedi.'))}};
        item.append(tools);
      }else{
        const tools=document.createElement('div');tools.className='ec-comment-report';
        tools.innerHTML='<button type="button" data-report aria-label="Yorumu bildir" data-l10n-aria-label="Yorumu bildir">!</button>';
        tools.querySelector('[data-report]').onclick=()=>reportPost(post,card,row);
        window.LidyaI18n?.apply?.(tools);item.append(tools);
      }
      content.append(name,body,controls);
      item.append(avatar,content);
      list.append(item);
      children.forEach(child=>renderComment(child));
    }
    async function refreshComments(){
      const rows=await api().api('/posts/'+id+'/comments');
      list.replaceChildren();
      if(!rows.length){
        const empty=document.createElement('p');
        empty.className='ec-comment-empty';feedText(empty,'İlk yorumu sen yaz.');
        list.append(empty);
      }else{
        const pinned=rows.find(row=>row.is_pinned);
        if(pinned)renderComment(pinned,rows.filter(child=>child.parent_id===pinned.id));
        const roots=rows.filter(row=>!row.parent_id&&row.id!==pinned?.id);
        roots.forEach(row=>renderComment(row,rows.filter(child=>child.parent_id===row.id&&child.id!==pinned?.id)));
      }
      await refreshCounts();
    }
    commentsButton.onclick=async()=>{
      panel.hidden=!panel.hidden;
      if(!panel.hidden){
        try{await refreshComments()}
        catch(error){window.toast?.(error.message||feedTr('Yorumlar yüklenemedi.'))}
      }
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      const body=input.value.trim();
      if(!body)return;
      const submit=form.querySelector('[type=submit]');submit.disabled=true;
      try{
        await api().api('/posts/'+id+'/comments',{
          method:'POST',body:JSON.stringify({body,parent_id:replyTo})
        });
        input.value='';replyTo=null;replyLabel.hidden=true;replyLabel.replaceChildren();
        await refreshComments();
      }catch(error){window.toast?.(error.message||feedTr('Yorum gönderilemedi.'))}
      finally{submit.disabled=false}
    };
  }

  function addRoyalFrame(element,row){
    const royal=window.LidyaNobilityAppearance
      ?.royalPortrait?.(row);

    if(!royal?.frame||royal.embedded)return;

    element.classList.add('lidya-social-royal-portrait');

    const frame=document.createElement('img');
    frame.className='lidya-social-royal-frame';
    frame.src=royal.frame;
    frame.alt='';
    frame.draggable=false;
    frame.onerror=()=>{
      frame.remove();
      element.classList.remove(
        'lidya-social-royal-portrait'
      );
    };

    element.append(frame);
  }

  async function renderPosts(container,rows,owner,append=false){
    const familyMode=container.matches('[data-family-feed]');
    if(!append){releaseMedia(container);container.replaceChildren();}
    if(!rows.length&&!append){const empty=document.createElement('div');empty.className='ec-social-empty ec-discovery-empty';empty.innerHTML='<span class="ec-empty-art">'+window.ErisSocialMedia.icon('image')+'</span><b>'+(container.matches('[data-profile-posts]')&&!owner?'Henüz gönderi yok':'İlk anı sen paylaş')+'</b><p>'+(owner?'Henüz gönderin yok. İlk paylaşımını yap.':'Yeni paylaşımlar burada görünecek.')+'</p>';feedText(empty.querySelector('b'),container.matches('[data-profile-posts]')&&!owner?'Henüz gönderi yok':'İlk anı sen paylaş');feedText(empty.querySelector('p'),owner?'Henüz gönderin yok. İlk paylaşımını yap.':'Yeni paylaşımlar burada görünecek.');container.append(empty);return}
    for(const post of rows){
      const card=document.createElement('article');card.className='ec-social-post';
      const fallbackAvatar=String(post.gender||post.avatar||'').toLowerCase().includes('kad')
        ? 'avatarveduvarkağıdı/BİTMİŞ AVATAR/STANDART KADIN AVATAR/1.png'
        : 'avatarveduvarkağıdı/BİTMİŞ AVATAR/STANDART ERKEK AVATAR/1.png';
      const royal=window.LidyaNobilityAppearance
        ?.royalPortrait?.(post);

      const avatar=royal?.avatar||post.avatar_asset||fallbackAvatar;
      card.innerHTML='<div class="ec-social-author"><button type="button" class="ec-social-profile-link ec-social-avatar" data-avatar data-user-id></button><span style="min-width:0"><button type="button" class="ec-social-profile-link" data-author-name data-user-id><b></b></button><small class="ec-social-date"></small></span>'+(owner?'<span class="ec-social-menu"><span data-post-options hidden><button type="button" data-visibility aria-label="Profilden gizle" title="Profilden gizle"></button><button type="button" data-pin aria-label="Gönderiyi sabitle" title="Gönderiyi sabitle">📌</button><button type="button" data-edit aria-label="Gönderiyi düzenle" title="Düzenle">✎</button><button type="button" data-delete aria-label="Gönderiyi sil" title="Sil">−</button></span><button type="button" data-options-toggle aria-label="Gönderi işlemlerini aç" aria-expanded="false">⋯</button></span>':(post.is_mine?'':"<button type=\"button\" data-report aria-label=\"Gönderiyi bildir\" style=\"margin-left:auto;border:0;background:transparent;color:var(--ui-ink);font-size:20px\">!</button>"))+"</div><div class=\"ec-social-caption\"></div><small data-visibility style=\"display:block;color:var(--ui-ink);font-size:10px\"></small><div data-photo></div>";
      card.querySelectorAll('[data-user-id]').forEach(el => {
        el.dataset.userId=String(post.user_id||'');
        feedText(el,'{0} profilini aç',[()=>post.nickname||feedTr('Kullanıcı')],'aria-label');
      });
      const avatarEl=card.querySelector('[data-avatar]');
      const avatarImg=document.createElement('img');
      avatarImg.src=window.ErisChatCosmetics?.assetUrl?.(avatar)||avatar;
      avatarImg.alt='';
      avatarImg.onerror=()=>{avatarImg.remove();avatarEl.innerHTML=window.ErisSocialMedia.icon('people')};
      avatarEl.append(avatarImg);
      addRoyalFrame(avatarEl,post);

      window.LidyaNobilityAppearance
        ?.watchKingExpiryFor?.(avatarEl,post.nobility,post.user_id,()=>{
            avatarEl.classList.remove(
              'lidya-social-royal-portrait'
            );

            const normal=post.avatar_asset||fallbackAvatar;

            const image=document.createElement('img');
            image.src=window.ErisChatCosmetics
              ?.assetUrl?.(normal)||normal;
            image.alt='';

            avatarEl.replaceChildren(image);
          }
        );
      if(post.nickname)card.querySelector('.ec-social-author b').textContent=post.nickname;else feedText(card.querySelector('.ec-social-author b'),'LidyaChat kullanıcısı');window.ErisRoleBadges?.bind(card.querySelector('.ec-social-author b'),post);feedText(card.querySelector('.ec-social-date'),post.updated_at&&post.created_at!==post.updated_at?'{0} · düzenlendi':'{0}',[()=>formatDate(post.created_at)]);card.querySelector('.ec-social-caption').textContent=post.caption||'';if(owner)feedText(card.querySelector('small[data-visibility]'),post.is_hidden?'Profilden gizli · yalnızca sen görebilirsin':post.audience==='followers'?'Takipçilerim':'Herkese açık');
      card.dataset.postId=String(post.id);card.dataset.authorId=post.user_id;
      if(post.media_url)hydrateMedia(card,post);
      if(post.is_pinned){const marker=document.createElement('span');marker.className='ec-post-pin';marker.textContent='📌';feedText(marker,'Sabit gönderi',[],'title');card.append(marker)}
      if(owner){const menu=card.querySelector('.ec-social-menu'),options=menu.querySelector('[data-post-options]'),toggle=menu.querySelector('[data-options-toggle]');toggle.onclick=()=>{const opening=options.hidden;container.querySelectorAll('[data-post-options]:not([hidden])').forEach(other=>{if(other===options)return;other.hidden=true;other.closest('.ec-social-post')?.classList.remove('ec-post-options-open');const button=other.parentElement.querySelector('[data-options-toggle]');button.textContent='⋯';button.setAttribute('aria-expanded','false');feedOwnerLabel(button,'Gönderi işlemlerini aç')});options.hidden=!opening;card.classList.toggle('ec-post-options-open',opening);toggle.textContent=opening?'×':'⋯';toggle.setAttribute('aria-expanded',String(opening));feedOwnerLabel(toggle,opening?'Gönderi işlemlerini kapat':'Gönderi işlemlerini aç')};
        const hide=menu.querySelector('[data-visibility]');hide.className='ec-visibility-toggle';feedOwnerLabel(hide,post.is_hidden?'Profilden gizlemeyi kaldır':'Profilden gizle');hide.setAttribute('aria-pressed',String(!!post.is_hidden));hide.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.7"/>'+(post.is_hidden?'<path d="M3 21 21 3" stroke-width="2.4"/>':'')+'</svg>';hide.onclick=async()=>{hide.disabled=true;try{await api().updatePost(post.id,post.caption,null,false,post.audience,!post.is_hidden);window.toast?.(feedTr(post.is_hidden?'Gönderi profilde gösteriliyor.':'Gönderi profilden gizlendi.'));await loadMine(container)}catch(e){hide.disabled=false;window.toast?.(e.message||feedTr('Görünürlük değiştirilemedi.'))}};
        const pin=menu.querySelector('[data-pin]');feedOwnerLabel(pin,post.is_pinned?'Sabitlemeyi kaldır':'Gönderiyi sabitle');pin.onclick=async()=>{pin.disabled=true;try{await api().api('/posts/'+post.id+'/pin',{method:post.is_pinned?'DELETE':'PUT'});await loadMine(container)}catch(e){pin.disabled=false;window.toast?.(e.message||feedTr('Gönderi sabitlenemedi.'))}};
        feedOwnerLabel(toggle,'Gönderi işlemlerini aç');feedOwnerLabel(menu.querySelector('[data-edit]'),'Gönderiyi düzenle','Düzenle');feedOwnerLabel(menu.querySelector('[data-delete]'),'Gönderiyi sil','Sil');menu.querySelector('[data-edit]').onclick=()=>compose(post);menu.querySelector('[data-delete]').onclick=async()=>{if(!await confirmDelete('gönderi'))return;try{await api().deletePost(post.id);window.toast?.(feedTr('Gönderi silindi.'));await loadMine(container)}catch(e){window.toast?.(e.message||feedTr('Gönderi silinemedi.'))}};
      }else if(!post.is_mine){feedOwnerLabel(card.querySelector('[data-report]'),'Gönderiyi bildir');card.querySelector('[data-report]').onclick=()=>reportPost(post,card)}
      if(familyMode){
        if(post.audience==='family'){
          feedText(card.querySelector('small[data-visibility]'),'🔒 Yalnızca aile üyeleri');
        }

        if(post.is_mine){
          const menu=document.createElement('span');
          menu.className='ec-social-menu';

          menu.innerHTML='<span data-post-options hidden>'
            +'<button type="button" data-edit aria-label="Düzenle">✎</button>'
            +'<button type="button" data-delete aria-label="Sil">−</button>'
            +'</span><button type="button" data-options-toggle aria-label="Gönderi işlemleri" aria-expanded="false">⋯</button>';

          const options=menu.querySelector('[data-post-options]');
          const toggle=menu.querySelector('[data-options-toggle]');
          feedOwnerLabel(toggle,'Gönderi işlemleri');
          feedOwnerLabel(menu.querySelector('[data-edit]'),'Düzenle');
          feedOwnerLabel(menu.querySelector('[data-delete]'),'Sil');

          toggle.onclick=()=>{
            const opening=options.hidden;
            options.hidden=!opening;
            toggle.textContent=opening?'×':'⋯';
            toggle.setAttribute('aria-expanded',String(opening));
            feedOwnerLabel(toggle,opening?'Gönderi işlemlerini kapat':'Gönderi işlemlerini aç');
            card.classList.toggle('ec-post-options-open',opening);
          };

          menu.querySelector('[data-edit]').onclick=()=>{
            compose(post,false,()=>container._familyRefresh?.());
          };

          const remove=menu.querySelector('[data-delete]');

          remove.onclick=async()=>{
            if(remove.disabled)return;
            remove.disabled=true;

            try{
              if(!await confirmDelete('gönderi'))return;
              if(!card.isConnected)return;

              await api().deletePost(post.id);
              releaseMedia(card);
              card.remove();
              window.toast?.(feedTr('Gönderi silindi.'));
              await container._familyRefresh?.();
            }catch(error){
              window.toast?.(error.message||feedTr('Gönderi silinemedi.'));
            }finally{
              remove.disabled=false;
            }
          };

          card.querySelector('.ec-social-author').append(menu);
        }
      }

      attachPostEngagement(card,post);
      if(!owner&&container.matches("[data-feed]"))addFeedActions(card,post);
      container.append(card);
    }
  }
  function releaseMedia(root){
    root._mediaObserver?.disconnect();root._mediaAbort?.abort();
    root.querySelectorAll('[data-post-id]').forEach(card=>{card._mediaObserver?.disconnect();card._mediaAbort?.abort()});
    root.querySelectorAll('video').forEach(v=>v.pause());
    root.querySelectorAll('[data-object-url]').forEach(el=>{URL.revokeObjectURL(el.dataset.objectUrl);objectUrls.delete(el.dataset.objectUrl)});
  }
  function hydrateMedia(card,post){
    const session=token(),box=card.querySelector('[data-photo]');let started=false;
    const start=async()=>{if(started)return;started=true;const pending=document.createElement('p');feedText(pending,'Medya yükleniyor…');box.replaceChildren(pending);
      try{card._mediaAbort=new AbortController();const url=await imageUrl(post.media_url,card._mediaAbort.signal);if(token()!==session||!card.isConnected){URL.revokeObjectURL(url);objectUrls.delete(url);return}
        const video=post.media_kind==='video'||String(post.mime_type||'').startsWith('video/'),el=document.createElement(video?'video':'img');el.className=video?'ec-social-video':'ec-social-photo';el.dataset.objectUrl=url;
        if(video){
          el.controls=true;
          el.setAttribute('controlslist','nodownload');
          el.addEventListener('contextmenu',event=>{
            event.preventDefault();
          });
          el.playsInline=true;el.preload='metadata';el.addEventListener('play',()=>document.querySelectorAll('.ec-social-video').forEach(v=>{if(v!==el)v.pause()}))}else{feedText(el,'Gönderi fotoğrafı',[],'alt');el.loading='lazy'}el.src=url;box.replaceChildren(el);
        el.onerror=()=>{releaseMedia(box);feedState(box,'Medya açılamadı.')};
      }catch(error){if(token()!==session||!card.isConnected)return;const retry=document.createElement('button');retry.type='button';feedText(retry,'Medyayı tekrar yükle');retry.onclick=()=>{started=false;start()};box.replaceChildren(retry)}
    };
    if(window.IntersectionObserver){const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();start()}else if(!card.isConnected)observer.disconnect()},{rootMargin:'300px'});observer.observe(card);card._mediaObserver=observer;}else queueMicrotask(start);
  }

  style.textContent += `
/* LIDYA EXPLORE ACTIONS PREMIUM V1 */

html body #explore .ec-social-post .ec-feed-actions {
  display:grid!important;
  grid-template-columns:repeat(3,minmax(0,1fr))!important;
  gap:6px!important;
  margin-top:12px!important;
  padding-top:10px!important;
  border-top:1px solid var(--ui-line);
}

html body #explore .ec-social-post .ec-feed-actions>button {
  display:flex!important;
  flex-direction:column!important;
  justify-content:center!important;
  align-items:center!important;
  gap:5px!important;
  width:100%!important;
  min-width:0!important;
  min-height:60px!important;
  height:auto!important;
  padding:8px 3px!important;
  margin:0!important;
  border:1px solid var(--ui-line)!important;
  border-radius:12px!important;
  background:var(--ui-panel)!important;
  color:var(--ui-ink)!important;
  font-size:11px!important;
  font-weight:650!important;
  line-height:1.25!important;
  text-align:center!important;
  white-space:normal!important;
  overflow-wrap:anywhere;
  box-shadow:none!important;
}

html body #explore .ec-feed-actions>button svg {
  display:block!important;
  width:21px!important;
  height:21px!important;
  max-width:21px!important;
  max-height:21px!important;
  flex:none!important;
  fill:none;
  stroke:currentColor;
  stroke-width:1.7;
  stroke-linecap:round;
  stroke-linejoin:round;
  color:var(--ui-gold)!important;
  pointer-events:none;
}

html body #explore .ec-feed-actions>button[aria-pressed="true"] {
  border-color:var(--ui-gold)!important;
  background:color-mix(in srgb,var(--ui-gold) 12%,var(--ui-panel))!important;
}

html body #explore .ec-feed-actions>button[aria-pressed="true"] svg {
  fill:currentColor;
}

html body #explore .ec-feed-actions>button:disabled {
  opacity:.55!important;
  cursor:wait!important;
}

html body #explore .ec-feed-actions>button:focus-visible {
  outline:2px solid var(--ui-gold)!important;
  outline-offset:2px;
}

html body #explore .ec-feed-actions>button:only-child {
  grid-column:1/-1;
  flex-direction:row!important;
  min-height:44px!important;
}

@media(max-width:360px) {
  html body #explore .ec-feed-actions {
    gap:4px!important;
  }
  html body #explore .ec-feed-actions>button {
    font-size:10px!important;
  }
}
`;

  function addFeedActions(card,post){
    const session=token(),bar=document.createElement('div');bar.className='ec-feed-actions';
    function action(text,fn){const button=document.createElement('button');button.type='button';
      const paths={
        save:'<path d="M6 4h12v17l-6-4-6 4z"/>',
        hide:'<path d="M3 3l18 18M10 10a3 3 0 0 0 4 4M9 5a12 12 0 0 1 3-.4c6 0 10 7.4 10 7.4a17 17 0 0 1-4 4M6 6a19 19 0 0 0-4 6s4 7.4 10 7.4a12 12 0 0 0 4-.7"/>',
        mute:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9l6 6M22 9l-6 6"/>'
      };

      const kind=text==='Daha az göster'
        ?'hide'
        :text==='Yazarı sessize al'?'mute':'save';

      button.dataset.feedAction=kind;

      button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+paths[kind]+'</svg><span></span>';

      feedText(button.querySelector('span'),text);

      bar.append(button);

      button.onclick=async()=>{
        if(button.disabled||token()!==session)return;button.disabled=true;try{await fn(button)}catch(e){if(token()===session)window.toast?.(e.message||feedTr('İşlem tamamlanamadı.'))}finally{button.disabled=false}};return button}
    let saved=!!post.saved_by_me;const save=action(saved?'Kaydedildi':'Kaydet',async button=>{await api().api('/explore/posts/'+post.id+'/saved',{method:saved?'DELETE':'PUT'});if(token()!==session)return;saved=!saved;feedText(button.querySelector('span'),saved?'Kaydedildi':'Kaydet');button.setAttribute('aria-pressed',String(saved));if(mode==='saved'&&!saved&&card.closest('[data-feed]')){releaseMedia(card);card.remove()}});save.setAttribute('aria-pressed',String(saved));feedText(save,'Gönderiyi kaydet',[],'aria-label');
    if(!post.is_mine){
      action('Daha az göster',async()=>{await api().api('/explore/posts/'+post.id+'/hidden',{method:'PUT'});if(token()!==session)return;releaseMedia(card);card.remove();window.toast?.(feedTr('Gönderi akışından gizlendi. Akış tercihlerinden geri alabilirsin.'))});
      action('Yazarı sessize al',async()=>{await api().api('/explore/authors/'+encodeURIComponent(post.user_id)+'/muted',{method:'PUT'});if(token()!==session)return;document.querySelectorAll('[data-ec-social] [data-author-id]').forEach(el=>{if(el.dataset.authorId===String(post.user_id)){releaseMedia(el);el.remove()}});window.toast?.(feedTr('Yazar akışında sessize alındı. Takip ve mesajlar değişmedi.'))});
    }
    card.append(bar);
  }
  async function preferences(){
    const session=token(),modal=document.createElement('div');modal.className='ec-social-modal';modal.innerHTML='<section role="dialog" aria-modal="true" aria-label="Akış tercihlerim" data-l10n-aria-label="Akış tercihlerim"><header><h2 data-l10n="Akış tercihlerim">Akış tercihlerim</h2><button type="button" data-close data-l10n="Kapat">Kapat</button></header><p data-l10n="Gizleme ve sessize alma yalnızca kendi akışını etkiler. Kaydetmek özel gönderilere erişim hakkı vermez.">Gizleme ve sessize alma yalnızca kendi akışını etkiler. Kaydetmek özel gönderilere erişim hakkı vermez.</p><div data-rows role="status"></div><button type="button" data-next hidden data-l10n="Devamını göster">Devamını göster</button></section>';document.body.append(modal);window.LidyaI18n?.apply?.(modal);const close=()=>modal.remove();modal.querySelector('[data-close]').onclick=close;window.ErisSocialMedia.bindDialog(modal,close);let offset=0;
    const rows=modal.querySelector('[data-rows]'),next=modal.querySelector('[data-next]');
    async function load(){next.disabled=true;try{const data=await api().api('/explore/preferences?offset='+offset);if(token()!==session||!modal.isConnected)return;
      for(const item of [...data.hidden.map(x=>({...x,type:'hidden'})),...data.muted.map(x=>({...x,type:'muted'}))]){const row=document.createElement('p'),button=document.createElement('button'),label=document.createElement('span');feedText(label,item.type==='hidden'?'Gizlenen gönderi #{0}':'{0} · sessizde',[item.type==='hidden'?item.post_id:item.nickname]);row.append(label);button.type='button';feedText(button,'Geri al');button.onclick=async()=>{if(token()!==session)return;button.disabled=true;try{await api().api(item.type==='hidden'?'/explore/posts/'+item.post_id+'/hidden':'/explore/authors/'+encodeURIComponent(item.user_id)+'/muted',{method:'DELETE'});if(token()!==session)return;row.remove();loadFeed()}catch(e){window.toast?.(e.message);button.disabled=false}};row.append(button);rows.append(row)}
      if(!rows.children.length)feedState(rows,'Gizlenen gönderi veya sessize alınan yazar yok.');offset=data.next_offset;next.hidden=!data.has_more;
    }catch(e){if(token()===session){const retry=document.createElement('button');feedText(retry,'Tekrar dene');retry.onclick=()=>{retry.remove();load()};rows.append(retry)}}finally{next.disabled=false}}
    next.onclick=load;load();
  }
  async function loadFeed(root=mount(),append=false){
    if(!root||!api()?.api)return;
    if(append&&feedLoading)return;

    const diagnosticRevision=++adDiagnosticsRevision;
    root.querySelector('[data-ad-diagnostics]')?.remove();

    const revision=append?feedRevision:++feedRevision,session=token();feedSession=session;feedLoading=true;
    if(!append){
      feedCursor=null;
      seenPosts.clear();
      window.LidyaNativePlacement?.reset();
      window.LidyaNativeInlineV11?.reset();
      window.LidyaBannerPlacement?.reset();
    }
    const target=root.querySelector('[data-feed]');root.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.mode===mode)));
    feedText(root.querySelector('[data-feed-hint]'),mode==='for-you'?'Takip ettiklerin önce, ardından topluluktan güncel paylaşımlar.':mode==='saved'?'Yalnızca senin kaydettiğin ve erişebildiğin gönderiler.':'Güncel paylaşımlar, en yeniden eskiye.');
    let footer=root.querySelector('[data-feed-more]');if(!footer){footer=document.createElement('div');footer.dataset.feedMore='';footer.className='ec-feed-footer';root.append(footer)}footer.replaceChildren();target.setAttribute('aria-busy','true');
    if(!append){releaseMedia(target);target.innerHTML='<div class="ec-social-empty" role="status" data-l10n="Gönderiler yükleniyor…">Gönderiler yükleniyor…</div>'}
    const valid=()=>revision===feedRevision&&token()===session&&root.isConnected;
    try{const params=new URLSearchParams({mode,media:feedMedia,q:feedQuery,limit:'20'});if(append&&feedCursor)params.set('cursor',feedCursor);
      const data=await api().api('/explore/feed?'+params);if(!valid())return;
      const rows=data.items.filter(p=>!seenPosts.has(p.id));rows.forEach(p=>seenPosts.add(p.id));await renderPosts(target,rows,false,append);if(!valid())return;feedCursor=data.next_cursor;

      refreshAdDiagnostics(root,()=>
        valid() &&
        diagnosticRevision===adDiagnosticsRevision
      );

      window.LidyaBannerPlacement?.refresh({
        root,
        target,
        mode,
        query:feedQuery,
        media:feedMedia,
        valid,
        getPolicy:()=>api().api(
          window.ErisChatAndroid?.supportsLidyaLiveBannerV11?.()===true
            ?'/admob/banner/policy/v11'
            :'/admob/banner/policy',{
          cache:'no-store'
        })
      });

      (window.LidyaNativeInlineV11?.available()
        ?window.LidyaNativeInlineV11
        :window.LidyaNativePlacement)?.refresh({
        root,
        target,
        mode,
        query:feedQuery,
        media:feedMedia,
        valid,
        getPolicy:()=>api().api(
          window.LidyaNativeInlineV11?.availableLive?.()
            ?'/admob/native/policy/v11'
            :'/admob/native/policy',{
          cache:'no-store'
        })
      });
      if(!target.querySelector('article')){feedState(target,mode==='saved'?'Henüz kaydedilmiş, erişilebilir gönderin yok.':'Bu tercihlerle gönderi bulunamadı. Filtreleri değiştirebilir veya akış tercihlerini geri alabilirsin.')}
      const more=document.createElement('button');more.type='button';feedText(more,data.has_more?'Devamını yükle':'Akışın sonuna geldin');more.disabled=!data.has_more;more.onclick=()=>loadFeed(root,true);footer.append(more);
    }catch(e){if(!valid())return;if(!append)feedError(target,e,'Akış yüklenemedi.');const retry=document.createElement('button');retry.type='button';feedText(retry,'Tekrar dene');retry.onclick=()=>loadFeed(root,append);footer.append(retry)}
    finally{if(valid()){feedLoading=false;target.setAttribute('aria-busy','false')}}
  }
  const mineRequests=new WeakMap();
  async function loadMine(container){
    if(window.ErisProfileWorkspace?.hasPosts(container))return window.ErisProfileWorkspace.reloadPosts(container);
    if(!container||!api())return;
    const session=token(),request=(mineRequests.get(container)||0)+1;mineRequests.set(container,request);
    releaseMedia(container);container.setAttribute('aria-busy','true');container.innerHTML='<div class="ec-social-empty" role="status" data-l10n="Gönderilerin yükleniyor…">Gönderilerin yükleniyor…</div>';
    try{
      const rows=await api().myPosts(100,0);
      if(mineRequests.get(container)!==request||!container.isConnected||token()!==session)return;
      await renderPosts(container,rows,'profile');
      if(container.closest('.eph-my-posts')){
        container.querySelectorAll('[data-post-options] button').forEach(button=>{
          const label=document.createElement('span');label.dataset.ownerCaption='';feedText(label,button.dataset.ownerLabel||button.getAttribute('aria-label'));button.append(label);
        });
      }
    }catch(e){
      if(mineRequests.get(container)!==request||!container.isConnected||token()!==session)return;
      container.replaceChildren();const state=document.createElement('div');state.className='eph-posts-error';state.setAttribute('role','status');
      const message=document.createElement('span');if(e.message)message.textContent=e.message;else feedText(message,'Gönderilerin yüklenemedi.');
      const retry=document.createElement('button');retry.type='button';feedText(retry,'Tekrar dene');retry.onclick=()=>loadMine(container);state.append(message,retry);container.append(state);
    }finally{if(mineRequests.get(container)===request)container.setAttribute('aria-busy','false')}
  }
  function compose(post=null,startWithPhoto=false,onSaved=null,familyId=null){
    const composeSession=token();
    if(!composeSession)return;
    const existing=document.querySelector('.ec-compose');if(existing){existing.querySelector('[data-close]')?.focus();return;}
    const modal=document.createElement('div');modal.className='ec-social-modal';
    modal.classList.add('ec-compose');
    const icon=window.ErisSocialMedia.icon;
    modal.innerHTML=`<section role="dialog" aria-modal="true" aria-label="Yeni gönderi" data-l10n-aria-label="Yeni gönderi"><header class="ec-compose-head"><div><span class="ec-compose-kicker" data-l10n="LİDYACHAT / PAYLAŞ">LİDYACHAT / PAYLAŞ</span><h2 data-l10n="${post?'Gönderiyi düzenle':'Bir anını paylaş'}">${post?'Gönderiyi düzenle':'Bir anını paylaş'}</h2><p data-l10n="Bir düşünce, bir fotoğraf ya da kısa bir video.">Bir düşünce, bir fotoğraf ya da kısa bir video.</p></div><button type="button" data-close aria-label="Kapat" data-l10n-aria-label="Kapat">${icon('close')}</button></header><div class="ec-compose-body"><label class="ec-audience-label"><span data-l10n="Kimler görebilir?">Kimler görebilir?</span><select data-audience><option value="public" data-l10n="Herkes · Keşfet ve takipçiler">Herkes · Keşfet ve takipçiler</option><option value="followers" data-l10n="Yalnızca takipçilerim">Yalnızca takipçilerim</option></select></label><div class="ec-caption-wrap"><textarea maxlength="2000" data-caption placeholder="Bugün aklından ne geçiyor?" data-l10n-placeholder="Bugün aklından ne geçiyor?"></textarea><small data-count>0 / 2000</small></div><div class="ec-media-tools"><button type="button" data-gallery>${icon('image')}<span><span data-l10n="Galeri">Galeri</span><small data-l10n="Fotoğraf veya video">Fotoğraf veya video</small></span></button><button type="button" data-camera>${icon('camera')}<span><span data-l10n="Kamera">Kamera</span><small data-l10n="Çek ve paylaş">Çek ve paylaş</small></span></button></div><button type="button" data-remove ${!post?.media_url?'hidden':''} data-l10n="Medyayı kaldır">Medyayı kaldır</button><img data-preview alt="Seçilen medya" hidden><video data-video-preview controls playsinline hidden></video><input type="file" data-file accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" hidden><div data-status role="status">Videolar en fazla 30 saniye.</div></div><footer class="ec-compose-footer"><button type="button" data-cancel data-l10n="Vazgeç">Vazgeç</button><button type="button" class="ec-primary" data-save><span data-l10n="${post?'Kaydet':'Paylaş'}">${post?'Kaydet':'Paylaş'}</span> ${icon('arrow')}</button></footer></section>`;
    document.body.append(modal);const caption=modal.querySelector('[data-caption]'),file=modal.querySelector('[data-file]'),preview=modal.querySelector('[data-preview]'),videoPreview=modal.querySelector('[data-video-preview]'),audience=modal.querySelector('[data-audience]'),status=modal.querySelector('[data-status]'),save=modal.querySelector('[data-save]');caption.value=post?.caption||'';if((familyId&&!post)||post?.audience==='family'){
      const option=document.createElement('option');
      option.value='family';
      feedText(option,'Yalnızca aile üyelerim');
      audience.append(option);
    }
    audience.value=post?.audience||(familyId?'family':'public');
    if(post?.audience==='family'){
      audience.replaceChildren(
        new Option('Yalnızca aile üyelerim','family',true,true)
      );
      feedText(audience.options[0],'Yalnızca aile üyelerim');
      audience.disabled=true;
    }
    window.LidyaI18n?.apply?.(modal);
    feedText(status,'Videolar en fazla 30 saniye.');
    feedText(preview,'Seçilen medya',[],'alt');
    feedText(audience,'Kimler görebilir?',[],'aria-label');
    if(post){modal.querySelector('section').removeAttribute('data-l10n-aria-label');feedText(modal.querySelector('section'),'Gönderiyi düzenle',[],'aria-label');}
    let removeImage=false,localUrl='',remoteUrl='',validating=false,selection=0,selectedFile=null,saving=false;
    const close=(force=false)=>{if(saving&&force!==true)return;selection++;window.ErisSocialMedia.cancel(file);videoPreview.pause();if(localUrl)URL.revokeObjectURL(localUrl);if(remoteUrl){URL.revokeObjectURL(remoteUrl);objectUrls.delete(remoteUrl)}modal.remove()};modal._disposeCompose=()=>close(true);
    modal.querySelector('[data-close]').onclick=close;modal.querySelector('[data-cancel]').onclick=close;modal.onclick=e=>{if(e.target===modal)close()};
    const choose=camera=>window.ErisSocialMedia.choose(file,camera,modal.querySelector('[data-camera]'));modal.querySelector('[data-gallery]').onclick=()=>choose(false);modal.querySelector('[data-camera]').onclick=()=>choose(true);
    preview.onerror=()=>{preview.hidden=true;feedText(status,'Önizleme açılamadı; yeniden medya seçebilirsin.')};videoPreview.onerror=()=>{videoPreview.hidden=true;feedText(status,'Video önizlemesi açılamadı.')};
    file.onchange=async()=>{const selected=window.ErisSocialMedia.selected(file);if(!selected)return;const revision=++selection;validating=true;selectedFile=null;save.disabled=true;feedText(status,'Medya kontrol ediliyor…');try{await window.ErisSocialMedia.validate(selected,80);if(revision!==selection||!modal.isConnected)return;selectedFile=selected;const isVideo=selected.type.startsWith('video/');modal.querySelector('[data-remove]').hidden=false;videoPreview.pause();if(localUrl)URL.revokeObjectURL(localUrl);localUrl=URL.createObjectURL(selected);preview.hidden=isVideo;videoPreview.hidden=!isVideo;if(isVideo){videoPreview.src=localUrl;preview.removeAttribute('src')}else{preview.src=localUrl;videoPreview.removeAttribute('src')}removeImage=false;feedRaw(status,selected.name)}catch(error){if(revision!==selection)return;window.ErisSocialMedia.clear(file);selectedFile=null;preview.hidden=true;videoPreview.hidden=true;videoPreview.pause();if(error?.mediaKey)feedText(status,error.mediaKey,error.mediaArgs||[]);else feedRaw(status,error.message)}finally{if(revision===selection){validating=false;save.disabled=false}}};
    modal.querySelector('[data-remove]').onclick=()=>{selection++;validating=false;save.disabled=false;selectedFile=null;window.ErisSocialMedia.clear(file);videoPreview.pause();if(localUrl){URL.revokeObjectURL(localUrl);localUrl=''}preview.removeAttribute('src');preview.hidden=true;videoPreview.removeAttribute('src');videoPreview.hidden=true;removeImage=true;modal.querySelector('[data-remove]').hidden=true;feedText(status,'Medya kaldırılacak.')};
    if(post?.media_url&&String(post.mime_type||'').startsWith('video/'))feedText(status,'Mevcut video korunacak. Yeni dosya seçerek değiştirebilirsin.');
    if(post?.media_url)imageUrl(post.media_url).then(url=>{if(!modal.isConnected||selection!==0||removeImage){URL.revokeObjectURL(url);objectUrls.delete(url);return}remoteUrl=url;const isVideo=post.media_kind==='video'||String(post.mime_type||'').startsWith('video/');if(isVideo){videoPreview.src=url;videoPreview.hidden=false;preview.hidden=true}else{preview.src=url;preview.hidden=false}}).catch(()=>{});
    save.onclick=async()=>{
      if(token()!==composeSession){
        close(true);
        return;
      }
      if(validating||saving)return;if(!caption.value.trim()&&!selectedFile&&(!post?.media_url||removeImage)){feedText(status,'Bir metin yaz veya medya ekle.');return}saving=true;save.disabled=true;feedText(status,'Kaydediliyor…');try{if(post)await api().updatePost(post.id,caption.value,selectedFile,removeImage,audience.value);else await api().createPost(caption.value,selectedFile,audience.value,audience.value==='family'?familyId:null);saving=false;
      if(token()!==composeSession||!modal.isConnected){
        close(true);
        return;
      }
      close();
    if(typeof onSaved==='function'){
      Promise.resolve().then(onSaved).catch(()=>{});
    }
    window.toast?.(feedTr(post?'Gönderi güncellendi.':'Gönderi paylaşıldı.'));const feed=mount();if(feed)await loadFeed(feed);const mine=document.querySelector('.eph-overlay [data-posts-list]')||document.querySelector('#erisProfileHub [data-posts-list]');if(mine)await loadMine(mine)}catch(e){saving=false;if(e.message)feedRaw(status,e.message);else feedText(status,'Gönderi kaydedilemedi.');save.disabled=false}};
    caption.oninput=()=>modal.querySelector('[data-count]').textContent=caption.value.length+' / 2000';caption.oninput();
    window.ErisSocialMedia.bindDialog(modal,close);
    if(startWithPhoto)choose(false);
  }
  async function loadProfile(container,userId,isOwner=false){
    if(!container||!api()?.api)return;
    const session=token(),request=(mineRequests.get(container)||0)+1;mineRequests.set(container,request);releaseMedia(container);container.innerHTML='<div class="ec-social-empty" data-l10n="Gönderiler yükleniyor…">Gönderiler yükleniyor…</div>';
    try{
      const rows=await api().api('/users/'+encodeURIComponent(userId)+'/posts?limit=50');
      if(token()!==session||!container.isConnected||mineRequests.get(container)!==request)return;await renderPosts(container,Array.isArray(rows)?rows:[],isOwner?'profile':false);
    }catch(error){if(token()===session&&container.isConnected&&mineRequests.get(container)===request)feedError(container,error,'Profil gönderileri yüklenemedi.')}
  }
  async function renderMineRows(container,rows,append=false){
    await renderPosts(container,rows,'profile',append);
    container.querySelectorAll('[data-post-options] button').forEach(button=>{if(button.querySelector('span'))return;const label=document.createElement('span');label.dataset.ownerCaption='';feedText(label,button.dataset.ownerLabel||button.getAttribute('aria-label'));button.append(label);});
  }
  window.ErisSocialFeed={load:()=>loadFeed(),loadMine,loadProfile,compose,renderMineRows,
    renderFamilyRows:(container,rows,append=false)=>
      renderPosts(container,rows,false,append),
    release:releaseMedia};
  function boot(){if(feedSession!==token()){
    adDiagnosticsRevision++;
    document.querySelectorAll('[data-ad-diagnostics]')
      .forEach(node=>node.remove());

    window.LidyaNativePlacement?.reset();
      window.LidyaNativeInlineV11?.reset();
      window.LidyaBannerPlacement?.reset();feedRevision++;feedLoading=false;feedCursor=null;seenPosts.clear();cleanupUrls();document.querySelectorAll('.ec-social-post').forEach(card=>{releaseMedia(card);card.remove()});document.querySelectorAll('.ec-social-modal').forEach(modal=>{
      if(modal._disposeCompose)modal._disposeCompose();
      else modal.remove();
    });feedSession=token()}const root=mount();if(root&&document.getElementById('explore')?.classList.contains('show')){if(token())loadFeed(root);else feedState(root.querySelector('[data-feed]'),'Keşfet için giriş yap.')}}
  document.addEventListener('DOMContentLoaded',boot);for(const event of ['erischat:auth','erischat:auth-state','erischat:auth-ready','erischat:auth-state-changed'])window.addEventListener(event,boot);document.addEventListener('visibilitychange',()=>{if(document.hidden)document.querySelectorAll('.ec-social-video').forEach(v=>v.pause());else boot()});
  window.addEventListener(
    'lidyachat:ad-privacy',event=>{
      if(event.detail?.status==='updated' &&
         !document.hidden &&
         document.getElementById('explore')
           ?.classList.contains('show')){
        boot();
      }
    }
  );
})();
