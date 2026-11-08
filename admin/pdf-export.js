import {buildLetterPdf} from './pdf-render.js?v=20261108-9';
const $=selector=>document.querySelector(selector);
const start=$('#adminExportPdf'),scope=$('#adminPdfScope'),cancel=$('#adminPdfCancel'),status=$('#adminPdfStatus'),error=$('#adminPdfError'),links=$('#adminPdfLinks');
let controller=null,downloadURL='',pageURL='',pages=[],page=0,revision=0;
function busy(value) {
  for(const button of document.querySelectorAll('#adminExportPanel button,#adminExportParts button'))button.disabled=value;
  start.disabled=value;scope.disabled=value;$('#adminZipScope').disabled=value;cancel.hidden=!value;cancel.disabled=false;
}
function clearPreview() {
  if(downloadURL)URL.revokeObjectURL(downloadURL);if(pageURL)URL.revokeObjectURL(pageURL);
  downloadURL='';pageURL='';pages=[];page=0;
  links.hidden=true;$('#adminPdfNavigation').hidden=true;$('#adminPdfPageImage').hidden=true;$('#adminPdfPageImage').removeAttribute('src');$('#adminPdfPlaceholder').hidden=false;$('#adminPdfTotal').textContent='PDF 预览';
  $('#adminPdfDownload').removeAttribute('href');$('#adminPdfPreview').removeAttribute('href');
}
function showPage(index) {
  if(!pages.length)return;page=Math.min(pages.length-1,Math.max(0,Number.isInteger(index)?index:0));
  if(pageURL)URL.revokeObjectURL(pageURL);pageURL=URL.createObjectURL(pages[page]);
  $('#adminPdfPageImage').src=pageURL;$('#adminPdfPageImage').alt=`寄语册第 ${page+1} 页，共 ${pages.length} 页`;
  $('#adminPdfPage').value=page+1;$('#adminPdfPage').max=pages.length;$('#adminPdfPageCount').textContent=pages.length;
  $('#adminPdfPrevious').disabled=page===0;$('#adminPdfNext').disabled=page===pages.length-1;
}
async function read(url,signal,type) {
  const res=await fetch(url,{credentials:'same-origin',cache:'no-store',signal});
  if(!res.ok)throw new Error('请确认主管理员登录仍有效，然后重试。');
  if(type&&!res.headers.get('content-type')?.includes(type))throw new Error('登录已过期，请重新登录管理后台。');return res;
}
start.onclick=async()=>{
  if(controller)return;const chosen=scope.value,startedRevision=revision;controller=new AbortController();busy(true);error.textContent='';status.textContent='正在读取投稿，准备寄语册…';clearPreview();
  try {
    const snapshot=await (await read(`/api/admin/export?scope=${chosen}`,controller.signal,'application/json')).json();
    const result=await buildLetterPdf(snapshot,chosen,{
      signal:controller.signal,preview:true,
      fetchPhoto:async(id,signal)=>(await read(`/api/admin/images/${encodeURIComponent(id)}?scope=${chosen}`,signal)).blob(),
      onProgress(done,total,count){status.textContent=`正在整理 ${done} / ${total} 份投稿 · 已生成 ${count} 页`;}
    });
    controller.signal.throwIfAborted();if(revision!==startedRevision)throw Error('审核状态发生变化，请重新生成最新预览。');
    downloadURL=URL.createObjectURL(result.blob);pages=result.previewPages;
    $('#adminPdfDownload').href=downloadURL;$('#adminPdfDownload').download=`aircans-letters-${chosen}-${snapshot.exportedAt.slice(0,10)}.pdf`;$('#adminPdfPreview').href=downloadURL;
    $('#adminPdfTitle').textContent=chosen==='all'?'全部投稿备份':chosen==='public'?'已公开寄语合集':'已收录寄语合集';
    $('#adminPdfTotal').textContent=`${result.pages} 页`;$('#adminPdfPlaceholder').hidden=true;$('#adminPdfPageImage').hidden=false;$('#adminPdfNavigation').hidden=false;links.hidden=false;showPage(0);
    status.textContent=`${result.count} 份投稿 · ${result.pages} 页（含封面与目录） · ${(result.blob.size/1024/1024).toFixed(1)} MB`;start.textContent='重新生成';
  }catch(e){clearPreview();status.textContent=e.name==='AbortError'?'已取消生成。':'';if(e.name!=='AbortError')error.textContent=e.message;}
  finally{controller=null;busy(false);}
};
cancel.onclick=()=>controller?.abort();
$('#adminPdfPrevious').onclick=()=>showPage(page-1);$('#adminPdfNext').onclick=()=>showPage(page+1);$('#adminPdfPage').onchange=event=>showPage(Number(event.target.value)-1);
$('#adminPdfJump').onclick=()=>showPage(Number($('#adminPdfPage').value)-1);
$('#adminPdfPage').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();showPage(Number(event.target.value)-1);}};
scope.onchange=()=>{clearPreview();$('#adminPdfTitle').textContent='寄语合集';status.textContent='';error.textContent='';start.textContent='生成预览';};
document.addEventListener('letters-moderated',()=>{revision++;if(downloadURL){clearPreview();status.textContent='审核状态已更新，请重新生成预览。';}});
window.addEventListener('pagehide',()=>{controller?.abort();clearPreview();});
