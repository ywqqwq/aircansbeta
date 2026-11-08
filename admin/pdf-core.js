// A4 pages rendered by the browser preserve Chinese and emoji without remote fonts.
export const PAGE_WIDTH=1440, PAGE_HEIGHT=2037, MARGIN=130, TEXT_TOP=460, LINE_HEIGHT=54, CONTENT_BOTTOM=1850;
export const PDF_SCOPES={collected:'已收录投稿',all:'全部投稿备份（非制作稿）',public:'已公开投稿'};
export function selectPdfLetters(snapshot,scope) {
  if (!Object.hasOwn(PDF_SCOPES,scope) || !Array.isArray(snapshot.letters)) throw new Error('导出范围或寄语数据无效。');
  return snapshot.letters.filter(row=>scope==='all'||row.status==='approved'&&(scope==='collected'||row.visibility==='public'&&row.published===1));
}
export const PDF_CHAPTERS=[
  {key:'music',title:'同频共振的音乐'},
  {key:'moments',title:'满怀期待的相遇'},
  {key:'wishes',title:'关于你'},
  {key:'free',title:'系一只心愿气球'},
  {key:'artwork',title:'手写信与手绘'}
];
export function planPdfBook(rows,measure) {
  const chapters=PDF_CHAPTERS.map(chapter=>({...chapter,entries:[]}));
  for(const row of rows){
    const key=row.category==='tour'?'moments':row.category;
    let chapter=chapters.find(chapter=>chapter.key===key);
    if(!chapter){chapter=chapters.find(chapter=>chapter.key==='other');if(!chapter){chapter={key:'other',title:'其他寄语',entries:[]};chapters.push(chapter);}}
    chapter.entries.push({row,pages:layoutLetter(wrapText(row.message,measure,PAGE_WIDTH-2*MARGIN),!!row.image_key)});
  }
  let nextPage=3; // Cover and contents use physical pages 1 and 2.
  for(const chapter of chapters){
    chapter.entries.sort((a,b)=>String(a.row.created_at||'').localeCompare(String(b.row.created_at||''))||String(a.row.id||'').localeCompare(String(b.row.id||'')));
    chapter.startPage=chapter.entries.length?nextPage:null;
    for(const entry of chapter.entries){entry.startPage=nextPage;nextPage+=entry.pages.length;}
    chapter.endPage=chapter.entries.length?nextPage-1:null;
  }
  return {chapters,entries:chapters.flatMap(chapter=>chapter.entries),totalPages:nextPage-1};
}
export function wrapText(text,measure,maxWidth) {
  const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'grapheme'}):null;
  const lines=[];
  for (const paragraph of String(text).replace(/\r\n?/g,'\n').split('\n')) {
    let line='';
    const chars=segmenter?Array.from(segmenter.segment(paragraph),s=>s.segment):Array.from(paragraph);
    for (const char of chars) {
      if (line && measure(line+char)>maxWidth) {lines.push(line);line='';}
      line+=char;
    }
    lines.push(line);
  }
  return lines;
}
export function layoutLetter(lines,hasPhoto) {
  const maxLines=Math.floor((CONTENT_BOTTOM-TEXT_TOP)/LINE_HEIGHT), pages=[];
  for(let start=0;start<lines.length;start+=maxLines) pages.push({lines:lines.slice(start,start+maxLines),photo:false});
  if(!pages.length) pages.push({lines:[],photo:false});
  if(hasPhoto) {
    let last=pages.at(-1);
    if(CONTENT_BOTTOM-(TEXT_TOP+last.lines.length*LINE_HEIGHT+60)<320) {last={lines:[],photo:false};pages.push(last);}
    last.photo=true;
  }
  return pages;
}
const encoder=new TextEncoder();
export class ImagePdf {
  constructor() {this.parts=[new Uint8Array([37,80,68,70,45,49,46,52,10,37,255,255,255,255,10])];this.size=15;this.offsets=[0];this.pages=[];}
  append(part) {const data=typeof part==='string'?encoder.encode(part):part;this.parts.push(data);this.size+=data.size??data.byteLength;}
  object(id,parts) {this.offsets[id]=this.size;this.append(`${id} 0 obj\n`);for(const part of parts)this.append(part);this.append('\nendobj\n');}
  addPage(jpeg,width=PAGE_WIDTH,height=PAGE_HEIGHT) {
    if(jpeg.type!=='image/jpeg'||!jpeg.size) throw new Error('PDF 页面生成失败。');
    // Bound browser memory; reject rather than return a partial book.
    if(this.size+jpeg.size>250*1024*1024) throw new Error('PDF 超过 250 MB，请缩小导出范围，或使用图文 ZIP 分包导出。');
    const image=3+this.pages.length*3, content=image+1, page=image+2;
    this.object(image,[`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`,jpeg,'\nendstream']);
    const commands='q\n595.28 0 0 841.89 0 0 cm\n/Photo Do\nQ\n';
    this.object(content,[`<< /Length ${encoder.encode(commands).length} >>\nstream\n${commands}endstream`]);
    this.object(page,[`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Photo ${image} 0 R >> >> /Contents ${content} 0 R >>`]);
    this.pages.push(page);
  }
  finish() {
    if(!this.pages.length) throw new Error('没有可导出的 PDF 页面。');
    this.object(1,['<< /Type /Catalog /Pages 2 0 R >>']);
    this.object(2,[`<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map(id=>`${id} 0 R`).join(' ')}] >>`]);
    const xref=this.size;
    this.append(`xref\n0 ${this.offsets.length}\n0000000000 65535 f \n`);
    for(const offset of this.offsets.slice(1)) this.append(`${String(offset).padStart(10,'0')} 00000 n \n`);
    this.append(`trailer\n<< /Size ${this.offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(this.parts,{type:'application/pdf'});
  }
}
