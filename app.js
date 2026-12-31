const journeyEdits=window.AIR_JOURNEY_EDITS;
const data=window.AIR_BOOT_DATA;
const {singles,vlogs,radios=[]}=window.AIR_ADDITIONS;
const interviews=window.AIR_INTERVIEWS;
const galas=window.AIR_GALAS;
const musicVideos=window.AIR_MUSIC_VIDEOS;
const allRecords=[...data,...singles,...vlogs,...interviews,...galas,...musicVideos];
const songsById=new Map([...data,...singles].map(song=>[song.id,song]));
const mvBySong=new Map(musicVideos.flatMap(video=>(video.songIds||[]).map(id=>[id,video])));
const parseItemId=value=>/^\d+$/.test(value)?Number(value):value;
let singleCategory='故土与血脉';
const singleCategories=['故土与血脉','远山与回响','月亮与情书','指尖与弹唱','自我与思辨'];
const $=selector=>document.querySelector(selector);
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Keep book-title marks for display; normalize only when matching records.
const cleanTitle=value=>String(value??'');
const titleKey=value=>cleanTitle(value).replace(/[《》]/g,'');
const baseTitle=value=>titleKey(value).replace(/\s*[(（].*?[)）]/g,'').replace(/\s+/g,'').toLowerCase();
let saved;try{const stored=JSON.parse(localStorage.getItem('air-archive-saved')||'[]');saved=new Set(Array.isArray(stored)?stored:[])}catch{saved=new Set()}
let filter='全部',limit=8,savedLimit=8,treeFilter='全部',chapter=0;
const expanded=new Set();
const featuredIds=[88,54,85,52,46,57,76,149];
const eventIds=new Set(window.AIR_STAGE_CONFIG.eventIds);
const stageRoots=new Set(window.AIR_STAGE_CONFIG.stageRoots);
const groups=[],context=new Map();let group;
for(const record of data){
 if(eventIds.has(record.id)){
  const match=record.time.match(/(?:19|20)\d{2}/);
  group={record,year:record.era||(match?match[0]:'待补'),kind:stageRoots.has(record.id)?'舞台':record.type==='音乐'||[5,20].includes(record.id)?'作品':'经历',children:[],chapter:Number(record.stage[0])-1};groups.push(group);
 }else group.children.push(record);
 context.set(record.id,group);
}
for(const parent of groups){parent.subgroups=[];if(parent.record.id===25)parent.children.sort((a,b)=>dateKey({record:a})-dateKey({record:b}));}
for(const radio of radios){const record={...radio,time:'',paragraphs:[radio.description,...radio.paragraphs]};const g={record,year:radio.sectionLabel||'补充',kind:'作品',children:[],subgroups:[],chapter:radio.chapter};groups.push(g);context.set(record.id,g);}
for(const r of [...singles,...vlogs])context.set(r.id,{record:r,year:r.year,kind:r.type==='VLOG'?'VLOG':'作品',children:[]});
for(const r of interviews)context.set(r.id,{record:r,year:r.year,kind:'访谈',children:[]});
for(const r of galas)context.set(r.id,{record:r,year:r.year,kind:'舞台',children:[]});
for(const r of musicVideos)context.set(r.id,{record:r,year:r.year,kind:'MV',children:[]});
function relatedInterviews(g){const title=titleKey(g.record.title);return interviews.filter(r=>r.work&&(title===titleKey(r.work)||title.startsWith(titleKey(r.work))))}
function relatedVlogs(g){return vlogs.filter(v=>titleKey(v.program)===titleKey(g.record.title))}
function dateKey(g){if(g.record.type==='电台')return Infinity;if(g.record.sortOrder)return g.record.sortOrder;const m=g.record.time.match(/((?:19|20)\d{2})年(?:(\d{1,2})月)?(?:(\d{1,2})日)?/);return m?Number(m[1])*10000+Number(m[2]||0)*100+Number(m[3]||0):Infinity}
const orderedGroups=[...groups].sort((a,b)=>dateKey(a)-dateKey(b)||a.record.id-b.record.id);
const chapters=[
 {title:'风起于无人处',period:'1993 — 2017'},
 {title:'把来路押成韵脚',period:'2018 — 2019'},
 {title:'在雾里转弯',period:'2020 — 2024'},
 {title:'被整片旷野听见',period:'2023 — 2024'},
 {title:'暖色调',period:'2025 — 2026'}
];

function getVisibleGroups(){return orderedGroups.filter(g=>g.chapter===chapter&&!(chapter===0&&g.year==='待补')).flatMap(g=>{if(treeFilter==='全部'||treeFilter==='音乐'&&g.kind==='作品'||treeFilter==='舞台'&&g.kind==='舞台')return [g];const children=g.children.filter(r=>treeFilter==='音乐'?r.type==='音乐':['综艺','现场'].includes(r.type)),subgroups=g.subgroups.filter(s=>treeFilter==='音乐'?s.kind==='作品':s.kind==='舞台');return children.length||subgroups.length?[{...g,children,subgroups}]:[]})}
function visibleBranches(){return getVisibleGroups().flatMap(g=>[g,...g.subgroups])}

