import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useNovelStore } from '@/stores/novelStore';
import type { PlotCard } from '@/types';
import './outline-tree.css';

export function OutlineTree({ novelId, title, edit, create, volume }: {
  novelId: string; title: string; edit: (card: PlotCard) => void; create: (id?: string) => void; volume: () => void;
}) {
  const all = useNovelStore(s => s.plotCards);
  const update = useNovelStore(s => s.updatePlotCard);
  const cards = all.filter(c => c.novelId === novelId).sort((a,b) => a.sequence - b.sequence);
  const volumes = cards.filter(c => c.type === 'volume');
  const chapters = cards.filter(c => c.type === 'chapter');
  const groups = new Map<string, PlotCard[]>(volumes.map(v => [v.id, []]));
  groups.set('', []);
  for (const chapter of chapters) (groups.get(chapter.volumeId || '') || groups.get('')!).push(chapter);
  const [folded, fold] = useState<string[]>([]);
  const [zoom, scale] = useState(1);
  const [selected, select] = useState('');
  const active = cards.find(c => c.id === selected);
  const canvas = useRef<HTMLDivElement>(null);
  const tree = useRef<HTMLDivElement>(null);
  const drag = useRef('');
  const pan = useRef<{x:number; y:number} | null>(null);
  function drop(id: string, before?: string) {
    const card = chapters.find(c => c.id === drag.current);
    drag.current = '';
    if (!card || card.id === before) return;
    const siblings = groups.get(id)!.filter(c => c !== card);
    siblings.splice(before ? siblings.findIndex(c => c.id === before) : siblings.length, 0, card);
    siblings.forEach((c, sequence) => {
      if (c.sequence !== sequence || (c.volumeId || '') !== id) update(c.id, {sequence, volumeId: id || undefined});
    });
    fold(old => old.filter(key => key !== id));
    select(card.id);
  }
  function fit() {
    if (!canvas.current || !tree.current) return;
    scale(Math.max(.25, Math.min(1, canvas.current.clientWidth / tree.current.offsetWidth, canvas.current.clientHeight / tree.current.offsetHeight)));
    canvas.current.scrollTo(0, 0);
  }
  return <div className="flex h-full min-h-0 flex-col">
    <div className="flex flex-wrap items-center gap-1 border-b p-2 text-xs">
      <Button size="sm" variant="outline" onClick={volume}>＋ 卷</Button>
      <Button size="sm" variant="outline" onClick={() => create()}>＋ 章</Button>
      <Button size="sm" variant="ghost" onClick={() => fold(folded.length ? [] : [...groups.keys()])}>{folded.length ? '全部展开' : '全部折叠'}</Button>
      <Button size="sm" variant="ghost" aria-label="缩小" onClick={() => scale(Math.max(.25, zoom - .1))}>−</Button>
      <button onClick={() => scale(1)}>{Math.round(zoom*100)}%</button>
      <Button size="sm" variant="ghost" aria-label="放大" onClick={() => scale(Math.min(2, zoom + .1))}>＋</Button>
      <Button size="sm" variant="ghost" onClick={fit}>适应画布</Button>
    </div>
    <div ref={canvas} className="outline-canvas min-h-0 flex-1 overflow-auto"
      onPointerDown={e => {
        if (e.pointerType !== 'mouse' || e.button || (e.target as Element).closest('button')) return;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        pan.current = {x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop};
      }}
      onPointerMove={e => { if (pan.current) e.currentTarget.scrollTo(pan.current.x-e.clientX, pan.current.y-e.clientY); }}
      onLostPointerCapture={() => {pan.current = null;}}>
      <div ref={tree} className="flex w-max select-none items-center p-6" style={{zoom}}>
        <strong className="max-w-40 break-words rounded-xl bg-primary px-4 py-3 text-primary-foreground">{title}</strong>
        <ul>{[...volumes, null].map(v => {
          const id = v?.id || '', children = groups.get(id)!;
          const closed = folded.includes(id);
          return <li key={id}>
            <div className={'flex items-center rounded-lg border bg-card shadow-sm ' + (id && selected === id ? 'ring-2 ring-primary' : '')}
              onDragOver={e => e.preventDefault()} onDrop={() => drop(id)}>
              <button className="max-w-44 break-words px-3 py-2 text-left font-medium" onClick={() => v && select(id)}
                onDoubleClick={() => v && edit(v)}>{v?.title || '未分卷'}</button>
              <button className="px-1 text-primary" aria-label={"添加章节到" + (v?.title || "未分卷")} onClick={() => {fold(folded.filter(k => k !== id)); create(id);}}>＋</button>
              <button className="p-2 text-xs text-muted-foreground" aria-expanded={!closed} aria-label={'折叠或展开' + (v?.title || '未分卷')}
                onClick={() => fold(closed ? folded.filter(k => k !== id) : [...folded,id])}>{children.length} {closed ? '＋' : '−'}</button>
            </div>
            {!closed && children.length > 0 && <ul>{children.map(c => <li key={c.id}>
              <button draggable onDragStart={e => {drag.current = c.id; e.dataTransfer.setData('text/plain', c.title);}}
                onDragEnd={() => {drag.current = '';}} onDragOver={e => e.preventDefault()} onDrop={() => drop(id,c.id)}
                className={'max-w-60 break-words rounded-lg border bg-card px-3 py-2 text-left shadow-sm hover:border-primary ' + (selected === c.id ? 'ring-2 ring-primary' : '')}
                onClick={() => select(c.id)} onDoubleClick={() => edit(c)}>
                <span className={c.status === 'completed' ? 'text-emerald-600' : 'text-muted-foreground'}>{c.status === 'completed' ? '✓ 已完成' : '○ 待写'}</span>　{c.title}
              </button>
            </li>)}</ul>}
          </li>;
        })}</ul>
      </div>
    </div>
    <div className="max-h-[30%] overflow-auto border-t p-3 text-sm">
      {active ? <><Button className="float-right" size="sm" variant="outline" onClick={() => edit(active)}>编辑大纲</Button>
        <strong>{active.title}</strong><p className="whitespace-pre-wrap break-words text-muted-foreground">{active.summary || '暂无概要'}</p></>
        : <span className="text-xs text-muted-foreground">点击查看概要，双击编辑。拖到卷名可移至卷末，拖到章节可插入其前。</span>}
    </div>
  </div>;
}
