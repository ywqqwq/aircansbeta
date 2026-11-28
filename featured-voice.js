// Only the public, approved and published feed is used for cover listening.
(() => {
  const mounted=new WeakSet();
  window.AirFeaturedVoice={mount(root){
    if(mounted.has(root))return;mounted.add(root);
    const $=id=>root.querySelector('#'+id);
    let rows=[],index=0,loading=false;
    function show(){
      const host=$('letterFeaturedPlayer');host.querySelectorAll('audio').forEach(a=>a.pause());host.replaceChildren();
      const row=rows[index];
      $('letterFeaturedNext').textContent=rows.length>1?'换一段 ↻':'刷新 ↻';
      $('letterFeaturedCount').textContent=row?`${row.nickname} · ${Math.floor(Math.ceil(row.duration_ms/1000)/60)}:${String(Math.ceil(row.duration_ms/1000)%60).padStart(2,'0')}`:'';
      $('letterFeaturedName').textContent=row?(row.message?.trim()?`「${row.message.trim().replace(/\s+/g,' ')}」`:'听听这份心意'):'听听大家的声音';
      if(!row)return;
      const audio=document.createElement('audio');audio.controls=true;audio.preload='none';audio.src=row.audioUrl;audio.setAttribute('aria-label',`${row.nickname}的公开语音`);host.append(audio);
      window.AirVoicePlayer?.mount(audio,row.duration_ms);
    }
    async function load(){
      if(loading)return;loading=true;$('letterFeaturedNext').disabled=true;
      $('letterFeaturedStatus').textContent='正在寻找公开的声音…';
      try{
        const res=await fetch('/api/voice/messages?offset=0',{cache:'no-store',signal:AbortSignal.timeout(15000)});
        if(!res.ok)throw Error();const data=await res.json();
        if(!Array.isArray(data.rows))throw Error();
        rows=data.rows;index=0;show();
        $('letterFeaturedStatus').textContent=rows.length?'':'还没有公开的语音，期待你的第一声问候。';
      }catch{$('letterFeaturedStatus').textContent='声音暂时没有加载出来，可以稍后重试。';}
      finally{loading=false;$('letterFeaturedNext').disabled=false;}
    }
    $('letterFeaturedNext').onclick=()=>{if(rows.length>1){index=(index+1)%rows.length;show();}else load();};
    load();
  }};
})();
