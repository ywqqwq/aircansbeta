import {BATCH_SIZE,buildArchive} from './zip.js?v=20261108-8';
const $=selector=>document.querySelector(selector);
const start=$('#adminExportZip'), cancel=$('#adminExportCancel'), status=$('#adminExportStatus'), error=$('#adminExportError'), parts=$('#adminExportParts');
let snapshot=null, controller=null;
function busy(value) {
  start.disabled=value;cancel.hidden=!value;$('#adminZipScope').disabled=value;
  document.querySelector('#adminExportPdf').disabled=value;document.querySelector('#adminPdfScope').disabled=value;
  for (const button of parts.querySelectorAll('button')) button.disabled=value;
}
async function response(url,signal) {
  const res=await fetch(url,{credentials:'same-origin',cache:'no-store',signal});
  if (!res.ok) throw new Error('读取失败，请确认主管理员登录仍有效后重试。');
  return res;
}
async function downloadPart(part,button) {
  controller=new AbortController();busy(true);error.textContent='';
  try {
    const blob=await buildArchive(snapshot,part,{
      signal:controller.signal,
      async fetchImage(id,signal) {
        const res=await response(`/api/admin/images/${encodeURIComponent(id)}?scope=${snapshot.scope||"all"}`,signal);
        return {type:res.headers.get('content-type')?.split(';')[0],bytes:new Uint8Array(await res.arrayBuffer())};
      },
      onProgress(done,total){status.textContent=`正在打包第 ${part+1} 包：${done} / ${total} 条，请保持页面打开…`;}
    });
    controller.signal.throwIfAborted();
    const url=URL.createObjectURL(blob), a=document.createElement('a');a.href=url;
    a.download=`aircans-${snapshot.scope||"all"}-${snapshot.exportedAt.slice(0,10)}-part-${part+1}.zip`;
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    button.textContent=`第 ${part+1} 包 · 再次下载`;
    status.textContent=`第 ${part+1} 包已生成并发起下载，请在浏览器下载列表确认保存。解压后打开 index.html，即可查看文字和对应图片。`;
  } catch(e) {
    if(e.name==='AbortError') status.textContent='已取消本次打包，可以重新下载。';
    else {status.textContent='此包未完成，未生成不完整的备份。';error.textContent=e.message;}
  } finally {busy(false);controller=null;}
}
start.onclick=async()=>{
  controller=new AbortController();busy(true);error.textContent='';status.textContent='正在读取所选范围的寄语…';
  let autoButton=null;
  try {
    const res=await response(`/api/admin/export?scope=${$('#adminZipScope').value}`,controller.signal);
    if (!res.headers.get('content-type')?.includes('application/json')) throw new Error('登录已过期，请重新登录管理员后台。');
    snapshot=await res.json();
    if (!Array.isArray(snapshot.letters)) throw new Error('寄语记录读取失败，请重试。');
    parts.replaceChildren();
    const count=Math.ceil(snapshot.letters.length/BATCH_SIZE);
    for(let part=0;part<count;part++) {
      const button=document.createElement('button');button.className='letter-secondary';button.textContent=`下载第 ${part+1} 包（${part*BATCH_SIZE+1}–${Math.min((part+1)*BATCH_SIZE,snapshot.letters.length)} 条）`;
      button.onclick=()=>downloadPart(part,button);parts.append(button);if(count===1) autoButton=button;
    }
    status.textContent=count?`共 ${snapshot.letters.length} 条寄语，分为 ${count} 包。请逐包点击下载，包含对应图片。`:'目前没有可导出的寄语。';
  }catch(e){status.textContent='';error.textContent=e.name==='AbortError'?'已取消读取。':e.message;}
  finally{busy(false);controller=null;}
  if(autoButton) await downloadPart(0,autoButton);
};
cancel.onclick=()=>controller?.abort();
