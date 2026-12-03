(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./vendor/opencc-t2cn-1.4.2.js'));
  else global.AirLyricsSearch = factory(global.OpenCC);
})(globalThis, function (OpenCC) {
  'use strict';
  const DATA_VERSION = '';
  const convert = OpenCC.Converter({from:'tw',to:'cn'});
  const toSimplified = value => convert(String(value ?? ''));
  const baseNormalize = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const normalize = value => baseNormalize(toSimplified(String(value ?? '').normalize('NFKC')));
  const safeLink = value => { try { const url = new URL(value); return url.protocol === 'https:' ? url.href : null; } catch { return null; } };
  const metadataKeys = new WeakMap();
  const matches = (track, query) => {
    if (!metadataKeys.has(track)) metadataKeys.set(track, [track.title, ...(track.aliases || []), track.album, track.year, ...track.artists].map(normalize));
    return metadataKeys.get(track).some(value => value.includes(query));
  };
  function inScope(track, scope) {
    if (scope === 'all') return true;
    if (scope === 'unknown-year') return track.year === null;
    return /^\d{4}$/.test(String(scope)) ? track.year === Number(scope) : track.group === scope;
  }
  const rank = (a, b, key) => Number(normalize(b.title) === key) - Number(normalize(a.title) === key) || Number(Boolean(b.lyricMatch)) - Number(Boolean(a.lyricMatch)) || (b.year || 0) - (a.year || 0);
  function metadataResults(catalog, query = '', group = 'all') {
    const key = normalize(query);
    return catalog.tracks.filter(track => inScope(track, group) && (!key || matches(track, key)))
      .map(track => ({ ...track, lyricMatch: false })).sort((a,b)=>rank(a,b,key));
  }
  function createClient(options = {}) {
    const loadJson = options.loadJson || (async path => {
      const response = await fetch(path);
      if (!response.ok) throw Error('歌词检索资料暂时未加载，请重试。');
      return response.json();
    });
    const base = options.base || 'lyrics-data/';
    let catalogPromise = null, textPromise = null, datasetPromise = null;
    const lineKeys = new Map();
    function dataset() {
      if (!datasetPromise) datasetPromise = loadJson(base + 'search.json' + (DATA_VERSION ? '?v=' + DATA_VERSION : '')).then(data => {
        if (data.schemaVersion !== 1 || !data.catalog || data.version !== data.catalog.version || !data.texts) throw Error('歌曲资料暂时不可用，请重试。');
        if (!Array.isArray(data.catalog.tracks) || !/^[a-f0-9]{16}$/.test(data.version)) throw Error('歌曲资料格式异常。');
        for (const track of data.catalog.tracks) if (track.hasPublicText && (!Array.isArray(data.texts[track.id]) || !data.texts[track.id].every(line => typeof line === 'string'))) throw Error('歌词文本不完整。');
        return data;
      });
      return datasetPromise;
    }
    async function catalog() {
      if (!catalogPromise) catalogPromise = dataset().then(data => data.catalog).catch(() => loadJson(base + 'catalog.json')).then(data => {
        if (data.schemaVersion !== 1 || !/^[a-f0-9]{16}$/.test(data.version) || !Array.isArray(data.tracks)) throw Error('歌曲资料暂时不可用，请重试。');
        return data;
      }).catch(error => { catalogPromise = null; throw error; });
      return catalogPromise;
    }
    async function search(query, group = 'all') {
      const data = await catalog(), key = normalize(query);
      const metadata = metadataResults(data, query, group);
      if (!key) return { catalog: data, rows: metadata, lyricError: null };
      let texts;
      try {
        texts = await publicLines();
      } catch (error) {
        return { catalog: data, rows: metadata, lyricError: error.message || '歌词检索暂时不可用，可先按歌名查找。' };
      }
      const rows = [];
      for (const track of data.tracks) {
        if (!inScope(track, group)) continue;
        if (!lineKeys.has(track.id)) lineKeys.set(track.id, [...new Set(texts[track.id] || [])].map(text => ({text, key:normalize(text)})));
        const matchingLines = [];
        for (const line of lineKeys.get(track.id)) if (line.key.includes(key)) {
          matchingLines.push(line.text);
          if (matchingLines.length === 2) break;
        }
        if (matchingLines.length || matches(track, key)) rows.push({...track, lyricMatch:matchingLines.length > 0, matchingLines});
      }
      rows.sort((a,b)=>rank(a,b,key));
      return { catalog:data, rows, lyricError:null };
    }
    async function publicLines() {
      const data = await catalog();
      if (!textPromise) textPromise = dataset().then(snapshot => ({version:snapshot.version,tracks:snapshot.texts})).catch(() => loadJson(base + 'user-text.json?v=' + data.version)).then(text => {
        if (text.version !== data.version) throw Error('歌词文本版本不一致');
        if (!text.tracks || data.tracks.some(track => track.hasLyrics && (!Array.isArray(text.tracks[track.id]) || !text.tracks[track.id].every(line => typeof line === 'string')))) throw Error('歌词文本不完整，请重试。');
        return text.tracks;
      }).catch(error => { textPromise = null; throw error; });
      return textPromise;
    }
    async function prepare() {
      const data = await catalog(), texts = await publicLines();
      for (const track of data.tracks) {
        matches(track, '');
        if (!lineKeys.has(track.id)) lineKeys.set(track.id, [...new Set(texts[track.id] || [])].map(text => ({text, key:normalize(text)})));
      }
      return data;
    }
    return { catalog, search, publicLines, prepare };
  }
  function highlight(text, query) {
    const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const key = normalize(query);
    if (!key) return escape(text);
    const chars = [...text], normalized = [], origins = [];
    for (let i = 0; i < chars.length; i++) for (const value of baseNormalize(chars[i])) { normalized.push(value); origins.push(i); }
    const haystack = normalize(text), offset = haystack.indexOf(key);
    // 简繁转换保留码点数时按原字符定位；长度变化时保留原文，避免高亮错位。
    if ([...haystack].length !== normalized.length) return escape(text);
    if (offset < 0) return escape(text);
    // 归一化后的 offset 为 UTF-16 下标；转换回码点以保持罕见汉字的边界。
    const start = [...haystack.slice(0, offset)].length, end = start + [...key].length - 1;
    const from = origins[start], to = origins[end] + 1;
    return escape(chars.slice(0, from).join('')) + '<mark>' + escape(chars.slice(from, to).join('')) + '</mark>' + escape(chars.slice(to).join(''));
  }
  return { toSimplified, normalize, safeLink, metadataResults, createClient, highlight };
});
