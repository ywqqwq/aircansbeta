// Audio attachment controller for the existing letter form. No network or microphone access on mount.
(() => {
  'use strict';
  const MAX_MS=20000;
  window.AirLetterVoice = { mount(root, onChange) {
    const $ = id => root.querySelector('#'+id);
    let data=null,url='',recorder=null,stream=null,timer=null,busy=false,generation=0;
    const status = text => $('letterVoiceStatus').textContent=text;
    function render(){
      const recording=!!recorder&&recorder.state==='recording';
      $('letterVoiceStudio').dataset.state=recording?'recording':busy?'busy':data?'ready':'idle';
      $('letterVoiceRecord').hidden=recording;
      $('letterVoiceRecordLabel').textContent=data?'重新录音':'开始录音';
      $('letterVoiceRecord').disabled=busy;
      $('letterVoicePick').disabled=busy;
      $('letterVoiceFile').disabled=busy;
      $('letterVoiceRemove').hidden=!data;
      $('letterVoiceRemove').disabled=busy;
      $('letterVoiceStop').hidden=!recorder||recorder.state!=='recording';
      onChange();
    }
    function release(){clearInterval(timer);timer=null;stream?.getTracks().forEach(t=>t.stop());stream=null;}
    function stop(){if(recorder?.state==='recording')recorder.stop();}
    function suspend(){
      ++generation;stop();release();recorder=null;busy=false;render();
      if(!data)status('录音已停止，可以重新录制或上传音频。');
    }
    function clear(){
      suspend();data=null;
      if(url)URL.revokeObjectURL(url);url='';
      const audio=$('letterVoicePreview');audio.pause();audio.removeAttribute('src');audio.hidden=true;window.AirVoicePlayer?.mount(audio,0);
      $('letterVoiceFile').value='';$('letterVoiceTimer').textContent='00:00 / 00:20';
      status('准备好了，就按下录音键。');render();
    }
    function setAudio(blob,durationMs){
      data={blob,durationMs:Math.max(1,Math.round(durationMs))};
      url=URL.createObjectURL(blob);$('letterVoicePreview').src=url;$('letterVoicePreview').hidden=false;window.AirVoicePlayer?.mount($('letterVoicePreview'),data.durationMs);
      const seconds=Math.ceil(durationMs/1000);$('letterVoiceTimer').textContent=`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')} / 00:20`;
      status(`已准备好 ${Math.ceil(durationMs/1000)} 秒语音，请先试听再提交。`);render();
    }
    $('letterVoiceRecord').onclick=async()=>{
      if(busy)return;
      if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){status('此浏览器不支持直接录音，请用 Safari / Chrome 打开，或选择已有音频。');return;}
      clear();const seq=++generation;busy=true;render();status('请允许使用麦克风…');
      try{
        const acquired=await navigator.mediaDevices.getUserMedia({audio:true});
        if(seq!==generation){acquired.getTracks().forEach(t=>t.stop());return;}
        stream=acquired;
        const type=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported(t));
        const recording=new MediaRecorder(stream,type?{mimeType:type}:undefined);recorder=recording;
        const chunks=[];let bytes=0,failed=false;const started=Date.now();
        recording.ondataavailable=event=>{if(seq!==generation)return;if(event.data.size){chunks.push(event.data);bytes+=event.data.size;if(bytes>5*1024*1024){failed=true;stop();}}};
        recording.onerror=()=>{if(seq!==generation)return;failed=true;stop();release();recorder=null;busy=false;status('录音中断，请重新录制。');render();};
        recording.onstop=()=>{
          if(seq!==generation)return;
          const elapsed=Date.now()-started;release();recorder=null;busy=false;
          if(failed||elapsed>MAX_MS+1000){status('录音中断、超时或文件过大，请重新录制。');render();return;}
          const blob=new Blob(chunks,{type:recording.mimeType});
          if(blob.size)setAudio(blob,Math.min(MAX_MS,elapsed));else {status('没有录到声音，请重试。');render();}
        };
        recording.start(250);render();status('正在录音…离开此步骤会取消本次录音。');
        timer=setInterval(()=>{const seconds=Math.min(MAX_MS/1000,Math.floor((Date.now()-started)/1000));$('letterVoiceTimer').textContent=`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')} / 00:20`;if(seconds>=MAX_MS/1000)stop();},200);
      }catch(e){if(seq!==generation)return;release();recorder=null;busy=false;status(e.name==='NotAllowedError'?'麦克风未获授权，请在浏览器中允许录音，或上传已有音频。':'无法启动录音，请重试或上传音频。');render();}
    };
    $('letterVoiceStop').onclick=stop;
    $('letterVoiceRemove').onclick=clear;
    $('letterVoicePick').onclick=()=>$('letterVoiceFile').click();
    $('letterVoiceFile').onchange=async()=>{
      const file=$('letterVoiceFile').files[0];if(!file||busy)return;
      clear();const seq=++generation;busy=true;render();status('正在检查音频…');let context;
      try{
        if(!file.size||file.size>5*1024*1024)throw Error('请选择 5 MB 以内的非空音频。');
        const AudioContext=window.AudioContext||window.webkitAudioContext;
        if(!AudioContext)throw Error('浏览器无法读取音频，请换 Safari / Chrome 打开。');
        context=new AudioContext();const decoded=await context.decodeAudioData(await file.arrayBuffer());
        if(seq!==generation)return;
        if(!Number.isFinite(decoded.duration)||decoded.duration<=0||decoded.duration>MAX_MS/1000)throw Error('请选择 20 秒以内的音频。');
        setAudio(file,decoded.duration*1000);
      }catch(e){if(seq===generation)status(e.message?.includes('请')?e.message:'无法读取这个音频，请选择 MP3、M4A、WAV、WebM 或 OGG。');}
      finally{await context?.close().catch(()=>{});if(seq===generation){busy=false;render();}}
    };
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&busy)suspend();});
    window.addEventListener('pagehide',suspend);
    return {get data(){return data;},get busy(){return busy;},clear,suspend};
  }};
})();
