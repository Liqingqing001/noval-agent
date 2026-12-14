import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { estimateTextTokens } from '@/lib/modelUsage';
import { downloadExport } from '@/lib/novelExport';
import { promptFile, readFiles, renderFiles, saveFiles, scenes, scopes, suggestFile, taskScope } from '@/lib/bookPrompts';
import type { PromptFile, Scope, Scene } from '@/lib/bookPrompts';

const control = 'min-w-0 rounded-md border bg-background px-2 py-1.5 text-sm';
export function PromptWorkspace({ raw, request, suggestion, close, save }: {
  raw?: string; request: string; suggestion: string; close: () => void; save: (next: string) => void;
}) {
  const [original] = useState(raw);
  const [files, setFiles] = useState(() => readFiles(raw));
  const [index, select] = useState(() => Math.max(0, files.findIndex(f => f.name === suggestFile(suggestion))));
  const [proposal, propose] = useState(suggestion);
  const [scope, preview] = useState(taskScope(request));
  const [error, warn] = useState('');
  const file = files[index];
  const patch = (changes: Partial<PromptFile>, at = index) => {
    setFiles(previous => previous.map((f, i) => i === at ? { ...f, ...changes } : f));
  };
  const move = (to: number) => {
    const next = files.slice();
    next.splice(index, 1);
    next.splice(to, 0, file);
    setFiles(next);
    select(to);
  };
  const add = (title = '新模块', body = '') => {
    select(files.length);
    setFiles([...files, promptFile('NOTE-' + Date.now() + '.md', title, body)]);
  };
  const text = renderFiles(files, scope);
  return <DialogContent className="max-h-[92dvh] max-w-[min(94vw,860px)] overflow-y-auto p-4 sm:p-6">
    <DialogHeader>
      <DialogTitle>自定义 Agent 提示词</DialogTitle>
      <DialogDescription>每本书独立保存 Markdown 模块。按列表顺序加载，本次明确要求优先。</DialogDescription>
    </DialogHeader>
    <div className="grid min-w-0 gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
      <div className="flex max-h-96 gap-1 overflow-auto sm:flex-col">
        {files.map((f, i) => <div key={f.name} className={'flex shrink-0 items-center gap-2 rounded-lg px-2 text-sm ' + (index === i ? 'bg-primary/10 text-primary' : 'hover:bg-muted')}>
          <input type="checkbox" aria-label={'启用' + f.title} checked={f.enabled} onChange={() => patch({enabled: !f.enabled}, i)} />
          <button className="flex-1 truncate py-2 text-left" aria-pressed={i === index} onClick={() => select(i)}>{f.title || '未命名'}</button>
        </div>)}
        <Button size="sm" variant="outline" onClick={() => add()}>＋ 新建模块</Button>
      </div>
      <div className="min-w-0 space-y-3">
        {proposal && <div className="space-y-2 rounded-lg bg-primary/5 p-3 text-sm">
          <p>建议追加至「{file.title}」，可先切换模块或修改建议。</p>
          <textarea className={control + ' w-full'} value={proposal} onChange={e => propose(e.target.value)} />
          <Button size="sm" onClick={() => { patch({ body: [file.body, proposal].filter(Boolean).join('\n') }); propose(''); }}>加入草稿</Button>
          <Button size="sm" variant="ghost" onClick={() => propose('')}>忽略</Button>
        </div>}
        <div className="flex flex-wrap items-center gap-2">
          <input className={control + ' flex-1'} value={file.title} aria-label="模块名称" onChange={e => patch({ title: e.target.value })} />
          <Button size="sm" variant="outline" disabled={!index} onClick={() => move(index - 1)}>上移</Button>
          <Button size="sm" variant="outline" disabled={index === files.length - 1} onClick={() => move(index + 1)}>下移</Button>
          {/^(NOTE|STYLE)-/.test(file.name) && <Button size="sm" variant="ghost" onClick={() => { setFiles(files.filter(f => f !== file)); select(0); }}>移除</Button>}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label>生效任务 <select className={control} value={file.scope} onChange={e => patch({scope: e.target.value as Scope})}>{scopes.map(s => <option key={s}>{s}</option>)}</select></label>
          <label>适用场景 <select className={control} value={file.scene} onChange={e => patch({scene: e.target.value as Scene})}>{scenes.map(s => <option key={s}>{s}</option>)}</select></label>
        </div>
        <textarea aria-label="本书 Agent 提示词" value={file.body} onChange={e => patch({body: e.target.value})} rows={9}
          placeholder="例如：每章约 2000 字，用动作表现情绪。" className={control + ' w-full leading-7'} />
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {file.name} · 约 {estimateTextTokens(file.body)} tokens
          <button className="text-primary" onClick={() => downloadExport(new Blob([file.body], {type:'text/markdown'}), file.name)}>下载 Markdown</button>
          <label className="cursor-pointer text-primary">导入为新模块<input className="sr-only" type="file" accept=".md" onChange={async e => {
            const source = e.target.files?.[0];
            if (!source) return;
            e.target.value = '';
            if (source.size > 200000) return warn('请选择小于 200 KB 的文件。');
            try {
              const body = await source.text();
              const imported = promptFile('NOTE-' + Date.now() + '.md', source.name.replace(/\.md$/i, ''), body);
              setFiles(old => [imported, ...old]); select(0); warn('');
            } catch { warn('读取失败，请重新选择文件。'); }
          }} /></label>
        </div>
      </div>
    </div>
    <details className="min-w-0 rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer">提示词预览 · {scope} · 约 {estimateTextTokens(text)} tokens</summary>
      <select className={control + ' my-2'} aria-label="预览任务" value={scope} onChange={e => preview(e.target.value as Scope)}>{scopes.slice(1).map(s => <option key={s}>{s}</option>)}</select>
      <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words font-sans">{text || '此任务没有启用的非空模块'}</pre>
    </details>
    {raw !== original && <p role="alert">本书提示词已更新，请复制草稿并重新打开。</p>}
    {error && <p role="alert">{error}</p>}
    <DialogFooter><Button variant="outline" onClick={close}>取消</Button>
      <Button disabled={raw !== original || !!proposal || files.some(f => !f.title.trim())} onClick={() => save(saveFiles(files))}>保存</Button>
    </DialogFooter>
  </DialogContent>;
}
