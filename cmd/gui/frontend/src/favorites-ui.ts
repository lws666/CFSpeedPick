// 收藏 UI（P2）：自包含模块，尽量少侵入主文件。
// 依赖主文件传入：结果行 key→ScanResult 映射、复制函数、复测回调、栏目标题元素。
import {
  FAVORITES_STORAGE_KEY, favoriteKey, parseFavorites, upsertFavorite, removeFavorite,
  isFavorited, parseImportText, mergeFavorites, exportTXT, exportJSON,
  type FavoriteEntry
} from './favorites';

export type FavResult = {
  ip: string; port: number; tls?: boolean; country?: string; city?: string;
  dataCenter?: string; ispLine?: string; score?: number; scoreConfidence?: string;
};

export interface FavUICallbacks {
  getResultByKey: (key: string) => FavResult | undefined;
  onRetest: (entry: FavoriteEntry) => void;
  onCopy: (text: string) => void;
  formatEntryText: (entry: FavoriteEntry) => string;
  t: (s: string) => string;
}

let favorites: FavoriteEntry[] = [];
let panelOpen = false;
let cbs: FavUICallbacks | null = null;
let panelHost: HTMLElement | null = null;

export function loadFavorites(): FavoriteEntry[] {
  try { favorites = parseFavorites(window.localStorage.getItem(FAVORITES_STORAGE_KEY)); }
  catch { favorites = []; }
  return favorites;
}
function persist(): void {
  try { window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favorites)); } catch { /* 存储不可用 */ }
}

export function toggleFavorite(entry: FavoriteEntry): boolean {
  const key = favoriteKey(entry);
  if (isFavorited(favorites, key)) { favorites = removeFavorite(favorites, key); persist(); render(); return false; }
  favorites = upsertFavorite(favorites, entry); persist(); render(); return true;
}

export function favoriteState(key: string): boolean { return isFavorited(favorites, key); }

function makeButton(label: string, title: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = label; b.title = title;
  b.className = 'fav-btn';
  b.addEventListener('click', onClick);
  return b;
}

// 在结果工具条追加收藏按钮组；在结果区追加收藏面板容器。
export function initFavoritesUI(toolbar: HTMLElement, panelParent: HTMLElement, callbacks: FavUICallbacks): void {
  cbs = callbacks; panelHost = panelParent;
  loadFavorites();
  const bar = document.createElement('div');
  bar.className = 'fav-tools';
  bar.append(
    makeButton('☆ 收藏', callbacks.t('显示收藏列表'), () => { panelOpen = !panelOpen; render(); }),
    makeButton('⇩ 导入', callbacks.t('从 TXT/JSON 导入收藏'), () => importFavorites()),
    makeButton('⇧ 导出', callbacks.t('导出收藏为 TXT/JSON'), () => exportFavorites()),
  );
  toolbar.appendChild(bar);
  const panel = document.createElement('div');
  panel.className = 'fav-panel'; panel.hidden = true;
  panelParent.appendChild(panel);
  render();
}

function exportFavorites(): void {
  if (!favorites.length) { window.alert(cbs?.t('收藏为空') || '收藏为空'); return; }
  const useJson = window.confirm(cbs?.t('确定=导出 JSON（含评分/时间），取消=导出 TXT（IP:端口#备注）') || '确定=JSON，取消=TXT');
  const text = useJson ? exportJSON(favorites) : exportTXT(favorites);
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = useJson ? 'cfspeedpick-favorites.json' : 'cfspeedpick-favorites.txt';
  a.click(); URL.revokeObjectURL(a.href);
}

async function importFavorites(): Promise<void> {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.txt,.json,text/plain,application/json';
  input.addEventListener('change', async () => {
    const file = input.files?.[0]; if (!file) return;
    const text = await file.text();
    const incoming = file.name.toLowerCase().endsWith('.json') ? parseFavorites(text) : parseImportText(text);
    const merged = mergeFavorites(favorites, incoming);
    favorites = merged.list; persist(); render();
    window.alert(`${cbs?.t('导入完成') || '导入完成'}：+${merged.added} / 跳过 ${merged.skipped}`);
  });
  input.click();
}

function render(): void {
  if (!panelHost) return;
  const panel = panelHost.querySelector<HTMLElement>('.fav-panel');
  if (!panel) return;
  panel.hidden = !panelOpen;
  if (!panelOpen) return;
  panel.replaceChildren();
  const title = document.createElement('div');
  title.className = 'fav-panel-title';
  title.textContent = `${cbs?.t('收藏') || '收藏'} (${favorites.length})`;
  panel.appendChild(title);
  if (!favorites.length) {
    const empty = document.createElement('div'); empty.className = 'fav-empty';
    empty.textContent = cbs?.t('暂无收藏，点结果行的 ☆ 添加') || '暂无收藏';
    panel.appendChild(empty); return;
  }
  const table = document.createElement('table'); table.className = 'fav-table';
  const head = document.createElement('thead');
  head.innerHTML = '<tr><th>IP:端口</th><th>地区/机房</th><th>线路</th><th>评分</th><th>操作</th></tr>';
  table.appendChild(head);
  const body = document.createElement('tbody');
  for (const e of favorites) {
    const row = document.createElement('tr');
    const addr = document.createElement('td'); addr.textContent = `${e.ip.includes(':') ? `[${e.ip}]` : e.ip}:${e.port}`;
    const loc = document.createElement('td'); loc.textContent = [e.country, e.city, e.dataCenter].filter(Boolean).join(' / ') || '—';
    const line = document.createElement('td'); line.textContent = e.ispLine || '—';
    const score = document.createElement('td'); score.textContent = e.score === undefined ? '—' : `${e.score}${e.scoreConfidence === 'full' ? '' : '·低'}`;
    const ops = document.createElement('td');
    ops.append(
      makeButton('复制', cbs?.t('复制') || '复制', () => cbs?.onCopy(cbs.formatEntryText(e))),
      makeButton('复测', cbs?.t('复测此 IP') || '复测', () => cbs?.onRetest(e)),
      makeButton('★', cbs?.t('取消收藏') || '取消收藏', () => { favorites = removeFavorite(favorites, favoriteKey(e)); persist(); render(); }),
    );
    row.append(addr, loc, line, score, ops);
    body.appendChild(row);
  }
  table.appendChild(body); panel.appendChild(table);
}

// 由主文件在结果渲染时调用：给结果行/卡片加 ☆ 按钮。
export function attachFavoriteButton(container: HTMLElement, resultKeyStr: string, entryFromResult: () => FavoriteEntry): void {
  const btn = makeButton(favoriteState(resultKeyStr) ? '★' : '☆', cbs?.t('收藏 / 取消收藏') || '收藏', () => {
    const on = toggleFavorite(entryFromResult()); btn.textContent = on ? '★' : '☆';
  });
  btn.className = 'fav-star';
  container.appendChild(btn);
}
