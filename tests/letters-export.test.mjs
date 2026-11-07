import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {buildArchive,BATCH_SIZE} from '../admin/zip.js';
const rows=Array.from({length:51},(_,i)=>({id:`id-${i}`,nickname:'原昵称 <script>alert(1)</script>',message:'祝福你\n音乐 & 生活',category:'music',status:i%2?'rejected':'pending',visibility:'private',name_mode:'anonymous',created_at:'2026-11-07',image_key:i===0?'photos/test.png':null}));
const snapshot={exportedAt:'2026-11-07T00:00:00Z',letters:rows};
const photo=Uint8Array.from([137,80,78,71,13,10,26,10,0,255]);
async function unpack(blob) {
  const result=spawnSync('python3',['-c',`import sys,io,zipfile,json,base64
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
 assert z.testzip() is None
 print(json.dumps({n:base64.b64encode(z.read(n)).decode() for n in z.namelist()}))`],{input:Buffer.from(await blob.arrayBuffer()),maxBuffer:8*1024*1024});
  assert.equal(result.status,0,result.stderr?.toString());
  return Object.fromEntries(Object.entries(JSON.parse(result.stdout)).map(([k,v])=>[k,Buffer.from(v,'base64')]));
}
test('ZIP opens in independent zipfile decoder with intact paired photos, text and private records',async()=>{
  const files=await unpack(await buildArchive(snapshot,0,{fetchImage:async id=>{assert.equal(id,'id-0');return {type:'image/png',bytes:photo};}}));
  assert.deepEqual(files['letters/0001-id-0/photo.png'],Buffer.from(photo));
  assert.match(files['letters/0001-id-0/letter.txt'].toString(),/原昵称/);
  assert.match(files['letters/0001-id-0/letter.txt'].toString(),/展示署名：热气球/);
  const records=JSON.parse(files['letters.json']).letters;
  assert.equal(records.length,BATCH_SIZE);assert.equal(records[1].status,'rejected');assert.equal(records[0].visibility,'private');
  assert.equal(records[0].photoFile,'letters/0001-id-0/photo.png');
  const html=files['index.html'].toString();assert.ok(!html.includes('<script>'));assert.match(html,/&lt;script&gt;/);assert.match(html,/src="letters\/0001-id-0\/photo.png"/);
  assert.ok(files['使用说明.txt']);
  const last=await unpack(await buildArchive(snapshot,1,{fetchImage:()=>assert.fail('no images in last batch')}));
  assert.deepEqual(JSON.parse(last['letters.json']).letters.map(row=>row.id),['id-50']);
});
test('missing images, invalid content and cancellation never produce an incomplete archive',async()=>{
  await assert.rejects(buildArchive(snapshot,0,{fetchImage:async()=>{throw new Error('图片不存在');}}),/图片不存在/);
  await assert.rejects(buildArchive(snapshot,0,{fetchImage:async()=>({type:'text/html',bytes:photo})}),/图片读取失败/);
  const controller=new AbortController();controller.abort();
  await assert.rejects(buildArchive(snapshot,0,{signal:controller.signal,fetchImage:()=>assert.fail('cancelled')}),{name:'AbortError'});
  await assert.rejects(buildArchive(snapshot,2,{fetchImage(){}}),/无效/);
});
