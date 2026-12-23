(async () => {
  const $ = s => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  // Only the dedicated preview alias and local development may simulate scans.
  const demoHosts = ['fan-test.aircansbeta.pages.dev','localhost','127.0.0.1','[::1]'];
  const DEMO = demoHosts.includes(location.hostname) && params.get('demo') === '1';
  const event = 'hangzhou-01';
  const home = '/events/hangzhou/';
  const scanPath = home + 's/';
  const code = location.pathname.startsWith(scanPath) ? location.pathname.slice(scanPath.length) : null;
  const retry = message => {
    const status = $('#sync');
    status.hidden = false;
    $('#hint').hidden = true;
    status.textContent = message + ' ';
    const button = document.createElement('button');
    button.textContent = '重新加载';
    button.onclick = () => location.reload();
    status.append(button);
  };
  let T;
  try {
    T = await (await fetch(home+'content.json?v=6',{cache:'no-cache'})).json();
  } catch { return retry('加载失败。'); }
  const posterPreview = DEMO && params.get('preview') === 'poster';
  document.body.classList.toggle('is-demo', DEMO);
  if (DEMO) document.querySelectorAll('[data-t="guide.gift"]').forEach(el => el.remove());
  const {loadImg, posterCredit, makeResult} = window.hangzhouPoster;
  const SPOTS = T.spots;
  const ART = home+'assets/illustration-revealed.webp';
  const JPEG = home+'assets/bg.jpg';
  const PREVIEW = home+'assets/reveal-preview.jpg';
  const wechat = /MicroMessenger/i.test(navigator.userAgent);
  const STAR = 'M0-16C2-5 5-2 16 0C5 2 2 5 0 16C-2 5-5 2-16 0C-5-2-2-5 0-16Z';
  const byId = Object.fromEntries(SPOTS.map(s => [s.id, s]));

  let syncing = !DEMO;
  // Undefined means undecided. The empty string is a numbered anonymous poster.
  let linkedName = null;
  let state = posterPreview
    ? {stars:Object.fromEntries(SPOTS.map((spot,i)=>[spot.id,{t:i+1}])),all:null,name:'小云朵'}
    : {stars:{},all:null};

  // 文案工具：tpl 把 {name} 这类占位符换成实际值；html 版会先转义文案，再把占位符换成传入的 HTML
  const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const tpl = (str, vars = {}) => String(str).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  const tplHtml = (str, vars = {}) => esc(str).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  const pick = path => path.split('.').reduce((o, k) => (o == null ? o : o[k]), T);

  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = pick(el.dataset.t) ?? ''; });
  document.querySelectorAll('[data-t-attr]').forEach(el => el.dataset.tAttr.split(';').forEach(pair => {
    const [attr, path] = pair.split(':');
    el.setAttribute(attr, pick(path) ?? '');
  }));
  if (DEMO) $('#demoSpots').innerHTML = SPOTS.map(s => `<button data-spot="${esc(s.id)}">${esc(s.name)}</button>`).join('');

  if (!DEMO) $('#hint').textContent = T.sky.hint;
  $('#stars').innerHTML = `
    <svg width="0" height="0" style="position:absolute" aria-hidden="true">
      <defs>
        <radialGradient id="skyStarHalo">
          <stop stop-color="#ecfdff" stop-opacity="1"/>
          <stop offset=".22" stop-color="#ccf5ff" stop-opacity=".96"/>
          <stop offset=".46" stop-color="#70ceff" stop-opacity=".68"/>
          <stop offset=".72" stop-color="#4aacf9" stop-opacity=".26"/>
          <stop offset="1" stop-color="#78d1ff" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="skyStarCore">
          <stop stop-color="white"/>
          <stop offset=".45" stop-color="#fffef1"/>
          <stop offset="1" stop-color="#c4ecff"/>
        </radialGradient>
      </defs>
    </svg>` + SPOTS.map(s => {
    const [x,y] = s.sky;
    const [wx,wy] = s.skyWide || s.sky;
    return `<button class="star" type="button" data-id="${esc(s.id)}" style="--x:${x}%;--y:${y}%;--wide-x:${wx}%;--wide-y:${wy}%">
      <svg viewBox="-28 -28 56 56" aria-hidden="true">
        <g class="halo">
          <circle r="42" fill="url(#skyStarHalo)"/>
          <circle class="flash" r="21" fill="none" stroke="#effcff" stroke-width="1.25"/>
        </g>
        <ellipse rx="26" ry="6.5" cy="8" class="water-ring"/>
        <ellipse rx="18" ry="4.5" cy="8" class="water-ring"/>
        <path class="core" d="${STAR}"/>
      </svg>
      <span class="station">${esc(s.name)}</span>
    </button>`;
  }).join('');

  // The phone unlocks audio on the sound button's user gesture.
  const Audio = window.AudioContext || window.webkitAudioContext;
  let audio, chimes, soundOn = false;
  $('#sound').hidden = !Audio;
  $('#sound').onclick = async () => {
    try {
      if (soundOn) {
        chimes.hush();
        soundOn = false;
      } else {
        if (!audio) audio = new Audio();
        if (audio.state !== 'running') await audio.resume();
        if (!chimes) chimes = createWindChime(audio);
        chimes.play(0);
        soundOn = true;
      }
      $('#sound').setAttribute('aria-pressed',String(soundOn));
      toast(soundOn ? T.a11y.soundOn : T.a11y.soundOff);
    } catch { $('#sound').hidden = true; }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) chimes?.hush();
  });

  const litCount = () => SPOTS.filter(s => state.stars[s.id]).length;
  // Keep the artwork in an independent image layer in the WeChat webview.
  const layered = wechat || (DEMO && params.has('lite'));
  const water = createWaterSurface($('#sky'), SPOTS, layered);
  const retryArt = $('#artRetry');
  let loadingArt = false;
  async function loadArtwork(retry = false) {
    if (loadingArt || water.ready()) return;
    loadingArt = true;
    retryArt.hidden = true;
    const mobile = layered || matchMedia('(max-width:760px)').matches;
    const sources = mobile ? [PREVIEW, JPEG, ART] : [ART, JPEG, PREVIEW];
    try {
      for (const src of sources) {
        try {
          const image = await loadImg(src, src === PREVIEW ? 4500 : 7500, retry);
          water.setArtwork(image);
          return;
        } catch { /* The next URL has an independent cache entry. */ }
      }
      retryArt.hidden = false;
    } finally {
      loadingArt = false;
    }
  }
  retryArt.onclick = () => loadArtwork(true);
  const recoverArtwork = () => {
    if (!document.hidden && !retryArt.hidden) loadArtwork(true);
  };
  window.addEventListener('online', recoverArtwork);
  window.addEventListener('pageshow', recoverArtwork);
  document.addEventListener('visibilitychange', recoverArtwork);
  loadArtwork();
  let arrivalTimer;
  function posterAction() {
    return state.name === undefined ? T.litModal.finish : T.sky.viewResult;
  }
  function renderProgress(showResult = true) {
    const n = litCount();
    $('#count').innerHTML = tplHtml(T.sky.count, { n: `<b>${n}</b>`, total: SPOTS.length });
    document.querySelectorAll('.star').forEach(g => {
      const lit = !!state.stars[g.dataset.id];
      g.classList.toggle('lit', lit);
      if (!lit) g.classList.remove('pop');
      g.setAttribute('aria-label', byId[g.dataset.id].name + ' · ' + (lit ? T.sky.lit : T.sky.pending));
    });
    $('#progressStars').innerHTML = SPOTS.map(s =>
      `<svg viewBox="-20 -20 40 40" class="${state.stars[s.id] ? 'on' : ''}" focusable="false"><path d="${STAR}"/></svg>`).join('');
    $('#viewResult span').textContent = posterAction();
    $('#viewResult').hidden = n < SPOTS.length || !showResult;
    $('#hint').hidden = DEMO || !$('#viewResult').hidden;
    document.querySelectorAll('#demo [data-spot]').forEach(b => {
      b.dataset.lit = String(!!state.stars[b.dataset.spot]);
    });
  }
  function render() {
    renderProgress();
    water.sync(state.stars);
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // Freeze the field under a modal and restore focus to its actual opener.
  let opener;
  function dialog(el, visible, focus) {
    if (visible) opener = document.activeElement;
    el.classList.toggle('show', visible);
    $('.page').inert = $('#demo').inert = visible;
    document.body.style.overflow = visible ? 'hidden' : '';
    water.pause(visible);
    if (visible) {
      el.scrollTop = 0;
      focus.focus({preventScroll:true});
    } else if (opener?.isConnected) opener.focus({preventScroll:true});
  }
  const guide = $('#guide');
  function openGuide() {
    if (arrivalTimer || syncing) return;
    $('#guideText').textContent = T.guide.how;
    $('#route').innerHTML = SPOTS.map((s,i) => {
      const on = !!state.stars[s.id];
      return `<li data-lit="${on}">
        <small>0${i+1}</small><span>${esc(s.name)}</span>
        <span class="route-place">${esc(s.place || '')}</span>
        <small>${esc(on ? T.sky.lit : T.sky.pending)}</small>
      </li>`;
    }).join('');
    dialog(guide,true,$('#closeGuide'));
  }
  const closeGuide = () => dialog(guide,false);
  $('#openGuide').onclick = openGuide;
  $('#closeGuide').onclick = closeGuide;
  guide.onclick = e => { if (e.target===guide) closeGuide(); };
  document.querySelectorAll('.star').forEach(b => b.onclick = () => {
    if (arrivalTimer) return;
    const spot = byId[b.dataset.id];
    if (state.stars[spot.id]) return showLit(spot,litCount()===SPOTS.length,true);
    if (DEMO) light(spot.id);
    else openGuide();
  });
  for (const m of document.querySelectorAll('.lit-modal')) {
    m.onkeydown = e => {
      if (e.key==='Escape') {
        e.preventDefault();
        if (m === guide) closeGuide();
        else cancelName();
      }
      if (e.key==='Tab') {
        const controls = m.querySelectorAll('button:not([hidden]), input');
        const first = controls[0], last = controls[controls.length-1];
        if (e.shiftKey && document.activeElement===first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement===last) { e.preventDefault(); first.focus(); }
      }
    };
  }

  function light(id, arrival = {t:Date.now()}) {
    if (arrivalTimer) return;
    const spot = byId[id];
    if (!spot) return toast(T.toast.unknownSpot);
    if (state.stars[id]) return toast(tpl(T.toast.already, { name: spot.name }));
    if (guide.classList.contains('show')) closeGuide();
    hideLit();
    state.stars[id] = arrival;
    const {reveal, hold} = water.sync(state.stars, id, () => {
      renderProgress(false);
      if (loadingArt && !water.ready()) toast(T.sky.loadingArt);
      if (soundOn && !document.hidden) chimes.play(litCount()-1);
      const g = document.querySelector(`.star[data-id="${id}"]`);
      g.classList.remove('pop');
      void g.getBoundingClientRect();
      g.classList.add('pop');

    });

    const count = litCount();
    const done = count === SPOTS.length;
    const announce = () => {
      arrivalTimer = 0;
      showLit(spot, done);
    };
    arrivalTimer = setTimeout(() => {
      water.settle();
      if (hold) arrivalTimer = setTimeout(announce, hold);
      else announce();
    }, reveal);
  }

  // Replaying a lit star shows its original position in the visit order.
  function showLit(spot, done, replay = false) {
    const position = water.orderOf(spot.id);
    const complete = done && (!replay || position === SPOTS.length);
    renderProgress();
    if (complete) return hideLit(); // Show the live progress row and its poster button.
    $('#litName').textContent = spot.name;
    $('#litEyebrow').textContent = tpl(T.litModal.eyebrow,{count:position,total:SPOTS.length});
    $('#litNext').textContent = done
      ? posterAction()
      : replay ? T.guide.close : T.litModal.next;
    $('#lit').dataset.done = done ? '1' : '';
    $('#homeNote').hidden = true;
    $('#lit').hidden = false;
  }
  function hideLit() {
    $('#lit').hidden = true;
    $('#homeNote').hidden = false;
  }
  $('#litNext').onclick = () => {
    hideLit();
    if ($('#lit').dataset.done) toResult();
  };

  // ---------- 海报署名：每场集齐后选择署名或匿名 ----------
  let idDone = null;
  function resetNameNote() {
    $('#idNote').textContent = DEMO ? '仅供演示，不会保存到我的足迹。' : T.idModal.note;
    $('#idNote').classList.remove('warn');
  }
  $('#idInput').oninput = () => {
    if ($('#idNote').classList.contains('warn')) resetNameNote();
  };
  function askName() {
    resetNameNote();
    $('#idInput').value = linkedName || '';
    $('#idInput').readOnly = !!linkedName;
    const m = $('#idm');
    dialog(m,true,$('#idAnon'));
    fitKeyboard();
    return new Promise(ok => { idDone = ok; });
  }
  function fitKeyboard() {
    const v = window.visualViewport, m = $('#idm');
    if (!v || !m.classList.contains('show')) return;
    m.style.setProperty('--visible-top',v.offsetTop+'px');
    m.style.setProperty('--visible-height',v.height+'px');
    m.classList.toggle('compact',v.height<520);
  }
  window.visualViewport?.addEventListener('resize',fitKeyboard);
  window.visualViewport?.addEventListener('scroll',fitKeyboard);
  let savingName = false;
  function cancelName() {
    if (savingName) return;
    dialog($('#idm'),false);
    idDone?.(false); idDone = null;
    $('#viewResult').focus({preventScroll:true});
  }
  async function setName(name) {
    if (savingName) return;
    savingName = true;
    const form = $('#idForm');
    form.setAttribute('aria-busy','true');
    for (const control of form.elements) control.disabled = true;
    try {
      if (DEMO) {
        const nickname=name.normalize('NFKC');
        if (name && !/^[\p{Script=Han}A-Za-z0-9]{2,16}$/u.test(nickname)) throw Error('昵称请用 2～16 个汉字、英文字母或数字。');
        state.name=nickname;
      } else {
        load(await AirFan.api('claim',name ? {event,nickname:name} : {event,anonymous:true}));
        AirFan.changed();
      }
    } catch (err) {
      $('#idNote').textContent = err.message;
      $('#idNote').classList.add('warn');
      return;
    } finally {
      savingName = false;
      form.removeAttribute('aria-busy');
      for (const control of form.elements) control.disabled = false;
    }
    releasePoster();
    $('#viewResult span').textContent = posterAction();
    dialog($('#idm'),false);
    idDone?.(true); idDone = null;
  }
  $('#idForm').onsubmit = e => {
    e.preventDefault();
    const name = $('#idInput').value.trim().replace(/^[@＠]+/, '').trim();
    if (!name) { $('#idNote').textContent = T.idModal.empty; $('#idNote').classList.add('warn'); return $('#idInput').focus(); }
    $('#idInput').blur();
    setName(name);
  };
  $('#idAnon').onclick = () => {
    $('#idInput').blur();
    setName('');
  };
  $('#cancelName').onclick = cancelName;

  async function toResult() {
    if (state.name === undefined && !(await askName())) return;
    showDone();
  }


  const done = $('#done');

  let resultUrl = '', renderId = 0;
  const saveLink = $('#saveImg');
  function releasePoster() {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = '';
    for (const image of [$('#resultImg'), $('#doneBackdrop')]) {
      image.hidden = true;
      image.removeAttribute('src');
    }
    $('#doneHint').hidden = $('#posterRank').hidden = true;
    $('#resultLoading').hidden = false;
    saveLink.removeAttribute('href');
    saveLink.setAttribute('aria-disabled','true');
  }
  async function showDone() {
    document.body.classList.add('has-result');
    dialog(done,true,$('#closeDone'));
    if (resultUrl) return;
    const ticket = ++renderId;
    const loading = $('#resultLoading');
    loading.textContent = T.done.loading;
    try {
      const rank = DEMO ? T.demo.posterRank : state.all;
      const credit = posterCredit(T,rank);
      const blob = await makeResult(T,rank,state.name,{demo:DEMO});
      if (ticket!==renderId) return;
      resultUrl = URL.createObjectURL(blob);
      saveLink.href = resultUrl;
      saveLink.download = (DEMO ? '仅供测试-' : '') + T.result.fileName;
      saveLink.removeAttribute('aria-disabled');
      const result = $('#resultImg'), backing = $('#doneBackdrop');
      $('#posterRank').textContent = credit.copy;
      $('#posterRank').hidden = !credit.serial;
      result.alt = [DEMO && '仅供测试',T.a11y.resultImg,state.name && T.result.idPrefix+state.name,credit.serial].filter(Boolean).join('，');
      result.src = backing.src = resultUrl;
      result.hidden = backing.hidden = $('#doneHint').hidden = false;
      loading.hidden = true;
    } catch (e) {
      if (ticket===renderId) loading.textContent = T.done.failed;
    }
  }
  function hideDone() {
    if (!$('#done').classList.contains('show')) return;
    ++renderId;
    document.body.classList.remove('has-result');
    dialog(done,false);
    $('#viewResult').focus({preventScroll:true});
  }

  $('#closeDone').onclick = hideDone;
  $('#done').addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); hideDone(); }
    if (e.key !== 'Tab') return;
    const first = $('#closeDone'), last = $('.done-message');
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  });
  $('#viewResult').onclick = toResult;
  saveLink.onclick = e => {
    if (!resultUrl || wechat) e.preventDefault();
    if (resultUrl) toast(wechat ? T.toast.wechatSave : T.toast.saveHint);
  };

  // 演示模式：网址加 ?demo=1 显示底部模拟按钮，仅在当前页面模拟
  if (DEMO) {
    $('#demo').hidden = false;
    document.querySelectorAll('#demo [data-spot]').forEach(b => b.onclick = () => light(b.dataset.spot));
    $('#reset').onclick = () => {
      clearTimeout(arrivalTimer); arrivalTimer = 0;
      state = { stars: {}, all: null }; releasePoster(); ++renderId;
      $('#idm').classList.remove('show'); idDone = null;
      chimes?.hush();
      hideLit(); render(); toast(T.toast.reset);
    };
  }

  render();

  if (DEMO) {
    if (posterPreview) showDone();
    return;
  }

  function load(data) {
    const entry = data.events.find(e => e.id === event);
    linkedName = data.nickname;
    state = {stars:entry.stars, all:entry.rank, name:entry.posterName ?? undefined};
  }
  try {
    if (code && navigator.cookieEnabled===false) return retry('请先允许浏览器保存 Cookie，再重新打卡。');
    const data = await AirFan.api('progress',{event});
    load(data);
    render();
    if (code===null ? params.has('spot') || params.has('k') : !/^[A-Za-z0-9]{16}$/.test(code)) {
      toast(T.toast.invalidLink);
      history.replaceState(null,'',home);
      return;
    }
    if (code) {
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
      if (updated.added) {
        const arrival = state.stars[spot];
        delete state.stars[spot];
        render();
        light(spot,arrival);
      } else { render(); toast(tpl(T.toast.already,{name:byId[spot].name})); }
    } else if (params.has('poster') && litCount()===SPOTS.length) {
      toResult();
    }
  } catch (e) { retry(e.message); }
  finally { syncing = false; }
})();
