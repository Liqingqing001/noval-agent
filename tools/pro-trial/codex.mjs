import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

export const version = '0.177.4';
export function startCodex(root) {
  const home = join(root, 'profile');
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const cwd = mkdtempSync(join(tmpdir(), 'NovelAgent-'));
  const env = { CODEX_HOME: home };
  // No inherited API key, base URL, provider settings or developer credentials.
  for (const name of ['SystemRoot','SystemDrive','WINDIR','PATH','PATHEXT','COMSPEC',
    'TEMP','TMP','USERPROFILE','HOME','LOCALAPPDATA','APPDATA','LANG']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const win = process.platform === 'win32';
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  const binary = join(root, version, 'node_modules', '@openai', 'codex-' + process.platform + '-' + process.arch,
    'vendor', arch + (win ? '-pc-windows-msvc' : '-unknown-linux-musl'), 'bin', win ? 'codex.exe' : 'codex');
  const config = ['model_provider="openai"', 'forced_login_method="chatgpt"', 'features.shell_tool=false',
    'web_search="disabled"', 'features.multi_agent=false', 'features.apps=false', 'analytics.enabled=false'];
  const child = spawn(binary, ['app-server','--listen','stdio://', ...config.flatMap(v => ['-c',v])],
    { env, cwd, windowsHide: true, stdio: ['pipe','pipe','ignore'] });
  return new Client(child, cwd);
}

export class Client extends EventEmitter {
  next = 0;
  waiting = new Map();
  constructor(child, cwd) {
    super();
    this.child = child;
    this.cwd = cwd;
    const closed = () => {
      if (this.dead) return;
      this.dead = true;
      for (const cb of this.waiting.values()) cb({error:true});
      this.emit('offline');
    };
    child.once('exit', closed);
    child.once('error', closed);
    child.stdin.on('error', closed);
    createInterface({input:child.stdout}).on('line', line => {
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (msg.method && msg.id != null) {
        // This app never grants tools, approvals or access to local resources.
        this.send({id:msg.id, error:{code:-32601,message:'Unsupported request'}});
      } else if (msg.method) this.emit('notice', msg.method, msg.params);
      else this.waiting.get(msg.id)?.(msg);
    });
  }
  send(message) {
    if (!this.dead) this.child.stdin.write(JSON.stringify(message) + '\n');
  }
  call(method, params = {}) {
    return new Promise((resolve,reject) => {
      if (this.dead) return reject(Error('Codex 已退出，请重新启动助手。'));
      const id = ++this.next;
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(Error(method + ' 超时，请检查网络和登录状态。'));
      }, 30000);
      this.waiting.set(id, msg => {
        clearTimeout(timer);
        this.waiting.delete(id);
        if (msg.error) reject(Error(method + ' 失败，请检查网络、账号及 Codex 安装。'));
        else resolve(msg.result);
      });
      this.send({id,method,params});
    });
  }
  async init() {
    await this.call('initialize', {clientInfo:{name:'novelagent_trial',version:'0.1.0'}});
    this.send({method:'initialized',params:{}});
  }
  close() {
    this.child.stdin.end();
    this.child.kill();
  }
}

export function summarize(result) {
  const limit = result?.rateLimits;
  const windows = ['primary','secondary'].flatMap(key => {
    const item = limit?.[key];
    if (!Number.isFinite(item?.usedPercent)) return [];
    return [{key, used:item.usedPercent, minutes:item.windowDurationMins, reset:item.resetsAt}];
  });
  return {windows, allowed:result?.ordinaryUsageAllowed ?? null,
    blocked:!!limit?.rateLimitReachedType || windows.some(w => w.used >= 100)};
}

export async function quota(client) {
  try {
    return summarize(await client.call('account/rateLimits/read',{ excludeResetCreditDetails:true }));
  } catch { return summarize(null); }
}

export async function inspect(client) {
  const {account} = await client.call('account/read',{refreshToken:false});
  if (!account) return {signedIn:false,reason:'请先登录 ChatGPT。'};
  if (account.type !== 'chatgpt') return {signedIn:true,reason:'仅支持 ChatGPT 登录，请退出后重新登录。'};
  const usage = await quota(client);
  const plan = account.planType;
  const base = {signedIn:true,plan,usage};
  if (!['pro','prolite','promax'].includes(plan)) return {...base,reason:'未识别为 Pro 系列订阅，请检查当前账号和工作区。'};
  if (usage.blocked || usage.allowed === false) return {...base,reason:'当前订阅用量受限，已停止。不会切换到 API。'};
  if (usage.allowed !== true) return {...base,reason:'官方未明确返回订阅额度可用，暂不试写。请稍后刷新。'};
  const {data} = await client.call('model/list',{limit:100});
  const model = data.find(m => m.isDefault && !m.hidden);
  if (!model?.model) return {...base,reason:'未找到账号的默认模型。'};
  return {...base, model:model.model};
}

export async function writeOnce(client, prompt, signal) {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000) throw Error('请输入 1 至 2000 个字符。');
  const before = await inspect(client);
  if (before.reason) throw Error(before.reason);
  if (signal.aborted) throw Error('已取消试写。');
  const start = await client.call('thread/start',{
    ephemeral:true, cwd:client.cwd, sandbox:'read-only', approvalPolicy:'never',
    modelProvider:'openai',model:before.model,
    baseInstructions:'你是中文小说作者。只输出原创小说正文，约五百字，最多八百字。不要使用工具、读写文件或访问网络。',
  });
  if (start.modelProvider !== 'openai' || start.sandbox?.type !== 'readOnly' || !start.thread.ephemeral)
    throw Error('模型来源、只读权限或临时会话设置不匹配，已停止。');
  const threadId = start.thread.id;
  let turnId, final = '', partial = '';
  if (signal.aborted) throw Error('已取消试写。');
  const text = await new Promise((resolve,reject) => {
    const finish = (error) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      client.off('notice', notice);
      client.off('offline', offline);
      if (error) reject(error);
      else resolve(final.trim() || partial.trim());
    };
    const stop = () => {
      if (turnId) client.call('turn/interrupt',{threadId,turnId}).catch(()=>{});
      if (!turnId) client.close();
      finish(Error('已取消或超过三分钟，已发送的请求可能产生用量。'));
    };
    const offline = () => finish(Error('Codex 连接中断，请重启助手。'));
    const notice = (method,p) => {
      if (p?.threadId !== threadId) return;
      if (method === 'turn/started') turnId = p.turn.id;
      if (method === 'item/agentMessage/delta') partial += p.delta;
      if (method === 'item/completed' && p.item?.type === 'agentMessage' && p.item.phase !== 'commentary') final = p.item.text;
      if (method === 'turn/completed') {
        if (p.turn.status === 'completed' && (final || partial).trim()) finish();
        else finish(Error('未取得完整正文，请检查登录、额度或模型可用性。不会自动重试。'));
      }
    };
    const timer = setTimeout(stop,180000);
    client.on('notice',notice);
    client.on('offline',offline);
    signal.addEventListener('abort',stop,{once:true});
    client.call('turn/start',{threadId,input:[{type:'text',text:prompt.trim()}]})
      .then(r => {turnId = r.turn.id;}).catch(e => {finish(e); client.close();});
  });
  return {text,model:start.model,plan:before.plan,before:before.usage,after:await quota(client)};
}