function resourceUrl(r){try{const url=new URL(r.url);return ['http:','https:'].includes(url.protocol)?url.href:null}catch{return null}}
function resourceLink(r,cls,content){const url=resourceUrl(r);return url?`<a class="${cls}" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" data-resource-id="${r.id}">${content}</a>`:`<span class="${cls}">${content}</span>`}
function alternateLinksMarkup(r,includePrimary=false){
 const alternatives=(r.alternateLinks||[]).filter(link=>resourceUrl(link));
 if(!alternatives.length)return '';
 const links=includePrimary?[{url:r.url,label:r.platform==='哔哩哔哩'?'B 站':r.platform},...alternatives]:alternatives;
 return `<div class="resource-options" aria-label="${escapeHtml(r.title)}的观看平台">${links.map(link=>`<a href="${escapeHtml(resourceUrl(link))}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(r.title)}：${escapeHtml(link.label||link.platform)}">${escapeHtml(link.label||link.platform)} ↗</a>`).join('')}</div>`;
}
function mvLinkMarkup(song){
 const video=mvBySong.get(song.id);
 return video?`<a class="branch-vlog" href="#stage/mv/${video.id}" aria-label="看《${escapeHtml(cleanTitle(song.title))}》的 MV">看 MV ↗</a>`:'';
}
function songLinkMarkup(video){
 const song=songsById.get(video.songIds?.[0]);
 if(!song)return '';
 const href=song.category?`#music/song/${song.id}`:`#journey/${context.get(song.id).chapter}/${song.id}`;
 return `<a class="branch-vlog" href="${href}" aria-label="查看相关歌曲《${escapeHtml(cleanTitle(song.title))}》">相关歌曲 ↗</a>`;
}
function leavesHtml(g,children){return children.map(child=>`<div class="track-entry" data-song-id="${child.id}">${resourceLink(child,'leaf',`${g.kind==='舞台'?'▷ ':g.kind==='作品'?'♫ ':''}${escapeHtml(cleanTitle(child.title))}<small>${escapeHtml([/第|总决赛|先导|公|初舞台/.test(child.time)||child.time.includes('年')?child.time:'',child.platform].filter(Boolean).join(' · '))}</small>`)}${songNoteMarkup(child)}${alternateLinksMarkup(child)}${mvLinkMarkup(child)}</div>`).join('')}

function monthLabel(record){const match=record.time.match(/年(\d{1,2})月/);return match&&Number(match[1])>=1&&Number(match[1])<=12?`${Number(match[1])}月`:''}
function nodeEditorial(r){const paragraphs=r.paragraphs||(r.description&&(r.showDescription||r.sources?.length)?[r.description]:[]);return `${paragraphs.map(text=>`<p class="node-description">${escapeHtml(text)}</p>`).join('')}${r.supplements?.map(item=>`<p class="node-description">${escapeHtml(item.text)}</p>`).join('')||''}${r.sources?.length?`<div class="node-sources source-links"><span>资料来源</span>${r.sources.map(source=>`<a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.label)} ↗</a>`).join('')}</div>`:''}`}

