(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const labels = { pending:'待审核', approved:'已收录', rejected:'不收录', hidden:'历史下架' };
  const categories = { music:'同频共振的音乐', moments:'满怀期待的相遇', wishes:'关于你', free:'系一只心愿气球',artwork:'手写信与手绘', tour:'满怀期待的相遇' };
  const formatDate = date => date ? new Date(date).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}) : '';
  let status = 'pending', nextOffset = null, generation = 0, currentAction = null, actionBusy = false;
  const records = new Map();
  async function api(path, options = {}) {
    const response = await fetch(path, { ...options, cache:'no-store', headers: { ...(options.body ? { 'Content-Type':'application/json', 'X-Air-Admin':'1' } : {}), ...options.headers } });
    if (!response.headers.get('content-type')?.includes('application/json')) throw Error('请通过管理员入口登录后重试。');
    const data = await response.json();
    if (!response.ok) throw Object.assign(Error(data.error || '操作失败，请稍后重试。'), { status:response.status }); return data;
  }
  async function init() {
    $('#adminError').textContent = ''; $('#adminRetry').hidden = true;
    try {
      const session = await api('/api/admin/session');
      $('#adminIdentity').textContent = `${session.email} · ${session.role === 'owner' ? '主管理员' : '审核员'}`;
      $('#adminLocal').hidden = !session.local; $('#adminLogout').hidden = !!session.local;
      $('#adminContent').hidden = false; $('#adminTeam').hidden = session.role !== 'owner'; $('#adminExportPanel').hidden = session.role !== 'owner';
      await load(true); if (session.role === 'owner') await team();
    } catch(e) { $('#adminIdentity').textContent = '尚未登录或无管理权限'; $('#adminContent').hidden = true; $('#adminError').textContent = e.message; $('#adminRetry').hidden = false; }
  }
  async function load(reset) {
    const seq = ++generation, offset = reset ? 0 : nextOffset;
    if (offset === null) return;
    if (reset) { $('#adminList').replaceChildren(); records.clear(); }
    $('#adminEmpty').textContent = '正在读取…'; $('#adminError').textContent = ''; $('#adminMore').disabled = true;
    try {
      const data = await api(`/api/admin/letters?status=${status}&offset=${offset}`);
      if (seq !== generation) return;
      $('#adminCount').textContent = `${labels[status]} · ${data.total} 条`;
      $('#adminEmpty').textContent = data.total ? '' : `暂无${labels[status]}的寄语。`;
      for (const row of data.letters) {
        records.set(row.id, row);
        const article = document.createElement('article'); article.className = 'admin-card'; article.dataset.id = row.id;
        const buttons = row.status==='pending' ? [...(row.visibility==='public'?[['publish','收录并公开']]:[]),['collect',row.visibility==='public'?'仅收录，不公开':'收录'],['rejected','不收录']] : row.status==='approved' ? [...(row.visibility==='public'?[row.published?['collect','取消公开，保留收录']:['publish','公开展示']]:[]),...(!row.booklet_consent?[['consent','确认入册用途']]:[]),['rejected','改为不收录']] : [['pending','重新审核']];
        article.innerHTML = `<div class="admin-card-head"><h3>${row.category==='artwork'?'ID · ':''}${escape(row.nickname)}</h3><small>${categories[row.category]} · ${formatDate(row.created_at)}（北京时间）${row.region_label?` · 所在地：${escape(row.region_label)}（自选）`:""}</small></div><p class="admin-privacy"><strong>${row.status==='approved'?(row.visibility==='public'&&row.published?'已公开 · 已收录':'未公开 · 已收录'):labels[row.status]}</strong> · ${row.booklet_consent?'已确认用于小册子':'旧投稿：入册用途待确认，暂不进入素材包'}<br>${row.visibility === 'private' ? '不在网站公开 · 收录与入册用途另行确认' : '允许审核后公开'} · ${row.name_mode === 'anonymous' ? '公开署名：热气球（上方昵称仅管理员可见）' : '公开署名：填写的昵称'}</p><p class="admin-message">${row.message?escape(row.message):'未填写附言'}</p>${row.imageUrl ? `<button class="letter-photo-button" data-photo="${escape(row.fullImageUrl||row.imageUrl)}" aria-label="查看 ${escape(row.nickname)} 的照片"><img src="${escape(row.imageUrl)}" alt="投稿照片" loading="lazy"></button>` : ''}${row.reviewed_by ? `<p class="admin-reason">${escape(row.reviewed_by)} · ${formatDate(row.reviewed_at)}${row.reason ? `<br>${escape(row.reason)}` : ''}</p>` : ''}<div class="letter-actions">${buttons.map(([action,label], i) => `<button class="${i === 0 ? 'letter-primary' : 'letter-secondary'}" data-action="${action}">${label}</button>`).join('')}<button class="letter-link" data-history>操作记录</button></div><div class="admin-history" hidden></div>`;
        $('#adminList').append(article);
      }
      nextOffset = data.nextOffset; $('#adminMore').hidden = nextOffset === null;
    } catch(e) { if (seq === generation) { $('#adminEmpty').textContent = ''; $('#adminError').textContent = e.message; $('#adminMore').hidden = true; } }
    finally { if (seq === generation) $('#adminMore').disabled = false; }
  }
  $('#adminFilters').onclick = event => { const button = event.target.closest('[data-status]'); if (!button) return; status = button.dataset.status; $('#adminFilters').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed',String(b === button))); load(true); };
  $('#adminRefresh').onclick = () => load(true); $('#adminMore').onclick = () => load(false); $('#adminRetry').onclick = init;
  $('#adminList').onclick = async event => {
    const button = event.target.closest('button'), card = event.target.closest('[data-id]'); if (!button || !card) return;
    const row = records.get(card.dataset.id); if (!row) return;
    if (button.dataset.photo) { $('#adminPhoto img').src = button.dataset.photo; $('#adminPhoto').showModal(); return; }
    if (button.hasAttribute('data-history')) {
      const panel = card.querySelector('.admin-history'); panel.hidden = !panel.hidden; if (panel.hidden) return;
      panel.textContent = '正在读取…';
      try { const data = await api(`/api/admin/letters/${row.id}/history`); panel.textContent = data.results.length ? data.results.map(item => `${formatDate(item.created_at)} · ${item.actor}\n${labels[item.from_status]} → ${labels[item.to_status]}${item.reason ? ` · ${item.reason}` : ''}`).join('\n\n') : '尚未进行审核操作。'; } catch(e) { panel.textContent = e.message; }
      return;
    }
    if (button.dataset.action) {
      const action=button.dataset.action;
      currentAction = { row, status:['publish','collect','consent'].includes(action)?'approved':action, published:action==='publish'||action==='consent'&&row.visibility==='public'&&row.published===1, action };
      $('#adminActionTitle').textContent = button.textContent;
      $('#adminActionDescription').textContent = action==='publish' ? `收录并以「${row.name_mode==='anonymous'?'热气球':row.nickname}」署名公开文字和图片。` : action==='collect' ? '收录此投稿，但不在网站公开。已确认入册用途的内容会进入已收录素材包。' : action==='consent' ? '仅在已经向投稿人确认同意用于小册子后勾选。不会改变当前公开状态。' : action==='rejected' ? '不收录到小册子，并停止网站展示。投稿仍保留在后台，可以重新审核。' : '移回待审核，停止网站展示及入册导出。';
      $('#adminBookletConsentRow').hidden=!!row.booklet_consent||currentAction.status!=='approved';
      $('#adminBookletConsent').checked=false;
      $('#adminReason').value = ''; $('#adminActionError').textContent = ''; $('#adminActionDialog').showModal();
    }
  };
  $('#adminCancel').onclick = () => { if (!actionBusy) $('#adminActionDialog').close(); };
  $('#adminActionDialog').addEventListener('cancel', event => { if (actionBusy) event.preventDefault(); });
  $('#adminActionForm').onsubmit = async event => {
    event.preventDefault(); if (!currentAction || actionBusy) return;
    if(currentAction.action==='consent'&&!$('#adminBookletConsent').checked){$('#adminActionError').textContent='请在取得投稿人同意后勾选确认。';return;}
    actionBusy = true; $('#adminConfirm').disabled = true; $('#adminCancel').disabled = true;
    try {
      await api(`/api/admin/letters/${currentAction.row.id}`, { method:'PATCH', body:JSON.stringify({ status:currentAction.status, version:currentAction.row.version, reason:$('#adminReason').value, published:currentAction.published, confirmBookletConsent:!$('#adminBookletConsentRow').hidden&&$('#adminBookletConsent').checked }) });
      $('#adminActionDialog').close(); await load(true);
    } catch(e) { $('#adminActionError').textContent = e.message; if (e.status === 409) await load(true); }
    finally { actionBusy = false; $('#adminConfirm').disabled = false; $('#adminCancel').disabled = false; }
  };
  $('#adminPhoto button').onclick = () => $('#adminPhoto').close();
  $('#adminPhoto').onclick = event => { if (event.target === $('#adminPhoto')) $('#adminPhoto').close(); };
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
  $('#adminExport').onclick = async () => {
    $('#adminExport').disabled = true;
    try { const data = await api('/api/admin/export'); const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})); const a = document.createElement('a'); a.href = url; a.download = `aircans-letters-${new Date().toISOString().slice(0,10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url),1000); }
    catch(e) { $('#adminError').textContent = e.message; } finally { $('#adminExport').disabled = false; }
  };
  init();
})();
