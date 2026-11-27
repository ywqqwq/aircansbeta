'use strict';
const $=id=>document.getElementById(id);
let blob=null,duration=0,objectUrl=null,recorder=null,stream=null,ticker=null,started=0,ready=false,busy=false,requestKey=crypto.randomUUID(),next=null;
const say=(id,text)=>$(id).textContent=text;
function buttons(){ $('submit').disabled=!ready||!blob||busy||!!stream;$('record').disabled=busy||!!stream;$('audioFile').disabled=busy||!!stream; }
function clearAudio(){if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=null;blob=null;duration=0;$('preview').pause();$('preview').removeAttribute('src');$('preview').hidden=true;$('reset').hidden=true;$('audioFile').value='';say('timer','00:00 / 01:00');requestKey=crypto.randomUUID();buttons();}
function setAudio(value,ms){clearAudio();blob=value;duration=Math.max(1,Math.round(ms));objectUrl=URL.createObjectURL(value);$('preview').src=objectUrl;$('preview').hidden=false;$('reset').hidden=false;say('recordStatus',`已准备好 ${Math.ceil(ms/1000)} 秒录音，可以先试听。`);buttons();}
function release(){clearInterval(ticker);stream?.getTracks().forEach(track=>track.stop());stream=null;$('stop').hidden=true;document.querySelector('.recorder').classList.remove('recording');buttons();}
function stop(){if(recorder?.state==='recording')recorder.stop();}
$('record').onclick=async()=>{
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){say('recordStatus','此浏览器不能直接录音，请用 Safari / Chrome 打开，或上传已有音频。');return;}
 busy=true;buttons();say('recordStatus','请允许使用麦克风…');
 try{
  stream=await navigator.mediaDevices.getUserMedia({audio:true});clearAudio();
  const type=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported(t));
  recorder=new MediaRecorder(stream,type?{mimeType:type}:undefined);const chunks=[];let bytes=0,failed=false;
  recorder.ondataavailable=e=>{if(e.data.size){chunks.push(e.data);bytes+=e.data.size;if(bytes>5*1024*1024){failed=true;stop();}}};
  recorder.onerror=()=>{failed=true;release();say('recordStatus','录音中断，请重新录制。');};
  recorder.onstop=()=>{const ms=Math.min(60000,Date.now()-started);release();if(failed){say('recordStatus','录音失败或文件超过 5 MB，请重新录制。');return;}const value=new Blob(chunks,{type:recorder.mimeType});if(value.size)setAudio(value,ms);else say('recordStatus','未录到声音，请重试。');};
  started=Date.now();recorder.start(250);$('stop').hidden=false;document.querySelector('.recorder').classList.add('recording');say('recordStatus','正在录音…切换页面会停止录音。');
  ticker=setInterval(()=>{const seconds=Math.min(60,Math.floor((Date.now()-started)/1000));say('timer',`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')} / 01:00`);if(Date.now()-started>=60000)stop();},200);
 }catch(e){release();say('recordStatus',e.name==='NotAllowedError'?'麦克风未获授权，可以在浏览器设置中允许，或上传已有录音。':'无法启动麦克风，请重试或上传已有录音。');}
 finally{busy=false;buttons();}
};
$('stop').onclick=stop;$('reset').onclick=()=>{clearAudio();say('recordStatus','可以重新录制或选择文件。');};
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});window.addEventListener('pagehide',()=>{stop();release();});
$('audioFile').onchange=async()=>{
 const file=$('audioFile').files[0];if(!file)return;clearAudio();busy=true;buttons();say('recordStatus','正在检查音频…');
 let context;
 try{if(file.size>5*1024*1024)throw Error('音频超过 5 MB，请选择更小的文件。');if(!file.size)throw Error('文件为空。');const AudioContext=window.AudioContext||window.webkitAudioContext;if(!AudioContext)throw Error('浏览器不能读取音频时长，请换 Safari / Chrome。');context=new AudioContext();const decoded=await context.decodeAudioData(await file.arrayBuffer());if(decoded.duration>60||decoded.duration<=0)throw Error('请选择 60 秒以内的音频。');setAudio(file,decoded.duration*1000);}
 catch(e){say('recordStatus',e.message?.includes('请')?e.message:'无法读取这个音频，请尝试 MP3、M4A 或 WAV。');}
 finally{await context?.close().catch(()=>{});busy=false;buttons();}
};
function upload(form){return new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open('POST','/api/voice/messages');xhr.setRequestHeader('X-Air-Voice','1');xhr.timeout=90000;xhr.upload.onprogress=e=>{if(e.lengthComputable)$('progress').value=e.loaded/e.total*100;};xhr.onerror=()=>reject(Error('网络中断，可以重试提交。'));xhr.ontimeout=()=>reject(Error('上传超时，可以重试提交。'));xhr.onload=()=>{let data;try{data=JSON.parse(xhr.responseText);}catch{return reject(Error('服务暂不可用，请稍后重试。'));}if(xhr.status>=200&&xhr.status<300)resolve(data);else reject(Error(data.error||'上传失败。'));};xhr.send(form);});}
$('voiceForm').onsubmit=async e=>{e.preventDefault();if(!blob||busy||!ready)return;busy=true;buttons();$('reset').disabled=true;$('progress').hidden=false;$('progress').value=0;say('submitStatus','正在上传，请稍候…');const form=new FormData();for(const [key,value]of Object.entries({nickname:$('nickname').value,message:$('message').value,visibility:$('public').checked?'public':'private',nameMode:$('anonymous').checked?'anonymous':'nickname',requestKey,durationMs:String(duration),website:$('website').value}))form.set(key,value);form.set('audio',blob,'recording');try{await upload(form);clearAudio();$('message').value='';say('submitStatus','已收到你的声音，等待管理员审核。');say('recordStatus','谢谢你的留言。');}catch(e){say('submitStatus',e.message);}finally{busy=false;$('reset').disabled=false;$('progress').hidden=true;buttons();}};
async function loadWall(append=false){$('refresh').disabled=true;$('more').disabled=true;try{const response=await fetch('/api/voice/messages'+(append&&next!==null?'?offset='+next:''));const data=await response.json();if(!response.ok)throw Error(data.error);if(!append)$('voices').replaceChildren();for(const row of data.rows){const card=document.createElement('article');card.className='voice-card';const name=document.createElement('h3');name.textContent=row.nickname;const date=document.createElement('p');date.className='note';date.textContent=new Date(row.created_at).toLocaleDateString('zh-CN');const player=document.createElement('audio');player.controls=true;player.preload='none';player.src=row.audioUrl;const text=document.createElement('p');text.textContent=row.message;card.append(name,date,player,text);$('voices').append(card);}next=data.nextOffset;$('more').hidden=next===null;say('wallStatus',$('voices').children.length?'':'还没有公开的语音，期待第一段声音。');}catch(e){say('wallStatus',e.message||'语音暂时加载失败，请刷新重试。');}finally{$('refresh').disabled=false;$('more').disabled=false;}}
$('refresh').onclick=()=>loadWall();$('more').onclick=()=>loadWall(true);
(async()=>{try{const response=await fetch('/api/voice/config');const config=await response.json();ready=config.available;say('configStatus',ready?'语音服务已连接':`测试环境待配置：${[...config.missing,...(!config.schemaReady?['语音数据库建表']:[])].join('、')}。可以先录音试听。`);}catch{say('configStatus','暂时连接不到语音服务，可以先录音试听。');}buttons();loadWall();})();
