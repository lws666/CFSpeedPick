import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFavorites, favoriteKey, upsertFavorite, removeFavorite, isFavorited, parseImportText, mergeFavorites, exportTXT, exportJSON, type FavoriteEntry } from '../src/favorites.ts';

const entry = (ip: string, port = 443, extra: Partial<FavoriteEntry> = {}): FavoriteEntry => ({ ip, port, addedAt: '2026-01-01T00:00:00.000Z', ...extra });

test('parseFavorites 过滤非法项', () => {
  const json = JSON.stringify([entry('1.2.3.4'), { ip: '', port: 443 }, { ip: '5.6.7.8', port: 99999 }, 'bad']);
  const list = parseFavorites(json);
  assert.equal(list.length, 1);
  assert.equal(list[0].ip, '1.2.3.4');
  assert.deepEqual(parseFavorites('not json'), []);
  assert.deepEqual(parseFavorites(null), []);
});

test('key/upsert/remove/isFavorited', () => {
  assert.equal(favoriteKey(entry('1.2.3.4', 443)), '1.2.3.4:443');
  let list = upsertFavorite([], entry('1.2.3.4'));
  assert.equal(list.length, 1);
  assert.equal(isFavorited(list, '1.2.3.4:443'), true);
  list = upsertFavorite(list, entry('1.2.3.4', 443, { score: 90 }));
  assert.equal(list.length, 1, '同 key 应更新不新增');
  assert.equal(list[0].score, 90);
  list = removeFavorite(list, '1.2.3.4:443');
  assert.equal(list.length, 0);
});

test('parseImportText 解析多种格式+去重', () => {
  const text = ['1.2.3.4:443#US', '1.2.3.4:443#DUP', '5.6.7.8', '[2606:4700::1]:8443#V6', 'bad line', '999.1.1.1:443'].join('\n');
  const items = parseImportText(text);
  assert.equal(items.length, 3);
  assert.equal(items[0].note, '#US');
  assert.equal(items[1].ip, '5.6.7.8');
  assert.equal(items[1].port, 443);
  assert.equal(items[2].ip, '2606:4700::1');
  assert.equal(items[2].port, 8443);
});

test('mergeFavorites 去重合并不覆盖', () => {
  const existing = [entry('1.2.3.4')];
  const incoming = parseImportText('1.2.3.4:443#X\n9.9.9.9:443#NEW');
  const r = mergeFavorites(existing, incoming);
  assert.equal(r.added, 1);
  assert.equal(r.skipped, 1);
  assert.equal(r.list.length, 2);
  assert.equal(r.list.find(e => e.ip === '9.9.9.9')?.note, '#NEW');
});

test('导出 TXT/JSON 往返', () => {
  const list = [entry('1.2.3.4', 443, { note: '#US' }), entry('2606:4700::1', 8443, { note: '#V6' })];
  const txt = exportTXT(list);
  assert.ok(txt.includes('1.2.3.4:443#US'));
  assert.ok(txt.includes('[2606:4700::1]:8443#V6'));
  const json = exportJSON(list);
  const back = parseFavorites(json);
  assert.equal(back.length, 2);
  const round = parseImportText(txt);
  assert.equal(round.length, 2);
});
