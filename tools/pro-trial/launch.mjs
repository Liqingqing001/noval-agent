import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {startCodex} from './codex.mjs';
import {serve} from './server.mjs';

if (process.platform !== 'win32') throw Error('此启动程序用于 Windows。');
const client = startCodex(join(process.env.LOCALAPPDATA,'NovelAgentTrial'));
try {
  await client.init();
  const {url,server} = await serve(client);
  console.log('助手已启动。请保留本窗口，按 Ctrl+C 停止。');
  console.log('浏览器没有打开时，请在本机打开以下私密地址，请勿分享：\n'+url);
  spawn('explorer.exe',[url],{windowsHide:true}).on('error',()=>console.log('请手动打开上面的地址。'));
  const stop = () => { server.close(); server.closeAllConnections(); client.close(); };
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  client.once('offline',()=>{server.close(); server.closeAllConnections();});
} catch (err) {
  console.error(err.message);
  client.close();
  process.exitCode = 1;
}
