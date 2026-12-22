(() => {
  const root = document.querySelector('#fp-content');
  const $ = s=>root.querySelector(s);
  const count = e=>Object.keys(e.stars).length;
  const complete = e=>e.rank!=null;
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
  function card(e,publicView) {
    const finished=complete(e);
    const path=esc(e.path);
    const title=esc(e.title);
    const date=e.completed ? new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'long'}).format(e.completed) : '';
    const pending=count(e)===e.total;
    const status=finished ? date+' · 第 '+e.rank+' 位集齐' : pending ? '已集齐星星，填写昵称即可生成海报。'
      : e.open ? '还差 '+(e.total-count(e))+' 站，继续点亮星图。' : '留住这一站的回忆';
    return `<article class="fp-card ${finished?'fp-complete':''}" data-event="${esc(e.id)}">
      <div class="fp-thumb">
        <img alt="${title}" src="${path}assets/${finished?'bg':'water-wash'}.jpg">
      </div>
      <div class="fp-details"><div class="fp-label">${finished?'已集齐':pending?'待署名':e.open?'正在集星':'活动已结束'}</div>
        <h2>${title}</h2>
        <p class="fp-progress">${Array.from({length:e.total},(_,i)=>'<i class="'+(i<count(e)?'on':'')+'">✦</i>').join('')} <strong>${count(e)} / ${e.total}</strong></p>
        <p>${status}</p>
        ${finished ? '<button class="fp-primary" disabled>正在载入海报…</button>' : publicView ? '' :
          `<a class="fp-primary" href="${path}${pending?'?poster=1':''}">${pending?'生成纪念海报':'回到星图'} ↗</a>`}
      </div></article>`;
  }

  function viewPoster(url,title) {
    const modal=$('#fp-poster');
    const image=modal.querySelector('img');
    image.src=url;
    image.alt=title+'纪念海报';
    modal.querySelector('button').onclick=()=>modal.close();
    modal.onclick=e=>{if(e.target===modal) modal.close();};
    modal.showModal();
  }

  async function decorate(e,node) {
    const response = await fetch(e.path+'content.json',{cache:'no-cache'});
    const content = await response.json();
    const frame=node.querySelector('.fp-thumb');
    if (complete(e)) {
      if (e.id!=='hangzhou-01') throw Error('海报模板暂未开放');
      await loadPosterAssets();
      const blob=await window.hangzhouPoster.makeResult(content,e.rank,e.posterName);
      if (!node.isConnected) return;
      const url=URL.createObjectURL(blob);
      frame.querySelector('img').src=url;
      const view=node.querySelector('button');
      view.disabled=false;
      view.textContent='查看纪念图';
      view.onclick=frame.onclick=()=>viewPoster(url,e.title);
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

  function gallery({events,nickname},publicView=false) {
    releasePosters();
    const mine=events.filter(count).sort((a,b)=>Number(complete(a))-Number(complete(b)) || b.completed-a.completed);
    const cities=new Set(mine.map(e=>e.city)).size;
    const total=mine.reduce((n,e)=>n+count(e),0);
    root.innerHTML=`<div class="fp-gallery">
      ${mine.length?`<div class="fp-row fp-account">
        <h2 id="fan-display">${nickname?'@'+esc(nickname):'本机打卡进度'}</h2>
        ${publicView?'<button class="fp-link" id="fp-back">回到我的足迹</button>':nickname?'<button class="fp-link" id="fan-logout">切换打卡人</button>':''}
      </div>
      <p>走过 ${cities} 座城市　·　集齐 ${mine.filter(complete).length} 场　·　点亮 ${total} 颗星</p>`:''}
      <form class="fp-welcome" id="fp-search" autocomplete="off">
        <label for="fan-nickname">${mine.length?'按昵称查找足迹':'查看打卡足迹'}</label>
        <div class="fp-field">
          <input id="fan-nickname" type="text" placeholder="输入海报上的昵称" maxlength="17" autocapitalize="none" spellcheck="false" required>
          <button type="submit">查询 →</button>
        </div>
        <p class="fp-error" role="alert"></p>
        ${mine.length?'':'<p>输入昵称，即可查看各站公开的纪念海报。</p>'}
      </form>
      ${mine.map(e=>card(e,publicView)).join('')}
      <dialog id="fp-poster" aria-label="纪念海报"><button aria-label="关闭">×</button><img alt=""></dialog>
    </div>`;
    root.querySelectorAll('.fp-card').forEach(node=>{
      const event=mine.find(e=>e.id===node.dataset.event);
      const load=()=>decorate(event,node).catch(()=>{
        const button=node.querySelector('button');
        if (button) {
          button.disabled=false;
          button.textContent='重新加载海报';
          button.onclick=()=>{ button.disabled=true; load(); };
        }
      });
      load();
    });
    const form=$('#fp-search'), input=$('#fan-nickname'), error=$('.fp-error');
    if ($('#fp-back')) $('#fp-back').onclick=refresh;
    const logout=$('#fan-logout');
    if (logout) logout.onclick=async()=>{
      logout.disabled=true;
      try { await AirFan.api('logout',{}); AirFan.changed(); refresh(); }
      catch(e) { error.textContent=e.message; logout.disabled=false; }
    };
    form.onsubmit=async e=>{
      e.preventDefault();
      if(input.disabled) return;
      error.textContent='';
      const button=form.querySelector('button');
      button.disabled=input.disabled=true;
      try {
        const data=await AirFan.api('history',{nickname:input.value});
        if (form.isConnected) gallery(data,true);
      } catch(err) {
        error.textContent=err.message;
      } finally { button.disabled=input.disabled=false; }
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
      gallery(data);
    } catch(e) {
      if (v!==version) return;
      root.innerHTML='<div class="fp-wait"><p role="alert"></p><button class="fp-link">重新加载</button></div>';
      $('p').textContent=e.message; $('button').onclick=refresh;
    }
  }
  window.addEventListener('hashchange',refresh);
  refresh();
})();
