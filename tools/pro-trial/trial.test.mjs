import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { inspect, writeOnce } from './codex.mjs';
import { serve } from './server.mjs';

class Mock extends EventEmitter {
  account = {type:'chatgpt',planType:'pro',email:'private@example.com'};
  usage = true;
  used = 8;
  calls = [];
  async call(method,params) {
    this.calls.push(method);
    switch (method) {
      case 'account/read': return {account:this.account};
      case 'account/rateLimits/read': return {ordinaryUsageAllowed:this.usage,rateLimits:{primary:{usedPercent:this.used,windowDurationMins:300}}};
      case 'model/list': return {data:[{model:'default-model',isDefault:true}]};
      case 'thread/start':
        assert.equal(params.ephemeral,true);
        assert.equal(params.sandbox,'read-only');
        assert.equal(params.approvalPolicy,'never');
        return {thread:{id:'thread',ephemeral:true},sandbox:{type:'readOnly'},model:'default-model',modelProvider:'openai'};
      case 'turn/start':
        this.used++;
        if (!this.hold) setImmediate(()=>{
          this.emit('notice','item/agentMessage/delta',{threadId:'other',delta:'他书'});
          this.emit('notice','item/agentMessage/delta',{threadId:'thread',delta:'雨声'});
          this.emit('notice','turn/completed',{threadId:'thread',turn:{status:'completed'}});
        });
        return {turn:{id:'turn'}};
      case 'turn/interrupt': return {};
      case 'account/logout': this.account = null; return {};
      case 'account/login/start':
        setTimeout(()=>{
          this.account = {type:'chatgpt',planType:'pro'};
          this.emit('notice','account/login/completed',{loginId:'mock',success:true});
        },150);
        return {type:'chatgpt',authUrl:'https://auth.openai.com/mock',loginId:'mock'};
      default: throw Error(method);
    }
  }
}
test('refuses signed-out, API key and non-Pro accounts without sending any text',async()=>{
  for (const account of [null,{type:'apiKey'},{type:'chatgpt',planType:'plus'}]) {
    const m = new Mock();
    m.account = account;
    await assert.rejects(writeOnce(m,'雨夜',new AbortController().signal));
    assert.ok(!m.calls.includes('thread/start'));
  }
});
test('missing, denied or exhausted ordinary usage never dispatches',async()=>{
  for (const [allowed,used] of [[null,2],[false,3],[true,100]]) {
    const m = new Mock();
    m.usage = allowed; m.used = used;
    await assert.rejects(writeOnce(m,'雨夜',new AbortController().signal));
    assert.ok(!m.calls.includes('turn/start'));
  }
});
test('one ephemeral request and separate usage snapshots',async()=>{
  const m = new Mock();
  const r = await writeOnce(m,'测试',new AbortController().signal);
  assert.equal(r.text,'雨声');
  assert.equal(r.before.windows[0].used,8);
  assert.equal(r.after.windows[0].used,9);
  assert.equal(m.calls.filter(c=>c==='turn/start').length,1);
  assert.ok(!JSON.stringify(await inspect(m)).includes('private'));
});
test('abort interrupts one active turn and frees listeners',async()=>{
  const m = new Mock();
  m.hold = true;
  const controller = new AbortController();
  const p = writeOnce(m,'雨',controller.signal);
  await new Promise(r=>setImmediate(r));
  controller.abort();
  await assert.rejects(p,/取消/);
  assert.equal(m.calls.at(-1),'turn/interrupt');
  assert.equal(m.listenerCount('notice'),0);
});
test('loopback server checks browser origin, key, confirmation and concurrency', async t=>{
  const m = new Mock();
  const {server,url} = await serve(m);
  t.after(()=>server.close());
  const origin = new URL(url).origin;
  const headers = {origin,'Content-Type':'application/json','X-Local-Key':new URL(url).hash.slice(1)};
  const send = (path,body={},extra={}) => fetch(origin+path,{method:'POST',headers:{...headers,...extra},body:JSON.stringify(body)});
  assert.equal((await send('/status',{}, {origin:'https://other.example'})).status,403);
  assert.equal((await send('/status',{}, {'X-Local-Key':''})).status,403);
  assert.equal((await send('/write',{prompt:'试写'})).status,400);
  assert.equal((await send('/write',{confirm:true,prompt:'字'.repeat(2001)})).status,400);
  m.hold = true;
  const p = send('/write',{confirm:true,prompt:'试写'});
  for (let i=0;i<100 && !m.calls.includes('turn/start');i++) await new Promise(r=>setTimeout(r,5));
  assert.ok(m.calls.includes('turn/start'));
  assert.equal((await send('/write',{confirm:true,prompt:'试写'})).status,409);
  await send('/cancel');
  assert.equal((await p).status,400);
  assert.equal(m.calls.filter(c=>c==='turn/start').length,1);
});
test('browser signs in against a stub, reviews usage, writes, downloads and signs out',{skip:!process.env.CHROME_PATH},async t=>{
  const {chromium} = await import('playwright');
  const m = new Mock();
  m.account = null;
  const {server,url} = await serve(m);
  t.after(()=>server.close());
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH});
  t.after(()=>browser.close());
  const ctx = await browser.newContext();
  await ctx.route('**/*',route => route.request().url().startsWith(new URL(url).origin+'/') ? route.continue() : route.abort());
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(url);
  await page.locator('#login').click();
  await page.getByText(/default-model/).waitFor();
  await page.check('#confirm');
  await page.click('#write');
  await page.getByText('雨声',{exact:true}).waitFor();
  assert.match(await page.locator('#report').textContent(),/8%[\s\S]*9%/);
  const download = page.waitForEvent('download');
  await page.click('#save');
  assert.match((await download).suggestedFilename(),/txt$/);
  await page.click('#logout');
  await page.locator('#login').waitFor();
  assert.equal(m.calls.filter(c=>c==='turn/start').length,1);
});
