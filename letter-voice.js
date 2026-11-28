// Audio attachment controller for the existing letter form. No network or microphone access on mount.
(() => {
  'use strict';
  const MAX_MS=20000, MAX_BYTES=1024*1024;
  window.AirLetterVoice = { mount(root, onChange) {
    const $ = id => root.querySelector('#'+id);
    let data=null,url='',recorder=null,stream=null,timer=null,busy=false,generation=0,sessionOwned=false;
    const status = text => $('letterVoiceStatus').textContent=text;
    function render(){
      const recording=!!recorder&&recorder.state==='recording';
      $('letterVoiceStudio').dataset.state=recording?'recording':busy?'busy':data?'ready':'idle';
      $('letterVoiceRecord').hidden=recording;
      $('letterVoiceRecordLabel').textContent=data?'重新录音':'开始录音';
      $('letterVoiceRecord').disabled=busy;
      $('letterVoiceStop').hidden=!recorder||recorder.state!=='recording';
      onChange();
    }
    function setAudioSession(type){
      try{if(navigator.audioSession){navigator.audioSession.type=type;return true;}}catch{}
      return false;
    }
    function release(mode='auto'){
      clearInterval(timer);timer=null;stream?.getTracks().forEach(t=>t.stop());stream=null;
      if(sessionOwned){setAudioSession(mode);if(mode==='auto')sessionOwned=false;}
    }
    function stop(){if(recorder?.state==='recording')recorder.stop();}
    function suspend(){
      ++generation;stop();release();recorder=null;busy=false;render();
      if(!data)status('录音已停止，可以重新录制。');
    }
    function clear(){
      suspend();data=null;
      if(url)URL.revokeObjectURL(url);url='';
      const audio=$('letterVoicePreview');audio.pause();audio.removeAttribute('src');audio.hidden=true;window.AirVoicePlayer?.mount(audio,0);
      $('letterVoiceTimer').textContent='00:00 / 00:20';
      status('准备好了，就按下录音键。');render();
    }
    function setAudio(blob,durationMs){
      data={blob,durationMs:Math.max(1,Math.round(durationMs))};
      const audio=$('letterVoicePreview');
      url=URL.createObjectURL(blob);audio.preload='auto';audio.src=url;audio.hidden=false;
      window.AirVoicePlayer?.mount(audio,data.durationMs);
      // Only prime this local recording; public audio remains lazy-loaded.
      audio.load();
      const seconds=Math.ceil(durationMs/1000);$('letterVoiceTimer').textContent=`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')} / 00:20`;
      status(`已准备好 ${Math.ceil(durationMs/1000)} 秒语音，请先试听再提交。`);render();
    }
    $('letterVoiceRecord').onclick=async()=>{
      if(busy)return;
      if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){status('此浏览器不支持直接录音，请用支持录音的 Safari / Chrome 打开。');return;}
      clear();const seq=++generation;busy=true;render();status('请允许使用麦克风…');
      try{
        sessionOwned=setAudioSession('play-and-record');
        const acquired=await navigator.mediaDevices.getUserMedia({audio:true});
        if(seq!==generation){acquired.getTracks().forEach(t=>t.stop());return;}
        stream=acquired;
        const type=['audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/webm;codecs=opus','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported(t));
        const recording=new MediaRecorder(stream,{audioBitsPerSecond:64000,...(type?{mimeType:type}:{})});recorder=recording;
        const chunks=[];let bytes=0,failed=false;const started=Date.now();
        recording.ondataavailable=event=>{if(seq!==generation)return;if(event.data.size){chunks.push(event.data);bytes+=event.data.size;if(bytes>MAX_BYTES){failed=true;stop();}}};
        recording.onerror=()=>{if(seq!==generation)return;failed=true;stop();release();recorder=null;busy=false;status('录音中断，请重新录制。');render();};
        recording.onstop=()=>{
          if(seq!==generation)return;
          const elapsed=Date.now()-started;
          const playable=!failed&&elapsed<=MAX_MS+1000&&chunks.some(chunk=>chunk.size);
          release(playable?'playback':'auto');recorder=null;busy=false;
          if(failed||elapsed>MAX_MS+1000){status('录音中断，或超出 20 秒 / 1 MB 限制，请重新录制。');render();return;}
          const blob=new Blob(chunks,{type:recording.mimeType});
          if(blob.size)setAudio(blob,Math.min(MAX_MS,elapsed));else {status('没有录到声音，请重试。');render();}
        };
        recording.start(250);render();status('正在录音…轻点结束');
        timer=setInterval(()=>{const seconds=Math.min(MAX_MS/1000,Math.floor((Date.now()-started)/1000));$('letterVoiceTimer').textContent=`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')} / 00:20`;if(seconds>=MAX_MS/1000)stop();},200);
      }catch(e){if(seq!==generation)return;release();recorder=null;busy=false;status(e.name==='NotAllowedError'?'麦克风未获授权，请在浏览器中允许录音后重试。':'无法启动录音，请重试。');render();}
    };
    $('letterVoiceStop').onclick=stop;
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&busy)suspend();});
    window.addEventListener('pagehide',suspend);
    return {get data(){return data;},get busy(){return busy;},clear,suspend};
  }};
})();
