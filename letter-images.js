(() => {
  'use strict';
  const pending=new WeakMap(),ratios=new Map();
  function observe(container) {
    container.querySelectorAll('.letter-image-frame img').forEach(img=>{
      const frame=img.parentElement;
      const known=ratios.get(img.src);if(known)frame.style.aspectRatio=known;
      const ready=()=>{
        if(img.naturalWidth&&img.naturalHeight){const ratio=`${img.naturalWidth} / ${img.naturalHeight}`;frame.style.aspectRatio=ratio;ratios.set(img.src,ratio);if(ratios.size>500)ratios.delete(ratios.keys().next().value);}
        frame.classList.remove('is-loading','is-error');frame.classList.add('is-loaded');frame.setAttribute('aria-busy','false');};
      const failed=()=>{frame.classList.remove('is-loading','is-loaded');frame.classList.add('is-error');frame.setAttribute('aria-busy','false');};
      img.onload=ready;img.onerror=failed;
      if(img.complete&&img.naturalWidth)ready();
      else {frame.classList.add('is-loading');frame.setAttribute('aria-busy','true');}
    });
  }
  function clear(img,status) {
    const previous=pending.get(img);pending.delete(img);
    if(previous){previous.loader.onload=null;previous.loader.onerror=null;previous.loader.src='';}
    img.removeAttribute('src');if(status)status.textContent='';
  }
  function show(img,preview,full,status) {
    clear(img,status);img.decoding='async';img.src=preview||full;
    if(!full||full===preview)return;
    const state={loader:new Image()};pending.set(img,state);
    if(status)status.textContent='正在加载清晰大图…';
    state.loader.decoding='async';state.loader.fetchPriority='high';
    state.loader.onload=async()=>{
      try{await state.loader.decode();}catch{}
      if(pending.get(img)!==state)return;
      img.src=full;pending.delete(img);if(status)status.textContent='';
    };
    state.loader.onerror=()=>{
      if(pending.get(img)!==state)return;
      pending.delete(img);if(status)status.textContent='清晰大图暂时未加载，当前显示预览图。请关闭后重试。';
    };
    state.loader.src=full;
  }
  window.AirLetterImages={observe,show,clear};
})();