function renderSubgroup(g){const r=g.record,open=expanded.has(r.id),date=r.time.match(/(\d{4})年(?:(\d+)月)?(?:(\d+)日)?/),label=r.dateLabel||(date?date.slice(1).filter(Boolean).map((part,index)=>index?part.padStart(2,'0'):part).join('.'):'合辑');return `<section class="work-branch" data-song-id="${r.id}" aria-label="${escapeHtml(cleanTitle(r.title))}"><div class="work-heading"><small>${escapeHtml(label)}</small>${resourceLink(r,'work-title',escapeHtml(cleanTitle(r.title))+(resourceUrl(r)?' ↗':''))}</div>${nodeEditorial(r)}${mvLinkMarkup(r)}${g.subgroups?.length?`<div class="label-works">${g.subgroups.map(renderSubgroup).join('')}</div>`:''}${g.children.length?`<div class="branch-leaves">${leavesHtml(g,g.children.slice(0,3))}<div id="leaves-${r.id}" ${open?'':'hidden'}>${leavesHtml(g,g.children.slice(3))}</div></div>`:''}${g.children.length>3?`<button class="branch-toggle" data-expand="${r.id}" aria-expanded="${open}" aria-controls="leaves-${r.id}">${open?'收起 −':`展开另外 ${g.children.length-3} 首歌 ＋`}</button>`:''}</section>`}
function renderBranch(g){const r=g.record,open=expanded.has(r.id),parent=r.timelineParent?groups.find(group=>group.record.id===r.timelineParent):null,month=r.hideMonth?'':r.periodLabel||monthLabel(r),noun=g.kind==='舞台'?'个舞台':g.kind==='作品'?'首歌':'条记录',annual=r.type==='年度总结';
 const heading=annual?`<h5 class="annual-title">${escapeHtml(r.title)}</h5>${resourceLink(r,'annual-link','微博 ↗')}`:resourceLink(r,'node-button',`${escapeHtml(cleanTitle(r.title))}${resourceUrl(r)?'<span class="node-arrow" aria-hidden="true">↗</span>':''}`);
 return `<article class="event-node${annual?' annual-node':''}${r.timelineSide==='right'?' node-right':''}" data-node-id="${r.id}" data-song-id="${r.id}" aria-label="${escapeHtml(cleanTitle(r.title))}"><svg class="wave-segment" viewBox="0 0 100 200" preserveAspectRatio="none" aria-hidden="true"><path d="M50 0 C23 40 77 73 50 111 S28 169 50 200"/><path d="M39 0 C12 40 66 73 39 111 S17 169 39 200"/><path d="M61 0 C34 40 88 73 61 111 S39 169 61 200"/></svg><div class="event-content">${month?`<span class="month-badge" title="${escapeHtml(r.time)}">${month}</span>`:''}${heading}${parent?`<p class="node-affiliation">${escapeHtml(parent.record.title)}</p>`:''}${nodeEditorial(r)}${mvLinkMarkup(r)}${g.subgroups?.length?`<div class="label-works">${g.subgroups.map(renderSubgroup).join('')}</div>`:''}${g.children.length?`<div class="branch-leaves">${leavesHtml(g,g.children.slice(0,3))}<div id="leaves-${r.id}" ${open?'':'hidden'}>${leavesHtml(g,g.children.slice(3))}</div></div>`:''}${g.children.length>3?`<button class="branch-toggle" data-expand="${r.id}" aria-expanded="${open}" aria-controls="leaves-${r.id}" aria-label="${open?'收起':'展开'}${escapeHtml(cleanTitle(r.title))}的分支">${open?'收起 −':`展开另外 ${g.children.length-3} ${noun} ＋`}</button>`:''}${relatedVlogs(g).length?`<a class="branch-vlog" href="#vlog/show/${encodeURIComponent(r.title)}">幕后 VLOG · ${relatedVlogs(g).length} ↗</a>`:''}${relatedInterviews(g).length?`<a class="branch-vlog branch-interviews" href="#interviews/work/${encodeURIComponent(relatedInterviews(g)[0].work)}">相关访谈 · ${relatedInterviews(g).length} ↗</a>`:''}</div></article>`;
}
function renderTree(){
 $('#chapterTabs').innerHTML=chapters.map((c,index)=>`<button role="tab" id="chapter-${index}" aria-selected="${chapter===index}" aria-controls="lifeTree" tabindex="${chapter===index?0:-1}" class="chapter-tab ${chapter===index?'active':''}" data-chapter="${index}"><small>0${index+1}</small>${c.title}</button>`).join('');
 $('#chapterPeriod').textContent=chapters[chapter].period;$('#chapterName').textContent=chapters[chapter].title;document.body.dataset.chapter=String(chapter);
 $('#lifeTree').setAttribute('aria-labelledby',`chapter-${chapter}`);
 $('#treeFilters').innerHTML=['全部','音乐','舞台'].map(kind=>`<button data-tree-kind="${kind}" class="${kind===treeFilter?'active':''}" aria-pressed="${kind===treeFilter}">${kind}</button>`).join('');
 const visible=getVisibleGroups();
 const years=[...new Set(visible.map(g=>g.year))];
 $('#lifeTree').innerHTML=years.map(year=>{
  const rows=visible.filter(g=>g.year===year),label=year==='待补'?'时间待补':/^\d{4}$/.test(year)?year+'年':year;
  return `<section class="year-group" aria-label="${escapeHtml(label)}"><h4 class="year-heading"><span>${year==='待补'?'时间待补':escapeHtml(year)}</span></h4><div class="year-events">${rows.map(renderBranch).join('')}</div></section>`;
 }).join('')||'<p class="empty-tree">这一阶段暂未收录这种类型的记录。</p>';
 bindOpen($('#lifeTree'));
 document.querySelectorAll('#chapterTabs [data-chapter]').forEach(button=>button.onclick=()=>setChapter(Number(button.dataset.chapter)));
 document.querySelectorAll('[data-tree-kind]').forEach(button=>button.onclick=()=>{treeFilter=button.dataset.treeKind;renderTree()});
 document.querySelectorAll('[data-expand]').forEach(button=>button.onclick=()=>{
  const id=Number(button.dataset.expand);if(expanded.has(id))expanded.delete(id);else expanded.add(id);
  const g=visibleBranches().find(g=>g.record.id===id),open=expanded.has(id),noun=g.kind==='舞台'?'个舞台':g.kind==='作品'?'首作品':'条相关记录';
  $(`#leaves-${id}`).hidden=!open;button.setAttribute('aria-expanded',String(open));button.setAttribute('aria-label',`${open?'收起':'展开'}${cleanTitle(g.record.title)}的分支`);button.textContent=open?'收起这一段 −':`还有 ${g.children.length-3} ${noun} ＋`;updateExpandButton();
 });updateExpandButton();
}
function setChapter(index,focus=false){chapter=index;renderTree();history.replaceState(null,'',`#journey/${index}`);routeKey=`journey/${index}`;const selected=$(`#chapter-${chapter}`);if(focus)selected.focus({preventScroll:true});selected.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})}
$('#chapterTabs').addEventListener('keydown',event=>{let next=chapter;if(event.key==='ArrowRight')next=(chapter+1)%5;else if(event.key==='ArrowLeft')next=(chapter+4)%5;else if(event.key==='Home')next=0;else if(event.key==='End')next=4;else return;event.preventDefault();setChapter(next,true)});
function updateExpandButton(){const expandable=visibleBranches().filter(g=>g.children.length>3);const all=expandable.length>0&&expandable.every(g=>expanded.has(g.record.id));$('#expandTree').textContent=all?'收起沿途内容 −':'展开沿途内容 ＋';$('#expandTree').disabled=expandable.length===0;$('#expandTree').setAttribute('aria-expanded',String(all))}
$('#expandTree').onclick=()=>{const visible=visibleBranches().filter(g=>g.children.length>3),all=visible.every(g=>expanded.has(g.record.id));visible.forEach(g=>all?expanded.delete(g.record.id):expanded.add(g.record.id));renderTree()};
const tmiFacts=window.AIR_TMI_FACTS;
function renderStories(){$('#storyCards').innerHTML=tmiFacts.map((fact,index)=>`<article class="tmi-card plain-tmi" id="tmi-${fact.id}"><div class="tmi-card-top"><span>TMI</span><b>${String(index+1).padStart(2,'0')}</b></div><p class="tmi-original">${escapeHtml(fact.answer)}</p>${fact.source?`<div class="tmi-source"><small>来源：${escapeHtml(fact.source)}</small></div>`:''}</article>`).join('')}

function originalSongNote(r){return r.type==='音乐'?String(r.notes||'').replace(/\[图片\]/g,'').trim():''}
function songNoteMarkup(r){if(![161,86,169].includes(r.id))return '';const text=originalSongNote(r);return text?`<details class="song-note"><summary>歌曲介绍</summary><p>${escapeHtml(text)}</p></details>`:''}
function songMetadata(r){
 const g=context.get(r.id),parent=g&&g.record.id!==r.id?g.record:null,fields=[];
 if(r.album)fields.push(['专辑',r.album]);
 else if(parent&&g.kind==='作品'&&parent.title.startsWith('《'))fields.push(['专辑',parent.title]);
 else if(parent)fields.push(['所属',parent.title]);
 const year=String(r.year||r.time?.match(/(?:19|20)\d{2}/)?.[0]||g?.year||'');
 if(/^(?:19|20)\d{2}$/.test(year))fields.push(['年份',year]);
 // Only use collaborators explicitly listed in the source artist field.
 const artists=String(r.description||'');
 if(artists.includes('/')){
  const guests=artists.split('/').map(name=>name.trim()).filter(name=>name&&!/^艾热\s*(?:AIR)?$/i.test(name));
  if(guests.length)fields.push(['feat.',guests.join(' / ')]);
 }
 return fields;
}

