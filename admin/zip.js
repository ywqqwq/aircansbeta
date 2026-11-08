// Uncompressed ZIP: photos are already compressed. Each archive is bounded to 20 letters.
export const BATCH_SIZE = 20;
const encoder = new TextEncoder();
const crcTable = Uint32Array.from({length:256}, (_, value) => {
  for (let bit=0; bit<8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
export function createZip(entries) {
  const chunks=[], directory=[];
  let offset=0, directorySize=0;
  for (const entry of entries) {
    const name=encoder.encode(entry.name), bytes=typeof entry.data==='string' ? encoder.encode(entry.data) : entry.data;
    const crc=crc32(bytes), header=new Uint8Array(30+name.length), h=new DataView(header.buffer);
    h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);
    h.setUint16(12,33,true); // 1980-01-01, deterministic valid ZIP timestamp.
    h.setUint32(14,crc,true);h.setUint32(18,bytes.length,true);h.setUint32(22,bytes.length,true);
    h.setUint16(26,name.length,true);header.set(name,30);
    const central=new Uint8Array(46+name.length), c=new DataView(central.buffer);
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);
    c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,bytes.length,true);c.setUint32(24,bytes.length,true);
    c.setUint16(28,name.length,true);c.setUint32(42,offset,true);central.set(name,46);
    chunks.push(header,bytes);directory.push(central);offset+=header.length+bytes.length;directorySize+=central.length;
  }
  const end=new Uint8Array(22), e=new DataView(end.buffer);
  e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);
  e.setUint32(12,directorySize,true);e.setUint32(16,offset,true);
  return new Blob([...chunks,...directory,end],{type:'application/zip'});
}
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const chapterTitles={music:'同频共振的音乐',moments:'满怀期待的相遇',tour:'满怀期待的相遇',wishes:'关于你',free:'系一只心愿气球',artwork:'手写信与手绘'};
const statuses={pending:'待审核',approved:'已收录',rejected:'不收录',hidden:'已下架'};
export async function buildArchive(snapshot, part, {fetchImage, signal, onProgress=()=>{}}) {
  const collected=snapshot.scope==='collected'||snapshot.scope==='public';
  const order=['music','moments','wishes','free','artwork'];
  const selected=collected?snapshot.letters.filter(row=>row.status==='approved'&&row.booklet_consent===1&&(snapshot.scope!=='public'||row.visibility==='public'&&row.published===1)).sort((a,b)=>order.indexOf(a.category)-order.indexOf(b.category)||a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id)):snapshot.letters;
  const totalParts=Math.ceil(selected.length/BATCH_SIZE);
  if (!Number.isInteger(part) || part<0 || part>=totalParts) throw new Error('无效的导出分包。');
  const rows=selected.slice(part*BATCH_SIZE,(part+1)*BATCH_SIZE), entries=[], records=[], cards=[];
  for (const [index,row] of rows.entries()) {
    signal?.throwIfAborted();
    const folder=`${collected?`chapters/${String(order.indexOf(row.category)+1).padStart(2,"0")}-${chapterTitles[row.category]||"其他"}`:"letters"}/${String(part*BATCH_SIZE+index+1).padStart(4,'0')}-${String(row.id).replace(/[^a-zA-Z0-9-]/g,'_')}`;
    let photoFile=null;
    if (row.image_key) {
      const photo=await fetchImage(row.id,signal);
      const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[photo.type];
      if (!ext || !(photo.bytes instanceof Uint8Array) || !photo.bytes.length || photo.bytes.length>8*1024*1024) throw new Error(`第 ${part*BATCH_SIZE+index+1} 条寄语的图片读取失败，请重新登录后重试。`);
      photoFile=`${folder}/photo.${ext}`;
      entries.push({name:photoFile,data:photo.bytes});
    }
    const displayName=row.name_mode==='anonymous' ? '热气球' : row.nickname;
    const info=collected?`署名：${displayName}\n章节：${chapterTitles[row.category]||row.category}\n提交时间：${row.created_at}\n图片：${photoFile||'无'}\n\n${row.message}\n`:`${row.category==='artwork'?'ID':'昵称'}：${row.nickname}\n展示署名：${displayName}\n是否公开：${row.visibility==='public'?'公开（需审核通过）':'不公开'}\n状态：${statuses[row.status] || row.status}\n章节：${chapterTitles[row.category]||row.category}\n提交时间：${row.created_at}\n所在地（自选）：${row.region_label || "未填写"}\n图片：${photoFile || '无'}\n\n${row.message}\n`;
    entries.push({name:`${folder}/letter.txt`,data:info});records.push(collected?{id:row.id,nickname:displayName,category:row.category,message:row.message,created_at:row.created_at,photoFile,textFile:`${folder}/letter.txt`}:{...row,photoFile,textFile:`${folder}/letter.txt`});
    cards.push(`<article><h2>${escapeHTML(collected?displayName:row.nickname)}</h2><p class="meta">${escapeHTML(statuses[row.status] || row.status)} · ${row.visibility==='public'?'申请公开':'不公开'} · 展示署名：${escapeHTML(displayName)}</p><p class="meta">${escapeHTML(chapterTitles[row.category]||row.category)} · ${escapeHTML(row.created_at)}${row.region_label?` · 所在地：${escapeHTML(row.region_label)}（自选）`:""}</p><p class="message">${escapeHTML(row.message)}</p>${photoFile?`<img src="${escapeHTML(photoFile)}" alt="对应投稿图片" loading="lazy">`:''}</article>`);
    onProgress(index+1,rows.length);
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  signal?.throwIfAborted();
  entries.push({name:'letters.json',data:JSON.stringify({exportedAt:snapshot.exportedAt,part:part+1,totalParts,totalLetters:selected.length,letters:records},null,2)});
  entries.push({name:'index.html',data:`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'"><title>寄语备份 · 第 ${part+1} 包</title><style>body{max-width:800px;margin:40px auto;padding:0 20px;background:#f6f7f0;color:#3e463e;font:16px/1.8 system-ui}article{padding:24px;margin:20px 0;background:white;border:1px solid #dedfd7;border-radius:12px}h1{font-size:26px}h2{font-size:20px}.meta{color:#687166;font-size:13px}.message{white-space:pre-wrap;overflow-wrap:anywhere}img{max-width:100%;max-height:480px;object-fit:contain}</style><h1>粉丝寄语 · 第 ${part+1} / ${totalParts} 包</h1><p>${collected?"已收录制作素材，含可能未在网站公开的内容，仅用于约定的小册子。匿名投稿使用热气球署名。":"管理员备份，包含非公开内容和真实昵称，请妥善保存。"}</p>${cards.join('')}</html>`});
  entries.push({name:'使用说明.txt',data:(collected?'本包仅含已收录且确认入册的投稿。chapters 按章节分文件夹，匿名投稿统一署名热气球。仅用于约定的小册子，不等于允许网络公开。\n':'本包是全部投稿的管理员备份，不应直接用于制作小册子。\n')+'请先解压整个 ZIP，再打开 index.html 浏览文字和对应图片。\n每个投稿文件夹配对保存 letter.txt 和 photo 图片。letters.json 保留全部字段及相对文件路径。\n多包导出时请保存所有分包。导出不会删除网站上的寄语或图片。\n'});
  return createZip(entries);
}
