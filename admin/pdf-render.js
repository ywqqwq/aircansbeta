import {PAGE_WIDTH as W,PAGE_HEIGHT as H,MARGIN as M,TEXT_TOP,LINE_HEIGHT,CONTENT_BOTTOM,PDF_SCOPES,selectPdfLetters,planPdfBook,ImagePdf} from './pdf-core.js?v=20261108-9';
const categories={music:'同频共振的音乐',moments:'满怀期待的相遇',wishes:'关于你',tour:'满怀期待的相遇',free:'系一只心愿气球',artwork:'手写信与手绘'};
const statuses={pending:'待审核',approved:'已收录',rejected:'不收录',hidden:'已下架'};
const font='"PingFang SC","Microsoft YaHei",system-ui,sans-serif';
async function decodePhoto(blob,signal) {
  if(!['image/jpeg','image/png','image/webp'].includes(blob.type)||blob.size>8*1024*1024||!blob.size) throw new Error('图片读取失败，请重新登录后重试。');
  const url=URL.createObjectURL(blob), image=new Image();
  const abort=()=>{image.src='';};signal?.addEventListener('abort',abort,{once:true});
  try {signal?.throwIfAborted();image.src=url;await image.decode();signal?.throwIfAborted();return image;}
  finally {signal?.removeEventListener('abort',abort);URL.revokeObjectURL(url);}
}
export async function buildLetterPdf(snapshot,scope,{fetchPhoto,signal,onProgress=()=>{},preview=false}) {
  const rows=selectPdfLetters(snapshot,scope);
  if(!rows.length) throw new Error('所选范围内还没有寄语。');
  signal?.throwIfAborted();await document.fonts.ready;
  const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('当前浏览器无法生成 PDF，请换用电脑浏览器重试。');
  ctx.font=`400 34px ${font}`;
  const book=planPdfBook(rows,value=>ctx.measureText(value).width);
  const pdf=new ImagePdf(),previewPages=[];let pageNo=0;
  function text(value,x,y,size=30,color='#294f62',weight=400) {ctx.fillStyle=color;ctx.font=`${weight} ${size}px ${font}`;ctx.fillText(value,x,y);}
  function base() {
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);ctx.strokeStyle='#c4dfea';ctx.lineWidth=2;ctx.strokeRect(66,66,W-132,H-132);
    text('A LETTER TO AIR',M,137,22,'#6a91a5');ctx.strokeStyle='#c4dfea';ctx.beginPath();ctx.moveTo(M,H-155);ctx.lineTo(W-M,H-155);ctx.stroke();
    text('陪你千里又万里',M,H-105,22,'#587887');ctx.textAlign='right';text(String(++pageNo).padStart(3,'0'),W-M,H-105,22,'#587887');ctx.textAlign='left';
  }
  async function savePage() {
    signal?.throwIfAborted();
    const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.88));
    if(!jpeg)throw new Error('PDF 页面生成失败，请重试。');
    signal?.throwIfAborted();pdf.addPage(jpeg);if(preview)previewPages.push(jpeg);
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  try {
    base();text('陪你千里又万里',M,620,76,'#294f62',600);text('艾热的歌迷寄语集',M,720,36,'#58819a');
    ctx.strokeStyle='#8eb9d4';ctx.beginPath();ctx.moveTo(M,795);ctx.lineTo(M+160,795);ctx.stroke();
    text(`${rows.length} 封寄语 · 文字与图片合集`,M,890,30);
    text(PDF_SCOPES[scope],M,950,28,'#587887');
    text(`整理于 ${snapshot.exportedAt.slice(0,10)}`,M,1030,26,'#587887');
    if(scope==='all') {text('管理员留存版',M,1600,28,'#477f9a');text('含非公开及未通过审核的内容，请妥善保存。',M,1660,27,'#477f9a');}
    else text('每一份心意，都值得被认真收藏。',M,1660,28,'#587887');
    await savePage();
    base();text('章节目录',M,330,64,'#294f62',600);text('CONTENTS',M,405,24,'#6a91a5');
    book.chapters.forEach((chapter,index)=>{
      const y=610+index*165;
      text(String(index+1).padStart(2,'0'),M,y,30,'#6a91a5');text(chapter.title,M+85,y,38,'#294f62',500);
      ctx.textAlign='right';text(chapter.startPage===null?'暂无收录':chapter.startPage===chapter.endPage?`${chapter.startPage}`:`${chapter.startPage} – ${chapter.endPage}`,W-M,y,28,'#587887');ctx.textAlign='left';
      ctx.strokeStyle='#e0ebf0';ctx.beginPath();ctx.moveTo(M,y+48);ctx.lineTo(W-M,y+48);ctx.stroke();
    });
    text('页码与 PDF 阅读器一致，含封面及本目录。',M,1740,26,'#587887');
    await savePage();
    for(const [index,entry] of book.entries.entries()) {
      const {row,pages}=entry;
      signal?.throwIfAborted();onProgress(index,rows.length,pageNo);
      let photo=null;
      if(row.image_key) {
        try {photo=await decodePhoto(await fetchPhoto(row.id,signal),signal);}
        catch(e) {signal?.throwIfAborted();throw new Error(`第 ${index+1} 封寄语的图片无法读取，未生成缺图 PDF。${e.message}`);}
      }
      const name=row.name_mode==='anonymous'?'热气球':row.nickname;
      for(const [continuation,page] of pages.entries()) {
        base();text(`${String(index+1).padStart(3,'0')} / ${categories[row.category]||'歌迷寄语'}${continuation?' · 续页':''}`,M,220,26,'#477f9a');
        let nameSize=44;ctx.font=`600 ${nameSize}px ${font}`;
        while(ctx.measureText(name).width>W-2*M&&nameSize>24) {nameSize--;ctx.font=`600 ${nameSize}px ${font}`;}
        text(name,M,302,nameSize,'#294f62',600);
        text(scope==='all'?`${statuses[row.status]||row.status} · ${row.visibility==='public'?'允许审核后公开':'非公开'} · ${new Date(row.created_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}`:new Date(row.created_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}),M,355,24,'#587887');
        text(`北京时间${row.region_label?' · 所在地：'+row.region_label+'（自选）':''}`,M,397,24,'#587887');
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
    signal?.throwIfAborted();return {blob:pdf.finish(),count:rows.length,pages:pageNo,previewPages,chapters:book.chapters.map(({key,title,startPage,endPage})=>({key,title,startPage,endPage}))};
  } finally {canvas.width=0;canvas.height=0;}
}
