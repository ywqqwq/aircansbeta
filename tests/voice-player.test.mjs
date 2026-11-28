import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source=await readFile(new URL('../voice-player.js',import.meta.url),'utf8');
function fixture(){
 const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',setAttribute(k,v){this[k]=v;}});return nodes.get(id);};
 const box={querySelector:node,style:{setProperty(k,v){this[k]=v;}}};let boxes=0,loads=0,plays=0;
 const window={};runInNewContext(source,{window,document:{createElement(){boxes++;return box;}}});
 const events={};const audio={hidden:false,src:'/audio/one',duration:NaN,currentTime:0,paused:true,seekable:{length:0},after(){},getAttribute(){return this.src;},addEventListener(e,fn){events[e]=fn;},load(){loads++;this.currentTime=0;this.duration=NaN;},async play(){plays++;this.paused=false;events.play();},pause(){this.paused=true;events.pause();}};
 return {window,audio,box,node,events,get boxes(){return boxes;},get loads(){return loads;},get plays(){return plays;}};
}
test('saved duration is visible before playback, including unknown WebM metadata',async()=>{
 const c=fixture();c.window.AirVoicePlayer.mount(c.audio,12300);
 assert.equal(c.node('.air-voice-time').textContent,'00:00 / 00:13');assert.equal(c.plays,0);assert.equal(c.audio.hidden,true);
 c.audio.duration=Infinity;c.events.durationchange();assert.equal(c.node('.air-voice-time').textContent,'00:00 / 00:13');
 await c.node('button').onclick();assert.equal(c.plays,1);assert.equal(c.node('button')['aria-label'],'暂停语音');
 c.audio.currentTime=3;c.events.timeupdate();assert.equal(c.node('.air-voice-time').textContent,'00:03 / 00:13');assert.ok(parseFloat(c.box.style['--voice-progress'])>20);
 await c.node('button').onclick();assert.equal(c.audio.paused,true);
});
test('actual metadata and seekable ranges update progress; an older long recording is not clamped',()=>{
 const c=fixture();c.window.AirVoicePlayer.mount(c.audio,60000);assert.equal(c.node('.air-voice-time').textContent,'00:00 / 01:00');
 c.audio.duration=59.4;c.audio.seekable={length:1,start:()=>0,end:()=>59.4};c.events.loadedmetadata();assert.equal(c.node('input').disabled,false);
 c.node('input').value='70';c.node('input').oninput();assert.equal(c.audio.currentTime,59.4);
});
test('reused detail player resets source and duration and hides for non-voice messages',()=>{
 const c=fixture();c.window.AirVoicePlayer.mount(c.audio,20000);c.audio.currentTime=8;c.audio.duration=20;
 c.audio.src='/audio/two';c.audio.hidden=false;c.window.AirVoicePlayer.mount(c.audio,5000);
 assert.equal(c.boxes,1);assert.equal(c.node('.air-voice-time').textContent,'00:00 / 00:05');assert.equal(c.box.hidden,false);
 c.audio.src=null;c.audio.hidden=true;c.window.AirVoicePlayer.mount(c.audio,undefined);assert.equal(c.box.hidden,true);
});
test('playback errors allow retry without losing known duration',async()=>{
 const c=fixture();c.window.AirVoicePlayer.mount(c.audio,10000);c.audio.play=async()=>{throw Error('network');};await c.node('button').onclick();assert.match(c.node('.air-voice-error').textContent,/重试/);assert.equal(c.node('.air-voice-time').textContent,'00:00 / 00:10');
});

test('ended explicitly restores the play button even if paused is stale, and replay starts at zero',async()=>{
 const c=fixture();c.window.AirVoicePlayer.mount(c.audio,3000);await c.node('button').onclick();
 c.audio.currentTime=3;c.audio.ended=true;c.audio.pause=()=>{};c.events.ended();
 assert.equal(c.node('button')['aria-label'],'播放语音');assert.equal(c.node('button').textContent,'▶');
 c.audio.play=async()=>{assert.equal(c.audio.currentTime,0);c.audio.ended=false;c.audio.paused=false;c.events.play();};
 await c.node('button').onclick();assert.equal(c.node('button')['aria-label'],'暂停语音');
});
test('ended property restores play state even before the ended event arrives',()=>{
 const c=fixture();c.window.AirVoicePlayer.mount(c.audio,3000);c.audio.currentTime=3;c.audio.paused=false;c.audio.ended=true;c.events.timeupdate();assert.equal(c.node('button')['aria-label'],'播放语音');
});
