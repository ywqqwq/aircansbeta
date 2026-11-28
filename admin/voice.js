(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const labels = {pending:'待收录',approved:'已收录',rejected:'不收录',hidden:'历史下架'};
  const actionLabels = {approve:'收录',publish:'公开展示',hide:'不公开',reject:'不收录',pending:'重新审核'};
  const formatDate = date => new Date(date).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
  let status='pending',publication='all',nextOffset=null,generation=0,active=false,currentAction=null,actionBusy=false;
  const records = new Map();
  async function api(path, options={}) {
    const response=await fetch(path,{...options,cache:'no-store',headers:{...(options.body?{'Content-Type':'application/json','X-Air-Voice':'1'}:{}),...options.headers}});
    if(!response.headers.get('content-type')?.includes('application/json'))throw Error('登录已过期，请重新登录管理员后台。');
    const data=await response.json();
    if(!response.ok)throw Object.assign(Error(data.error||'语音服务暂时不可用，请稍后重试。'),{status:response.status});
    return data;
  }
  function pausePlayers(){ $('#adminVoiceList').querySelectorAll('audio').forEach(audio=>audio.pause()); }
  function updateFilters(){
    $('#adminVoiceFilters').querySelectorAll('[data-voice-status]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.voiceStatus===status)));
    $('#adminVoicePublication').hidden=status!=='approved';
    $('#adminVoicePublication').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.voicePublication===publication)));
  }
  async function load(reset=true){
    const seq=++generation,offset=reset?0:nextOffset;
    if(offset===null)return;
    updateFilters();
    if(reset){pausePlayers();$('#adminVoiceList').replaceChildren();records.clear();$('#adminVoiceMore').hidden=true;}
    $('#adminVoiceEmpty').textContent='正在读取…';$('#adminVoiceError').textContent='';$('#adminVoiceMore').disabled=true;
    try{
      const data=await api(`/api/voice/admin/messages?status=${status}&publication=${publication}&offset=${offset}`);
      if(seq!==generation||!active)return;
      $('#adminVoiceFilters').querySelectorAll('[data-voice-count]').forEach(n=>n.textContent=data.counts[n.dataset.voiceCount]||0);
      $('#adminVoiceCount').textContent=`${labels[status]} · ${data.total} 条`;
      $('#adminVoiceEmpty').textContent=data.total?'':'这个分类还没有语音留言。';
      for(const row of data.rows){
        records.set(row.id,row);
        const state=row.status==='approved'?(row.visibility==='private'?'投稿人不公开':row.published?'已公开':row.ever_published?'不公开':'待公开'):labels[row.status];
        const actions=row.status==='pending'?['approve','reject']:row.status==='approved'?[...(row.visibility==='public'?[row.published?'hide':'publish']:[]),'reject']:['pending'];
        const card=document.createElement('article');card.className='admin-card';card.dataset.id=row.id;
        card.innerHTML=`<div class="admin-card-head"><div><span class="admin-chapter">语音留言</span><h3>${escape(row.nickname)}</h3></div><span class="admin-badge ${row.published?'is-public':''}">${state}</span></div><small class="admin-meta">${formatDate(row.created_at)}（北京时间） · ${Math.ceil(row.duration_ms/1000)} 秒</small><div class="admin-privacy"><span>${row.visibility==='private'?'投稿意愿：不在网站公开':'投稿意愿：允许审核后公开'}</span><span>展示署名：${row.name_mode==='anonymous'?'热气球（匿名）':escape(row.nickname)}</span></div><audio class="admin-voice-player" controls preload="none" src="${escape(row.audioUrl)}" aria-label="${escape(row.nickname)}的语音"></audio>${row.signatureUrl?`<div class="admin-voice-signature"><span class="letter-help">手写签名</span><a href="${escape(row.signatureUrl)}" target="_blank" rel="noopener"><img src="${escape(row.signatureUrl)}" alt="${escape(row.nickname)}的手写签名" loading="lazy"><span>查看签名原图 ↗</span></a></div>`:''}<p class="admin-message">${row.message?escape(row.message):'未填写附言'}</p>${row.reviewed_by?`<p class="admin-reason">最近处理 · ${escape(row.reviewed_by)} · ${formatDate(row.reviewed_at)}${row.reason?`<br>${escape(row.reason)}`:''}</p>`:''}<div class="letter-actions">${actions.map(action=>`<button class="${['approve','publish','pending'].includes(action)?'letter-primary':'letter-secondary'}" data-voice-action="${action}">${action==='publish'&&row.ever_published?'重新公开':actionLabels[action]}</button>`).join('')}<button class="letter-link" data-voice-history>操作记录</button></div><div class="admin-history" hidden></div><p class="letter-error" data-audio-error role="status"></p>`;
        const audio=card.querySelector('audio');window.AirVoicePlayer?.mount(audio,row.duration_ms);
        audio.addEventListener('play',()=>$('#adminVoiceList').querySelectorAll('audio').forEach(other=>{if(other!==audio)other.pause();}));
        audio.addEventListener('error',()=>{card.querySelector('[data-audio-error]').textContent='无法播放：请刷新确认登录状态，或尝试其他浏览器。';});
        $('#adminVoiceList').append(card);
      }
      nextOffset=data.nextOffset;$('#adminVoiceMore').hidden=nextOffset===null;
    }catch(e){if(seq===generation&&active){$('#adminVoiceEmpty').textContent='';$('#adminVoiceCount').textContent='';$('#adminVoiceError').textContent=e.message;$('#adminVoiceMore').hidden=true;}}
    finally{if(seq===generation)$('#adminVoiceMore').disabled=false;}
  }
  $('#adminVoiceRefresh').onclick=()=>load();$('#adminVoiceMore').onclick=()=>load(false);
  $('#adminVoiceFilters').onclick=event=>{const b=event.target.closest('[data-voice-status]');if(b){status=b.dataset.voiceStatus;publication='all';load();}};
  $('#adminVoicePublication').onclick=event=>{const b=event.target.closest('[data-voice-publication]');if(b){publication=b.dataset.voicePublication;load();}};
  $('#adminVoiceList').onclick=async event=>{
    const button=event.target.closest('button'),card=event.target.closest('[data-id]');if(!button||!card)return;
    const row=records.get(card.dataset.id);if(!row)return;
    if(button.hasAttribute('data-voice-history')){
      const panel=card.querySelector('.admin-history');panel.hidden=!panel.hidden;if(panel.hidden)return;
      panel.textContent='正在读取…';
      try{const data=await api(`/api/voice/admin/messages/${row.id}/history`);panel.textContent=data.results.length?data.results.map(item=>`${formatDate(item.created_at)} · ${item.actor}\n${actionLabels[item.action]||item.action}${item.reason?' · '+item.reason:''}`).join('\n\n'):'尚未进行审核操作。';}catch(e){panel.textContent=e.message;}
      return;
    }
    const action=button.dataset.voiceAction;if(!action)return;
    currentAction={row,action};$('#adminVoiceActionTitle').textContent=button.textContent;
    const descriptions={approve:'收录这条语音。收录不会自动公开，也不会加入图文 PDF 或 ZIP。',publish:`以「${row.name_mode==='anonymous'?'热气球':row.nickname}」署名，公开这条录音、附言和手写签名。`,hide:'停止公开这条录音、附言和手写签名，仍保留收录。已被他人下载的录音无法收回。',reject:'移至「不收录」，停止公开，录音仍保留供重新审核。',pending:'移回「待收录」，停止公开，由管理员重新审核。'};
    $('#adminVoiceDescription').textContent=descriptions[action];$('#adminVoiceReason').value='';$('#adminVoiceActionError').textContent='';$('#adminVoiceDialog').showModal();
  };
  const dialog=$('#adminVoiceDialog');
  function closeDialog(){if(!actionBusy){dialog.close();currentAction=null;}}
  $('#adminVoiceCancel').onclick=closeDialog;
  dialog.addEventListener('cancel',event=>{if(actionBusy)event.preventDefault();});
  dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)closeDialog();});
  $('#adminVoiceActionForm').onsubmit=async event=>{
    event.preventDefault();if(actionBusy||!currentAction)return;
    actionBusy=true;$('#adminVoiceConfirm').disabled=true;$('#adminVoiceCancel').disabled=true;$('#adminVoiceActionError').textContent='';
    const {row,action}=currentAction;
    try{await api(`/api/voice/admin/messages/${row.id}`,{method:'POST',body:JSON.stringify({action,version:row.version,reason:$('#adminVoiceReason').value})});dialog.close();currentAction=null;await load();}
    catch(e){$('#adminVoiceActionError').textContent=e.message;if(e.status===409)await load();}
    finally{actionBusy=false;$('#adminVoiceConfirm').disabled=false;$('#adminVoiceCancel').disabled=false;}
  };
  window.AirVoiceAdmin={open(){active=true;load();},close(){active=false;++generation;pausePlayers();}};
})();
