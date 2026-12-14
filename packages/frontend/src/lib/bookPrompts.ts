// A virtual Markdown directory stored atomically with the book, including in Pages.
export const scopes = ['始终', '正文', '大纲', '人物', '审阅'] as const;
export type Scope = typeof scopes[number];
export const scenes = ['通用', '日常', '对白', '战斗', '感情'] as const;
export type Scene = typeof scenes[number];
export interface PromptFile {
  name: string;
  title: string;
  body: string;
  enabled: boolean;
  scope: Scope;
  scene: Scene;
}
const prefix = 'NovelAgent/markdown-v1\n';
export function promptFile(name: string, title: string, body = '', scope: Scope = '始终', scene: Scene = '通用'): PromptFile {
  return { name, title, body, enabled: true, scope, scene };
}
export function readFiles(raw?: string | null): PromptFile[] {
  if (raw?.startsWith(prefix)) {
    try {
      const files: PromptFile[] = JSON.parse(raw.slice(prefix.length));
      if (!Array.isArray(files) || !files.length || !files.every(f => typeof f?.body === 'string' &&
        typeof f.title === 'string' && typeof f.name === 'string' && typeof f.enabled === 'boolean' &&
        scopes.includes(f.scope) && scenes.includes(f.scene))) throw Error('无效的提示词目录');
      return files;
    } catch {
      // Preserve even legacy free text that happens to start with the directory marker.
    }
  }
  return [
    promptFile('RULES.md', '创作规范', raw || ''),
    promptFile('SOUL.md', 'Agent 身份'),
    promptFile('STYLE.md', '写作风格', '', '正文'),
    promptFile('WORLD.md', '世界观规则'),
    promptFile('CAST.md', '人物塑造'),
    promptFile('AVOID.md', '禁止事项'),
    promptFile('MEMORY.md', '创作记忆'),
  ];
}
export const saveFiles = (files: PromptFile[]) => prefix + JSON.stringify(files);
export function taskScope(request: string, review = false): Scope {
  if (review || /检查|审阅|校对|审读/.test(request)) return '审阅';
  if (/续写|正文|润色|改写|扩写|试写|重写/.test(request)) return '正文';
  if (/大纲|章纲|卷纲|提纲/.test(request)) return '大纲';
  if (/人物|角色/.test(request)) return '人物';
  return '正文';
}
export function renderFiles(files: PromptFile[], scope: Scope) {
  return files.filter(f => f.enabled && f.body.trim() && (f.scope === '始终' || f.scope === scope))
    .map(f => '## ' + f.title + (f.scene === '通用' ? '' : '（仅在' + f.scene + '场景应用，其他段落忽略）') + '\n' + f.body.trim()).join('\n\n');
}
export function bookPrompt(raw: string | undefined, scope: Scope) {
  if (!raw?.startsWith(prefix)) return raw || '';
  return renderFiles(readFiles(raw), scope);
}
export function suggestFile(text: string) {
  if (!/以后|今后|记住|往后|从现在起|后续都|始终/.test(text)) return;
  if (/主角|男主|女主|人物|角色/.test(text)) return 'CAST.md';
  if (/文风|句式|风格|修辞/.test(text)) return 'STYLE.md';
  if (/禁止|不要|避免/.test(text)) return 'AVOID.md';
  return 'MEMORY.md';
}
