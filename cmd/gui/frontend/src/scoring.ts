// 综合评分（四因子绝对分，0-100，越高越好）。
// 纯函数模块，无 DOM/运行时依赖，便于单测。设计见 CloudflareBestIP-score-favorite-plan.md §2。

export type ScoreWeights = { availability: number; latency: number; download: number; route: number };
export const DEFAULT_WEIGHTS: ScoreWeights = { availability: 0.25, latency: 0.35, download: 0.30, route: 0.10 };

export interface ScoreInput {
  qualified: boolean;
  latencyMs?: number;
  tcpLatencyMs?: number;
  downloadSpeed?: number;
  speedTested?: boolean;
  speedError?: string;
  premiumRouteSegments?: Array<{ asn?: string; line?: string; provider?: string }>;
  cloudflareOfficial?: boolean;
}

export interface ScoreResult {
  score: number;
  confidence: 'full' | 'partial' | 'low';
  unavailable: boolean;
}

// 延迟归一：分段线性，<=50ms 满分，>500ms 归零。
export function latencyNorm(ms: number | undefined): number | null {
  if (!Number.isFinite(ms) || (ms as number) <= 0) return null;
  const v = ms as number;
  if (v <= 50) return 1;
  if (v <= 200) return 1 - ((v - 50) / 150) * 0.4;   // 1.0 -> 0.6
  if (v <= 500) return 0.6 - ((v - 200) / 300) * 0.4; // 0.6 -> 0.2
  return Math.max(0, 0.2 - ((v - 500) / 1000) * 0.2); // 0.2 -> 0
}

// 下载归一：50MB/s 视为满分。
export function downloadNorm(speed: number | undefined): number | null {
  if (!Number.isFinite(speed) || (speed as number) <= 0) return null;
  return Math.min(1, (speed as number) / 50);
}

// 线路加成：命中指定线路标签=1，官方网段=0.8，其他/未知=0.5。
export function routeBonus(segments: ScoreInput['premiumRouteSegments'], official?: boolean): number {
  if (official) return 0.8;
  if (!Array.isArray(segments) || segments.length === 0) return 0.5;
  const hot = segments.some(s => {
    const tag = `${s.asn || ''} ${s.line || ''} ${s.provider || ''}`.toUpperCase();
    return /CN2|9929|10099|CMIN2|58807|4809|DMIT|906/.test(tag);
  });
  return hot ? 1 : 0.5;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * 对一批结果计算评分。缺测因子用该批次"已测样本的中位数"回退，并降低置信度；
 * 不可用(qualified=false)条目强制 score=0 且排垫底。
 */
export function scoreResults<T extends ScoreInput>(items: T[], weights: ScoreWeights = DEFAULT_WEIGHTS): Array<T & ScoreResult> {
  const latValues: number[] = [];
  const dlValues: number[] = [];
  for (const it of items) {
    if (Number.isFinite(it.latencyMs) && (it.latencyMs as number) > 0 && it.qualified) latValues.push(it.latencyMs as number);
    if (Number.isFinite(it.downloadSpeed) && (it.downloadSpeed as number) > 0 && it.speedTested && !it.speedError && it.qualified) dlValues.push(it.downloadSpeed as number);
  }
  const latMedian = median(latValues), dlMedian = median(dlValues);
  const w = weights;
  const wsum = w.availability + w.latency + w.download + w.route || 1;

  return items.map(item => {
    if (!item.qualified) return { ...item, score: 0, confidence: 'low' as const, unavailable: true };
    const latRaw = latencyNorm(item.latencyMs ?? item.tcpLatencyMs);
    const dlRaw = (item.speedTested && !item.speedError) ? downloadNorm(item.downloadSpeed) : null;
    let missing = 0;
    const latNorm = latRaw !== null ? latRaw : (latMedian !== null ? latencyNorm(latMedian) ?? 0.5 : 0.5);
    const dlNorm = dlRaw !== null ? dlRaw : (dlMedian !== null ? downloadNorm(dlMedian) ?? 0.3 : 0.3);
    if (latRaw === null) missing++;
    if (dlRaw === null) missing++;
    const score = Math.round(100 * (
      w.availability * 1 + w.latency * latNorm + w.download * dlNorm + w.route * routeBonus(item.premiumRouteSegments, item.cloudflareOfficial)
    ) / wsum);
    const confidence: ScoreResult['confidence'] = missing === 0 ? 'full' : (missing === 1 ? 'partial' : 'low');
    return { ...item, score: Math.max(0, Math.min(100, score)), confidence, unavailable: false };
  });
}
