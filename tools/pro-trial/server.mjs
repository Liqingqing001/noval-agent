import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {inspect, writeOnce} from './codex.mjs';

export async function serve(client) {
  const key = randomBytes(32).toString('hex');
  const files = new Map([['/', 'index.html'], ['/ui.js','ui.js'], ['/style.css','style.css']].map(([url,name]) =>
    [url,readFileSync(new URL(name,import.meta.url))]));
  let origin, login, loginError, job, busy = false;
  client.on('notice',(method,p) => {
    if (method === 'account/login/completed' && login && p.loginId === login.loginId) {
      login = null;
      loginError = p.success ? null : '授权未完成，请重新登录。';
    }
  });
  async function action(path, data) {
    switch (path) {
      case '/status':
        return {...await inspect(client), pending:!!login, loginError};
      case '/login': {
        if (login) await client.call('account/login/cancel',{loginId:login.loginId});
        login = null;
        loginError = null;
        const result = await client.call('account/login/start',{type:'chatgpt'});
        const url = new URL(result.authUrl);
        if (result.type !== 'chatgpt' || !['https://auth.openai.com','https://chatgpt.com'].includes(url.origin))
          throw Error('无法验证官方登录地址。');
        login = result;
        return {url:url.href};
      }
      case '/logout':
        if (login) await client.call('account/login/cancel',{loginId:login.loginId});
        login = null;
        loginError = null;
        await client.call('account/logout');
        return {};
      case '/write':
        if (data.confirm !== true || login) throw Error('请先完成授权并确认本次请求。');
        job = new AbortController();
        try { return await writeOnce(client,data.prompt,job.signal); }
        finally { job = null; }
      default: throw Error('未知操作');
    }
  }
  const server = createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
    const end = (code,body) => {res.statusCode = code; res.end(JSON.stringify(body));};
    if ('http://' + req.headers.host !== origin) return end(403,{});
    if (req.method === 'GET' && files.has(req.url)) {
      res.setHeader('Content-Type',({'/':'text/html','/ui.js':'text/javascript','/style.css':'text/css'})[req.url]+'; charset=utf-8');
      return res.end(files.get(req.url));
    }
    res.setHeader('Content-Type','application/json; charset=utf-8');
    if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-local-key'] !== key ||
      req.headers['content-type'] !== 'application/json') return end(403,{});
    if (req.url === '/cancel') { job?.abort(); return end(200,{}); }
    if (busy) return end(409,{error:'助手正在处理其他操作。'});
    busy = true;
    try {
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 16000) return end(413,{error:'内容太长。'});
      }
      const data = JSON.parse(raw);
      res.once('close',()=>{ if (!res.writableEnded && req.url === '/write') job?.abort(); });
      end(200,await action(req.url,data));
    } catch (e) {
      end(400,{error:e instanceof SyntaxError ? '请求格式错误' : e.message});
    } finally { busy = false; }
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  return {server, url:origin+'/#'+key};
}
