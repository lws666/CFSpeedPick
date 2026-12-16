// 收藏（P2）：纯函数模块，localStorage 快照 CRUD + 导入导出，无 DOM 依赖便于单测。
// 收藏与历史记录独立；快照不依赖当次扫描结果对象。

export interface FavoriteEntry {
  ip: string;
  port: number;
  tls?: boolean;
  country?: string;
  city?: string;
  dataCenter?: string;
  ispLine?: string;
  score?: number;
  scoreConfidence?: string;
  addedAt: string; // ISO
  note?: string;
}

export const FAVORITES_STORAGE_KEY = 'cloudflare-best-ip.favorites.v1';

export function favoriteKey(entry: Pick<FavoriteEntry, 'ip' | 'port'>): string {
  return `${entry.ip}:${entry.port}`;
}

export function parseFavorites(json: string | null): FavoriteEntry[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is FavoriteEntry => {
      if (!v || typeof v !== 'object') return false;
      const e = v as Partial<FavoriteEntry>;
      return typeof e.ip === 'string' && e.ip.length > 0 && Number.isInteger(e.port) && (e.port as number) > 0 && (e.port as number) <= 65535;
    }).map(e => ({ ...e, addedAt: e.addedAt || new Date(0).toISOString() }));
  } catch { return []; }
}

export function upsertFavorite(list: FavoriteEntry[], entry: FavoriteEntry): FavoriteEntry[] {
  const key = favoriteKey(entry);
  const idx = list.findIndex(e => favoriteKey(e) === key);
  if (idx >= 0) {
    const next = [...list];
    next[idx] = { ...next[idx], ...entry, addedAt: next[idx].addedAt || entry.addedAt };
    return next;
  }
  return [entry, ...list];
}

export function removeFavorite(list: FavoriteEntry[], key: string): FavoriteEntry[] {
  return list.filter(e => favoriteKey(e) !== key);
}

export function isFavorited(list: FavoriteEntry[], key: string): boolean {
  return list.some(e => favoriteKey(e) === key);
}

// 从结果文本导入：支持 IP:端口#备注 / IP:端口 / IP，去重合并，不覆盖已有。
export function parseImportText(text: string): FavoriteEntry[] {
  const out: FavoriteEntry[] = [];
  const seen = new Set<string>();
  const now = new Date().toISOString();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const hash = line.indexOf('#');
    const addr = (hash > -1 ? line.slice(0, hash) : line).trim();
    const note = hash > -1 ? line.slice(hash).trim() : undefined;
    // IPv6 [..]:port 或 IPv4:port 或裸 IP
    let ip = '', port = 443;
    const bracket = addr.match(/^\[([^\]]+)\](?::(\d+))?$/);
    const v4 = addr.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?$/);
    if (bracket) {
      ip = bracket[1]; port = bracket[2] ? Number(bracket[2]) : 443;
    } else if (v4) {
      const oct = v4[1].split('.').map(Number);
      if (oct.some(o => o < 0 || o > 255)) continue;
      ip = v4[1]; port = v4[2] ? Number(v4[2]) : 443;
    } else if (/^[0-9a-fA-F:]+$/.test(addr)) {
      ip = addr; port = 443;
    } else continue;
    if (port < 1 || port > 65535) continue;
    const key = `${ip}:${port}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ip, port, note, addedAt: now });
  }
  return out;
}

export function mergeFavorites(existing: FavoriteEntry[], incoming: FavoriteEntry[]): { list: FavoriteEntry[]; added: number; skipped: number } {
  let added = 0, skipped = 0;
  let list = [...existing];
  for (const e of incoming) {
    if (isFavorited(list, favoriteKey(e))) { skipped++; continue; }
    list = upsertFavorite(list, e); added++;
  }
  return { list, added, skipped };
}

export function exportTXT(list: FavoriteEntry[]): string {
  return list.map(e => `${e.ip.includes(':') ? `[${e.ip}]` : e.ip}:${e.port}${e.note ? '#' + e.note.replace(/^#/, '') : ''}`).join('\n');
}

export function exportJSON(list: FavoriteEntry[]): string {
  return JSON.stringify(list, null, 2);
}
