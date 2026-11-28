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
      $('letterFeaturedPrevious').disabled=$('letterFeaturedNext').disabled=rows.length<2;
      $('letterFeaturedCount').textContent=row?`${index+1} / ${rows.length}`:'';
      $('letterFeaturedName').textContent=row?`来自「${row.nickname}」的语音`:'听听大家的声音';
      if(!row)return;
      const audio=document.createElement('audio');audio.controls=true;audio.preload='none';audio.src=row.audioUrl;audio.setAttribute('aria-label',`${row.nickname}的公开语音`);host.append(audio);
      window.AirVoicePlayer?.mount(audio,row.duration_ms);
    }
    async function load(){
      if(loading)return;loading=true;$('letterFeaturedRetry').hidden=true;
      $('letterFeaturedStatus').textContent='正在寻找公开的声音…';
      try{
        const res=await fetch('/api/voice/messages?offset=0',{cache:'no-store',signal:AbortSignal.timeout(15000)});
        if(!res.ok)throw Error();const data=await res.json();
        if(!Array.isArray(data.rows))throw Error();
        rows=data.rows;index=0;show();
        $('letterFeaturedStatus').textContent=rows.length?'':'还没有公开的语音，期待你的第一声问候。';
      }catch{$('letterFeaturedStatus').textContent='声音暂时没有加载出来，可以稍后重试。';$('letterFeaturedRetry').hidden=false;}
      finally{loading=false;}
    }
    $('letterFeaturedPrevious').onclick=()=>{if(rows.length){index=(index+rows.length-1)%rows.length;show();}};
    $('letterFeaturedNext').onclick=()=>{if(rows.length){index=(index+1)%rows.length;show();}};
    $('letterFeaturedRetry').onclick=load;
    load();
  }};
})();
