(() => {
  'use strict';
  const root = document.getElementById('messages');
  if (!root) return;
  const categories = [
    { id: 'music', title: '同频共振的音乐', description: '聊聊喜欢的作品、歌声，以及与音乐共鸣的故事' },
    { id: 'moments', title: '满怀期待的相遇', description: '从初次相遇到巡演现场，收藏每次见面，也期待下一次相逢' },
    { id: 'wishes', title: '关于你', description: '想对你说的心里话与温柔祝福' },
    { id: 'free', title: '系一只心愿气球', description: '把愿望、近况和此刻想说的话，轻轻系在一只气球上' },
    { id: 'artwork', title: '手写信与手绘', description: '上传一封亲笔写下的信，或一幅为他画的画', artwork: true },
    { id: 'voice', title: '语音留言', description: '留一段声音，把想对他说的话亲口说出来', voice: true }
  ];
  const $ = selector => root.querySelector(selector);
  const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const formatDate = value => value ? new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}) : '';
  const formatWallDate = value => value ? new Date(value).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric'}) : '';
  const wallRecords = new Map();
  const title = id => categories.find(c => c.id === id)?.title || '';
  let step = 'welcome', category = '', config = null, photo = null, previewPhoto = null, photoURL = '', imageBusy = false, submitting = false, imageGeneration = 0;
  let receiptDownloadURL = '';
  let requestKey = crypto.randomUUID(), nextOffset = null, wallGeneration = 0, initialized = false, widget = null, token = '';
  const prompts = {
    music: ['最喜欢 AIR 的哪首歌 / 哪几首歌？哪段旋律或歌词让你产生共鸣？', '他的音乐曾陪你度过怎样的时光，带给你哪些感受？', '希望他尝试哪些风格的音乐？'],
    moments: ['第一次见到 AIR，或走进他的现场，是在哪座城市、什么时候？', '哪一场巡演、哪首歌或哪段互动，让你至今难忘？', '下一次相遇，你最期待什么？有什么话想在见面时告诉他？'],
    wishes: ['对 AIR 的初印象和现印象？', '如果用一种颜色 / 一种动物 / 一个词来形容 AIR，会是什么？为什么？', '有什么祝福，想亲口对他说？'],
    free: ['不必围绕特定话题，也不用想好一个开头。', '如果能系一只心愿气球，你想把什么愿望或祝福送给 AIR？', '也可以分享近况、感受，或一直想对他说的一句话。'],
    artwork: [], voice: []
  };
  root.innerHTML = `
    <div class="letters-shell">
    <div data-letter-step="welcome">
      <div class="letter-hero">
        <div class="letter-welcome-copy"><span class="letter-kicker letter-identity">A LETTER TO AIR</span><h1>陪你千里又万里</h1><p>我们想把每一份真心的寄语与祝愿收集起来，送到艾热手中。文字、声音、手写信都可以，谢谢你把这份心意交给我们。</p><p class="letter-entry-hint">选择一种方式留下心意</p><div class="letter-entry-grid"><button class="letter-entry is-letter" id="letterStart"><span class="letter-entry-title"><span class="letter-entry-icon" aria-hidden="true">✎</span>写一封寄语 <span aria-hidden="true">↗</span></span><small>文字 · 图片 · 手写信与手绘</small></button><button class="letter-entry is-voice" id="letterStartVoice"><span class="letter-entry-title"><span class="letter-entry-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M6 11v1a6 6 0 0 0 12 0v-1M12 18v3M9 21h6"/></svg></span>录一段语音 <span class="letter-new">NEW</span><span aria-hidden="true">↗</span></span><small>最长 20 秒，亲口说给他听</small></button></div><div class="letter-browse-links"><button class="letter-link" id="letterBrowse">读大家的寄语 ↓</button><span aria-hidden="true">|</span><button class="letter-link" id="letterBrowseVoice">听大家的声音 ↓</button></div></div>
        <div class="letter-cover"><p class="letter-cover-label">歌迷寄语合集 · 封面</p><div class="letter-cover-stage"><img src="assets/letters/cover.png" width="1275" height="1800" alt="陪你千里又万里：一些想对你说的话，艾热的歌迷留言集封面" fetchpriority="high"></div><aside class="letter-featured-voice" aria-label="公开语音试听"><div class="letter-featured-heading"><strong id="letterFeaturedName">听听大家的声音</strong><span id="letterFeaturedCount"></span></div><div id="letterFeaturedPlayer"></div><p id="letterFeaturedStatus" role="status">正在寻找公开的声音…</p><div class="letter-featured-controls"><button type="button" class="letter-link" id="letterFeaturedPrevious" disabled aria-label="上一段语音">← 上一段</button><button type="button" class="letter-link" id="letterFeaturedRetry" hidden>重新加载</button><button type="button" class="letter-link" id="letterFeaturedNext" disabled aria-label="下一段语音">下一段 →</button></div></aside></div>
      </div>
      <section class="letter-wall" id="letterWall"><div class="letter-wall-heading"><div><span class="letter-kicker">LETTERS TOGETHER</span><h2>大家的寄语</h2><p>这里收录愿意公开、并已审核通过的寄语。</p></div><button class="letter-link" id="letterRefresh">刷新 ↻</button></div><div class="letter-wall-tabs" aria-label="寄语类型"><button class="letter-secondary" id="letterTextTab" aria-pressed="true">文字与图片</button><button class="letter-secondary" id="letterVoiceTab" aria-pressed="false">语音留言</button></div><div class="letter-grid" id="letterGrid"></div><p class="letter-empty" id="letterEmpty" role="status"></p><p class="letter-error" id="letterWallError" role="alert"></p><button class="letter-secondary" id="letterMore" hidden>再读一些 ↓</button></section>
    </div>
    <div class="letter-flow-card letter-choice-card" data-letter-step="category" hidden><div class="letter-step-heading"><span class="letter-kicker">第一步 · 选择表达方式</span><h2 tabindex="-1">你想用哪种方式把心意交给他？</h2><p>文字寄语再选一个章节；语音和手写信选好就能直接开始。</p></div><div class="letter-medium-grid"><button class="letter-medium" id="letterTextMode" aria-pressed="true"><span class="letter-entry-icon" aria-hidden="true">✎</span><strong>文字寄语</strong><small>选一个章节，写下想说的话</small></button><button class="letter-medium letter-category" data-category="voice" aria-pressed="false"><span class="letter-entry-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M6 11v1a6 6 0 0 0 12 0v-1M12 18v3M9 21h6"/></svg></span><span class="letter-new">NEW</span><strong>语音留言</strong><small>20 秒以内，亲口说给他听</small><span class="check" hidden></span></button><button class="letter-medium letter-category" data-category="artwork" aria-pressed="false"><span class="letter-entry-icon" aria-hidden="true">✐</span><strong>手写信与手绘</strong><small>上传亲笔信或为他画的画</small><span class="check" hidden></span></button></div><div id="letterChapterPicker"><p class="letter-chapter-divider">选择章节</p><div class="letter-category-list">${categories.filter(c=>!c.artwork&&!c.voice).map((c,i) => `<button class="letter-category" data-category="${c.id}" aria-pressed="false"><span class="number">0${i+1}</span><span><strong>${c.title}</strong><small>${c.description}</small></span><span class="check" hidden></span></button>`).join('')}</div></div><div class="letter-step-actions"><button class="letter-link" data-step="welcome">← 返回封面</button><button class="letter-primary" id="letterContinue" disabled>继续填写　 ↗</button></div></div>
    <div class="letter-flow-card" data-letter-step="write" hidden><div class="letter-step-heading"><span class="letter-kicker" id="letterWriteKicker">第二步 · 写下寄语</span><h2 tabindex="-1" id="letterWriteTitle">把心里的话告诉他</h2><p id="letterCategoryLabel"></p></div><form class="letter-form" id="letterForm"><fieldset id="letterFields">
      <div class="letter-field" id="letterNicknameField"><label id="letterNicknameLabel" for="letterNickname">昵称 <b>*</b></label><input id="letterNickname" type="text" autocomplete="nickname" required maxlength="60" placeholder="填写你的昵称" aria-describedby="letterNicknameHelp"><div class="letter-help" id="letterNicknameHelp">最多 30 字，可以使用网名。选择匿名展示时，昵称仅管理员可见。</div></div>
      <div class="letter-field" id="letterMessageField"><label id="letterMessageLabel" for="letterMessage">歌迷寄语 <b>*</b></label><div class="letter-prompts" id="letterPromptBox"><strong>还不知道从何说起？</strong><p>这些提示词也许能给你一些灵感，挑喜欢的话题写就好。</p><ul id="letterPrompts"></ul></div><textarea id="letterMessage" required placeholder="把想对他说的话写在这里……" aria-describedby="letterCount"></textarea><span class="letter-count" id="letterCount" aria-live="polite">0/1000 字</span></div>
      <div class="letter-field" id="letterPhotoField"><label id="letterPhotoLabel" for="letterPhoto">手写签名 <span class="letter-help">可选 · 1 张</span></label><div class="letter-upload"><div class="letter-upload-row"><span class="letter-upload-icon" aria-hidden="true">↥</span><div class="letter-upload-copy"><strong id="letterPhotoTitle">添加手写签名图片</strong><small id="letterPhotoHelp">支持 JPG / PNG / WebP；最多 0.5 MB，请裁剪后上传签名</small></div><button class="letter-pick" id="letterPickPhoto" type="button">选择图片</button><input id="letterPhoto" type="file" accept="image/jpeg,image/png,image/webp" hidden></div><img id="letterPhotoPreview" alt="已选择的图片" hidden><button class="letter-link" id="letterRemovePhoto" type="button" hidden>移除图片</button><p id="letterPhotoStatus" role="status"></p></div></div>
      <div class="letter-field" id="letterVoiceField" hidden><label id="letterVoiceLabel">语音留言 <b>*</b> <span class="letter-help">1 条</span></label><div class="letter-voice-studio" id="letterVoiceStudio" role="group" aria-labelledby="letterVoiceLabel" data-state="idle"><div class="letter-voice-heading"><span class="letter-voice-eyebrow">A VOICE TO AIR</span><strong>让心意，有声音</strong><p>把想说的话，留在这二十秒里。</p></div><div class="letter-voice-wave" aria-hidden="true">${[12,21,30,18,39,27,45,32,20,36,25,15,28,19,10].map((height,i)=>`<i style="--bar-height:${height}px;--bar-delay:${i*65}ms"></i>`).join('')}</div><output id="letterVoiceTimer" class="letter-voice-clock">00:00 / 00:20</output><div class="letter-voice-controls"><button class="letter-voice-record" id="letterVoiceRecord" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M6 11v1a6 6 0 0 0 12 0v-1M12 18v3M9 21h6"/></svg><span id="letterVoiceRecordLabel">开始录音</span></button><button class="letter-voice-stop" id="letterVoiceStop" type="button" hidden><span aria-hidden="true">■</span>结束录音</button></div><p id="letterVoiceStatus" class="letter-voice-status" role="status">准备好了，就按下录音键。</p><div class="letter-voice-playback"><audio id="letterVoicePreview" controls preload="metadata" hidden aria-label="试听你的语音留言"></audio><button class="letter-link" id="letterVoiceRemove" type="button" hidden>移除这段语音</button></div><div class="letter-voice-footer"><span>最长 20 秒 · 不超过 5 MB</span><button id="letterVoicePick" type="button" title="支持 MP3、M4A、WAV、WebM、OGG"><span aria-hidden="true">↥</span> 上传已有音频</button><input id="letterVoiceFile" type="file" accept="audio/*,.mp3,.m4a,.wav,.webm,.ogg" hidden aria-label="选择语音文件"></div></div></div>
      <div class="letter-sharing" aria-label="公开与署名设置"><label class="letter-toggle"><input id="letterPublic" type="checkbox" aria-describedby="letterVisibilityHelp"><span id="letterPublicLabel">将留言公开到平台</span></label><p class="letter-help" id="letterVisibilityHelp">允许管理员审核后公开留言和图片</p><div id="letterAnonymousChoice" hidden><label class="letter-toggle"><input id="letterUseAnonymous" type="checkbox"><span>匿名展示为「热气球」</span></label></div>
      <p class="letter-help" id="letterAnonymousHint" hidden>公开时署名为「热气球」，填写的昵称或 ID 仅管理员可见。</p>
      </div>
      <div class="letter-field" id="letterRegionField"><label for="letterRegionGroup">所在地 <span class="letter-help">可选</span></label><div class="letter-region-row"><select id="letterRegionGroup"><option value="">不填写所在地</option><option value="domestic">国内省份 / 地区</option><option value="overseas">海外国家 / 地区</option></select><div id="letterRegionDetails" hidden><input id="letterRegionSearch" type="search" list="letterRegionOptions" autocomplete="off" aria-label="选择或搜索所在地" aria-describedby="letterRegionResults" placeholder="选择或输入省份 / 地区"><datalist id="letterRegionOptions"></datalist><input id="letterRegion" type="hidden"></div></div><p id="letterRegionResults" class="letter-help" role="status" aria-live="polite"></p></div>
      <div class="letter-honeypot" aria-hidden="true"><label>Website<input id="letterWebsite" type="text" tabindex="-1" autocomplete="off"></label></div>
      </fieldset><div id="letterChallenge"></div><p class="letter-error" id="letterSubmitError" role="alert"></p><button class="letter-link" id="letterRetryChallenge" type="button" hidden>重新加载投稿服务 ↻</button><button type="submit" class="letter-primary" id="letterSubmit" disabled>提交寄语　 ↗</button><p class="letter-help">提交后由管理员审核，并遵循你选择的公开方式。请在提交前确认内容。</p></form><div class="letter-step-actions"><button class="letter-link" id="letterBackCategory" data-step="category">← 重新选择章节</button></div></div>
    <div data-letter-step="success" hidden><div class="letter-success"><h2 tabindex="-1" id="letterSuccessHeading">寄语提交成功</h2><p>你的心意已收下，正在等待管理员审核。</p><div class="letter-success-actions"><button class="letter-primary" id="letterVoiceAgain" hidden>继续选择章节</button><button class="letter-primary" id="letterOpenReceipt">查看我的信笺</button><button class="letter-secondary" id="letterReturnWall">返回寄语墙</button></div></div></div>
    <div class="letter-note" id="letterLocal" hidden>本地预览 · 投稿和审核仅保存在这台电脑，尚未发布到线上。</div>
    </div><dialog class="letter-lightbox" id="letterLightbox" aria-label="寄语照片"><button aria-label="关闭照片">×</button><img alt="寄语附图"><p class="letter-image-status" id="letterLightboxStatus" role="status"></p></dialog>
    <dialog class="letter-detail" id="letterDetail" aria-labelledby="letterDetailTitle"><button class="letter-dialog-close" id="letterDetailClose" aria-label="关闭寄语详情">×</button><h2 id="letterDetailTitle"></h2><div id="letterDetailMeta" class="letter-meta"></div><p id="letterDetailMessage"></p><img id="letterDetailPhoto" alt="这封寄语的照片" hidden><audio id="letterDetailVoice" controls preload="none" hidden aria-label="完整语音留言"></audio><p class="letter-image-status" id="letterDetailImageStatus" role="status"></p></dialog>
    <dialog class="letter-receipt-dialog" id="letterSuccessDialog" aria-labelledby="letterSuccessTitle"><button class="letter-dialog-close" id="letterCloseReceipt" aria-label="关闭成功提示">×</button><span class="letter-receipt-check" aria-hidden="true">✓</span><h2 id="letterSuccessTitle" tabindex="-1" autofocus>寄语提交成功</h2><p class="letter-receipt-intro">感谢你对艾热的爱。可右键或长按下方图片保存这封信笺。</p><img id="letterReceiptImage" alt="本次提交的寄语信笺"><p id="letterReceiptError" class="letter-error" role="status" hidden>寄语已提交成功，但信笺图片生成失败。你可以保存下面的文字，无需再次提交。</p><p id="letterReceiptFallback" hidden></p><a class="letter-secondary letter-download" id="letterDownload" download>下载信笺 JPG</a><div class="letter-receipt-actions"><button class="letter-secondary" id="letterWriteAgain">继续选择章节</button><button class="letter-primary" id="letterDone">返回寄语墙</button></div></dialog>`;

  let voiceConfig=null,voiceAttachment=null,wallKind='letters';
  const isVoice=()=>category==='voice';
  const isMedia=()=>isArtwork()||isVoice();
  voiceAttachment=window.AirLetterVoice?.mount(root,()=>{changed();refreshSubmit();});
  async function api(url, options) {
    const response = await fetch(url, { cache: 'no-store', ...options });
    if (!response.headers.get('content-type')?.includes('application/json')) throw Error('寄语服务暂未连接，请稍后再试。');
    const data = await response.json(); if (!response.ok) throw Error(data.error || '请求失败，请稍后重试。'); return data;
  }
  let configPromise = null, challengeBusy = false, challengeGeneration = 0;
  function normalizeConfig(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('投稿配置读取失败，请重试。');
    const required = data.turnstileRequired ?? (!data.local && !!data.siteKey);
    const siteKey = typeof data.siteKey === 'string' ? data.siteKey.trim() : '';
    if (typeof required !== 'boolean' || (required && !siteKey)) throw Error('投稿验证配置无效，请联系管理员检查 Turnstile 公钥。');
    return { ...data, available: data.available === true, turnstileRequired: required, siteKey: required ? siteKey : null };
  }
  function loadConfig() {
    if (!configPromise) configPromise = api('/api/config', { signal: AbortSignal.timeout(15000) })
      .then(normalizeConfig).then(value => (config = value)).finally(() => { configPromise = null; });
    return configPromise;
  }
  async function init() {
    if (initialized) return; initialized = true;
    window.AirFeaturedVoice?.mount(root);
    try { await loadConfig(); $('#letterLocal').hidden = !config.local; }
    catch { config = { available: false }; }
    await loadWall(true);
  }
  function setStep(value) {
    step = value;
    root.querySelectorAll('audio').forEach(audio=>audio.pause());
    if (value !== 'write') { voiceAttachment?.suspend(); challengeGeneration++; challengeBusy = false; }
    root.querySelectorAll('[data-letter-step]').forEach(el => el.hidden = el.dataset.letterStep !== value);
    window.scrollTo({ top: 0, behavior: 'instant' });
    $(`[data-letter-step="${value}"] h2`)?.focus({ preventScroll: true });
    if (value === 'welcome') loadWall(true);
    if (value === 'write') {
      updateFormKind();
      $('#letterCategoryLabel').textContent = `收录章节：${title(category)}`;
      $('#letterPrompts').innerHTML = prompts[category].map(text => `<li>${escape(text)}</li>`).join('');
      updateCount(); setupChallenge();
    }
  }
  const isArtwork = () => category === 'artwork';
  function updateFormKind() {
    const art=isArtwork(),voice=isVoice(),media=art||voice;
    $('#letterPhotoField').hidden=false;$('#letterPhoto').disabled=false;$('#letterVoiceField').hidden=!voice;
    if(voice){$('#letterPhotoField').before($('#letterMessageField'));$('#letterMessageField').before($('#letterVoiceField'));}
    else if(art) $('#letterMessageField').before($('#letterPhotoField'));
    else $('#letterPhotoField').before($('#letterMessageField'));
    $('#letterWriteKicker').textContent=voice?'第二步 · 留下声音':art?'第二步 · 上传作品':'第二步 · 写下寄语';
    $('#letterWriteTitle').textContent=voice?'把声音里的心意交给他':art?'把手写的心意交给他':'把心里的话告诉他';
    $('#letterNicknameLabel').innerHTML=media?'你的 ID <b>*</b>':'昵称 <b>*</b>';
    $('#letterNickname').placeholder=media?'填写你的 ID / 网名':'填写你的昵称';
    $('#letterNicknameHelp').textContent=media?'最多 30 字，可以填写社交平台 ID 或网名。匿名展示时，ID 仅管理员可见。':'最多 30 字，可以使用网名。选择匿名展示时，昵称仅管理员可见。';
    $('#letterRegionField').hidden=media;$('#letterRegion').disabled=media;
    $('#letterMessageLabel').innerHTML=media?'附言 <span class="letter-help">选填</span>':'歌迷寄语 <b>*</b>';
    $('#letterMessage').required=!media;$('#letterMessage').placeholder=voice?'可以补充这段声音背后的故事，也可以留空……':art?'可以介绍这封信或这幅画，也可以留空……':'把想对他说的话写在这里……';
    $('#letterPromptBox').hidden=media;
    $('#letterPhotoLabel').innerHTML=art?'作品图片 <b>*</b> <span class="letter-help">1 张</span>':'手写签名 <span class="letter-help">可选 · 1 张</span>';
    $('#letterPhotoTitle').textContent=art?'上传清晰、完整的手写信或手绘':'添加手写签名图片';
    $('#letterPhotoHelp').textContent=art?'支持 JPG / PNG / WebP；每次 1 张，最多 12 MB、4000 万像素。保留像素尺寸，生成清晰版与预览图':'支持 JPG / PNG / WebP；最多 0.5 MB，请裁剪后上传签名';
    $('#letterPublicLabel').textContent=voice?'将语音公开到平台':art?'将作品公开到平台':'将留言公开到平台';
    $('#letterSubmit').textContent=voice?'提交语音　 ↗':art?'提交作品　 ↗':'提交寄语　 ↗';
    updatePreferences();
  }
  function updateCount() {
    const count = Array.from($('#letterMessage').value.trim()).length;
    $('#letterCount').textContent = `${count}/1000 字`;
    $('#letterCount').classList.toggle('over-limit', count > 1000);
  }
  function changed() { requestKey = crypto.randomUUID(); updateCount(); }
  function needsChallenge() { return !isVoice() && config?.turnstileRequired === true; }
  function refreshSubmit() { $('#letterSubmit').disabled = imageBusy || submitting || challengeBusy || (isVoice()?(!voiceConfig?.available||!voiceAttachment?.data||voiceAttachment.busy):(!config?.available||(needsChallenge()&&!token))); }
  const nameMode = () => $('#letterPublic').checked && $('#letterUseAnonymous').checked ? 'anonymous' : 'nickname';
  const visibility = () => $('#letterPublic').checked ? 'public' : 'private';
  function updatePreferences() {
    const isPrivate = visibility() === 'private';
    if (isPrivate) $('#letterUseAnonymous').checked = false;
    $('#letterAnonymousChoice').hidden = isPrivate;
    $('#letterUseAnonymous').disabled = isPrivate;
    const anonymous = nameMode() === 'anonymous';
    $('#letterAnonymousHint').hidden = !anonymous;
    $('#letterVisibilityHelp').textContent = isVoice()?'允许管理员审核后公开语音、附言和手写签名。匿名仅隐藏署名，声音和签名仍可能透露你的身份。':'允许管理员审核后公开留言和图片';
  }
  let regionOptions=[];
  const commonCountries=['US','GB','AU','CA','JP','KR','SG','NZ','DE','FR','MY','RU'];
  function renderRegions() {
    const group=$('#letterRegionGroup').value, input=$('#letterRegionSearch');
    const overseas=group==='overseas', query=input.value.trim().toLocaleLowerCase();
    $('#letterRegionDetails').hidden=!group;
    $('#letterRegion').disabled=!group||isMedia();
    input.placeholder=overseas?'选择或搜索国家，如英国 / GB':'选择或输入省份 / 地区';
    const available=group?regionOptions.filter(row=>row.group===(overseas?'海外国家 / 地区':'国内省级地区')):[];
    const matching=available.filter(row=>query?row.label.toLocaleLowerCase().includes(query)||row.value.toLocaleLowerCase().includes(query):!overseas||commonCountries.includes(row.value));
    $('#letterRegionOptions').innerHTML=matching.slice(0,34).map(row=>`<option value="${escape(row.label)}">${overseas?escape(row.value):''}</option>`).join('');
    const exact=available.find(row=>row.label.toLocaleLowerCase()===query||row.value.toLocaleLowerCase()===query);
    $('#letterRegion').value=exact?.value||'';
    $('#letterRegionResults').textContent=query&&!exact&&!matching.length?'没有匹配地区，请重新选择或留空。':'';
  }
  function updateRegions(settings) {
    regionOptions=settings.regions||[];
    const selected=regionOptions.find(row=>row.value===$('#letterRegion').value);
    if(selected){$('#letterRegionGroup').value=selected.group==='国内省级地区'?'domestic':'overseas';$('#letterRegionSearch').value=selected.label;}
    renderRegions();
  }
  $('#letterRegionGroup').onchange=()=>{$('#letterRegionSearch').value='';renderRegions();changed();};
  $('#letterRegionSearch').oninput=()=>{renderRegions();changed();};
  $('#letterRegionSearch').onchange=()=>{renderRegions();changed();};
  function validate() {
    const count = Array.from($('#letterMessage').value.trim()).length, name = Array.from($('#letterNickname').value.trim()).length;
    if (!name || name > 30) throw Error(isMedia()?'ID 请填写 1～30 字。':'昵称请填写 1～30 字。');
    if ((!isMedia() && !count) || count > 1000) throw Error(isMedia()?'附言最多填写 1000 字。':'寄语请填写 1～1000 字。');
    if (!category) throw Error('请先选择章节。');
    if (!isMedia() && $('#letterRegionGroup').value && $('#letterRegionSearch').value.trim() && !$('#letterRegion').value) throw Error('请从建议中选择完整的所在地，或将所在地留空。');
    if(isVoice()&&(!voiceAttachment?.data||voiceAttachment.busy))throw Error('请先录制或上传一条语音，试听后再提交。');
    if (imageBusy) throw Error('照片正在处理，请稍等。');
    if (isArtwork() && !photo) throw Error('请上传一张手写信或手绘图片。');
    if (!isArtwork() && photo?.size>0.5*1024*1024) throw Error('手写签名不能超过 0.5 MB，请裁剪后再上传。');
  }
  $('#letterWriteAgain').onclick = () => { $('#letterSuccessDialog').close(); setStep('category'); };
  $('#letterPickPhoto').onclick = () => $('#letterPhoto').click();
  $('#letterRetryChallenge').onclick = () => setupChallenge();
  function chooseCategory(id){const button=Array.from(root.querySelectorAll('.letter-category')).find(b=>b.dataset.category===id);button?.onclick();}
  $('#letterStart').onclick = () => {chooseCategory(isMedia()||!category?'music':category);setStep('category');};
  $('#letterTextMode').onclick=()=>chooseCategory('music');
  $('#letterStartVoice').onclick=()=>chooseCategory('voice');
  function browse(kind){wallKind=kind;loadWall(true);$('#letterWall').scrollIntoView({behavior:'smooth'});}
  $('#letterBrowse').onclick = () => browse('letters');
  $('#letterBrowseVoice').onclick = () => browse('voice');
  root.querySelectorAll('[data-step]').forEach(button => button.onclick = () => { if (!submitting) setStep(button.dataset.step); });
  root.querySelectorAll('.letter-category').forEach(button => button.onclick = () => {
    if(category!==button.dataset.category)voiceAttachment?.clear();
    if(category!==button.dataset.category&&(isMedia()||['artwork','voice'].includes(button.dataset.category))){imageGeneration++;imageBusy=false;clearPhoto();$('#letterPhoto').value='';refreshSubmit();}
    category = button.dataset.category; changed();
    root.querySelectorAll('.letter-category').forEach(b => { const selected = b === button; b.setAttribute('aria-pressed', String(selected)); b.querySelector('.check').textContent = selected ? '✓ 已选择' : '选择此章节'; });
    $('#letterContinue').disabled = false;
    $('#letterTextMode').setAttribute('aria-pressed',String(!isMedia()));
    $('#letterChapterPicker').hidden=isMedia();
    if(isMedia())setStep('write');
  });
  $('#letterContinue').onclick = () => setStep('write');
  root.querySelectorAll('#letterPublic,#letterUseAnonymous').forEach(input => input.onchange = () => { updatePreferences(); changed(); });
  updatePreferences();
  $('#letterNickname').oninput = changed; $('#letterMessage').oninput = changed;
  function clearPhoto() {
    if (photoURL) URL.revokeObjectURL(photoURL); photo = null; previewPhoto = null; photoURL = '';
    $('#letterPhotoPreview').hidden = true; $('#letterPhotoPreview').removeAttribute('src');
    $('#letterRemovePhoto').hidden = true; $('#letterPhotoStatus').textContent = ''; changed();
  }
  $('#letterRemovePhoto').onclick = () => { imageGeneration++; clearPhoto(); $('#letterPhoto').value = ''; };
  $('#letterPhoto').onchange = async () => {
    const file = $('#letterPhoto').files[0], generation = ++imageGeneration;
    clearPhoto(); imageBusy = false; refreshSubmit(); if (!file) return;
    imageBusy = true; refreshSubmit(); $('#letterPhotoStatus').textContent = '正在准备清晰版与预览图…';
    let image, inputURL;
    try {
      if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('请使用 JPG、PNG 或 WebP 图片。');
      const artwork=isArtwork();
      if (file.size > (artwork?12:0.5) * 1024 * 1024) throw Error(artwork?'作品图片不能超过 12 MB，请先缩小后再选择。':'手写签名不能超过 0.5 MB，请裁剪后再上传。');
      inputURL = URL.createObjectURL(file); image = new Image(); image.src = inputURL; await image.decode();
      if (image.naturalWidth * image.naturalHeight > 40000000) throw Error('照片尺寸过大，请先缩小后再选择。');
      async function encodeImage(maxEdge,maxBytes,qualities) {
        const ratio=Math.min(1,maxEdge/Math.max(image.naturalWidth,image.naturalHeight));
        const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
        const ctx=canvas.getContext('2d');if(!ctx)throw Error('当前浏览器无法处理图片，请更换浏览器重试。');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
        try {for(const quality of qualities){const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(blob&&blob.size<=maxBytes)return blob;}}
        finally {canvas.width=0;canvas.height=0;}
        throw Error('图片内容较大，无法在保留清晰度的情况下保存，请稍微缩小后重试。');
      }
      // Preserve source pixel dimensions for printing; re-encoding removes source metadata.
      const high=await encodeImage(Infinity,(artwork?8:0.5)*1024*1024,[.96,.92,.88]);
      const preview=await encodeImage(900,256*1024,[.82,.72,.6,.45]);
      if (generation !== imageGeneration) return;
      photo = high; previewPhoto=preview; photoURL = URL.createObjectURL(preview);
      $('#letterPhotoPreview').src = photoURL; $('#letterPhotoPreview').hidden = false; $('#letterRemovePhoto').hidden = false;
      $('#letterPhotoStatus').textContent = `已准备好 · 清晰版 ${image.naturalWidth} × ${image.naturalHeight}，${(high.size/1024/1024).toFixed(2)} MB · 预览 ${Math.ceil(preview.size/1024)} KB`; changed();
    } catch(e) { if (generation === imageGeneration) { $('#letterPhotoStatus').textContent = e.message || '无法读取照片，请换一张重试。'; $('#letterPhoto').value = ''; } }
    finally { if (inputURL) URL.revokeObjectURL(inputURL); if (generation === imageGeneration) { imageBusy = false; refreshSubmit(); } }
  };
  let challengePromise;
  function loadTurnstile() {
    if (window.turnstile?.render) return Promise.resolve();
    if (!challengePromise) {
      challengePromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        const fail = () => { clearTimeout(timer); script.remove(); reject(Error('验证组件加载失败，请检查网络后重试。')); };
        const timer = setTimeout(fail, 15000);
        window.airLettersTurnstileReady = () => { clearTimeout(timer); resolve(); };
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=airLettersTurnstileReady&render=explicit';
        script.async = true; script.onerror = fail; document.head.append(script);
      }).catch(error => { challengePromise = null; throw error; });
    }
    return challengePromise;
  }
  async function setupChallenge() {
    const generation = ++challengeGeneration;
    const current = () => generation === challengeGeneration && step === 'write';
    challengeBusy = true; token = ''; refreshSubmit();
    $('#letterSubmitError').textContent = ''; $('#letterRetryChallenge').hidden = true;
    if (widget !== null) { window.turnstile?.remove(widget); widget = null; }
    try {
      // Refresh when entering the form so changes to optional verification take effect.
      if(isVoice()){
        if(!voiceAttachment)throw Error('录音组件未加载，请刷新页面重试。');
        const settings=await api('/api/voice/config',{signal:AbortSignal.timeout(15000)});
        if(!current())return;
        voiceConfig=settings;
        if(!settings.available)throw Error('语音投稿暂未开放，可以先录音试听；稍后点击重新加载。');
        return;
      }
      const settings = await loadConfig();
      if (!current()) return;
      updateRegions(settings);
      if (!settings.available) throw Error('投稿服务暂未开放，请稍后再来。');
      // Never load or render Turnstile with a null/object sitekey when verification is off.
      if (!settings.turnstileRequired) return;
      await loadTurnstile();
      if (!current()) return;
      widget = window.turnstile.render($('#letterChallenge'), {
        sitekey: settings.siteKey, action: 'letter',
        callback: value => { if (current()) { token = value; refreshSubmit(); } },
        'expired-callback': () => { if (current()) { token = ''; refreshSubmit(); } },
        'error-callback': () => {
          if (!current()) return;
          token = ''; refreshSubmit();
          $('#letterSubmitError').textContent = '验证失败，请点击下方重新加载验证。';
          $('#letterRetryChallenge').hidden = false;
        }
      });
    } catch(e) {
      if (current()) {
        if(isVoice())voiceConfig=null;else config = null;
        $('#letterSubmitError').textContent = e.name === 'TimeoutError' ? '投稿配置加载超时，请重试。' : e.message;
        $('#letterRetryChallenge').hidden = false;
      }
    } finally {
      if (current()) { challengeBusy = false; refreshSubmit(); }
    }
  }
  $('#letterForm').onsubmit = async event => {
    event.preventDefault();
    if (submitting) return;
    $('#letterSubmitError').textContent = '';
    try {
      validate();
      if (challengeBusy) throw Error('投稿配置正在加载，请稍等。');
      if (!(isVoice()?voiceConfig:config)?.available) throw Error('投稿服务暂未开放，请稍后再来。');
      if (needsChallenge() && !token) throw Error('请先完成人机验证。');
      submitting = true; refreshSubmit(); $('#letterFields').disabled = true; $('#letterBackCategory').disabled = true; $('#letterSubmit').textContent = '正在寄出…';
      const body = new FormData();
      for (const [key,value] of Object.entries({ nickname: $('#letterNickname').value.trim(), nameMode: nameMode(), region: isMedia() ? '' : $('#letterRegion').value, visibility: visibility(), message: $('#letterMessage').value.trim(), category, requestKey, turnstile:token, website:$('#letterWebsite').value })) body.append(key,value);
      if (isVoice()){body.append('audio',voiceAttachment.data.blob,'recording');body.append('durationMs',String(voiceAttachment.data.durationMs));if(photo)body.append('signature',photo,'signature.jpg');}
      if (!isVoice()&&photo) body.append('image',photo,'photo.jpg');
      if (!isVoice()&&previewPhoto) body.append('preview',previewPhoto,'preview.jpg');
      const result = await api(isVoice()?'/api/voice/messages':'/api/letters', { method:'POST',headers:isVoice()?{'X-Air-Voice':'1'}:{},body,signal:AbortSignal.timeout(120000) });
      $('#letterSuccessHeading').textContent=$('#letterSuccessTitle').textContent=isVoice()?'语音提交成功':isArtwork()?'作品提交成功':'寄语提交成功';

      $('#letterOpenReceipt').hidden=isVoice();$('#letterVoiceAgain').hidden=!isVoice();
      if(!isVoice())createReceipt({ id: result.id, nickname: nameMode() === 'anonymous' ? '热气球' : $('#letterNickname').value.trim(), message: $('#letterMessage').value.trim(), category: title(category), created_at: result.created_at, region: isArtwork() ? '' : (config.regions || []).find(row=>row.value===$('#letterRegion').value)?.label || '' });
      setStep('success');
      if (!isVoice()&&location.hash.split('/')[0] === '#messages') openReceipt();
      $('#letterForm').reset(); updatePreferences(); clearPhoto(); voiceAttachment?.clear(); requestKey = crypto.randomUUID();
    } catch(e) { $('#letterSubmitError').textContent = e.name === 'TimeoutError' ? '网络超时，可再次点击提交；相同内容不会重复保存。' : e.message; if (widget !== null) { token = ''; window.turnstile.reset(widget); } }
    finally { submitting = false; refreshSubmit(); $('#letterFields').disabled = false; $('#letterBackCategory').disabled = false; $('#letterSubmit').textContent = isVoice()?'提交语音　 ↗':isArtwork() ? '提交作品　 ↗' : '提交寄语　 ↗'; }
  };
  function returnToWall() {
    if ($('#letterSuccessDialog').open) $('#letterSuccessDialog').close();
    if(isVoice())wallKind='voice';
    setStep('welcome');
    $('#letterWall').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  $('#letterVoiceAgain').onclick=()=>setStep('category');
  $('#letterDone').onclick = returnToWall;
  $('#letterReturnWall').onclick = returnToWall;
  function openReceipt() { $('#letterSuccessDialog').showModal(); $('#letterSuccessDialog').scrollTop = 0; $('#letterSuccessTitle').focus({ preventScroll: true }); }
  $('#letterOpenReceipt').onclick = openReceipt;
  $('#letterCloseReceipt').onclick = () => $('#letterSuccessDialog').close();
  function createReceipt(data) {
    const picture = $('#letterReceiptImage'), download = $('#letterDownload');
    if (receiptDownloadURL) URL.revokeObjectURL(receiptDownloadURL); receiptDownloadURL = '';
    picture.hidden = true; picture.removeAttribute('src'); download.hidden = true; download.removeAttribute('href');
    $('#letterReceiptError').hidden = true; $('#letterReceiptFallback').hidden = true;
    $('#letterReceiptFallback').textContent = `${data.category}\n${data.nickname}\n\n${data.message}`;
    try {
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
      if (!ctx) throw Error('Canvas unavailable');
      const font = '"PingFang SC", "Microsoft YaHei", sans-serif';
      function lines(text, size) {
        ctx.font = `${size}px ${font}`;
        const result = [];
        for (const paragraph of text.split(/\r?\n/)) {
          let line = '';
          for (const char of Array.from(paragraph)) {
            if (line && ctx.measureText(line + char).width > 780) { result.push(line); line = ''; }
            line += char;
          }
          result.push(line);
        }
        return result;
      }
      const nameLines = lines(data.nickname, 34), messageLines = lines(data.message, 28);
      const attachment = $('#letterPhotoPreview');
      const hasPhoto = !!photo && attachment.complete && attachment.naturalWidth > 0;
      const ratio = hasPhoto ? Math.min(780 / attachment.naturalWidth, 360 / attachment.naturalHeight, 1) : 0;
      const photoHeight = hasPhoto ? attachment.naturalHeight * ratio : 0;
      const dividerY = 350 + nameLines.length * 46;
      const messageY = dividerY + 65;
      const photoY = messageY + messageLines.length * 46 + 25;
      canvas.width = 1000; canvas.height = Math.max(700, photoY + (hasPhoto ? photoHeight + 40 : 0) + 110);
      ctx.fillStyle = '#eef8fc'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = '#c1dce9'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, 998, canvas.height - 2); ctx.strokeRect(35, 35, 930, canvas.height - 70);
      ctx.textBaseline = 'top'; ctx.textAlign = 'center'; ctx.fillStyle = '#477f9a'; ctx.font = '16px Georgia, serif'; ctx.fillText('A LETTER TO AIR', 500, 105);
      ctx.fillStyle = '#294f62'; ctx.font = `40px ${font}`; ctx.fillText('陪你千里又万里', 500, 155);
      ctx.strokeStyle = '#8eb9d4'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(420, 225); ctx.lineTo(580, 225); ctx.stroke();
      ctx.textAlign = 'left'; ctx.fillStyle = '#477f9a'; ctx.font = `18px ${font}`; ctx.fillText(data.category, 110, 285);
      ctx.fillStyle='#587887';ctx.font=`17px ${font}`;ctx.fillText([formatDate(data.created_at),data.region?`所在地：${data.region}`:''].filter(Boolean).join(' · '),110,320);
      ctx.fillStyle = '#294f62'; ctx.font = `34px ${font}`; nameLines.forEach((line, i) => ctx.fillText(line, 110, 365 + i * 46));
      ctx.beginPath(); ctx.moveTo(110, dividerY + 20); ctx.lineTo(890, dividerY + 20); ctx.stroke();
      ctx.font = `28px ${font}`; messageLines.forEach((line, i) => ctx.fillText(line, 110, messageY + i * 46));
      if (hasPhoto) ctx.drawImage(attachment, (1000 - attachment.naturalWidth * ratio) / 2, photoY, attachment.naturalWidth * ratio, photoHeight);
      ctx.textAlign = 'center'; ctx.fillStyle = '#587887'; ctx.font = `17px ${font}`; ctx.fillText('感谢你把这份心意交给我们', 500, canvas.height - 85);
      const url = canvas.toDataURL('image/jpeg', .93);
      picture.src = url; picture.alt = `${data.nickname}的信笺：${data.message}`; picture.hidden = false;
      const bytes = Uint8Array.from(atob(url.split(',')[1]), char => char.charCodeAt(0));
      receiptDownloadURL = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
      download.href = receiptDownloadURL; download.download = `寄语信笺-${data.id.slice(0, 8)}.jpg`; download.hidden = false;
    } catch {
      $('#letterReceiptError').hidden = false; $('#letterReceiptFallback').hidden = false;
    }
  }
  async function loadWall(reset) {
    $('#letterTextTab').setAttribute('aria-pressed',String(wallKind==='letters'));$('#letterVoiceTab').setAttribute('aria-pressed',String(wallKind==='voice'));
    const generation = ++wallGeneration, offset = reset ? 0 : nextOffset;
    if (offset === null) return;
    if (reset) {root.querySelectorAll('#letterGrid audio').forEach(a=>a.pause());$('#letterGrid').replaceChildren();wallRecords.clear();}
    $('#letterEmpty').textContent = '正在读取寄语…'; $('#letterWallError').textContent = ''; $('#letterMore').disabled = true;
    try {
      const data = await api(wallKind==='voice'?`/api/voice/messages?offset=${offset}`:`/api/letters?offset=${offset}`);
      if (generation !== wallGeneration) return;
      let priorityImages=0;
      const rows=wallKind==='voice'?data.rows.map(row=>({...row,category:'voice',imageUrl:row.signatureUrl,fullImageUrl:row.signatureUrl})):data.letters;
      for (const row of rows) {
        const article = document.createElement('article'); article.className = 'letter-card'+(row.category==='artwork'?' letter-artwork-card':'');
        wallRecords.set(row.id,row);
        article.innerHTML = `<p class="letter-card-chapter">${escape(title(row.category))}</p>${row.message?`<p class="letter-excerpt">${escape(row.message)}</p>`:""}${row.audioUrl?`<audio controls preload="none" src="${escape(row.audioUrl)}" aria-label="${escape(row.nickname)}的语音留言"></audio>`:''}${row.imageUrl ? `<button class="letter-photo-button" data-photo="${escape(row.fullImageUrl||row.imageUrl)}" aria-label="放大 ${escape(row.nickname)} 的照片"><span class="letter-image-frame ${row.category==='artwork'?'is-artwork':'is-signature'}"><img src="${escape(row.imageUrl)}" alt="${escape(row.nickname)} 的照片" loading="${reset&&priorityImages++<2?'eager':'lazy'}" decoding="async"></span></button>` : ''}<footer><span>From. ${escape(row.nickname)}</span><span class="letter-meta"><time datetime="${escape(row.created_at)}">${formatWallDate(row.created_at)}</time></span></footer><button class="letter-link letter-read" data-letter="${escape(row.id)}">${row.category==='voice'?'查看语音与附言':row.category==='artwork'?'放大查看作品':'阅读完整寄语'} ↗</button>`;
        $('#letterGrid').append(article);if(row.audioUrl)window.AirVoicePlayer?.mount(article.querySelector('audio'),row.duration_ms);window.AirLetterImages?.observe(article);
      }
      $('#letterEmpty').textContent = (wallKind==='voice'?(offset+rows.length):data.total) ? '' : wallKind==='voice'?'还没有公开语音。你可以先留下自己的声音。':'还没有公开寄语。你可以先写下自己的心意。';
      nextOffset = data.nextOffset; $('#letterMore').hidden = nextOffset === null;
    } catch(e) { if (generation === wallGeneration) { $('#letterEmpty').textContent = ''; $('#letterWallError').textContent = e.message; $('#letterMore').hidden = true; } }
    finally { if (generation === wallGeneration) $('#letterMore').disabled = false; }
  }
  $('#letterTextTab').onclick=()=>{wallKind='letters';loadWall(true);};
  $('#letterVoiceTab').onclick=()=>{wallKind='voice';loadWall(true);};
  root.addEventListener('play',event=>{if(event.target.tagName==='AUDIO')root.querySelectorAll('audio').forEach(a=>{if(a!==event.target)a.pause();});},true);
  $('#letterRefresh').onclick = () => loadWall(true); $('#letterMore').onclick = () => loadWall(false);
  $('#letterDetail').onclose=()=>{$('#letterDetailVoice').pause();$('#letterDetailVoice').removeAttribute('src');window.AirLetterImages?.clear($('#letterDetailPhoto'),$('#letterDetailImageStatus'));};
  $('#letterLightbox').onclose=()=>window.AirLetterImages?.clear($('#letterLightbox img'),$('#letterLightboxStatus'));
  $('#letterDetailClose').onclick=()=>$('#letterDetail').close();
  $('#letterDetail').onclick=event=>{
    const dialog=$('#letterDetail');
    if(event.target!==dialog)return;
    const rect=dialog.getBoundingClientRect();
    if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();
  };
  $('#letterGrid').onclick = event => {
    const detail=event.target.closest('[data-letter]');
    if(detail){const row=wallRecords.get(detail.dataset.letter);if(!row)return;const audio=$('#letterDetailVoice');audio.pause();audio.hidden=!row.audioUrl;if(row.audioUrl)audio.src=row.audioUrl;else audio.removeAttribute('src');window.AirVoicePlayer?.mount(audio,row.duration_ms);$('#letterDetailTitle').textContent=`来自 ${row.nickname} 的${row.category==='artwork'?'作品':'寄语'}`;$('#letterDetailMeta').textContent=formatWallDate(row.created_at);$('#letterDetailMessage').textContent=row.message;$('#letterDetailMessage').hidden=!row.message;const img=$('#letterDetailPhoto');img.hidden=!row.imageUrl;if(row.imageUrl)window.AirLetterImages.show(img,row.imageUrl,row.fullImageUrl,$('#letterDetailImageStatus'));else window.AirLetterImages.clear(img,$('#letterDetailImageStatus'));$('#letterDetail').showModal();return;}
    const button = event.target.closest('[data-photo]'); if (!button) return; window.AirLetterImages.show($('#letterLightbox img'),button.querySelector('img').src,button.dataset.photo,$('#letterLightboxStatus')); $('#letterLightbox').showModal(); };
  $('#letterLightbox button').onclick = () => $('#letterLightbox').close();
  $('#letterLightbox').onclick = event => { if (event.target === $('#letterLightbox')) $('#letterLightbox').close(); };
  const onRoute = () => { if (location.hash.split('/')[0] === '#messages') {init();if(location.hash==='#messages/voice'&&step==='welcome'){chooseCategory('voice');}} else { voiceAttachment?.suspend();root.querySelectorAll('audio').forEach(a=>a.pause()); if ($('#letterDetail').open) $('#letterDetail').close(); if ($('#letterLightbox').open) $('#letterLightbox').close(); if ($('#letterSuccessDialog').open) $('#letterSuccessDialog').close(); } };
  window.addEventListener('hashchange', onRoute); onRoute();
})();
