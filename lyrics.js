(() => {
  'use strict';
  const root = document.getElementById('lyricsDialog'), trigger = document.getElementById('lyricsToggle');
  if (!root || !trigger) return;
  // Opening the search must not depend on a successful index-script download.
  let api = null, client = null;
  let enginePromise = null, engineAttempt = 0;
  function loadEngine() {
    if (window.AirLyricsSearch) return Promise.resolve(window.AirLyricsSearch);
    if (enginePromise) return enginePromise;
    enginePromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const attempt = ++engineAttempt;
      script.src = 'lyrics-engine.js?v=20261204-release-year-notes' + (attempt > 1 ? '&retry=' + attempt : '');
      script.async = true;
      const finish = error => {
        clearTimeout(timeout);
        script.onload = script.onerror = null;
        script.remove();
        if (error) reject(error); else resolve(window.AirLyricsSearch);
      };
      const timeout = setTimeout(() => finish(Error('搜索组件加载超时，请重试。')), 12000);
      script.onload = () => finish(window.AirLyricsSearch ? null : Error('搜索组件未能启动，请重试。'));
      script.onerror = () => finish(Error('搜索组件加载失败，请检查网络后重试。'));
      document.head.append(script);
    }).catch(error => { enginePromise = null; throw error; });
    return enginePromise;
  }
  const $ = selector => root.querySelector(selector);
  const databaseCard = $('#lyricsDatabase');
  const databaseLink = $('#lyricsDatabaseLink');
  const databaseHome = databaseLink?.href;
  function updateDatabaseLink(searchStarted = false) {
    if (!databaseCard || !databaseHome) return;
    const query = $('#lyricsSearch').value.trim();
    if (!/[\p{L}\p{N}]/u.test(query.normalize('NFKC'))) {
      databaseCard.hidden = true;
      databaseLink.href = databaseHome;
      return;
    }
    if (databaseCard.hidden && !searchStarted) return;
    const destination = new URL('/search', databaseHome);
    let encodedQuery = query;
    try {
      // The database parses JSON-like URL values, so preserve them as strings.
      JSON.parse(query);
      encodedQuery = JSON.stringify(query);
    } catch { /* Plain text already arrives as a string. */ }
    destination.searchParams.set('q', encodedQuery);
    databaseLink.href = destination.href;
    databaseCard.hidden = false;
  }
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  let catalog = null, rows = [], limit = 12, generation = 0, timer = null, publicText = null, returnPosition = null;
  async function getClient() {
    const loaded = await loadEngine();
    if (!client) { api = loaded; client = api.createClient(); }
    return client;
  }
  let warming = null;
  function warmSearch() {
    if (!warming) warming = getClient().then(value => value.prepare()).catch(() => { warming = null; });
  }
  function render() {
    if (!api) return;
    const query = $('#lyricsSearch').value.trim(), key = api.normalize(query);
    $('#lyricsCount').textContent = key ? `找到 ${rows.length} 首歌` : '';
    $('#lyricsToolbar').hidden = !key;
    $('#lyricsResults').hidden = !key;
    $('#lyricsResults').innerHTML = rows.slice(0, limit).map(track => {
      const href = api.safeLink(track.listenUrl);
      let versionLabel = track.versionLabel || (track.group === '现场版本' ? track.version : '');
      if (track.year && versionLabel.startsWith(String(track.year))) versionLabel = versionLabel.slice(4);
      if (/^live$/i.test(versionLabel)) versionLabel = '现场版';
      const yearLabel = track.year ? track.year + '年' : track.year === null ? '年份待考' : '';
      const version = [yearLabel,versionLabel,track.lyricScope === 'air_selected_excerpt' ? '艾热唱段' : ''].filter(Boolean).join(' · ');
      const lines = key && track.lyricMatch ? track.matchingLines || (publicText?.[track.id] ? [...new Set(publicText[track.id].filter(line => api.normalize(line).includes(key)))].slice(0, 2) : []) : [];
      return `<article class="lyric-result"><div class="lyric-result-content"><h3>${escape(track.title)}</h3><p class="lyric-meta">${escape(version)}<span>${escape(track.artists.join(' / '))}</span></p>${lines.map(line => `<p class="lyric-match">${api.highlight(line, query)}</p>`).join('')}</div>${href ? `<a class="lyric-listen" href="${escape(href)}" target="_blank" rel="noopener noreferrer" aria-label="收听${escape(track.title)}（新标签页）">收听 ↗</a>` : ''}</article>`;
    }).join('');
    $('#lyricsEmpty').hidden = !key || rows.length > 0 || root.getAttribute('aria-busy') === 'true' || !$('#lyricsError').hidden;
    $('#lyricsMore').hidden = !key || rows.length <= limit;
    $('#lyricsClear').hidden = !query;
  }
  async function search() {
    clearTimeout(timer);
    if (!root.open) return;
    updateDatabaseLink(true);
    const current = ++generation, query = $('#lyricsSearch').value, group = $('#lyricsYear').value;
    $('#lyricsError').hidden = true; $('#lyricsRetry').hidden = true;
    root.setAttribute('aria-busy', 'true');
    if (catalog) { rows = api.normalize(query) ? api.metadataResults(catalog, query, group) : []; render(); }
    $('#lyricsStatus').textContent = client ? '正在查找歌曲…' : '正在加载搜索…';
    try {
      if (!client) {
        await getClient();
        if (current !== generation) return;
      }
      const result = await client.search(query, group);
      if (current !== generation) return;
      catalog = result.catalog; rows = api.normalize(query) ? result.rows : [];
      if ($('#lyricsYear').options.length === 1) {
        for (const year of catalog.years) {
          const option = document.createElement('option'); option.value = String(year); option.textContent = year + '年'; $('#lyricsYear').append(option);
        }
        if (catalog.tracks?.some(track => track.year === null)) {
          const option = document.createElement('option'); option.value = 'unknown-year'; option.textContent = '年份待考'; $('#lyricsYear').append(option);
        }
      }
      $('#lyricsError').textContent = result.lyricError ? '歌词暂时未加载，仍可按歌名查找。请重试。' : '';
      $('#lyricsError').hidden = !result.lyricError; $('#lyricsRetry').hidden = !result.lyricError;
      $('#lyricsStatus').textContent = '';
      render();
      if (!publicText && rows.some(track => track.lyricMatch && track.hasPublicText && !track.matchingLines)) {
        try { publicText = await client.publicLines(); if (current === generation) render(); } catch { /* 歌名结果可继续使用。 */ }
      }
    } catch (error) {
      if (current !== generation) return;
      $('#lyricsStatus').textContent = '';
      $('#lyricsError').textContent = client ? '歌曲资料暂时未加载，请重试。' : error.message;
      $('#lyricsError').hidden = false; $('#lyricsRetry').hidden = false;
    } finally { if (current === generation) { root.setAttribute('aria-busy', 'false'); render(); } }
  }
  function open() {
    delete document.body.dataset.openLyrics;
    if (!root.open) {
      returnPosition = {top:window.scrollY,left:window.scrollX,hash:location.hash};
      root.showModal();
    }
    trigger.setAttribute('aria-expanded', 'true');
    document.body.classList.add('lyrics-search-open');
    $('#lyricsSearch').focus({preventScroll:true});
    if (returnPosition?.hash === location.hash) window.scrollTo({...returnPosition,behavior:'instant'});
    search();
  }
  trigger.addEventListener('click', open);
  trigger.addEventListener('pointerenter', warmSearch);
  trigger.addEventListener('focus', warmSearch);
  trigger.addEventListener('touchstart', warmSearch, {passive:true});
  if (!window.navigator?.connection?.saveData) {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(warmSearch, {timeout:2500});
    else window.addEventListener('load', () => setTimeout(warmSearch, 1200), {once:true});
  }
  $('#lyricsClose').addEventListener('click', () => root.close());
  root.addEventListener('close', () => {
    generation++; clearTimeout(timer); root.setAttribute('aria-busy', 'false');
    trigger.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('lyrics-search-open');
    trigger.focus({preventScroll:true});
    if (returnPosition?.hash === location.hash) window.scrollTo({...returnPosition,behavior:'instant'});
  });
  root.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault(); event.stopPropagation(); root.close();
  });
  root.addEventListener('click', event => {
    if (event.target !== root) return;
    const rect = root.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) root.close();
  });
  $('#lyricsForm').addEventListener('submit', event => { event.preventDefault(); limit = 12; search(); });
  $('#lyricsSearch').addEventListener('input', event => {
    generation++; clearTimeout(timer); limit = 12;
    $('#lyricsClear').hidden = !$('#lyricsSearch').value;
    if (event.isComposing) return;
    updateDatabaseLink();
    timer = setTimeout(search, 100);
  });
  $('#lyricsSearch').addEventListener('compositionstart', () => { generation++; clearTimeout(timer); });
  $('#lyricsSearch').addEventListener('compositionend', () => {
    updateDatabaseLink();
    clearTimeout(timer);
    timer = setTimeout(search, 100);
  });
  $('#lyricsYear').addEventListener('change', () => { limit = 12; search(); });
  $('#lyricsClear').addEventListener('click', () => { $('#lyricsSearch').value = ''; limit = 12; search(); $('#lyricsSearch').focus(); });
  $('#lyricsRetry').addEventListener('click', search);
  $('#lyricsMore').addEventListener('click', () => { limit += 12; render(); });
  document.addEventListener('air:open-lyrics', open);
  if (document.body.dataset.openLyrics === 'true') open();
})();
