const el = id => document.getElementById(id);
const key = location.hash.slice(1);
history.replaceState(null,'','/');
let allowed = false, busy = false, timer;

function sync() {
  for (const id of ['refresh','login','logout','confirm','prompt']) el(id).disabled = busy;
  el('write').disabled = busy || !allowed || !el('confirm').checked || !el('prompt').value.trim();
}

async function request(path, data = {}) {
  if (!key) throw Error('请从启动窗口重新打开完整地址。');
  const response = await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Local-Key':key},body:JSON.stringify(data)});
  if (response.status === 403) throw Error('本机连接已失效，请重新启动。');
  const value = await response.json();
  if (!response.ok) throw Error(value.error || '连接失败。');
  return value;
}

function usage(u) {
  return u?.windows?.map(w => {
    const mins = w.minutes;
    const title = !mins ? (w.key === 'primary' ? '主要窗口' : '次要窗口') :
      mins % 1440 === 0 ? mins/1440+' 天' : mins % 60 === 0 ? mins/60+' 小时' : mins+' 分钟';
    return title+'已用 '+w.used+'%'+(w.reset ? ' · '+new Date(w.reset*1000).toLocaleString()+' 重置' : '');
  }).join('\n') || '未返回用量百分比';
}

async function status() {
  allowed = false;
  const s = await request('status');
  el('login').hidden = s.signedIn;
  el('logout').hidden = !s.signedIn;
  el('account').textContent = s.pending ? '等待官方授权，请在浏览器完成登录。' :
    [s.plan && 'ChatGPT · '+s.plan, s.model, s.loginError || s.reason].filter(Boolean).join('　');
  el('usage').textContent = s.usage ? usage(s.usage) : '';
  if (s.pending) timer = setTimeout(()=>run(status),3000);
  else { el('authorize').hidden = true; el('authorize').removeAttribute('href'); }
  allowed = !!s.model && !s.pending && !s.reason;
}

async function run(action) {
  if (busy) return;
  clearTimeout(timer);
  busy = true;
  sync();
  el('message').textContent = '';
  try { await action(); }
  catch (err) {
    allowed = false;
    el('message').textContent = err instanceof TypeError ? '本机助手连接已断开，请重新启动。' : err.message;
  } finally { busy = false; sync(); }
}

el('login').onclick = () => run(async () => {
  const {url} = await request('login');
  el('authorize').href = url;
  el('authorize').hidden = false;
  el('authorize').click();
  await status();
});
el('refresh').onclick = () => run(status);
el('logout').onclick = () => run(async () => {
  await request('logout');
  el('confirm').checked = false;
  el('result').hidden = true;
  el('text').textContent = '';
  el('report').textContent = '';
  await status();
});
el('prompt').oninput = () => { el('confirm').checked = false; sync(); };
el('confirm').onchange = sync;
el('stop').onclick = async () => {
  try { await request('cancel'); } catch { el('message').textContent = '连接中断，无法确认取消状态。'; }
};
el('write').onclick = () => run(async () => {
  el('stop').hidden = false;
  el('message').textContent = '正在核对额度并试写，请保留此页…';
  const confirm = el('confirm').checked;
  el('confirm').checked = false;
  try {
    const r = await request('write',{confirm,prompt:el('prompt').value});
    el('result').hidden = false;
    el('report').textContent = 'ChatGPT · '+r.plan+'　'+r.model+'　'+[...r.text].length+' 字符\n试写前\n'+usage(r.before)+'\n试写后\n'+usage(r.after);
    el('text').textContent = r.text;
    el('usage').textContent = usage(r.after);
    allowed = false;
    el('message').textContent = '已收到正文。如需再次试写，请先刷新额度。';
    el('result').scrollIntoView({behavior:'smooth'});
  } finally { el('stop').hidden = true; }
});
el('save').onclick = () => {
  const a = document.createElement('a');
  a.download = 'NovelAgent-试写.txt';
  a.href = URL.createObjectURL(new Blob(['\uFEFF',el('text').textContent],{type:'text/plain;charset=utf-8'}));
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
};
run(status);
