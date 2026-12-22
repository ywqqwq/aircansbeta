// One private ID field shared by the profile and the event. Registration and
// login stay explicit so a collision never merges a guest into another account.
window.mountFanAccess = (host, {merge, onSuccess}) => {
  host.innerHTML = `
    <form id="fan-form">
      <div class="fan-label">
        <label for="fan-id">私密 ID</label>
        <button id="fan-random" type="button">随机生成</button>
        <button id="fan-copy" type="button" hidden>复制 ID</button>
      </div>
      <div class="fan-input">
        <input id="fan-id" type="password" autocomplete="new-password" autocapitalize="none"
          autocorrect="off" spellcheck="false" required placeholder="12～64 个字符，不含空格"
          aria-describedby="fan-help fan-feedback">
        <button type="button" id="fan-show">显示</button>
      </div>
      <p id="fan-help">私密 ID 是唯一登录标识，<br>生成后不可修改，请务必小心保存。</p>
      <p id="fan-feedback" role="status"></p>
      <button type="submit" data-action="register" id="fan-enter">${merge?'创建 ID 并保存进度':'创建 ID'}</button>
      <button type="submit" data-action="login" id="fan-login">${merge?'已有 ID？登录并合并进度':'已有 ID？直接登录'}</button>
    </form>`;
  const $ = selector => host.querySelector(selector);
  const form = $('#fan-form'), input = $('#fan-id'), feedback = $('#fan-feedback');
  const show = $('#fan-show'), copy = $('#fan-copy'), random = $('#fan-random');
  const message = (text, error=false) => {
    feedback.textContent = text;
    feedback.classList.toggle('is-error',error);
  };
  function reveal(visible) {
    input.type = visible ? 'text' : 'password';
    show.textContent = visible ? '隐藏' : '显示';
  }
  function changed() {
    const empty = !input.value.trim();
    random.hidden = !empty;
    copy.hidden = empty;
    message('');
  }
  input.oninput = changed;
  show.onclick = () => reveal(input.type==='password');
  random.onclick = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    input.value = Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>alphabet[b%32]).join('');
    changed();
    reveal(true);
    input.select();
    message('请先复制并保存，丢失后无法找回。');
  };
  copy.onclick = async () => {
    const value = input.value.trim();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      if (input.value.trim()===value) message('ID 已复制，请妥善保存。');
    } catch {
      if (input.value.trim()!==value) return;
      reveal(true);
      input.select();
      message('请手动复制并妥善保存。');
    }
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if (input.disabled) return;
    const button = e.submitter || $('#fan-enter');
    const label = button.textContent;
    const action = button.dataset.action;
    message('');
    reveal(false);
    for (const control of form.elements) control.disabled = true;
    form.setAttribute('aria-busy','true');
    button.textContent = merge ? '正在保存…' : action==='register' ? '正在创建…' : '正在登录…';
    let data;
    try {
      data = await AirFan.api(action,{id:input.value,merge});
    } catch (error) {
      message(error.message,true);
      return;
    } finally {
      for (const control of form.elements) control.disabled = false;
      form.removeAttribute('aria-busy');
      button.textContent = label;
    }
    input.value = '';
    AirFan.changed();
    onSuccess(data,action);
  };
  return input;
};
