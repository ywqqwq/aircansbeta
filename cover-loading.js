// Read the existing song metadata so adding songs needs no extra preload list.
(() => {
 const songs=window.AIR_ADDITIONS.singles,covers=window.AIR_SINGLE_COVERS;
 const firstCategory=songs[0]?.category;
 const edits=window.AIR_JOURNEY_EDITS;
 const data=[...window.AIR_DATA.map(record=>({...record,...edits.records[record.id]})),...edits.additional];
 const config={eventIds:[2,3,4,5,10,11,12,13,20,24,25,29,30,46,57,70,71,74,76,88,89,100,110,113,118,120,122,124,126,132,139,141,149,174,182],stageRoots:[29,30,70,71,74,89,100,110,113,118,120,122,124,126,132,139,141,174,182]};
 config.eventIds.push(...edits.additional.filter(record=>record.timelineRoot).map(record=>record.id));
 window.AIR_STAGE_CONFIG=config;window.AIR_BOOT_DATA=data;
 const events=new Set(config.eventIds),stageRoots=new Set(config.stageRoots);
 const stages=[];let parent;
 for(const record of data){
  if(events.has(record.id))parent=record;
  if(!parent||!stageRoots.has(parent.id)||!record.url)continue;
  if(record.id!==30&&(parent.id===30||record.id===parent.id))continue;
  const year=parent.era||parent.time.match(/(?:19|20)\d{2}/)?.[0]||'待补';
  const dateParts=parent.time.match(/(\d{4})年(?:(\d{1,2})月)?(?:(\d{1,2})日)?/);
  const eventDate=dateParts?`${dateParts[1]}-${(dateParts[2]||'01').padStart(2,'0')}-${(dateParts[3]||'01').padStart(2,'0')}`:`${year}-01-01`;
  stages.push({...record,year,show:parent.title,eventDate,category:[118,120,124].includes(parent.id)?'gala':'variety'});
 }
 stages.push(...window.AIR_GALAS);
 window.AIR_STAGE_ORDER=(a,b)=>Number(b.year)-Number(a.year)||(b.date||b.eventDate).localeCompare(a.date||a.eventDate);
 window.AIR_BOOT_STAGES=stages;
 function firstStages(){return [...stages].sort(window.AIR_STAGE_ORDER).slice(0,3)}
 const requested=new Map();
 function warmSources(sources,firstScreen=false){
  // Optional previews should not consume extra data on constrained connections.
  const connection=navigator.connection;
  if(!firstScreen&&(connection?.saveData||['slow-2g','2g'].includes(connection?.effectiveType)))return;
  sources.forEach((src,index)=>{
   if(!src||requested.has(src))return;
   if(firstScreen){
    const hint=document.createElement('link');
    hint.rel='preload';hint.as='image';hint.href=src;
    hint.fetchPriority=index<2?'high':'low';
    document.head.append(hint);requested.set(src,hint);
   }else{
    const image=new Image();image.decoding='async';image.fetchPriority='low';
    image.onerror=()=>requested.delete(src);
    requested.set(src,image);image.src=src;
   }
  });
 }
 function warmCategory(category=firstCategory,firstScreen=false){
  warmSources(songs.filter(song=>song.category===category).slice(0,8).map(song=>{
   const cover=covers[song.id];return cover?.thumbnail||cover?.cover;
  }),firstScreen);
 }
 function warmVideos(records,firstScreen=false){
  warmSources(records.map(record=>{
   const bvid=record.url?.match(/\/video\/(BV[a-zA-Z0-9]{10})(?:\/|$)/)?.[1];
   const cover=window.AIR_STAGE_COVERS?.[bvid];
   return record.cardCover||cover?.cardCover||record.cover||cover?.cover;
  }),firstScreen);
 }
 window.AIR_WARM_VIDEO_COVERS=warmVideos;
 function firstVlogs(){
  const [route,kind,encoded]=location.hash.slice(1).split('/');
  let topic='';try{topic=decodeURIComponent(encoded||'')}catch{}
  return window.AIR_ADDITIONS.vlogs.filter(row=>route!=='vlog'||kind!=='show'||row.program===topic).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,4);
 }
 function onIntent(event){
  const button=event.target.closest('[data-category]');
  if(button)warmCategory(button.dataset.category);
  else if(event.target.closest('a[href="#music"]'))warmCategory();
  else if(event.target.closest('a[href="#vlog"]'))warmVideos(firstVlogs());
  else if(event.target.closest('a[href="#stage"]'))warmVideos(firstStages());
 }
 for(const type of ['pointerover','focusin','touchstart'])document.addEventListener(type,onIntent,{passive:true});
 // This file runs before the larger timeline and application scripts.
 if(location.hash.split('/')[0]==='#music')warmCategory(firstCategory,true);
 if(location.hash.split('/')[0]==='#vlog')warmVideos(firstVlogs(),true);
 if(location.hash.split('/')[0]==='#stage')warmVideos(firstStages(),true);
})();