const historyStack=[];
function previewId(r){if(!['舞台','VLOG','访谈','MV'].includes(context.get(r.id)?.kind)||!r.url)return null;try{const url=new URL(r.url);if(!['www.bilibili.com','bilibili.com'].includes(url.hostname))return null;return url.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10})(?:\/|$)/)?.[1]||null}catch{return null}}
function coverFor(r){return r.cover||window.AIR_STAGE_COVERS?.[previewId(r)]?.cover||null}
function cardCoverFor(r){return r.cardCover||window.AIR_STAGE_COVERS?.[previewId(r)]?.cardCover||coverFor(r)}
function videoMarkup(r){const bvid=previewId(r);if(!bvid)return '';const cover=coverFor(r),part=Number(new URL(r.url).searchParams.get('p')),page=Number.isSafeInteger(part)&&part>0?part:1;return `<div class="video-preview" id="videoPreview">${cover?`<img class="video-poster" src="${escapeHtml(cover)}" alt="${escapeHtml(cleanTitle(r.title))}封面">`:''}<iframe title="${escapeHtml(cleanTitle(r.title))} · B站播放器" src="https://player.bilibili.com/player.html?bvid=${bvid}&page=${page}&autoplay=0&danmaku=0&poster=1" allow="fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div><p class="video-help">无法播放？<a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">前往 B站 ↗</a></p>`}
function prepareVideo(r){$('#detail').classList.toggle('media-dialog',!!previewId(r))}
function openItem(id,options={}){
 const r=allRecords.find(record=>record.id===id);if(!r)return;if(!options.preview){const url=resourceUrl(r);if(url)window.open(url,'_blank','noopener,noreferrer');return;}
 if(!options.back){if(!$('#detail').open)historyStack.length=0;historyStack.push({id,preview:!!options.preview})}
 const g=context.get(id),isRoot=g.record.id===id,title=cleanTitle(r.title);
 const related=g.kind==='MV'?[]:data.filter(record=>record.id!==id&&baseTitle(record.title)===baseTitle(r.title));
 const notes=r.notes&&!/质量不高|替换|仅音源|未找到/.test(r.notes)?r.notes.replace(/\[图片\]/g,'').trim():'';
 const description=r.description&&!/替换|cut不全|未找到/.test(r.description)?r.description:'';
 $('#detailContent').innerHTML=`${historyStack.length>1?'<button class="drawer-back" id="detailBack">← 回到上一条</button>':''}<div class="eyebrow">${escapeHtml(g.year==='待补'?'时间待补':g.year+' 年')} · ${escapeHtml(g.kind)}</div><h2>${escapeHtml(title)}</h2>${videoMarkup(r)}<p class="meta">${escapeHtml([r.time,r.platform,r.author,r.work].filter(Boolean).join(' · '))}</p>${!isRoot?`<p class="meta">收录于：${escapeHtml(cleanTitle(g.record.title))}</p>`:''}${description?`<p>${escapeHtml(description)}</p>`:''}${notes?`<p class="detail-notes">${escapeHtml(notes)}</p>`:''}${r.url?`<a class="button primary" href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">到${escapeHtml(r.platform||'原平台')}${r.platform==='网易云音乐'?'听歌':'查看'} ↗</a>`:isRoot&&g.children.length?'':'<p>这条记录的资源链接还在补充。</p>'}${alternateLinksMarkup(r)}<button class="button" id="modalSave">${saved.has(id)?'♥ 已收藏':'♡ 收进收藏'}</button>${isRoot&&g.children.length&&!(options.preview&&r.id===30)?`<div class="version-list"><span class="eyebrow">沿着这段支流</span>${g.children.map(child=>`<button data-related="${child.id}">${escapeHtml(child.title)} <span class="meta">${escapeHtml(child.time)}</span> ↗</button>`).join('')}</div>`:''}${related.length?`<div class="version-list"><span class="eyebrow">也在这些地方听过</span>${related.map(record=>`<button data-related="${record.id}">${escapeHtml([context.get(record.id).year,cleanTitle(context.get(record.id).record.title),record.time].filter(Boolean).join(' · '))} →</button>`).join('')}</div>`:''}`;
 prepareVideo(r);
 $('#modalSave').onclick=()=>{toggleSave(id);$('#modalSave').textContent=saved.has(id)?'♥ 已收藏':'♡ 收进收藏'};
 document.querySelectorAll('[data-related]').forEach(button=>button.onclick=()=>openItem(Number(button.dataset.related)));
 if($('#detailBack'))$('#detailBack').onclick=()=>{historyStack.pop();const previous=historyStack[historyStack.length-1];openItem(previous.id,{...previous,back:true})};
 if(!$('#detail').open)$('#detail').showModal();else $('#detail').scrollTop=0;
}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('visible');clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),1900)}
function toggleSave(id){if(saved.has(id)){saved.delete(id);toast('已取消收藏')}else{saved.add(id);toast('收好了，下次再听')}try{localStorage.setItem('air-archive-saved',JSON.stringify([...saved]))}catch{toast('浏览器未允许保存，收藏仅本次有效')}updateCount();renderRecords();if(!$('#profile-saved').hidden)renderSaved()}
function updateCount(){$('#savedCount').textContent=saved.size}
function getRecords(){return singles.filter(r=>r.category===singleCategory)}
function singleCoverFor(r){const image=window.AIR_SINGLE_COVERS?.[r.id];return image?.thumbnail||image?.cover||null}
function renderRecords(){
 const rows=getRecords();
 $('#resultCount').textContent=`${rows.length} 条记录`;
 fillRecords($('#records'), rows.slice(0,limit));
 $('#loadMore').hidden=rows.length<=limit;$('#emptyState').hidden=rows.length>0;
}
function renderSaved(){
 const rows=allRecords.filter(r=>saved.has(r.id));
 fillRecords($('#savedRecords'), rows.slice(0,savedLimit));
 $('#moreSaved').hidden=rows.length<=savedLimit;
 $('#emptySaved').hidden=rows.length>0;
}
function fillRecords(grid,rows){
 grid.innerHTML=rows.map((r,i)=>{
  const isMv=r.type==='MV',isVideo=r.category==='指尖与弹唱'||isMv;
  const cover=isMv?cardCoverFor(r):singleCoverFor(r);
  const releaseTime=isVideo&&r.date?r.time:context.get(r.id).year;
  const play=isVideo?'<span class="record-video-play"><svg viewBox="0 0 16 16" width="12" height="12" focusable="false"><path d="M5 3.5 12 8l-7 4.5Z" fill="currentColor"/></svg></span>':'';
  const meta=isVideo?`${escapeHtml(r.platform)} ↗` : escapeHtml(r.category||r.platform||'往事');
  return `<article class="record${isVideo?' record-video':''}" data-song-id="${r.id}">${resourceLink(r,'record-open',`<div class="album-art cover${i%4}" aria-hidden="true">${cover?`<img class="single-cover" src="${escapeHtml(cover)}" alt="" width="160" height="160" decoding="async" loading="eager">`:''}${play}</div><h3>${escapeHtml(cleanTitle(r.title))}</h3><p>${meta} · ${escapeHtml(releaseTime)}</p>`)}${songNoteMarkup(r)}${isMv?songLinkMarkup(r):mvLinkMarkup(r)}<button class="save ${saved.has(r.id)?'saved':''}" data-save="${r.id}" aria-label="${saved.has(r.id)?'取消收藏':'收藏'} ${escapeHtml(r.title)}" aria-pressed="${saved.has(r.id)}">${saved.has(r.id)?'♥':'♡'}</button></article>`;
 }).join('');
 grid.querySelectorAll('[data-save]').forEach(button=>button.onclick=()=>toggleSave(parseItemId(button.dataset.save)));
}
function renderFilters(){
 $('#filters').innerHTML=singleCategories.map((name,index)=>`<button class="song-chapter ${name===singleCategory?'active':''}" data-category="${name}" aria-pressed="${name===singleCategory}"><span class="song-chapter-number">0${index+1}</span><span class="song-chapter-name">${name}</span><span class="song-chapter-count">${singles.filter(r=>r.category===name).length} ${name==='指尖与弹唱'?'条记录':'首'}</span><span class="song-chapter-line" aria-hidden="true"></span></button>`).join('');
 document.querySelectorAll('[data-category]').forEach(button=>button.onclick=()=>{singleCategory=button.dataset.category;limit=8;updateCount();renderFilters();renderRecords()});
}

