import {buildLetterPdf} from './pdf-render.js?v=20261108-6';
const $=selector=>document.querySelector(selector);
const start=$('#adminExportPdf'),scope=$('#adminPdfScope'),cancel=$('#adminPdfCancel'),status=$('#adminPdfStatus'),error=$('#adminPdfError'),links=$('#adminPdfLinks');
let controller=null,downloadURL='';
function busy(value) {
  for(const button of document.querySelectorAll('#adminExportPanel button,#adminExportParts button')) button.disabled=value;
  scope.disabled=value;$('#adminZipScope').disabled=value;cancel.hidden=!value;cancel.disabled=false;
}
async function read(url,signal,type) {
  const res=await fetch(url,{credentials:'same-origin',cache:'no-store',signal});
  if(!res.ok) throw new Error('请确认主管理员登录仍有效，然后重试。');
  if(type&&!res.headers.get('content-type')?.includes(type)) throw new Error('登录已过期，请重新登录管理后台。');
  return res;
}
start.onclick=async()=>{
  const chosen=scope.value;controller=new AbortController();busy(true);error.textContent='';status.textContent='正在读取寄语，准备 PDF…';links.hidden=true;
  if(downloadURL)URL.revokeObjectURL(downloadURL);downloadURL='';
  try {
    const snapshot=await (await read(`/api/admin/export?scope=${chosen}`,controller.signal,'application/json')).json();
    const result=await buildLetterPdf(snapshot,chosen,{
      signal:controller.signal,
      fetchPhoto:async(id,signal)=>(await read(`/api/admin/images/${encodeURIComponent(id)}?scope=${chosen}`,signal)).blob(),
      onProgress(done,total,pages){status.textContent=`正在整理 ${done} / ${total} 封寄语，已生成 ${pages} 页。请保持页面打开…`;}
    });
    controller.signal.throwIfAborted();downloadURL=URL.createObjectURL(result.blob);
    const download=$('#adminPdfDownload');download.href=downloadURL;download.download=`aircans-letters-${chosen}-${snapshot.exportedAt.slice(0,10)}.pdf`;
    $('#adminPdfPreview').href=downloadURL;links.hidden=false;
    status.textContent=`已整理 ${result.count} 封寄语，共 ${result.pages} 页（含封面），${(result.blob.size/1024/1024).toFixed(1)} MB。可以预览或下载。`;
  }catch(e){status.textContent=e.name==='AbortError'?'已取消生成，可以重新导出。':'未完成 PDF 生成。';if(e.name!=='AbortError')error.textContent=e.message;}
  finally{controller=null;busy(false);}
};
cancel.onclick=()=>controller?.abort();
window.addEventListener('pagehide',()=>{controller?.abort();if(downloadURL)URL.revokeObjectURL(downloadURL);});
