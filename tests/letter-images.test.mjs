import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source=await readFile(new URL('../letter-images.js',import.meta.url),'utf8');
test('large image shows preview first and ignores stale loads after switching or closing',async()=>{
 const loaders=[];class Image{constructor(){loaders.push(this);}async decode(){}}
 const window={};runInNewContext(source,{window,Image});const api=window.AirLetterImages;
 const img={src:'',removeAttribute(){this.src='';}},status={textContent:''};
 api.show(img,'preview-A','full-A',status);assert.equal(img.src,'preview-A');assert.match(status.textContent,/正在加载/);
 const oldLoad=loaders[0].onload;
 api.show(img,'preview-B','full-B',status);await oldLoad();assert.equal(img.src,'preview-B');
 await loaders[1].onload();assert.equal(img.src,'full-B');assert.equal(status.textContent,'');
 api.show(img,'preview-C','full-C',status);const afterClose=loaders[2].onload;api.clear(img,status);await afterClose();assert.equal(img.src,'');
 api.show(img,'preview-D','full-D',status);loaders[3].onerror();assert.equal(img.src,'preview-D');assert.match(status.textContent,/暂时未加载/);
});


test('landscape and portrait frames follow actual image dimensions and reuse known ratios',()=>{
 const window={};runInNewContext(source,{window});
 const make=(src,w,h,complete=true)=>{const parentElement={style:{},classList:{remove(){},add(){}},setAttribute(){}};return {src,naturalWidth:w,naturalHeight:h,complete,parentElement};};
 for(const [src,w,h] of [['landscape',1500,1000],['portrait',900,1800],['signature',1200,300]]){
  const img=make(src,w,h);window.AirLetterImages.observe({querySelectorAll:()=>[img]});assert.equal(img.parentElement.style.aspectRatio,`${w} / ${h}`);
  const again=make(src,0,0,false);window.AirLetterImages.observe({querySelectorAll:()=>[again]});assert.equal(again.parentElement.style.aspectRatio,`${w} / ${h}`);
 }
 const late=make('new',0,0,false);window.AirLetterImages.observe({querySelectorAll:()=>[late]});late.naturalWidth=1600;late.naturalHeight=900;late.onload();assert.equal(late.parentElement.style.aspectRatio,'1600 / 900');
});
