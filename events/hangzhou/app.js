(async () => {
  const $ = s => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const demo = params.has('demo');
  const event = 'hangzhou-01';
  const home = '/events/hangzhou/';
  const scanPath = home + 's/';
  const code = location.pathname.startsWith(scanPath) ? location.pathname.slice(scanPath.length) : null;
  const retry = message => {
    const status = $('#sync');
    status.textContent = message + ' ';
    const button = document.createElement('button');
    button.textContent = '重新加载';
    button.onclick = () => location.reload();
    status.append(button);
  };
  let T;
  try {
    T = await (await fetch(home+'content.json',{cache:'no-cache'})).json();
  } catch { return retry('加载失败。'); }
  const SPOTS = T.spots;
  const STAR = 'M0-16C2-5 5-2 16 0C5 2 2 5 0 16C-2 5-5 2-16 0C-5-2-2-5 0-16Z';
  const byId = Object.fromEntries(SPOTS.map(s => [s.id,s]));
  let state = {stars:{},all:null}, member=false, resultUrl='', displayName='', generation=0;
  // 文案工具：tpl 把 {name} 这类占位符换成实际值；html 版会先转义文案，再把占位符换成传入的 HTML
  const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const tpl = (str, vars = {}) => String(str).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  const tplHtml = (str, vars = {}) => esc(str).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  const pick = path => path.split('.').reduce((o, k) => (o == null ? o : o[k]), T);
  const num = n => n.toLocaleString('zh-CN');

  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = pick(el.dataset.t) ?? ''; });
  document.querySelectorAll('[data-t-attr]').forEach(el => el.dataset.tAttr.split(';').forEach(pair => {
    const [attr, path] = pair.split(':');
    el.setAttribute(attr, pick(path) ?? '');
  }));
  $('#howSteps').innerHTML = T.sheet.howSteps.map(t => `<li>${esc(t)}</li>`).join('');
  $('#demoSpots').innerHTML = SPOTS.map(s => `<button data-spot="${esc(s.id)}">${esc(s.name)}</button>`).join('');

  $('#stars').innerHTML =
    '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' +
    '<radialGradient id="gold"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#E6F6FF"/><stop offset="1" stop-color="#7EC4EE"/></radialGradient>' +
    '<radialGradient id="haloG"><stop offset="0" stop-color="#F2FBFF" stop-opacity=".95"/><stop offset=".3" stop-color="#C9EBFC" stop-opacity=".8"/><stop offset=".6" stop-color="#6FBDF0" stop-opacity=".4"/><stop offset="1" stop-color="#8FCFF5" stop-opacity="0"/></radialGradient>' +
    '</defs></svg>' +
    SPOTS.map(s =>
      `<div class="star" data-id="${s.id}" style="--x:${s.x}%;--y:${s.y}%">` +
      `<svg viewBox="-20 -20 40 40" aria-hidden="true"><circle class="halo" r="34" fill="url(#haloG)"/><circle class="ring" r="9"/><path class="core" d="${STAR}"/></svg>` +
      `<span class="star-label">${esc(s.name)}</span></div>`).join('');

  const pad = n => String(n).padStart(2, '0');
  const fmt = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const litCount = () => SPOTS.filter(s => state.stars[s.id]).length;
  const water = createWaterSurface($('#sky'), SPOTS);
  let arrivalTimer;
  function render(arrival) {
    const n = litCount();
    $('#count').innerHTML = tplHtml(T.sky.count, { n: `<b>${n}</b>`, total: SPOTS.length });
    document.querySelectorAll('.star').forEach(g => {
      g.classList.toggle('lit', !!state.stars[g.dataset.id]);
    });
    $('#list').innerHTML = SPOTS.map(s => {
      const r = state.stars[s.id];
      return `
      <div class="row${r ? ' lit' : ''}">
        <div><b>${esc(s.name)}</b><small>${esc(s.place)}</small></div>
        <span class="st">${r ? `${esc(T.sheet.statusLit)}<small>${fmt(r.t)}</small>` : esc(T.sheet.statusPending)}</span>
      </div>`;
    }).join('');
    $('#cta').hidden = n < SPOTS.length;
    return water.sync(state.stars, arrival);
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function animate(id) {
    const spot = byId[id];
    const {reveal, hold} = render(id);
    const g = document.querySelector(`.star[data-id="${id}"]`);
    g.classList.remove('pop');
    void g.getBoundingClientRect();
    g.classList.add('pop');
    try { navigator.vibrate && navigator.vibrate(30); } catch (e) {}

    const count = litCount();
    const done = count === SPOTS.length;
    clearTimeout(arrivalTimer);
    arrivalTimer = setTimeout(() => {
      water.settle();
      if (hold) arrivalTimer = setTimeout(() => showLit(spot, count, done), hold);
      else showLit(spot, count, done);
    }, reveal);
  }

  // ---------- 点亮弹窗：站名 + 这一站的歌词 + 去下一站 ----------

  function showLit(spot, count, done) {
    const M = T.litModal;
    const rest = SPOTS.filter(s => !state.stars[s.id]);
    $('#litEyebrow').textContent = tpl(M.eyebrow, { count, total: SPOTS.length });
    $('#litName').textContent = spot.name;
    $('#litLyric').textContent = spot.lyric || '';
    $('#litDots').innerHTML = SPOTS.map(s =>
      `<i class="${state.stars[s.id] ? 'on' : ''}${s.id === spot.id ? ' now' : ''}"></i>`).join('');
    $('#litNext').textContent = done ? M.finish : M.next;
    $('#litLeft').textContent = done ? M.finishNote : tpl(M.left, { left: rest.length, names: rest.map(s => s.name).join(' · ') });
    $('#claim').hidden = member || demo;
    const m = $('#lit');
    m.dataset.done = done ? '1' : '';
    m.classList.remove('show'); void m.offsetWidth; m.classList.add('show');
    document.body.style.overflow = 'hidden';
  }
  function hideLit() { $('#lit').classList.remove('show'); document.body.style.overflow = ''; }
  $('#litNext').onclick = async () => {
    const done = $('#lit').dataset.done;
    hideLit();
    if (done) toResult();
  };

  function toResult() { showDone(); }
  async function drawResult() {
    const id = ++generation;
    const loading = $('#resultLoading');
    resultUrl = '';
    $('#resultImg').removeAttribute('src');
    $('#saveImg').disabled = true;
    loading.hidden = false;
    loading.textContent = T.done.loading;
    try {
      const url = await window.hangzhouPoster(T,state.all,$('#signed').checked ? displayName : '');
      if (id!==generation) return;
      resultUrl = url;
      $('#resultImg').src = url;
      $('#saveImg').disabled = false;
      loading.hidden = true;
    } catch {
      if (id===generation) loading.textContent = T.done.failed;
    }
  }
  $('#signed').onchange = drawResult;
  function showDone() {
    $('#done').classList.add('show');
    document.body.style.overflow = 'hidden';
    $('#doneRank').innerHTML = state.all ? tplHtml(T.done.rank, { rank: `<b>${num(state.all)}</b>` }) : esc(T.done.noRank);
    $('#signature').hidden = !member || !displayName;
    if (!resultUrl) drawResult();
  }
  function hideDone() { $('#done').classList.remove('show'); document.body.style.overflow = ''; }

  $('#closeDone').onclick = hideDone;
  $('#viewResult').onclick = toResult;
  $('#saveImg').onclick = () => {
    if (!resultUrl) return;
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = T.result.fileName;
    document.body.appendChild(a); a.click(); a.remove();
    toast(T.toast.saveHint);
  };


  if (demo) {
    $('#sync').textContent = '演示模式 · 不写入个人足迹';
    $('#archive').hidden = true;
    $('#demo').hidden = false;
    document.querySelectorAll('#demo [data-spot]').forEach(b => b.onclick = () => {
      const id = b.dataset.spot;
      if (state.stars[id]) return toast(tpl(T.toast.already,{name:byId[id].name}));
      state.stars[id] = {t:Date.now()};
      animate(id);
    });
    $('#reset').onclick = () => {
      clearTimeout(arrivalTimer);
      state = {stars:{},all:null}; resultUrl = ''; generation++;
      $('#resultImg').removeAttribute('src');
      $('#resultLoading').hidden = false;
      hideLit(); hideDone(); render(); toast(T.toast.reset);
    };
    render();
    return;
  }

  const dialog = $('#saveDialog');
  let hasProgress = false;
  function openSave() {
    if (member || dialog.open) return;
    $('#saveTitle').textContent = hasProgress ? '保存打卡进度' : '我的足迹';
    $('#saveCount').textContent = T.sky.title+' · 已点亮 '+litCount()+' / '+SPOTS.length+' 颗星';
    const input = mountFanAccess($('#fan-access'),{
      merge:hasProgress,
      onSuccess(data,action) {
        dialog.close();
        clearTimeout(arrivalTimer);
        hideLit();
        load(data);
        render();
        // A guest may already have opened the unranked poster, or login may
        // supply the last missing star. Rebuild from the merged server state.
        if (litCount()===SPOTS.length) {
          resultUrl = '';
          showDone();
        }
        toast(hasProgress ? '已保存到我的足迹' : action==='register' ? 'ID 已创建' : '登录成功');
      }
    });
    input.autofocus = true;
    dialog.showModal();
  }
  $('#claim').onclick = $('#saveProgress').onclick = openSave;
  $('#cancelSave').onclick = () => {
    if (!$('#fan-form')?.hasAttribute('aria-busy')) dialog.close();
  };
  dialog.oncancel = e => {
    if ($('#fan-form')?.hasAttribute('aria-busy')) e.preventDefault();
  };
  dialog.onclose = () => {
    if (!dialog.open) $('#fan-access').replaceChildren();
  };

  function load(data) {
    member = data.member;
    hasProgress = data.events.some(e=>Object.keys(e.stars).length>0);
    displayName = data.displayName || '';
    const entry = data.events.find(e => e.id === event);
    state = {stars:entry.stars, all:entry.rank};
    const status = $('#sync');
    status.textContent = member ? '进度已同步到我的足迹' : '游客进度仅在本浏览器保留 30 天';
    if (!member) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = hasProgress ? '用 ID 保存进度' : '创建 ID 或登录';
      button.onclick = openSave;
      status.append(' · ',button);
    }
    $('#archive').hidden = !member;
    $('#saveProgress').hidden = member;
    $('#claim').hidden = member;
  }
  try {
    if (code && navigator.cookieEnabled===false) return retry('请先允许浏览器保存 Cookie，再重新打卡。');
    const data = await AirFan.api('me');
    load(data);
    render();
    if (code===null ? params.has('spot') || params.has('k') : !/^[A-Za-z0-9]{16}$/.test(code)) {
      toast(T.toast.invalidLink);
      history.replaceState(null,'',home);
      return;
    }
    if (code) {
      $('#sync').textContent = '正在保存本次打卡…';
      let updated;
      try {
        updated = await AirFan.api('scan',{event,code});
      } catch (error) {
        if (error.status!==400) throw error;
        history.replaceState(null,'',home);
        load(data);
        toast(error.message);
        return;
      }
      const spot = updated.spot;
      load(updated);
      history.replaceState(null,'',home);
      if (updated.added) animate(spot);
      else { render(); toast(tpl(T.toast.already,{name:byId[spot].name})); }
    } else if (params.has('poster') && litCount()===SPOTS.length) {
      toResult();
    }
  } catch (e) { retry(e.message); }
})();
