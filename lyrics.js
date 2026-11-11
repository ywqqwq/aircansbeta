(() => {
  'use strict';
  const root = document.getElementById('lyricsDialog'), trigger = document.getElementById('lyricsToggle');
  if (!root || !trigger) return;
  // Opening the search must not depend on a successful index-script download.
  let api = null, client = null;
  const $ = selector => root.querySelector(selector);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  let catalog = null, rows = [], limit = 12, generation = 0, timer = null, publicText = null, returnPosition = null;
  function render() {
    const query = $('#lyricsSearch').value.trim(), key = api.normalize(query);
    $('#lyricsCount').textContent = key ? `找到 ${rows.length} 首歌` : '';
    $('#lyricsToolbar').hidden = !key;
    $('#lyricsResults').hidden = !key;
    $('#lyricsResults').innerHTML = rows.slice(0, limit).map(track => {
      const href = api.safeLink(track.listenUrl);
      const lines = key.length >= 2 && track.lyricMatch && publicText?.[track.id] ? [...new Set(publicText[track.id].filter(line => api.normalize(line).includes(key)))].slice(0, 2) : [];
      return `<article class="lyric-result"><div class="lyric-result-content"><h3>${escape(track.title)}</h3><p class="lyric-meta">${escape(track.album)}${track.group === '专辑外单曲' ? ' · 单曲' : ''}<span>${escape(track.artists.join(' / '))}</span></p>${lines.map(line => `<p class="lyric-match">${api.highlight(line, query)}</p>`).join('')}</div>${href ? `<a class="lyric-listen" href="${escape(href)}" target="_blank" rel="noopener noreferrer" aria-label="收听${escape(track.title)}（新标签页）">收听 ↗</a>` : ''}</article>`;
    }).join('');
    $('#lyricsEmpty').hidden = !key || rows.length > 0 || root.getAttribute('aria-busy') === 'true' || !$('#lyricsError').hidden;
    $('#lyricsMore').hidden = !key || rows.length <= limit;
    $('#lyricsClear').hidden = !query;
  }
  async function search() {
    clearTimeout(timer);
    if (!root.open) return;
    if (!client && window.AirLyricsSearch) {
      api = window.AirLyricsSearch;
      client = api.createClient();
    }
    if (!client) {
      $('#lyricsStatus').textContent = '';
      $('#lyricsError').textContent = '搜索还未加载完成，请稍后重试；若仍失败，请刷新页面。';
      $('#lyricsError').hidden = false;
      $('#lyricsRetry').hidden = false;
      return;
    }
    const current = ++generation, query = $('#lyricsSearch').value, group = $('#lyricsAlbum').value;
    $('#lyricsError').hidden = true; $('#lyricsRetry').hidden = true;
    root.setAttribute('aria-busy', 'true');
    if (catalog) { rows = api.normalize(query) ? api.metadataResults(catalog, query, group) : []; render(); }
    $('#lyricsStatus').textContent = api.normalize(query).length >= 2 ? '正在查找歌词…' : catalog ? '' : '正在读取歌曲资料…';
    try {
      const result = await client.search(query, group);
      if (current !== generation) return;
      catalog = result.catalog; rows = api.normalize(query) ? result.rows : [];
      if ($('#lyricsAlbum').options.length === 1) for (const name of catalog.groups) {
        const option = document.createElement('option'); option.value = name; option.textContent = name; $('#lyricsAlbum').append(option);
      }
      $('#lyricsError').textContent = result.lyricError ? '歌词暂时未加载，仍可按歌名查找。请重试。' : '';
      $('#lyricsError').hidden = !result.lyricError; $('#lyricsRetry').hidden = !result.lyricError;
      $('#lyricsStatus').textContent = '';
      render();
      if (!publicText && rows.some(track => track.lyricMatch && track.hasPublicText)) {
        try { publicText = await client.publicLines(); if (current === generation) render(); } catch { /* 歌名结果可继续使用。 */ }
      }
    } catch {
      if (current !== generation) return;
      $('#lyricsStatus').textContent = '';
      $('#lyricsError').textContent = '歌曲资料暂时未加载，请重试。'; $('#lyricsError').hidden = false; $('#lyricsRetry').hidden = false;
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
    timer = setTimeout(search, 180);
  });
  $('#lyricsSearch').addEventListener('compositionstart', () => { generation++; clearTimeout(timer); });
  $('#lyricsSearch').addEventListener('compositionend', () => { clearTimeout(timer); timer = setTimeout(search, 180); });
  $('#lyricsAlbum').addEventListener('change', () => { limit = 12; search(); });
  $('#lyricsClear').addEventListener('click', () => { $('#lyricsSearch').value = ''; limit = 12; search(); $('#lyricsSearch').focus(); });
  $('#lyricsRetry').addEventListener('click', search);
  $('#lyricsMore').addEventListener('click', () => { limit += 12; render(); });
  const engineScript = document.querySelector('script[src^="lyrics-search.js"]');
  if (engineScript) engineScript.addEventListener('load', () => { if (root.open) search(); });
  document.addEventListener('air:open-lyrics', open);
  if (document.body.dataset.openLyrics === 'true') open();
})();
