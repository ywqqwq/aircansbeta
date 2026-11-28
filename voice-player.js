// Use saved duration before fetching media: some MediaRecorder WebM files have no duration metadata.
(() => {
  'use strict';
  const players=new WeakMap();
  const valid=n=>Number.isFinite(n)&&n>0;
  function time(seconds){
    const n=Math.max(0,Math.floor(seconds||0));
    return `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
  }
  window.AirVoicePlayer={mount(audio,durationMs){
    if(!audio)return;
    const hidden=audio.hidden;
    let player=players.get(audio);
    if(!player){
      const box=document.createElement('div');box.className='air-voice-player';
      const bars=[12,22,32,18,26,14,34,24,18,28,20,14,30,22,16,26,12,20,32,18,24,14,28,20];
      const shape=`<svg viewBox="0 0 240 36" preserveAspectRatio="none" aria-hidden="true">${bars.map((h,i)=>`<rect x="${i*10+2}" y="${(36-h)/2}" width="5" height="${h}" rx="2.5"/>`).join('')}</svg>`;
      box.innerHTML=`<button type="button" class="air-voice-toggle" aria-label="播放语音">▶</button><div class="air-voice-track"><div class="air-voice-waveform"><span class="air-voice-wave-base">${shape}</span><span class="air-voice-wave-played">${shape}</span><input type="range" min="0" max="1" step="0.01" value="0" aria-label="语音播放进度"></div><span class="air-voice-time"></span></div><span class="air-voice-error" role="status"></span>`;
      audio.after(box);
      const toggle=box.querySelector('button'),seek=box.querySelector('input'),clock=box.querySelector('.air-voice-time'),error=box.querySelector('.air-voice-error');
      let saved=0,source='',metadataReady=false,finished=false;
      function render(){
        const total=metadataReady&&valid(audio.duration)?audio.duration:saved;
        const current=metadataReady&&Number.isFinite(audio.currentTime)?audio.currentTime:0;
        clock.textContent=`${time(current)} / ${valid(total)?time(Math.ceil(total)):'--:--'}`;
        box.style.setProperty('--voice-progress',`${valid(total)?Math.max(0,Math.min(100,current/total*100)):0}%`);
        seek.max=String(total||1);seek.value=String(Math.min(current,total||1));
        seek.disabled=!valid(total)||!audio.seekable?.length;
        seek.setAttribute('aria-valuetext',`${time(current)}，总时长 ${time(Math.ceil(total))}`);
        const stopped=finished||audio.ended||audio.paused;
        toggle.textContent=stopped?'▶':'Ⅱ';toggle.setAttribute('aria-label',stopped?'播放语音':'暂停语音');
      }
      toggle.onclick=async()=>{
        error.textContent='';
        if(!audio.paused&&!audio.ended&&!finished){audio.pause();return;}
        if(finished||audio.ended)audio.currentTime=0;
        finished=false;
        const startedSource=source;
        try{await audio.play();}catch(e){if(source===startedSource&&e.name!=='AbortError')error.textContent='暂时无法播放，请重试。';}
        render();
      };
      seek.oninput=()=>{
        if(!audio.seekable?.length)return;
        const last=audio.seekable.length-1;
        finished=false;audio.currentTime=Math.max(audio.seekable.start(0),Math.min(Number(seek.value),audio.seekable.end(last)));render();
      };
      for(const event of ['loadedmetadata','durationchange','timeupdate','play','pause','ended','progress','canplay','emptied'])audio.addEventListener(event,()=>{
        if(event==='ended'){finished=true;audio.pause();}
        if(event==='emptied'){metadataReady=false;finished=false;}
        else if(['loadedmetadata','durationchange','timeupdate','canplay'].includes(event))metadataReady=true;
        render();
      });
      audio.addEventListener('error',()=>{error.textContent='暂时无法播放，请刷新后重试。';render();});
      player={update(ms,isHidden){
        const nextSource=audio.getAttribute('src');
        if(source!==nextSource){source=nextSource;metadataReady=false;finished=false;}
        saved=valid(Number(ms))?Number(ms)/1000:0;
        box.hidden=isHidden;error.textContent='';audio.hidden=true;render();
      }};
      players.set(audio,player);
    }
    player.update(durationMs,hidden);
  }};
})();