let vlogLimit=12,vlogAutoQuery=null;
$('#vlogProgram').innerHTML='<option value="all">全部节目 / 工作</option>'+[...new Set(vlogs.map(r=>r.program))].map(v=>`<option value="${escapeHtml(v)}">${escapeHtml(cleanTitle(v))}</option>`).join('');
$('#vlogYear').innerHTML='<option value="all">全部年份</option>'+[...new Set(vlogs.map(r=>r.year))].sort().reverse().map(v=>`<option>${v}</option>`).join('');
function renderVlogs(){
 const search=$('#vlogSearch').value.trim().toLowerCase(),program=$('#vlogProgram').value,year=$('#vlogYear').value;
 $('#vlogContext').hidden=program==='all';$('#vlogContext').innerHTML=program!=='all'?`${escapeHtml(cleanTitle(program))} · 幕后记录 <a href="#vlog">查看全部 VLOG ↗</a>`:'';
 const rows=vlogs.filter(r=>(program==='all'||r.program===program)&&(year==='all'||r.year===year)&&[r.title,r.program,r.author].join(' ').toLowerCase().includes(search)).sort((a,b)=>b.date.localeCompare(a.date));
 $('#vlogCount').textContent=`${rows.length} 条 VLOG`;window.AIR_WARM_VIDEO_COVERS?.(rows.slice(0,4),true);
 $('#vlogCards').innerHTML=rows.slice(0,vlogLimit).map((r,index)=>{const cover=cardCoverFor(r),preview=previewId(r),visual=`<div class="vlog-visual">${cover?`<img src="${escapeHtml(cover)}" alt="${escapeHtml(r.title)}封面" decoding="async" loading="${index<4?'eager':'lazy'}" fetchpriority="${index<2?'high':'auto'}">`:`<span class="vlog-platform">${escapeHtml(r.platform)}<i>VLOG</i></span>`}<span class="vlog-play">${preview?'▷ 站内预览':'前往微博 ↗'}</span></div>`;return `<article class="vlog-card">${preview?`<button class="stage-preview-button" data-preview="${r.id}" aria-label="预览 ${escapeHtml(r.title)}">${visual}</button>`:resourceLink(r,'stage-preview-button',visual)}<div class="vlog-meta"><time datetime="${r.date}">${r.time}</time><span>${escapeHtml(r.author)}</span></div><h3>${resourceLink(r,'stage-title',escapeHtml(r.title)+' ↗')}</h3><p>${escapeHtml(cleanTitle(r.program))}</p></article>`}).join('');
 $('#vlogMore').hidden=rows.length<=vlogLimit;$('#vlogEmpty').hidden=rows.length>0;bindOpen($('#vlogCards'));
}
for(const selector of ['#vlogSearch','#vlogProgram','#vlogYear'])$(selector).addEventListener(selector==='#vlogSearch'?'input':'change',()=>{if(selector==='#vlogProgram'&&vlogAutoQuery!==null&&$('#vlogSearch').value===vlogAutoQuery){vlogAutoQuery=$('#vlogProgram').value==='all'?'':$('#vlogProgram').value;$('#vlogSearch').value=vlogAutoQuery;}if(selector==='#vlogSearch')vlogAutoQuery=null;vlogLimit=12;renderVlogs()});
$('#vlogMore').onclick=()=>{vlogLimit+=12;renderVlogs()};

