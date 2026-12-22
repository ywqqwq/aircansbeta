(() => {
  const root = document.querySelector('#fp-content');
  const $ = s=>root.querySelector(s);
  const count = e=>Object.keys(e.stars).length;
  const complete = e=>count(e)===e.total;
  const esc = text=>String(text).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
  let version = 0, posterAssets;
  function releasePosters() {
    for (const a of root.querySelectorAll('.fp-download')) URL.revokeObjectURL(a.href);
  }
  function loadPosterAssets() {
    if (!posterAssets) posterAssets=Promise.all(['fonts.css?v=1','poster-v1.js?v=3'].map(file=>new Promise((resolve,reject)=>{
      const url='/events/hangzhou/'+file;
      const asset=document.createElement(file.startsWith('fonts')?'link':'script');
      if (asset.tagName==='LINK') { asset.rel='stylesheet'; asset.href=url; }
      else asset.src=url;
      asset.onload=resolve; asset.onerror=reject;
      document.head.append(asset);
    }))).catch(error=>{ posterAssets=null; throw error; });
    return posterAssets;
  }
  function login(records) {
    const n = records.reduce((sum,e)=>sum+count(e),0);
    const visited=records.filter(count);
    const browse=visited.length===1
      ? `<a href="${esc(visited[0].path)}">回到打卡页 ↗</a>`
      : visited.map(e=>`<a href="${esc(e.path)}">${esc(e.title)} ↗</a>`).join('');
    root.innerHTML = `<div class="fp-welcome">
        ${n?`<p class="fp-merge">已点亮 ${n} 颗星，创建 ID 或登录即可保存。</p>`:''}
        <div id="fan-access"></div>
    </div>${browse?`<div class="fp-browse">${browse}</div>`:''}`;
    const targetVersion=version;
    mountFanAccess($('#fan-access'),{
      merge:n>0,
      onSuccess(data) {
        if (version===targetVersion) gallery(data);
        else refresh();
      }
    });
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
    const response = await fetch(e.path+'content.json',{cache:'no-cache'});
    const content = await response.json();
    const frame=node.querySelector('.fp-thumb');
    if (complete(e)) {
      if (e.id!=='hangzhou-01') return;
      await loadPosterAssets();
      const blob=await window.hangzhouPoster.makeResult(content,e.rank,e.posterName);
      if (!node.isConnected) return;
      const url=URL.createObjectURL(blob);
      frame.querySelector('img').src=url;
      const save=document.createElement('a');
      save.className='fp-download';save.href=url;save.download=content.result.fileName;save.textContent='下载原图';
      node.querySelector('.fp-details').append(save);
    } else {
      for (const s of content.spots) {
        if (!e.stars[s.id]) continue;
        const patch=document.createElement('img');
        patch.alt=''; patch.src=e.path+'assets/bg.jpg';
        patch.style.maskImage='radial-gradient(circle at '+(s.sky?.[0] ?? s.x)+'% '+(s.sky?.[1] ?? s.y)+'%, black 15%,transparent 48%)';
        frame.append(patch);
      }
      for (const s of content.spots) {
        const mark=document.createElement('span');
        mark.textContent=e.stars[s.id]?'✦':'✧';
        mark.style.left=(s.sky?.[0] ?? s.x)+'%'; mark.style.top=(s.sky?.[1] ?? s.y)+'%';
        frame.append(mark);
      }
    }
  }

  function gallery({events,displayName}) {
    releasePosters();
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
    releasePosters();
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
