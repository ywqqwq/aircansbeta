(() => {
 const $=s=>document.querySelector(s);let busy=false;
 function mode(change){$('#loginForm').hidden=change;$('#passwordForm').hidden=!change;$('#loginTitle').textContent=change?'设置你的新密码':'回到寄语工作台';$('#loginIntro').textContent=change?'请使用至少 15 个字符。保存后，所有旧登录会话都会失效。':'用你的独立账号登录，继续整理每一份心意。';}
 async function api(path,data){const r=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Air-Admin':'1'},body:JSON.stringify(data)});if(!r.headers.get('content-type')?.includes('application/json'))throw Error('登录服务未接通，请联系主管理员检查访问策略。');const d=await r.json();if(!r.ok)throw Error(d.error||'请求失败，请重试。');return d;}
 async function run(form,fn){if(busy)return;busy=true;const button=form.querySelector('button');button.disabled=true;$('#loginError').textContent='';$('#loginStatus').textContent='';try{await fn();}catch(e){$('#loginError').textContent=e.message;}finally{busy=false;button.disabled=false;}}
 $('#loginForm').onsubmit=e=>{e.preventDefault();run(e.currentTarget,async()=>{const d=await api('/api/auth/login',{username:$('#loginUsername').value,password:$('#loginPassword').value});$('#loginPassword').value='';if(d.mustChange){mode(true);$('#loginIntro').textContent='首次登录请修改初始密码，再进入工作台。';}else location.assign('/admin/');});};
 $('#passwordForm').onsubmit=e=>{e.preventDefault();run(e.currentTarget,async()=>{if($('#newPassword').value!==$('#confirmPassword').value)throw Error('两次输入的新密码不一致。');await api('/api/auth/password',{currentPassword:$('#currentPassword').value,password:$('#newPassword').value});$('#passwordForm').reset();mode(false);$('#loginStatus').textContent='密码已修改，请使用新密码登录。';});};
 if(new URL(location.href).searchParams.get('change')==='1')mode(true);
})();