const stages=window.AIR_BOOT_STAGES;
let stageLimit=6,stageCategory='all';
const mvList=[...musicVideos].sort((a,b)=>b.date.localeCompare(a.date));
function updateStagePrograms(){
 const select=$('#stageProgram'),previous=select.value,year=$('#stageYear').value;
 const shows=[...new Set(stages.filter(r=>(stageCategory==='all'||r.category===stageCategory)&&(year==='all'||r.year===year)).sort(window.AIR_STAGE_ORDER).map(r=>r.show))];
 select.innerHTML='<option value="all">全部节目 / 演出</option>'+shows.map(show=>`<option value="${escapeHtml(show)}">${escapeHtml(show)}</option>`).join('');
 select.value=shows.includes(previous)?previous:'all';
}
function stageCardMarkup(record,index,isMv){
 const cover=cardCoverFor(record),preview=previewId(record),title=escapeHtml(cleanTitle(record.title));
 const label=escapeHtml(isMv?record.platform:record.show);
 const date=escapeHtml(record.date?record.time:[record.year,record.time].filter(Boolean).join(' · '));
 const poster=cover?`<img class="stage-cover" src="${escapeHtml(cover)}" alt="${title}${isMv?' MV':'舞台'}封面" decoding="async" loading="${index<3?'eager':'lazy'}" fetchpriority="${index<2?'high':'auto'}">`:`<span class="stage-cover-label">${isMv?title:label}</span>`;
 const visual=`<div class="stage-visual${cover?'':' stage-without-cover'}">${poster}<span class="play">${preview?'▷':'↗'}</span><small>${date}</small>${preview?'<span class="preview-badge">站内预览</span>':record.platform?`<span class="preview-badge">${escapeHtml(record.platform)} ↗</span>`:''}</div>`;
 const action=preview?`<button class="stage-preview-button" data-preview="${record.id}" aria-label="预览${title}">${visual}</button>`:resourceLink(record,'stage-preview-button',visual);
 return `<article class="stage-card"${isMv?` id="${record.id}"`:''}>${action}<h3>${resourceLink(record,'stage-title',title+' ↗')}</h3><p>${label}</p>${isMv?songLinkMarkup(record):alternateLinksMarkup(record,true)}</article>`;
}
function renderStages(){
 const isMv=stageCategory==='mv';
 const year=$(isMv?'#mvYear':'#stageYear').value;
 const program=$('#stageProgram').value,query=$('#mvSearch').value.trim().toLowerCase();
 const all=isMv?mvList.filter(r=>(year==='all'||r.year===year)&&r.title.toLowerCase().includes(query)):
  stages.filter(r=>(stageCategory==='all'||r.category===stageCategory)&&(year==='all'||r.year===year)&&(program==='all'||r.show===program)).sort(window.AIR_STAGE_ORDER);
 $('#stageControls').hidden=isMv;$('#mvControls').hidden=!isMv;
 $('#stageCount').textContent=`${all.length} ${isMv?'支 MV':'个舞台'}`;
 $('#stageEmpty').hidden=all.length>0;
 $('#stageEmpty').textContent=isMv?'没有找到匹配的 MV。':'没有找到匹配的舞台。';
 const rows=all.slice(0,stageLimit);
 window.AIR_WARM_VIDEO_COVERS?.(rows.slice(0,3),true);
 $('#stageCards').innerHTML=rows.map((record,index)=>stageCardMarkup(record,index,isMv)).join('');
 $('#stageMore').textContent=isMv?'更多 MV ↓':'更多舞台 ↓';
 $('#stageMore').hidden=all.length<=stageLimit;
 bindOpen($('#stageCards'));
}
function bindOpen(root){root.querySelectorAll('[data-preview]').forEach(button=>button.onclick=()=>openItem(parseItemId(button.dataset.preview),{preview:true}))}
let interviewType='全部',interviewLimit=12;
const interviewTypes=['全部','视频','播客','图文'];
$('#interviewYear').innerHTML='<option value="all">全部年份</option>'+[...new Set(interviews.map(r=>r.year))].sort().reverse().map(year=>`<option value="${year}">${year}</option>`).join('');
$('#interviewWork').innerHTML='<option value="all">全部作品 / 节目</option>'+[...new Set(interviews.map(r=>r.work).filter(Boolean))].map(work=>`<option value="${escapeHtml(work)}">${escapeHtml(work)}</option>`).join('');
function renderInterviews(){
 const query=$('#interviewSearch').value.trim().toLowerCase(),year=$('#interviewYear').value,work=$('#interviewWork').value;
 const rows=interviews.filter(r=>(interviewType==='全部'||r.type===interviewType)&&(year==='all'||r.year===year)&&(work==='all'||r.work===work)&&[r.title,r.author,r.work,r.platform].join(' ').toLowerCase().includes(query)).sort((a,b)=>b.date.localeCompare(a.date)||a.sourceRow-b.sourceRow);
 $('#interviewTypes').innerHTML=interviewTypes.map(type=>`<button data-interview-type="${type}" class="${type===interviewType?'active':''}" aria-pressed="${type===interviewType}">${type}</button>`).join('');
 $('#interviewCount').textContent=`${rows.length} 条访谈`;
 $('#interviewContext').hidden=work==='all';
 $('#interviewContext').innerHTML=work==='all'?'':`${escapeHtml(work)} <a href="#interviews">查看全部访谈 ↗</a>`;
 $('#interviewList').innerHTML=rows.slice(0,interviewLimit).map((r,index)=>{
  const preview=previewId(r),cover=r.cardCover||r.cover,action=r.type==='播客'?'去收听':r.type==='图文'?'阅读全文':'打开视频';
  const visual=cover?`<div class="interview-poster"><img src="${escapeHtml(cover)}" alt="${escapeHtml(r.title)}封面" width="480" height="270" decoding="async" loading="${index<3?'eager':'lazy'}"><span>${preview?'▷ 站内预览':escapeHtml(action)+' ↗'}</span></div>`:`<span class="interview-open-label">${action} ↗</span>`;
  return `<article class="interview-item"><div class="interview-content"><div class="interview-meta"><time datetime="${r.date}">${r.time}</time><span>${escapeHtml(r.type)}</span><span>${escapeHtml(r.platform)}</span></div><h3>${resourceLink(r,'interview-title',escapeHtml(r.title)+' ↗')}</h3><div class="interview-credit"><span>${escapeHtml(r.author)}</span>${r.work?`<span class="interview-work">${escapeHtml(r.work)}</span>`:''}</div></div><div class="interview-media">${preview?`<button class="stage-preview-button" data-preview="${r.id}" aria-label="预览访谈：${escapeHtml(r.title)}">${visual}</button>`:resourceLink(r,'interview-resource',visual)}</div></article>`;
 }).join('');
 $('#interviewEmpty').hidden=rows.length>0;$('#interviewMore').hidden=rows.length<=interviewLimit;
 document.querySelectorAll('[data-interview-type]').forEach(button=>button.onclick=()=>{interviewType=button.dataset.interviewType;interviewLimit=12;renderInterviews()});
 bindOpen($('#interviewList'));
}
for(const selector of ['#interviewSearch','#interviewYear','#interviewWork'])$(selector).addEventListener(selector==='#interviewSearch'?'input':'change',()=>{interviewLimit=12;renderInterviews()});
$('#interviewMore').onclick=()=>{interviewLimit+=12;renderInterviews()};
const songPool=data.filter(r=>resourceUrl(r)&&r.type==='音乐'&&!eventIds.has(r.id));let lastEncounter=null;
function showSongEgg(r,anchor){
 const note=originalSongNote(r),fields=songMetadata(r);
 $('#eggBubble').dataset.recordId=String(r.id);
 $('#eggKind').textContent='歌曲';$('#eggContent').textContent=cleanTitle(r.title)+' ↗';
 $('#eggContent').href=resourceUrl(r);$('#eggContent').target='_blank';$('#eggContent').rel='noopener noreferrer';
 $('#eggContent').onclick=()=>{$('#eggBubble').hidden=true};
 $('#eggMeta').innerHTML=fields.map(([label,value])=>`<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('');
 $('#eggMeta').hidden=!fields.length;
 $('#eggNote').textContent=note;$('#eggNote').hidden=!note;$('#eggNoteLabel').hidden=!note;
 const width=Math.min(310,window.innerWidth-32),rect=anchor.getBoundingClientRect();
 $('#eggBubble').style.width=width+'px';$('#eggBubble').hidden=false;
 const height=$('#eggBubble').getBoundingClientRect().height;
 $('#eggBubble').style.left=Math.max(16,Math.min(window.innerWidth-width-16,rect.left-width+35))+'px';
 $('#eggBubble').style.top=Math.max(88,Math.min(window.innerHeight-height-16,rect.top-height+20))+'px';
}
function encounter(anchor){
 const eligible=songPool.filter(r=>r.id!==lastEncounter),pool=eligible.length?eligible:songPool;
 if(!pool.length)return;
 const r=pool[Math.floor(Math.random()*pool.length)];lastEncounter=r.id;showSongEgg(r,anchor);
}
$('#companionJelly').onclick=event=>encounter(event.currentTarget);
$('.egg-dismiss').onclick=()=>{$('#eggBubble').hidden=true};
document.addEventListener('click',event=>{if(!event.target.closest('#eggBubble,#heroJelly,#companionJelly'))$('#eggBubble').hidden=true});
document.addEventListener('keydown',event=>{if(event.key==='Escape')$('#eggBubble').hidden=true});
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');let motionPaused=reducedMotion.matches;
try{const pref=localStorage.getItem('air-ocean-motion');if(pref!==null)motionPaused=pref==='paused'}catch{}
function updateMotion(){document.body.classList.toggle('motion-paused',motionPaused);updateCompanion()}
let scrollQueued=false;
function updateCompanion(){const y=window.scrollY,range=Math.max(1,document.documentElement.scrollHeight-window.innerHeight),ratio=Math.min(1,y/range);$('.jelly-companion').classList.toggle('visible',document.body.dataset.route!=='home');$('.jelly-companion').style.setProperty('--jelly-drift',motionPaused?'0px':`${Math.sin(ratio*Math.PI*4)*12}px`)}
window.addEventListener('scroll',()=>{if(!scrollQueued){scrollQueued=true;requestAnimationFrame(()=>{updateCompanion();scrollQueued=false})}},{passive:true});
$('#loadMore').onclick=()=>{limit+=12;renderRecords()};
$('#moreSaved').onclick=()=>{savedLimit+=12;renderSaved()};
$('#stageMore').onclick=()=>{stageLimit+=9;renderStages()};
$('#stageYear').innerHTML+=[...new Set(stages.map(r=>r.year))].filter(year=>year!=='待补').sort().reverse().map(year=>`<option value="${year}">${year}</option>`).join('');
$('#mvYear').innerHTML+=[...new Set(mvList.map(r=>r.year))].map(year=>`<option value="${year}">${year}</option>`).join('');
updateStagePrograms();
$('#stageYear').onchange=()=>{stageLimit=6;updateStagePrograms();renderStages()};
$('#stageProgram').onchange=()=>{stageLimit=6;renderStages()};
const stageButtons=$('#stageCategories').querySelectorAll('button');
function syncStageButtons(){
 stageButtons.forEach(button=>{const active=button.dataset.stageCategory===stageCategory;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active))});
}
stageButtons.forEach(button=>button.onclick=()=>{
 const category=button.dataset.stageCategory;
 if(category==='mv'){
  location.hash='stage/mv';
  return;
 }
 const wasMv=stageCategory==='mv';
 stageCategory=category;stageLimit=6;$('#stageProgram').value='all';
 syncStageButtons();updateStagePrograms();
 if(wasMv)location.hash='stage';else renderStages();
});
$('#mvSearch').oninput=$('#mvYear').onchange=()=>{
 if(location.hash.startsWith('#stage/mv/')){
  history.replaceState(null,'','#stage/mv');routeKey='stage/mv';routeTarget=null;
 }
 stageLimit=6;renderStages();
};
$('.close').onclick=()=>$('#detail').close();$('#detail').addEventListener('click',event=>{if(event.target===$('#detail')){const rect=$('#detail').getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)$('#detail').close()}});
$('#detail').addEventListener('close',()=>{$('#detail').querySelectorAll('iframe').forEach(frame=>frame.remove());$('#detail').classList.remove('media-dialog')});
const scrollPositions=new Map();let routeKey='',routeTarget=null;
if('scrollRestoration' in history)history.scrollRestoration='manual';
const pageTitles={me:'个人主页',journey:'来时的路',music:'散落的歌',stories:'TMI 时刻',stage:'舞台',vlog:'VLOG',interviews:'访谈',messages:'歌迷寄语'};
function scrollRoute(){
 if(routeTarget?.isConnected)routeTarget.scrollIntoView({block:'start',behavior:'instant'});
 else window.scrollTo({top:scrollPositions.get(routeKey)||0,behavior:'instant'});
}
// Bring a deep-linked section into view without moving the page vertically.
function revealCurrentTab(){
 const tabs=$('.main-tabs');
 const active=tabs.querySelector('[aria-current="page"]');
 if(!active || tabs.scrollWidth<=tabs.clientWidth)return;
 const item=active.getBoundingClientRect(), bar=tabs.getBoundingClientRect();
 const inset=parseFloat(getComputedStyle(tabs).paddingLeft);
 if(item.left<bar.left+inset)tabs.scrollLeft+=item.left-bar.left-inset;
 else if(item.right>bar.right-inset)tabs.scrollLeft+=item.right-bar.right+inset;
}
function renderRoute(){
 if(routeKey)scrollPositions.set(routeKey,window.scrollY);
 routeTarget=null;
 const [requested,requestedChapter,requestedTopic]=location.hash.slice(1).split('/');const legacyLyrics=requested==='lyrics';const page=Object.hasOwn(pageTitles,requested)?requested:'journey';if(!Object.hasOwn(pageTitles,requested))history.replaceState(null,'','#journey');
 if(legacyLyrics)document.body.dataset.openLyrics='true';
 else if($('#lyricsDialog')?.open)$('#lyricsDialog').close();
 if(page==='journey'&&requestedChapter!==undefined&&/^\d$/.test(requestedChapter))chapter=Math.min(4,Number(requestedChapter));
 routeKey=page==='journey'&&!requestedTopic?`journey/${chapter}`:location.hash.slice(1);
 let targetSong=null,targetMv=null;
 if(page==='journey'&&/^\d+$/.test(requestedTopic||'')){
  const id=Number(requestedTopic),group=context.get(id);
  if(mvBySong.has(id)&&group?.chapter===chapter){
   targetSong=songsById.get(id);treeFilter='全部';expanded.add(group.record.id);
  }
 }
 if(page==='music'&&requestedChapter==='song'){
  const song=songsById.get(requestedTopic);
  if(song?.category&&mvBySong.has(song.id)){
   targetSong=song;singleCategory=song.category;
   limit=Math.max(8,getRecords().findIndex(r=>r.id===song.id)+1);updateCount();renderFilters();
  }
 }
 if(page==='stage'){
  if(requestedChapter==='mv'){
   stageCategory='mv';stageLimit=6;
   targetMv=mvList.find(r=>r.id===requestedTopic);
   $('#mvSearch').value=targetMv?.title||'';$('#mvYear').value='all';
  }else if(stageCategory==='mv'){
   stageCategory='all';stageLimit=6;updateStagePrograms();
  }
  syncStageButtons();
 }
 if(page==='vlog'){
  let topic='';try{topic=decodeURIComponent(requestedTopic||'')}catch{}
  const program=requestedChapter==='show'&&vlogs.some(r=>r.program===topic)?topic:'all';
  $('#vlogProgram').value=program;$('#vlogYear').value='all';vlogAutoQuery=program==='all'?'':program;$('#vlogSearch').value=vlogAutoQuery;vlogLimit=12;renderVlogs();
 }
 if(page==='interviews'){
  let work='';try{work=decodeURIComponent(requestedTopic||'')}catch{}
  $('#interviewWork').value=requestedChapter==='work'&&interviews.some(r=>r.work===work)?work:'all';
  $('#interviewYear').value='all';$('#interviewSearch').value='';interviewType='全部';interviewLimit=12;renderInterviews();
 }
 if($('#detail').open)$('#detail').close();$('#eggBubble').hidden=true;
 document.querySelectorAll('main > .page').forEach(section=>{section.hidden=section.id!==page});
 $('#journeyCover').hidden=page==='messages'||page==='me';
 document.body.dataset.route=page;document.title=page==='home'?pageTitles.home:`${pageTitles[page]} · 艾热 AIR`;
 document.querySelectorAll('.nav a').forEach(link=>{if(link.getAttribute('href')==='#'+page)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current')});
 revealCurrentTab();
 if(page==='me'){
  const collection=requestedChapter==='saved';
  $('#profile-saved').hidden=!collection;
  $('#fp-content').hidden=collection;
  document.querySelectorAll('.profile-links a').forEach(link=>{
   if(link.hash===(collection?'#me/saved':'#me'))link.setAttribute('aria-current','page');
   else link.removeAttribute('aria-current');
  });
  if(collection)renderSaved();
 }
 if(page==='journey')renderTree();if(page==='music')renderRecords();if(page==='stage')renderStages();updateCompanion();
 if(targetSong)routeTarget=$(`#${page} [data-song-id="${targetSong.id}"]`);
 if(page==='stage'&&stageCategory==='mv')routeTarget=targetMv?document.getElementById(targetMv.id):$('#stageCategories');
 requestAnimationFrame(scrollRoute);
 if(legacyLyrics)document.dispatchEvent(new Event('air:open-lyrics'));
}
window.addEventListener('hashchange',renderRoute);
renderTree();renderFilters();renderStories();updateCount();renderRoute();updateMotion();
// Hash routes should open at the cover, rather than jump to the section's anchor.
window.addEventListener('load',()=>requestAnimationFrame(scrollRoute));
document.querySelectorAll('.nav a[href^="#"]').forEach(link=>link.addEventListener('click',event=>{if(link.hash===location.hash){event.preventDefault();window.scrollTo({top:0,behavior:'instant'})}}));
