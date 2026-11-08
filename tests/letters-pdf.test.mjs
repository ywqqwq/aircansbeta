import test from 'node:test';
import assert from 'node:assert/strict';
import {selectPdfLetters,planPdfBook,wrapText,layoutLetter,ImagePdf,TEXT_TOP,LINE_HEIGHT,CONTENT_BOTTOM} from '../admin/pdf-core.js';
test('PDF scope includes all submissions by default, public scope requires both approval and permission',()=>{
  const letters=['pending','approved','rejected','hidden'].flatMap(status=>['public','private'].map(visibility=>({status,visibility,booklet_consent:1,published:1})));
  assert.equal(selectPdfLetters({letters},'all').length,8);
  assert.deepEqual(selectPdfLetters({letters},'public'),[{status:'approved',visibility:'public',booklet_consent:1,published:1}]);
  assert.throws(()=>selectPdfLetters({letters},'approved'),/无效/);
});
test('PDF wrapping preserves full text, explicit line breaks and emoji graphemes',()=>{
  const input='音乐👨‍👩‍👧‍👦陪你一路向前'.repeat(12);
  const measure=s=>Array.from(new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(s)).length;
  const lines=wrapText(input,measure,12);
  assert.equal(lines.join(''),input);assert.ok(lines.every(s=>measure(s)<=12));
  assert.deepEqual(wrapText('你好\n\n世界\r\n再见',measure,20),['你好','','世界','再见']);
});
test('long and newline-heavy letters paginate without losing text or clipping the photo',()=>{
  for(const count of [1,9,20,26,27,300,1000]) {
    const lines=Array.from({length:count},(_,i)=>`第${i}行`),pages=layoutLetter(lines,true);
    assert.deepEqual(pages.flatMap(p=>p.lines),lines);assert.equal(pages.filter(p=>p.photo).length,1);
    for(const page of pages) {
      assert.ok(TEXT_TOP+page.lines.length*LINE_HEIGHT<=CONTENT_BOTTOM);
      if(page.photo)assert.ok(CONTENT_BOTTOM-(TEXT_TOP+page.lines.length*LINE_HEIGHT+60)>=320);
    }
    assert.equal(layoutLetter(lines,false).filter(p=>p.photo).length,0);
  }
});
test('PDF object offsets count binary bytes correctly and page tree includes every page',async()=>{
  const pdf=new ImagePdf();assert.throws(()=>pdf.finish(),/没有/);
  const jpeg=new Blob([new Uint8Array([255,216,255,0,128,10,255,217])],{type:'image/jpeg'});
  for(let i=0;i<3;i++)pdf.addPage(jpeg,1,1);
  const blob=pdf.finish(),bytes=new Uint8Array(await blob.arrayBuffer()),text=Buffer.from(bytes).toString('latin1');
  assert.equal(blob.type,'application/pdf');assert.match(text,/\/Count 3/);assert.match(text,/\/Kids \[5 0 R 8 0 R 11 0 R\]/);
  for(let id=1;id<pdf.offsets.length;id++)assert.ok(text.slice(pdf.offsets[id]).startsWith(`${id} 0 obj\n`));
  const xref=Number(text.match(/startxref\n(\d+)/)[1]);assert.equal(text.slice(xref,xref+4),'xref');
});

test('rendered PDF masks anonymous names and refuses missing images or cancellation',async t=>{
  const {buildLetterPdf}=await import('../admin/pdf-render.js');
  const drawn=[];
  const ctx={fillRect(){},strokeRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fillText(value){drawn.push(value);},measureText(value){return {width:Array.from(value).length*34};},drawImage(){}};
  const original=globalThis.document;
  globalThis.document={fonts:{ready:Promise.resolve()},createElement:()=>({getContext:()=>ctx,toBlob:callback=>callback(new Blob([new Uint8Array([255,216,255,217])],{type:'image/jpeg'}))})};
  t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document;});
  const row={id:'anonymous',nickname:'不能出现在PDF的原昵称',message:'谢谢你的音乐🎈',category:'music',name_mode:'anonymous',visibility:'public',status:'approved',booklet_consent:1,published:1,created_at:'2026-11-07'};
  const snapshot={exportedAt:'2026-11-07',letters:[row]};
  const result=await buildLetterPdf(snapshot,'public',{fetchPhoto:()=>assert.fail('no photo'),preview:true});
  assert.equal(result.previewPages.length,result.pages);for(const page of result.previewPages){assert.equal(page.type,'image/jpeg');assert.ok(Buffer.from(await result.blob.arrayBuffer()).includes(Buffer.from(await page.arrayBuffer())));}
  assert.equal(result.count,1);assert.equal(result.pages,3);assert.ok(drawn.includes('热气球'));assert.ok(!drawn.some(s=>s.includes(row.nickname)));
  await assert.rejects(buildLetterPdf({...snapshot,letters:[{...row,image_key:'missing'}]},'all',{fetchPhoto:async()=>{throw new Error('404');}}),/未生成缺图 PDF/);
  const controller=new AbortController();controller.abort();
  await assert.rejects(buildLetterPdf(snapshot,'all',{signal:controller.signal,fetchPhoto(){}}),{name:'AbortError'});
});

test('collected PDF includes private and withdrawn collection without a separate booklet flag',()=>{
  const rows=[{status:'approved',visibility:'private',published:0,booklet_consent:0},{status:'approved',visibility:'public',published:0,booklet_consent:0},{status:'pending',visibility:'public',published:0},{status:'rejected'}];
  assert.deepEqual(selectPdfLetters({letters:rows},'collected'),rows.slice(0,2));assert.deepEqual(selectPdfLetters({letters:rows},'public'),[]);
});


test('book groups chapters in editorial order and computes physical page ranges including continuations',()=>{
  const row=(id,category,message='短寄语',image_key=null)=>({id,category,message,image_key,created_at:'2026-11-08'});
  const rows=[row('art','artwork','', 'photo'),row('free','free'),row('tour','tour'),row('wishes','wishes'),row('long','music',Array(27).fill('一行').join('\n')),row('moment','moments'),row('photo','music',Array(25).fill('一行').join('\n'),'photo')];
  const book=planPdfBook(rows,s=>s.length*34);
  assert.deepEqual(book.entries.map(e=>e.row.id),['long','photo','moment','tour','wishes','free','art']);
  assert.deepEqual(book.chapters.map(c=>[c.startPage,c.endPage]),[[3,6],[7,8],[9,9],[10,10],[11,11]]);
  assert.equal(book.totalPages,11);assert.equal(book.entries.at(-1).pages[0].photo,true);
  const sparse=planPdfBook([row('one','wishes')],s=>s.length*34);
  assert.deepEqual(sparse.chapters.map(c=>c.startPage),[null,null,3,null,null]);
  assert.equal(sparse.totalPages,3);assert.equal(rows[0].id,'art');
});
