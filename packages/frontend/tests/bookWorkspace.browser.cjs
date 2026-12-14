// Pages build, isolated browser storage and a mock model. No real credentials.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { resolve } = require('node:path');
const base = 'http://127.0.0.1:5291/noval-agent/';
const key = 'novel-agent-storage-demo-v1';
(async () => {
  const server = spawn(process.execPath, [resolve(require.resolve('vite/package.json'), '..', 'bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', '5291', '--strictPort'], {
    cwd: resolve(__dirname, '..'), env: { ...process.env, VITE_BASE_PATH: '/noval-agent/' },
  });
  let browser;
  try {
    browser = await chromium.launch({executablePath: process.env.CHROME_PATH});
    for (let i = 0; i < 50; i++) {
      try { if ((await fetch(base)).ok) break; } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const page = await browser.newPage({viewport:{width:1680,height:960}});
    page.setDefaultTimeout(6000);
    page.on('pageerror', console.error);
    await page.addInitScript(key => {
      if (localStorage.getItem(key)) return;
      const card = { novelId:'a', summary:'树状同步', sequence:0, status:'pending' };
      localStorage.setItem(key, JSON.stringify({state:{
        novels:[{id:'a', title:'测试作品', agentPrompt:'保留旧规则', wordCount:0},{id:'b',title:'另一本', wordCount:0}],
        currentNovelId:'a', currentView:'outline', chapters:[], sessions:[], worldSettings:[], characters:[], foreshadowings:[],
        plotCards:[{...card,id:'v',type:'volume',title:'雨夜卷'},{...card,id:'c',type:'chapter',title:'夜行'}],
      }}));
      localStorage.setItem('novel-agent-settings-demo-v1', JSON.stringify({version:1,state:{
        apiProvider:'custom',protocol:'openai',baseUrl:'http://127.0.0.1:5291/v1',apiKey:'TEST',model:'mock',authMode:'bearer',stream:false,maxTokens:4096,
      }}));
      localStorage.setItem('novel-agent-reference-demo-v1:browser',JSON.stringify({version:1,currentId:'ref',projects:[{
        id:'ref',title:'测试卡',source:'不应发给写作助手的参考原文'.repeat(30),sourceHash:'test',createdAt:1,updatedAt:1,style:'留白与短句',methods:'',brief:{topic:'',audience:'',title:'',requirements:'',min:800,max:1200,mode:'both'},outline:'',imports:[],
      }]}));
    }, key);
    const requests = [];
    await page.route('**/v1/chat/completions', route => {
      requests.push(route.request().postDataJSON());
      return route.fulfill({json:{choices:[{message:{content:'窗外雨停了。'},finish_reason:'stop'}]}});
    });
    const button = name => page.getByRole('button',{name,exact:true});
    const state = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)).state,key);
    await page.goto(base);
    await page.getByRole('tab',{name:'树状图'}).click();
    const tree = page.locator('.outline-canvas');
    await tree.getByText('夜行',{exact:false}).dragTo(tree.getByText('雨夜卷'));
    assert.equal((await state()).plotCards.find(c => c.id === 'c').volumeId,'v');
    await tree.getByText('夜行',{exact:false}).dblclick();
    await page.getByPlaceholder('例如：多出来的课桌').fill('改名后');
    await page.getByRole('dialog').getByText('保存',{exact:true}).click();
    await page.getByRole('tab',{name:'章节大纲'}).click();
    await page.locator('.outline-workspace').getByText('改名后',{exact:false}).first().waitFor();
    await button('自定义 Agent 提示词').click();
    assert.equal(await page.getByLabel('本书 Agent 提示词').inputValue(),'保留旧规则');
    await button('写作风格').click();
    await page.getByLabel('本书 Agent 提示词').fill('少用副词');
    await page.getByRole('dialog').getByText('保存',{exact:true}).click();
    await page.evaluate(k => {
      const data = JSON.parse(localStorage.getItem(k));
      data.state.currentView = 'reference';
      localStorage.setItem(k,JSON.stringify(data));
    },key);
    await page.reload();
    await button('文风与方法卡').click();
    await page.getByLabel('文风目标作品').selectOption('a');
    await page.getByLabel('文风场景').selectOption('对白');
    await button('试写 500 字').click();
    await page.getByText('窗外雨停了。',{exact:true}).waitFor();
    await button('加入本书提示词').click();
    await button('大纲').click();
    await page.getByLabel('AI 创作需求',{exact:true}).fill('以后男主少用独白，请续写正文');
    await button('发送需求').click();
    await button('审阅建议').click();
    assert.doesNotMatch((await state()).novels.find(n => n.id === 'a').agentPrompt,/男主/);
    await button('加入草稿').click();
    await page.getByRole('dialog').getByText('保存',{exact:true}).click();
    const saved = (await state()).novels;
    assert.match(saved.find(n => n.id === 'a').agentPrompt,/男主/);
    assert.equal(saved.find(n => n.id === 'b').agentPrompt,undefined);
    const request = JSON.stringify(requests.at(-1));
    for (const word of ['保留旧规则','少用副词','留白与短句','仅在对白']) assert.ok(request.includes(word),word);
    assert.doesNotMatch(request,/不应发给写作助手/);
    console.log('Tree, prompt migration, style transfer, trial and memory confirmation passed');
  } finally { await browser?.close(); server.kill(); }
})().catch(error => { console.error(error); process.exitCode=1; });
