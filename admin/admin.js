(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const labels = { pending:'待审核', approved:'已收录', rejected:'不收录', hidden:'历史下架' };
  const categories = { music:'同频共振的音乐', moments:'满怀期待的相遇', wishes:'关于你', free:'系一只心愿气球',artwork:'手写信与手绘', tour:'满怀期待的相遇' };
  const formatDate = date => date ? new Date(date).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}) : '';
  const publicationLabels={all:'全部',ready:'待公开',published:'已公开',withdrawn:'已下架',private:'不公开'};
  let publication='all';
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
  function updateStage() {
    const copy={pending:['先决定，要不要收录这份心意','收录后进入素材库，公开展示在下一步单独决定。'],approved:['已收录的心意，公开由你确认','这里的投稿均可导出。只有投稿人允许公开的内容，才能展示到寄语墙；下架后仍保留收录。'],rejected:['暂不收录的投稿','内容和图片继续保留，需要时可移回待审核。'],hidden:['旧版下架记录','这些旧记录尚未进入新的收录流程，可移回待审核重新处理。']};
    $('#adminStageTitle').textContent=copy[status][0];$('#adminStageHelp').textContent=copy[status][1];
    $('#adminPublicationFilters').hidden=status!=='approved';
    $('#adminPublicationFilters').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.publication===publication)));
  }
  function publicState(row) {
    return row.visibility==='private'?'不公开':row.published?'已公开':row.ever_published?'已下架':'待公开';
  }
  async function load(reset) {
    const seq = ++generation, offset = reset ? 0 : nextOffset;
    if (offset === null) return;
    updateStage();
    if (reset) { $('#adminList').replaceChildren(); records.clear(); }
    $('#adminEmpty').textContent = '正在读取…'; $('#adminError').textContent = ''; $('#adminMore').disabled = true;
    try {
      const data = await api(`/api/admin/letters?status=${status}&publication=${publication}&offset=${offset}`);
      if (seq !== generation) return;
      if(data.counts) {
        document.querySelectorAll('[data-count]').forEach(node=>node.textContent=data.counts[node.dataset.count]||0);
        $('#adminLegacy').hidden=!data.counts.hidden&&status!=='hidden';
      }
      $('#adminCount').textContent = `${labels[status]}${status==='approved'?' / '+publicationLabels[publication]:''} · ${data.total} 条`;
      $('#adminEmpty').textContent = data.total ? '' : `暂无${status==='approved'&&publication!=='all'?publicationLabels[publication]:labels[status]}的寄语。`;
      for (const row of data.letters) {
        records.set(row.id, row);
        const article = document.createElement('article'); article.className = 'admin-card'; article.dataset.id = row.id;
        const buttons = row.status==='pending' ? [['collect','收录'],['rejected','不收录']] : row.status==='approved' ? [...(row.visibility==='public'?[row.published?['unpublish','下架']:['publish',row.ever_published?'重新公开':'公开展示']]:[]),['rejected','改为不收录']] : [['pending','重新审核']];
        const state=row.status==='approved'?publicState(row):labels[row.status];
        article.innerHTML = `<div class="admin-card-head"><div><span class="admin-chapter">${categories[row.category]}</span><h3>${row.category==='artwork'?'ID · ':''}${escape(row.nickname)}</h3></div><span class="admin-badge ${row.status==='approved'&&row.published?'is-public':''}">${state}</span></div><small class="admin-meta">${formatDate(row.created_at)}（北京时间）${row.region_label?` · ${escape(row.region_label)}`:''}</small><div class="admin-privacy"><span>${row.visibility==='private'?'投稿意愿：不在网站公开':'投稿意愿：允许审核后公开'}</span><span>展示署名：${row.name_mode==='anonymous'?'热气球（匿名）':escape(row.nickname)}</span></div><div class="admin-entry ${row.category==='artwork'?'is-artwork':''}"><p class="admin-message">${row.message?escape(row.message):'未填写附言'}</p>${row.imageUrl ? `<button class="letter-photo-button" data-photo="${escape(row.fullImageUrl||row.imageUrl)}" aria-label="查看 ${escape(row.nickname)} 的完整图片"><img src="${escape(row.imageUrl)}" alt="投稿图片" loading="lazy"><span>点击查看清晰大图 ↗</span></button>` : ''}</div>${row.reviewed_by ? `<p class="admin-reason">最近处理 · ${escape(row.reviewed_by)} · ${formatDate(row.reviewed_at)}${row.reason ? `<br>${escape(row.reason)}` : ''}</p>` : ''}<div class="letter-actions">${buttons.map(([action,label]) => `<button class="${['collect','publish','pending'].includes(action)?'letter-primary':'letter-secondary'}" data-action="${action}">${label}</button>`).join('')}<button class="letter-link" data-history>操作记录</button></div><div class="admin-history" hidden></div>`;
        $('#adminList').append(article);
      }
      nextOffset = data.nextOffset; $('#adminMore').hidden = nextOffset === null;
    } catch(e) { if (seq === generation) { $('#adminEmpty').textContent = ''; $('#adminError').textContent = e.message; $('#adminMore').hidden = true; } }
    finally { if (seq === generation) $('#adminMore').disabled = false; }
  }
  $('#adminFilters').onclick = event => { const button = event.target.closest('[data-status]'); if (!button) return; status = button.dataset.status; publication='all'; $('#adminFilters').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed',String(b === button))); load(true); };
  $('#adminPublicationFilters').onclick=event=>{const button=event.target.closest('[data-publication]');if(!button)return;publication=button.dataset.publication;load(true);};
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
