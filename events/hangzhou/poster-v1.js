// Shared by the Hangzhou event and the fan archive. Based on snjor-kii/airwaterfinal.
window.hangzhouPoster = (() => {
  const home = '/events/hangzhou/assets/';
  const ART = home + 'illustration-revealed.webp';
  const JPEG = home + 'bg.jpg';
  const LETTERING = home + 'opening-lettering.png';
  const SERIF = '"Noto Serif SC","Noto Serif SC Names","Source Han Serif SC","Songti SC",STSong,serif';
  const riaPaths = [
    "M5 80C15 80 16 78 19 70L38 11 49 9 29 71Q26 80 39 80L38 82H5Z",
    "M23 25C27 30 21 35 16 32C13 31 12 29 12 26C12 15 37 8 56 8C77 8 87 14 87 25C87 39 72 47 47 48L36 48 37 46 44 46C61 46 75 39 75 23C75 15 70 10 56 10C39 10 16 17 16 26Q19 21 23 25Z",
    "M39 46L48 46C83 46 56 95 99 95C121 95 143 86 165 86C178 86 188 89 196 96Q197 97 196 97C187 92 177 90 167 90C143 90 124 101 96 101C45 101 68 48 39 48Z",
    "M79 80C89 80 90 78 93 70L110 20Q113 11 100 11L101 9H135L134 11C124 11 123 13 120 21L103 71Q100 80 113 80L112 82H78Z",
    "M119 80C125 80 128 78 134 70L183 7H186L182 71Q181 80 192 80L191 82H158L159 80Q170 80 171 71L174.5 22 136 72Q130 80 143 80L142 82H118Z M149 54H177V57H147Z"
  ];
  function loadImg(src, timeout = 12000, retry = false) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      const timer = setTimeout(() => {
        finish(false);
        image.removeAttribute('src');
      }, timeout);
      function finish(loaded) {
        clearTimeout(timer);
        image.onload = image.onerror = null;
        if (loaded && image.naturalWidth && image.naturalHeight) resolve(image);
        else reject(new Error('Could not load ' + src));
      }
      image.onload = () => finish(true);
      image.onerror = () => finish(false);
      const suffix = retry ? '?retry=' + Date.now() : '';
      image.src = src + suffix;
    });
  }
  const resultInk = '#143f66';
  const resultBlue = '#205787';

  function posterText(ctx, text, x, y, {size, weight = 400, color = resultInk, align = 'left', width = Infinity, tracking = 0}) {
    ctx.save();
    const chars = Array.from(text);
    const measure = () => tracking
      ? chars.reduce((sum, char, i) => sum + ctx.measureText(char).width + (i ? size * tracking : 0), 0)
      : ctx.measureText(text).width;
    ctx.font = weight + ' ' + size + 'px ' + SERIF;
    const full = measure();
    if (full > width) {
      size *= width / full;
      ctx.font = weight + ' ' + size + 'px ' + SERIF;
    }
    const length = measure();
    ctx.fillStyle = color;
    if (align === 'right') x -= length;
    if (align === 'center') x -= length / 2;
    if (tracking) {
      for (const char of chars) {
        ctx.fillText(char, x, y);
        x += ctx.measureText(char).width + size * tracking;
      }
    } else ctx.fillText(text, x, y);
    ctx.restore();
    return length;
  }

  function wash(ctx, x, y, rx, ry, a) {
    ctx.save();
    ctx.translate(x, y); ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(.6, `rgba(255,255,255,${a * .6})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
    ctx.restore();
  }

  function posterCredit(T,all) {
    const rank = Number.isSafeInteger(all) && all>0 ? all.toLocaleString('zh-CN') : '';
    const number = rank ? String(all).padStart(3,'0') : '';
    return {
      number,
      serial: number ? 'NO.' + number : '',
      copy: rank ? T.done.rank.replace('{rank}',rank) : T.done.noRank,
    };
  }

  // Use the artwork's own dimensions. Coordinates below are in the original 1080-wide layout.
  async function makeResult(T, all, name, {demo=false}={}) {
    const {number, serial} = posterCredit(T,all);
    const {headerLead, headerTrail} = T.sky;
    const caption = headerLead + headerTrail + serial + (demo ? '仅供测试' : '');
    const [img, signature] = await Promise.all([
      loadImg(ART).catch(() => loadImg(JPEG)), loadImg(LETTERING),
      document.fonts?.load('400 32px ' + SERIF, caption + (name || '')).catch(() => {}),
      document.fonts?.load('600 42px "Noto Serif SC"', headerLead + serial).catch(() => {})
    ]);
    const W = 1080, H = 1579, inset = 64;
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img,0,0);
    ctx.scale(c.width/W,c.height/H);

    // Use the actual RIA paths so the screen and exported image share the same lettering.
    ctx.save();
    ctx.translate(inset-5,45);
    ctx.fillStyle = resultInk;
    for (const path of riaPaths) ctx.fill(new Path2D(path));
    ctx.restore();
    posterText(ctx,headerLead,W-inset,85,{align:'right',weight:600,size:38,tracking:.19,width:500});
    posterText(ctx,headerTrail,W-inset,132,{align:'right',size:25,tracking:.1,width:500,color:resultBlue});

    // Follow the unpainted area left of the figures with the original handwritten title.
    const mark = document.createElement('canvas');
    mark.width = 626; mark.height = 744;
    const ink = mark.getContext('2d');
    ink.drawImage(signature,250,125,626,744,0,0,626,744);
    ink.globalCompositeOperation = 'source-in';
    ink.fillStyle = resultBlue;
    ink.fillRect(0,0,mark.width,mark.height);
    wash(ctx,212,1200,230,224,.37);
    const markWidth = 384, markHeight = markWidth*mark.height/mark.width;
    ctx.drawImage(mark,inset,1326-markHeight,markWidth,markHeight);

    // Reserve the open patch of water to the left of the shoe for the edition and ID.
    const id=name ? T.result.idPrefix+name : '';
    ctx.font='30px '+SERIF;
    const twoLines=number && id && ctx.measureText(id).width>318;
    const base=H-(twoLines ? 137 : 83);
    if (number || id) wash(ctx,310,base-10,397,132,.48);
    let next=inset;
    if (number) {
      next+=posterText(ctx,'NO.',next,base-1,{size:25,tracking:.1,color:resultBlue})+10;
      next+=posterText(ctx,number,next,base,{size:59,weight:500,tracking:.035,width:186});
    }
    if (twoLines) {
      posterText(ctx,id,inset,base+55,{size:34,width:585});
    } else if (id) {
      if (number) {
        ctx.fillStyle='#42779db3';
        ctx.fillRect(next+28,base-37,1.5,42);
        next+=56;
      }
      posterText(ctx,id,next,base-4,{size:40,width:666-next});
    }

    // Stamp the JPEG itself so downloads and long-press saves keep the label.
    if (demo) {
      ctx.save();
      ctx.translate(W/2,H*.57);
      ctx.rotate(-Math.PI/12);
      ctx.fillStyle = 'rgba(247,253,255,.78)';
      ctx.fillRect(-260,-74,520,148);
      ctx.strokeStyle = resultBlue;
      ctx.lineWidth = 3;
      ctx.strokeRect(-251,-65,502,130);
      posterText(ctx,'仅供测试',0,32,{align:'center',size:88,weight:600,tracking:.18});
      ctx.restore();
    }

    return new Promise((resolve,reject) =>
      c.toBlob(blob => blob ? resolve(blob) : reject(new Error('JPEG export failed')), 'image/jpeg', .96));
  }

  return {loadImg, posterCredit, makeResult};
})();
