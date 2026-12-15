window.AirFan = (() => {
  async function api(action,body) {
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),15000);
    try {
      const res = await fetch('/api/fan/'+action,{
        method:body?'POST':'GET', cache:'no-store', credentials:'same-origin',
        headers:body?{'Content-Type':'application/json','X-Air-Fan':'1'}:{},
        body:body?JSON.stringify(body):undefined,signal:controller.signal
      });
      if (!res.headers.get('content-type')?.includes('application/json')) throw Error('足迹服务尚未接通。');
      const data = await res.json();
      if (!res.ok) throw Object.assign(Error(data.error || '请求失败，请重试。'),{status:res.status});
      return data;
    } catch (err) {
      if (err instanceof TypeError || err.name==='AbortError') throw Error('连接中断，请检查网络后重试。');
      throw err;
    } finally { clearTimeout(timer); }
  }
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('air-fan-session') : null;
  channel?.addEventListener('message',()=>{
    if (location.hash==='#me'||location.pathname.startsWith('/events/')) location.reload();
  });
  window.addEventListener('pageshow',e=>{ if(e.persisted && (location.hash==='#me'||location.pathname.startsWith('/events/'))) location.reload(); });
  return {api,changed:()=>channel?.postMessage('refresh')};
})();
