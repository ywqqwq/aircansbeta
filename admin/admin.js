(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const labels = { pending:'待收录', approved:'已收录', rejected:'不收录', hidden:'历史下架' };
  const categories = { music:'同频共振的音乐', moments:'满怀期待的相遇', wishes:'关于你', free:'系一只心愿气球',artwork:'手写信与手绘', tour:'满怀期待的相遇' };
  const formatDate = date => date ? new Date(date).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}) : '';
  const publicationLabels={all:'全部',ready:'待公开',published:'已公开',withdrawn:'不公开',private:'投稿人不公开'};
  let publication='all',category='',session=null;
  let status = 'pending', nextOffset = null, generation = 0, currentAction = null, actionBusy = false;
  const records = new Map();
  async function api(path, options = {}) {
    const response = await fetch(path, { ...options, cache:'no-store', headers: { ...(options.body ? { 'Content-Type':'application/json', 'X-Air-Admin':'1' } : {}), ...options.headers } });
    if (!response.headers.get('content-type')?.includes('application/json')) throw Error('请通过管理员入口登录后重试。');
    const data = await response.json();
    if (!response.ok) throw Object.assign(Error(data.error || '操作失败，请稍后重试。'), { status:response.status }); return data;
  }
  async function init() {
    $('#adminError').textContent = ''; $('#adminAuthActions').hidden = true;
    try {
      session = await api('/api/admin/session?include=letters');
      if(session.mustChange){location.assign('/login.html?change=1');return;}
      $('#adminIdentity').textContent = `${session.email} · ${session.role === 'owner' ? '主管理员' : '审核员'}`;
      $('#adminLocal').hidden = !session.local; $('#adminLogout').hidden = session.method==='local';
      $('#adminContent').hidden = false; $('#adminTeam').hidden = session.role !== 'owner'; $('#adminExportPanel').hidden = false; $('#adminPdfTab').hidden=false;$('#adminContent').classList.toggle('reviewer-layout',session.role!=='owner');$('#adminChangePassword').hidden=session.method!=='password';
      const initialLetters=session.initialLetters;delete session.initialLetters;
      await load(true,initialLetters);
      if(location.hash==='#voice')showView($('#adminVoiceTab'));
      if($('#adminTeam').open)loadTeam();
    } catch(e) { $('#adminIdentity').textContent = '尚未登录或无管理权限'; $('#adminContent').hidden = true; $('#adminError').textContent = e.message; $('#adminAuthActions').hidden = false; }
  }
  function updateStage() {
    $('#adminPublicationFilters').hidden=status!=='approved';
    $('#adminPublicationFilters').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.publication===publication)));
  }
  function publicState(row) {
    return row.visibility==='private'?'投稿人不公开':row.published?'已公开':row.ever_published?'不公开':'待公开';
  }
  async function load(reset,initialData) {
    const seq = ++generation, offset = reset ? 0 : nextOffset;
    if (offset === null) return;
    updateStage();
    if (reset) { $('#adminList').replaceChildren(); records.clear(); }
    $('#adminEmpty').textContent = '正在读取…'; $('#adminError').textContent = ''; $('#adminMore').disabled = true;
    try {
      const data = initialData || await api(`/api/admin/letters?status=${status}&publication=${publication}&category=${encodeURIComponent(category)}&offset=${offset}`);
      if (seq !== generation) return;
      if(data.counts) {
        document.querySelectorAll('[data-count]').forEach(node=>node.textContent=data.counts[node.dataset.count]||0);
        $('#adminLegacy').hidden=!data.counts.hidden&&status!=='hidden';
      }
      $('#adminCount').textContent = `${labels[status]}${status==='approved'?' / '+publicationLabels[publication]:''} · ${data.total} 条`;
      $('#adminEmpty').textContent = data.total ? '' : `暂无${status==='approved'&&publication!=='all'?publicationLabels[publication]:labels[status]}的寄语。`;
      let priorityImages=0;
      for (const row of data.letters) {
        records.set(row.id, row);
        const article = document.createElement('article'); article.className = 'admin-card'; article.dataset.id = row.id;
        const buttons = row.status==='pending' ? [['collect','收录'],['rejected','不收录']] : row.status==='approved' ? [...(row.visibility==='public'?[row.published?['unpublish','不公开']:['publish',row.ever_published?'重新公开':'公开展示']]:[]),['rejected','改为不收录']] : [['pending','重新审核']];
        const state=row.status==='approved'?publicState(row):labels[row.status];
        article.innerHTML = `<div class="admin-card-head"><div><span class="admin-chapter">${categories[row.category]}</span><h3>${row.category==='artwork'?'ID · ':''}${escape(row.nickname)}</h3></div><span class="admin-badge ${row.status==='approved'&&row.published?'is-public':''}">${state}</span></div><small class="admin-meta">${formatDate(row.created_at)}（北京时间）${row.region_label?` · ${escape(row.region_label)}`:''}</small><div class="admin-privacy"><span>${row.visibility==='private'?'投稿意愿：不在网站公开':'投稿意愿：允许审核后公开'}</span><span>展示署名：${row.name_mode==='anonymous'?'热气球（匿名）':escape(row.nickname)}</span></div><div class="admin-entry ${row.category==='artwork'?'is-artwork':''}"><p class="admin-message">${row.message?escape(row.message):'未填写附言'}</p>${row.imageUrl ? `<button class="letter-photo-button" data-photo="${escape(row.fullImageUrl||row.imageUrl)}" aria-label="查看 ${escape(row.nickname)} 的完整图片"><span class="letter-image-frame ${row.category==='artwork'?'is-artwork':'is-signature'}"><img src="${escape(row.imageUrl)}" alt="投稿图片" loading="${reset&&priorityImages++<2?'eager':'lazy'}" decoding="async"></span><span>点击查看清晰大图 ↗</span></button>` : ''}</div>${row.reviewed_by ? `<p class="admin-reason">最近处理 · ${escape(row.reviewed_by)} · ${formatDate(row.reviewed_at)}${row.reason ? `<br>${escape(row.reason)}` : ''}</p>` : ''}<div class="letter-actions">${buttons.map(([action,label]) => `<button class="${['collect','publish','pending'].includes(action)?'letter-primary':'letter-secondary'}" data-action="${action}">${label}</button>`).join('')}<button class="letter-link" data-history>操作记录</button></div><div class="admin-history" hidden></div>`;
        $('#adminList').append(article);window.AirLetterImages.observe(article);
      }
      nextOffset = data.nextOffset; $('#adminMore').hidden = nextOffset === null;
    } catch(e) { if (seq === generation) { $('#adminEmpty').textContent = ''; $('#adminError').textContent = e.message; $('#adminMore').hidden = true; } }
    finally { if (seq === generation) $('#adminMore').disabled = false; }
  }
  function showView(button) {
    if(!session)return;
    const view=button.dataset.view;
    $('#adminReviewView').hidden=!!view;
    $('#adminPdfPanel').hidden=view!=='pdf';
    $('#adminVoicePanel').hidden=view!=='voice';
    $('#adminFilters').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
    if(view==='voice')window.AirVoiceAdmin.open();else window.AirVoiceAdmin?.close();
    if(!view&&button.dataset.status){status=button.dataset.status;publication='all';load(true);}
  }
  $('#adminFilters').onclick = event => {
    const button=event.target.closest('button');if(button)showView(button);
  };
  $('#adminPublicationFilters').onclick=event=>{const button=event.target.closest('[data-publication]');if(!button)return;publication=button.dataset.publication;load(true);};
  $('#adminCategory').onchange=()=>{category=$('#adminCategory').value;load(true);};
  $('#adminLogout').onclick=async event=>{event.preventDefault();try{await api('/api/auth/logout',{method:'POST',body:'{}'});location.assign(session?.method==='access'?'/cdn-cgi/access/logout':'/login.html');}catch(e){$('#adminError').textContent=e.message;}};
  $('#adminRefresh').onclick = () => load(true); $('#adminMore').onclick = () => load(false); $('#adminRetry').onclick = init;
  $('#adminList').onclick = async event => {
    const button = event.target.closest('button'), card = event.target.closest('[data-id]'); if (!button || !card) return;
    const row = records.get(card.dataset.id); if (!row) return;
    if (button.dataset.photo) { window.AirLetterImages.show($('#adminPhoto img'),row.imageUrl,button.dataset.photo,$('#adminPhotoStatus')); $('#adminPhoto').showModal(); return; }
    if (button.hasAttribute('data-history')) {
      const panel = card.querySelector('.admin-history'); panel.hidden = !panel.hidden; if (panel.hidden) return;
      panel.textContent = '正在读取…';
      try { const data = await api(`/api/admin/letters/${row.id}/history`); panel.textContent = data.results.length ? data.results.map(item => `${formatDate(item.created_at)} · ${item.actor}\n${labels[item.from_status]} → ${labels[item.to_status]}${item.reason ? ` · ${item.reason}` : ''}`).join('\n\n') : '尚未进行审核操作。'; } catch(e) { panel.textContent = e.message; }
      return;
    }
    if (button.dataset.action) {
      const action=button.dataset.action;
      currentAction = { row, status:['publish','collect','unpublish'].includes(action)?'approved':action, published:action==='publish', action };
      $('#adminActionTitle').textContent = button.textContent;
      $('#adminActionDescription').textContent = action==='publish' ? `以「${row.name_mode==='anonymous'?'热气球':row.nickname}」署名，在寄语墙公开文字和图片。` : action==='collect' ? '收录后可导出至 PDF 和图文素材包。此次操作不会公开到网站，公开请在「已收录」中另行确认。' : action==='unpublish' ? '停止在寄语墙展示文字和图片，仍保留收录，可继续导出，也可以重新公开。' : action==='rejected' ? '移至「不收录」，停止网站展示，并从已收录导出范围中移除。文字与图片仍保留，可重新审核。' : '移回「待审核」，由管理员重新决定是否收录。';
      $('#adminReason').value = ''; $('#adminActionError').textContent = ''; $('#adminActionDialog').showModal();
    }
  };
  $('#adminCancel').onclick = () => { if (!actionBusy) $('#adminActionDialog').close(); };
  $('#adminActionDialog').addEventListener('cancel', event => { if (actionBusy) event.preventDefault(); });
  $('#adminActionForm').onsubmit = async event => {
    event.preventDefault(); if (!currentAction || actionBusy) return;
    actionBusy = true; $('#adminConfirm').disabled = true; $('#adminCancel').disabled = true;
    try {
      await api(`/api/admin/letters/${currentAction.row.id}`, { method:'PATCH', body:JSON.stringify({ status:currentAction.status, version:currentAction.row.version, reason:$('#adminReason').value, published:currentAction.published }) });
      $('#adminActionDialog').close(); document.dispatchEvent(new Event('letters-moderated')); await load(true);
    } catch(e) { $('#adminActionError').textContent = e.message; if (e.status === 409) await load(true); }
    finally { actionBusy = false; $('#adminConfirm').disabled = false; $('#adminCancel').disabled = false; }
  };
  $('#adminPhoto').onclose=()=>window.AirLetterImages.clear($('#adminPhoto img'),$('#adminPhotoStatus'));
  $('#adminPhoto button').onclick = () => $('#adminPhoto').close();
  $('#adminPhoto').onclick = event => { if (event.target === $('#adminPhoto')) $('#adminPhoto').close(); };
  let teamBusy=false;
  async function loadTeam() {
    if(session?.role!=='owner'||teamBusy)return;
    teamBusy=true;
    $('#adminTeamList').textContent='正在读取…';$('#adminAccountList').textContent='正在读取…';
    $('#adminTeamError').textContent='';$('#adminAccountError').textContent='';
    const results=await Promise.allSettled([team(),accounts()]);
    for(const [index,result] of results.entries())if(result.status==='rejected'){
      $(index?'#adminAccountList':'#adminTeamList').textContent='';
      $(index?'#adminAccountError':'#adminTeamError').textContent=result.reason.message;
    }
    teamBusy=false;
  }
  $('#adminTeam').addEventListener('toggle',()=>{if($('#adminTeam').open)loadTeam();});
  async function team() {
    const data = await api('/api/admin/reviewers');
    $('#adminTeamList').innerHTML = data.results.length ? data.results.map(row => `<div class="admin-reviewer-row"><span>${escape(row.email)}<br><small>${row.active ? '审核员 · 已启用' : '已撤销权限'}</small></span><button class="letter-secondary" data-email="${escape(row.email)}" data-active="${row.active ? 0 : 1}">${row.active ? '撤销权限' : '重新启用'}</button></div>`).join('') : '<p class="letter-help">还没有添加审核员。</p>';
  }
  $('#adminTeamForm').onsubmit = async event => {
    event.preventDefault(); const button = event.submitter; button.disabled = true; $('#adminTeamError').textContent = '';
    try { await api('/api/admin/reviewers',{ method:'POST',body:JSON.stringify({email:$('#reviewerEmail').value,active:1}) }); $('#reviewerEmail').value = ''; await team(); }
    catch(e) { $('#adminTeamError').textContent = e.message; } finally { button.disabled = false; }
  };
  $('#adminTeamList').onclick = async event => {
    const button = event.target.closest('[data-email]'); if (!button) return;
    if (!confirm(`${button.textContent}：${button.dataset.email}？`)) return;
    button.disabled = true; $('#adminTeamError').textContent = '';
    try { await api('/api/admin/reviewers',{method:'POST',body:JSON.stringify({email:button.dataset.email,active:Number(button.dataset.active)})}); await team(); }
    catch(e) { $('#adminTeamError').textContent = e.message; button.disabled = false; }
  };
  async function accounts() {
    const data=await api('/api/admin/accounts');
    $('#adminAccountList').innerHTML=data.accounts.length?data.accounts.map(row=>`<div class="admin-account-row"><div><strong>${escape(row.username)}</strong><small>${escape(row.email)} · ${row.active?(row.must_change?'首次登录待改密':'已启用'):'已停用'}</small></div><div class="admin-account-actions"><button class="letter-secondary" data-account-email="${escape(row.email)}" data-username="${escape(row.username)}" data-account-action="edit">${row.active?'重设密码':'重设并启用'}</button>${row.email!==session.email?`<button class="letter-secondary" data-account-email="${escape(row.email)}" data-account-action="disable" ${row.active?'':'disabled'}>停用账号</button>`:''}</div></div>`).join(''):'<p class="letter-help">还没有创建账号密码。可以先为自己设置一个。</p>';
  }
  $('#adminAccountForm').onsubmit=async event=>{
    event.preventDefault();const button=event.submitter;button.disabled=true;$('#adminAccountError').textContent='';$('#adminAccountStatus').textContent='';
    try{const result=await api('/api/admin/accounts',{method:'POST',body:JSON.stringify({action:'save',email:$('#accountEmail').value,username:$('#accountUsername').value,password:$('#accountPassword').value})});$('#accountPassword').value='';if(result.loginRequired){location.assign('/login.html');return;}$('#adminAccountStatus').textContent='账号已保存。请将账号和初始密码单独告知本人。';await accounts();}
    catch(e){$('#adminAccountError').textContent=e.message;}finally{button.disabled=false;}
  };
  $('#adminAccountList').onclick=async event=>{
    const button=event.target.closest('[data-account-action]');if(!button)return;
    if(button.dataset.accountAction==='edit'){$('#accountEmail').value=button.dataset.accountEmail;$('#accountUsername').value=button.dataset.username;$('#accountPassword').value='';$('#accountPassword').focus();return;}
    if(!confirm(`停用 ${button.dataset.accountEmail} 的账号密码登录？其已登录会话也会立即失效。`))return;
    button.disabled=true;$('#adminAccountError').textContent='';try{await api('/api/admin/accounts',{method:'POST',body:JSON.stringify({action:'disable',email:button.dataset.accountEmail})});await accounts();}catch(e){$('#adminAccountError').textContent=e.message;button.disabled=false;}
  };
  $('#adminExport').onclick = async () => {
    $('#adminExport').disabled = true;
    try { const data = await api('/api/admin/export'); const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})); const a = document.createElement('a'); a.href = url; a.download = `aircans-letters-${new Date().toISOString().slice(0,10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url),1000); }
    catch(e) { $('#adminError').textContent = e.message; } finally { $('#adminExport').disabled = false; }
  };
  init();
})();
