(() => {
  const root = document.querySelector('#fp-content');
  const $ = s=>root.querySelector(s);
  const count = e=>Object.keys(e.stars).length;
  const complete = e=>count(e)===e.total;
  const esc = text=>String(text).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
  let version = 0;
  function login(records) {
    const n = records.reduce((sum,e)=>sum+count(e),0);
    const available=records.filter(e=>e.open || count(e));
    const browse=available.length===1
      ? `<a href="${esc(available[0].path)}">${n?'回到打卡页':'查看打卡活动'} ↗</a>`
      : available.map(e=>`<a href="${esc(e.path)}">${esc(e.title)} ↗</a>`).join('');
    root.innerHTML = `<div class="fp-welcome">
        ${n?`<p class="fp-merge">已点亮 ${n} 颗星，登录后会并入你的足迹。</p>`:''}
        <form id="fan-form">
          <div class="fp-row"><label for="fan-id">私密 ID</label><span><button type="button" class="fp-link" id="fan-random">随机生成</button><button type="button" class="fp-link" id="fan-copy" hidden>复制 ID</button></span></div>
          <div class="fp-field"><input type="password" id="fan-id" required autocapitalize="none" spellcheck="false" aria-describedby="fan-help"><button type="button" id="fan-show">显示</button></div>
          <p id="fan-help"></p>
          <div id="fan-name-field" hidden>
            <label for="fan-name">用户名（选填，可修改）</label>
            <div class="fp-field"><input id="fan-name" autocomplete="off" placeholder="留空自动生成，最多 24 个字符"></div>
          </div>
          <label class="fp-ack" hidden><input type="checkbox" id="fan-ack">我已保存 ID，知道丢失后无法找回</label>
          <p class="fp-error" role="alert"></p>
          <button class="fp-primary" id="fan-enter" type="submit"></button>
          <div class="fp-switch"><button type="button" data-action="register">第一次来？创建 ID</button><button type="button" data-action="login" hidden>已有 ID？登录</button></div>
        </form>
    </div><div class="fp-browse">${browse}</div>`;
    const input = $('#fan-id'), show = $('#fan-show'), ack = $('#fan-ack');
    const submit = $('#fan-enter'), error = $('.fp-error');
    let mode;
    function reveal(on) {
      input.type = on?'text':'password';
      show.textContent=on?'隐藏':'显示';
    }
    function switchMode(action) {
      mode=action;
      const create=mode==='register';
      root.querySelectorAll('[data-action]').forEach(b=>{ b.hidden=b.dataset.action===mode; });
      ack.checked=false; ack.required=create;
      $('.fp-ack').hidden=!create;
      $('#fan-name-field').hidden=!create;
      $('#fan-random').hidden=!create;
      $('#fan-copy').hidden=!create;
      input.autocomplete=create?'new-password':'current-password';
      input.placeholder=create?'12～64 个字符，不含空格':'输入你的登录 ID';
      $('#fan-help').textContent=create?'请用难猜的长短语，或随机生成。不要分享给他人。':'只需 ID，区分大小写。请勿分享。';
      submit.textContent=(create?'创建 ID':'登录')+(n?'并合并足迹':'');
      error.textContent=''; reveal(false);
    }
    root.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>switchMode(b.dataset.action));
    switchMode('login');
    show.onclick=()=>reveal(input.type==='password');
    input.oninput=()=>{ ack.checked=false; error.textContent=''; };
    $('#fan-copy').onclick=async()=>{
      if (!input.value.trim()) { input.focus();return; }
      try {
        await navigator.clipboard.writeText(input.value.trim());
        $('#fan-copy').textContent='已复制';
        setTimeout(()=>{ if ($('#fan-copy')) $('#fan-copy').textContent='复制 ID'; },1800);
      } catch { reveal(true);input.select();error.textContent='请手动复制并妥善保存。'; }
    };
    $('#fan-random').onclick=()=>{
      const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      input.value=Array.from(crypto.getRandomValues(new Uint8Array(20)),b=>alphabet[b%32]).join('');
      input.oninput(); reveal(true); input.select();
    };
    $('#fan-form').onsubmit=async event=>{
      event.preventDefault();
      if (submit.disabled) return;
      const controls=root.querySelectorAll('form button,form input');
      const targetVersion=version;
      controls.forEach(el=>el.disabled=true);
      error.textContent=''; reveal(false);
      try {
        const body={id:input.value,merge:n>0};
        if (mode==='register') body.displayName=$('#fan-name').value;
        const data = await AirFan.api(mode,body);
        input.value='';
        AirFan.changed();
        if (version===targetVersion) gallery(data);
        else refresh();
      } catch(e) { error.textContent=e.message; }
      finally { controls.forEach(el=>el.disabled=false); }
    };
  }

  function card(e) {
    const finished=complete(e);
    const path=esc(e.path);
    const date=e.completed ? new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'long'}).format(e.completed) : '';
    return `<article class="fp-card ${finished?'fp-complete':''}" data-event="${esc(e.id)}">
      <a class="fp-thumb" href="${path}${finished?'?poster=1':''}" aria-label="查看${esc(e.title)}">
        <img alt="" src="${path}assets/${finished?'bg':'water-wash'}.jpg">
      </a>
      <div class="fp-details"><div class="fp-label">${finished?'已集齐':!e.open?'活动已结束':count(e)?'正在集星':'待出发'}</div>
        <h2>${esc(e.title)}</h2>
        <p class="fp-progress">${Array.from({length:e.total},(_,i)=>'<i class="'+(i<count(e)?'on':'')+'">✦</i>').join('')} <strong>${count(e)} / ${e.total}</strong></p>
        <p>${finished?date+' · 第 '+e.rank+' 位集齐':!e.open?'留住这一站的回忆':count(e)?'还差 '+(e.total-count(e))+' 站，继续点亮星图。':'到应援点碰 NFC 或扫码，点亮第一颗星。'}</p>
        <a class="fp-primary" href="${path}${finished?'?poster=1':''}">${finished?'查看纪念图':e.open&&count(e)?'继续集星':'查看星图'} ↗</a>
      </div></article>`;
  }

  async function decorate(e,node) {
    const response = await fetch(e.path+'content.json');
    const content = await response.json();
    const frame=node.querySelector('.fp-thumb');
    if (complete(e)) {
      if (e.id!=='hangzhou-01') return;
      if (!window.hangzhouPoster) await new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src='/events/hangzhou/poster-v1.js?v=2';script.onload=resolve;script.onerror=reject;
        document.head.append(script);
      });
      const url=await window.hangzhouPoster(content,e.rank);
      frame.querySelector('img').src=url;
      const save=document.createElement('a');
      save.className='fp-download';save.href=url;save.download=content.result.fileName;save.textContent='下载原图';
      node.querySelector('.fp-details').append(save);
    } else {
      for (const s of content.spots) {
        if (!e.stars[s.id]) continue;
        const patch=document.createElement('img');
        patch.alt=''; patch.src=e.path+'assets/bg.jpg';
        patch.style.maskImage='radial-gradient(circle at '+s.x+'% '+s.y+'%, black 15%,transparent 48%)';
        frame.append(patch);
      }
      for (const s of content.spots) {
        const mark=document.createElement('span');
        mark.textContent=e.stars[s.id]?'✦':'✧';
        mark.style.left=s.x+'%'; mark.style.top=s.y+'%';
        frame.append(mark);
      }
    }
  }

  function gallery({events,displayName}) {
    const mine=events.filter(count);
    const cities=new Set(mine.map(e=>e.city)).size;
    const other=events.filter(e=>!count(e)&&e.open);
    const ordered=mine.sort((a,b)=>Number(complete(a))-Number(complete(b)) || b.completed-a.completed);
    root.innerHTML=`<div class="fp-gallery">
      <div class="fp-row fp-account">
        <h2 id="fan-display"></h2>
        <button class="fp-link" id="fan-edit" aria-expanded="false" aria-controls="fan-rename">修改用户名</button>
        <button class="fp-link" id="fan-logout">退出登录</button>
      </div>
      <form id="fan-rename" hidden>
        <label for="fan-new-name">新用户名（最多 24 个字符，请勿填写私密 ID）</label>
        <div class="fp-field"><input id="fan-new-name" autocomplete="off" required><button type="submit">保存</button></div>
      </form>
      <p>${mine.length?'走过 '+cities+' 座城市　·　集齐 '+mine.filter(complete).length+' 场　·　点亮 '+mine.reduce((n,e)=>n+count(e),0)+' 颗星':'还没有打卡记录。从下一次相遇开始吧。'}</p>
      <p class="fp-error" role="alert"></p>
      ${ordered.map(card).join('')}
      ${other.length?'<h3>可以参加的活动</h3>'+other.map(card).join(''):''}
    </div>`;
    root.querySelectorAll('.fp-card').forEach(node=>{
      const event=events.find(e=>e.id===node.dataset.event);
      decorate(event,node).catch(()=>{ /* The full event page remains available. */ });
    });
    $('#fan-display').textContent=displayName || '热气球';
    const form=$('#fan-rename'), edit=$('#fan-edit'), input=$('#fan-new-name');
    const error=$('.fp-error'), logout=$('#fan-logout');
    edit.onclick=()=>{
      form.hidden=!form.hidden;
      error.textContent='';
      edit.textContent=form.hidden?'修改用户名':'取消';
      edit.setAttribute('aria-expanded',String(!form.hidden));
      if (!form.hidden) { input.value=displayName || ''; input.select(); }
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      if (input.disabled) return;
      input.disabled=edit.disabled=logout.disabled=true;
      error.textContent='';
      try {
        const data=await AirFan.api('name',{displayName:input.value});
        AirFan.changed();
        if (form.isConnected) gallery(data);
      } catch(e) { error.textContent=e.message; }
      finally { input.disabled=edit.disabled=logout.disabled=false; }
    };
    $('#fan-logout').onclick=async()=>{
      const button=$('#fan-logout');button.disabled=true;
      try { await AirFan.api('logout',{});AirFan.changed();refresh(); }
      catch(e) { button.disabled=false; if(button.isConnected) $('.fp-error').textContent=e.message; }
    };
  }

  async function refresh() {
    const v=++version;
    root.replaceChildren();
    if (location.hash!=='#me') return;
    root.innerHTML='<p class="fp-wait" role="status">正在读取足迹…</p>';
    try {
      const data=await AirFan.api('me');
      if (v!==version) return;
      if (data.member) gallery(data); else login(data.events);
    } catch(e) {
      if (v!==version) return;
      root.innerHTML='<div class="fp-wait"><p role="alert"></p><button class="fp-link">重新加载</button></div>';
      $('p').textContent=e.message; $('button').onclick=refresh;
    }
  }
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden && $('#fan-rename')?.hidden) refresh();
  });
  window.addEventListener('hashchange',refresh);
  refresh();
})();
