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
    if (!posterAssets) posterAssets=Promise.all(['fonts.css?v=1','poster-v1.js?v=4'].map(file=>new Promise((resolve,reject)=>{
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
    const status=finished ? date+' · 第 '+e.rank+' 位集齐' : pending ? '已集齐星星，可以生成纪念海报。'
      : e.open ? '还差 '+(e.total-count(e))+' 站，继续点亮星图。' : '留住这一站的回忆';
    return `<article class="fp-card ${finished?'fp-complete':''}" data-event="${esc(e.id)}">
      <div class="fp-thumb">
        <img alt="${title}" src="${path}assets/${finished?'bg':'water-wash'}.jpg">
      </div>
      <div class="fp-details"><div class="fp-label">${finished?'已集齐':pending?'待生成':e.open?'正在集星':'活动已结束'}</div>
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

  // Viewing a nickname never reassigns the cookie used for live scans.
  const viewKey='aircans.footprints.view';
  let viewedName='';
  try { viewedName=localStorage.getItem(viewKey)||''; } catch {}
  function remember(name) {
    viewedName=name||'';
    try {
      if (viewedName) localStorage.setItem(viewKey,viewedName);
      else localStorage.removeItem(viewKey);
    } catch {}
  }

  async function lookup(name,local) {
    if (!name || name.toLowerCase()===local.nickname?.toLowerCase()) return local;
    try {
      return await AirFan.api('history',{nickname:name});
    } catch (err) {
      // Unknown names have an empty gallery. Do not create a profile or hide service errors.
      if (err.status===404) return {nickname:name,events:[]};
      throw err;
    }
  }

  function setupSwitcher(local,publicView) {
    const modal=$('#fp-switcher'), form=$('#fp-switch-form'), input=$('#fan-nickname');
    const error=$('.fp-error'), submit=form.querySelector('[type=submit]');
    let attempt=0;
    $('#fp-switch').onclick=()=>{
      attempt++;
      error.textContent=input.value='';
      submit.disabled=input.disabled=false;
      modal.showModal();
    };
    $('#fp-cancel').onclick=()=>modal.close();
    modal.onclick=e=>{ if (e.target===modal) modal.close(); };
    function show(data) {
      modal.close();
      remember(data.nickname);
      gallery(data,local);
      $('#fp-switch').focus({preventScroll:true});
    }
    if (publicView) $('#fp-local').onclick=()=>show(local);
    input.oninput=()=>{ error.textContent=''; };
    form.onsubmit=async e=>{
      e.preventDefault();
      if (input.disabled) return;
      const name=input.value.normalize('NFKC').trim().replace(/^@+/,'').trim();
      if (!name) {
        error.textContent='请输入昵称。';
        input.focus();
        return;
      }
      const ticket=++attempt;
      error.textContent='';
      submit.disabled=input.disabled=true;
      try {
        const data=await lookup(name,local);
        if (ticket===attempt && modal.isConnected && modal.open) show(data);
      } catch (err) {
        if (ticket===attempt) error.textContent=err.message;
      } finally {
        if (ticket===attempt) submit.disabled=input.disabled=false;
      }
    };
  }

  function gallery(data,local) {
    const {events,nickname}=data;
    const publicView=data!==local;
    releasePosters();
    const mine=events.filter(count).sort((a,b)=>Number(complete(a))-Number(complete(b)) || b.completed-a.completed);
    const cities=new Set(mine.map(e=>e.city)).size;
    const total=mine.reduce((n,e)=>n+count(e),0);
    root.innerHTML=`<div class="fp-gallery">
      <div class="fp-row fp-account">
        <h2 id="fan-display">${nickname?'@'+esc(nickname):mine.length?'本机打卡进度':'我的足迹'}</h2>
        <button class="fp-link" id="fp-switch" aria-haspopup="dialog" aria-controls="fp-switcher">切换打卡人</button>
      </div>
      <p class="fp-stats"><span>走过 ${cities} 座城市</span><span>集齐 ${mine.filter(complete).length} 场</span><span>点亮 ${total} 颗星</span></p>
      <dialog id="fp-switcher" aria-labelledby="fp-switch-title">
        <form id="fp-switch-form" autocomplete="off">
          <h2 id="fp-switch-title">切换打卡人</h2>
          <label class="fp-field">
            <span aria-hidden="true">@</span>
            <input id="fan-nickname" aria-label="昵称" aria-describedby="fp-switch-error" type="text" placeholder="请输入昵称" maxlength="17" autocapitalize="none" spellcheck="false" enterkeyhint="done" autofocus>
          </label>
          <p id="fp-switch-error" class="fp-error" role="alert"></p>
          <div class="fp-actions">
            <button type="button" id="fp-cancel">取消</button>
            <button type="submit" class="fp-primary">确认</button>
          </div>
          ${publicView?'<button type="button" class="fp-link" id="fp-local">回到本机足迹</button>':''}
        </form>
      </dialog>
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
    setupSwitcher(local,publicView);
  }

  async function refresh() {
    const v=++version;
    releasePosters();
    root.replaceChildren();
    if (location.hash!=='#me') return;
    root.innerHTML='<p class="fp-wait" role="status">正在读取足迹…</p>';
    try {
      const local=await AirFan.api('me');
      if (v!==version) return;
      const data=await lookup(viewedName,local);
      if (v!==version) return;
      remember(data.nickname);
      gallery(data,local);
    } catch(e) {
      if (v!==version) return;
      root.innerHTML='<div class="fp-wait"><p role="alert"></p><button class="fp-link">重新加载</button></div>';
      $('p').textContent=e.message; $('button').onclick=refresh;
    }
  }
  window.addEventListener('hashchange',refresh);
  refresh();
})();
