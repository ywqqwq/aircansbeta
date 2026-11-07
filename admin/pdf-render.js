import {PAGE_WIDTH as W,PAGE_HEIGHT as H,MARGIN as M,TEXT_TOP,LINE_HEIGHT,CONTENT_BOTTOM,PDF_SCOPES,selectPdfLetters,wrapText,layoutLetter,ImagePdf} from './pdf-core.js?v=20261107-10';
const categories={music:'同频共振的音乐',moments:'值得纪念的时刻',wishes:'关于你',tour:'巡演过程中想说的话',free:'自由发言'};
const statuses={pending:'待审核',approved:'已通过',rejected:'已拒绝',hidden:'已下架'};
const font='"PingFang SC","Microsoft YaHei",system-ui,sans-serif';
async function decodePhoto(blob,signal) {
  if(!['image/jpeg','image/png','image/webp'].includes(blob.type)||blob.size>1024*1024||!blob.size) throw new Error('图片读取失败，请重新登录后重试。');
  const url=URL.createObjectURL(blob), image=new Image();
  const abort=()=>{image.src='';};signal?.addEventListener('abort',abort,{once:true});
  try {signal?.throwIfAborted();image.src=url;await image.decode();signal?.throwIfAborted();return image;}
  finally {signal?.removeEventListener('abort',abort);URL.revokeObjectURL(url);}
}
export async function buildLetterPdf(snapshot,scope,{fetchPhoto,signal,onProgress=()=>{}}) {
  const rows=selectPdfLetters(snapshot,scope);
  if(!rows.length) throw new Error('所选范围内还没有寄语。');
  signal?.throwIfAborted();await document.fonts.ready;
  const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('当前浏览器无法生成 PDF，请换用电脑浏览器重试。');
  const pdf=new ImagePdf();let pageNo=0;
  function text(value,x,y,size=30,color='#41493f',weight=400) {ctx.fillStyle=color;ctx.font=`${weight} ${size}px ${font}`;ctx.fillText(value,x,y);}
  function base() {
    ctx.fillStyle='#faf9f4';ctx.fillRect(0,0,W,H);ctx.strokeStyle='#d8dccf';ctx.lineWidth=2;ctx.strokeRect(66,66,W-132,H-132);
    text('A LETTER TO AIR',M,137,22,'#8c9584');ctx.strokeStyle='#d8dccf';ctx.beginPath();ctx.moveTo(M,H-155);ctx.lineTo(W-M,H-155);ctx.stroke();
    text('陪你千里又万里',M,H-105,22,'#85907e');ctx.textAlign='right';text(String(++pageNo).padStart(3,'0'),W-M,H-105,22,'#85907e');ctx.textAlign='left';
  }
  async function savePage() {
    signal?.throwIfAborted();
    const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.88));
    if(!jpeg)throw new Error('PDF 页面生成失败，请重试。');
    signal?.throwIfAborted();pdf.addPage(jpeg);
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  try {
    base();text('陪你千里又万里',M,620,76,'#3e4d40',600);text('艾热的歌迷寄语集',M,720,36,'#78856f');
    ctx.strokeStyle='#a6b29a';ctx.beginPath();ctx.moveTo(M,795);ctx.lineTo(M+160,795);ctx.stroke();
    text(`${rows.length} 封寄语 · 文字与图片合集`,M,890,30);
    text(PDF_SCOPES[scope],M,950,28,'#7a8374');
    text(`整理于 ${snapshot.exportedAt.slice(0,10)}`,M,1030,26,'#7a8374');
    if(scope==='all') {text('管理员留存版',M,1600,28,'#937d67');text('含非公开及未通过审核的内容，请妥善保存。',M,1660,27,'#937d67');}
    else text('每一份心意，都值得被认真收藏。',M,1660,28,'#7a8374');
    await savePage();
    for(const [index,row] of rows.entries()) {
      signal?.throwIfAborted();onProgress(index,rows.length,pageNo);
      let photo=null;
      if(row.image_key) {
        try {photo=await decodePhoto(await fetchPhoto(row.id,signal),signal);}
        catch(e) {signal?.throwIfAborted();throw new Error(`第 ${index+1} 封寄语的图片无法读取，未生成缺图 PDF。${e.message}`);}
      }
      ctx.font=`400 34px ${font}`;
      const lines=wrapText(row.message,value=>ctx.measureText(value).width,W-2*M), pages=layoutLetter(lines,!!photo);
      const name=row.name_mode==='anonymous'?'热气球':row.nickname;
      for(const [continuation,page] of pages.entries()) {
        base();text(`${String(index+1).padStart(3,'0')} / ${categories[row.category]||'粉丝寄语'}${continuation?' · 续页':''}`,M,220,26,'#8b956f');
        let nameSize=44;ctx.font=`600 ${nameSize}px ${font}`;
        while(ctx.measureText(name).width>W-2*M&&nameSize>24) {nameSize--;ctx.font=`600 ${nameSize}px ${font}`;}
        text(name,M,302,nameSize,'#41493f',600);
        text(scope==='all'?`${statuses[row.status]||row.status} · ${row.visibility==='public'?'允许审核后公开':'非公开'} · ${row.created_at.slice(0,10)}`:row.created_at.slice(0,10),M,355,24,'#8a9083');
        page.lines.forEach((line,i)=>text(line,M,TEXT_TOP+i*LINE_HEIGHT,34));
        if(page.photo) {
          const top=TEXT_TOP+page.lines.length*LINE_HEIGHT+60, available=CONTENT_BOTTOM-top;
          const scale=Math.min((W-2*M)/photo.naturalWidth,available/photo.naturalHeight);
          const width=photo.naturalWidth*scale,height=photo.naturalHeight*scale;
          ctx.drawImage(photo,(W-width)/2,top,width,height);
        }
        await savePage();
      }
      if(photo)photo.src='';
      onProgress(index+1,rows.length,pageNo);
    }
    signal?.throwIfAborted();return {blob:pdf.finish(),count:rows.length,pages:pageNo};
  } finally {canvas.width=0;canvas.height=0;}
}
