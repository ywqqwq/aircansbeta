// Both the archive and the event use this versioned renderer. Never pass a login ID.
window.hangzhouPoster = async (T, rank, displayName = '') => {
  const SPOTS = T.spots;
  const BG = '/events/hangzhou/assets/bg.jpg?v=8', TITLE = '/events/hangzhou/assets/title.png?v=2';
  const STAR = 'M0-16C2-5 5-2 16 0C5 2 2 5 0 16C-2 5-5 2-16 0C-5-2-2-5 0-16Z';
  const SANS = 'system-ui, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  const loadImg = src => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });

  function posterText(ctx, text, x, y, {size, weight = 500, color = '#1d4657', align = 'left', maxWidth = 1080}) {
    ctx.save();
    ctx.font = weight + ' ' + size + 'px ' + SANS;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(text, x, y, maxWidth);
    ctx.restore();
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

  function drawStar(ctx, cx, cy, s) {
    const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 3.2);
    halo.addColorStop(0, 'rgba(242,251,255,.95)');
    halo.addColorStop(.4, 'rgba(150,210,245,.6)');
    halo.addColorStop(1, 'rgba(185,225,247,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx, cy, s * 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(s / 16, s / 16);
    const p = new Path2D(STAR);
    const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 16);
    fill.addColorStop(0, '#fff'); fill.addColorStop(.45, '#E6F6FF'); fill.addColorStop(1, '#7EC4EE');
    ctx.shadowColor = 'rgba(90,175,230,.95)'; ctx.shadowBlur = 30;
    ctx.fillStyle = fill; ctx.fill(p);
    ctx.shadowBlur = 0; ctx.lineWidth = 1.2; ctx.strokeStyle = '#ffffff'; ctx.stroke(p);
    ctx.restore();
  }


    const [img, title] = await Promise.all([loadImg(BG), loadImg(TITLE)]);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const W = 1080, H = Math.round(W * img.height / img.width);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, W, H);
    const L = 66, block = 348;
    const R = T.result;
    const blue = '#245775', muted = '#35617a';

    // Keep the typography in the pale margins so the illustration stays prominent.
    wash(ctx, W * .18, H * .105, W * .35, H * .15, .69);
    posterText(ctx, R.eyebrow.replaceAll('{total}', SPOTS.length), L, H * .053,
      {size: 25, weight: 650, color: muted, maxWidth: block});
    R.title.forEach((line, i) => posterText(ctx, line, L, H * .104 + i * 76,
      {size: 64, weight: 750, maxWidth: block}));

    SPOTS.forEach(s => {
      const x = W * s.x / 100, y = H * s.y / 100;
      drawStar(ctx, x, y, W * .034);
      const labelY = y + W * .069;
      wash(ctx, x, labelY - 8, W * .088, H * .036, .58);
      posterText(ctx, s.name, x, labelY, {size: 25, weight: 650, color: blue, align: 'center', maxWidth: 140});
    });

    // Anchor the completion block in the lower-left margin, above the event name.
    wash(ctx, W * .18, H * .837, W * .34, H * .16, .69);
    wash(ctx, W * .16, H * .936, W * .28, H * .094, .57);
    const rankY = H * .821;
    if (rank) {
      const value = rank.toLocaleString('zh-CN');
      const weight = 750;
      ctx.font = weight + ' 78px ' + SANS;
      const size = Math.min(78, Math.floor(78 * (block - 86) / ctx.measureText(value).width));
      ctx.font = weight + ' ' + size + 'px ' + SANS;
      const x = L + 38;
      const width = ctx.measureText(value).width;
      posterText(ctx, R.rankPrefix, L, rankY, {size: 29, weight: 650, color: blue});
      posterText(ctx, value, x, rankY, {size, weight, color: blue});
      posterText(ctx, R.rankSuffix, x + width + 13, rankY, {size: 29, weight: 650, color: blue});
      posterText(ctx, R.rankAfter, L, rankY + 42, {size: 30, weight: 600, maxWidth: block});
    } else {
      posterText(ctx, R.noRank, L, rankY, {size: 41, weight: 750, maxWidth: block});
    }
    if (rank && displayName) {
      const chars = Array.from(displayName);
      ctx.font = '600 26px ' + SANS;
      while (chars.length && ctx.measureText('@' + chars.join('') + '…').width > block) chars.pop();
      const label = chars.join('');
      posterText(ctx, '@' + label + (label===displayName ? '' : '…'), L, rankY + 91,
        {size: 26, weight: 600, color: blue, maxWidth: block});
    }
    posterText(ctx, R.footer, L, H * .931, {size: 25, weight: 700, maxWidth: block});

    const tw = W * .5, th = tw * title.height / title.width;
    ctx.save();
    ctx.shadowColor = 'rgba(255,255,255,.95)'; ctx.shadowBlur = 18;
    ctx.drawImage(title, W - tw - W * .07, H - th - H * .05, tw, th);
    ctx.restore();

    return c.toDataURL('image/jpeg', .9);
  };
