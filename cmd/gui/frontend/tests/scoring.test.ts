import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_WEIGHTS, latencyNorm, downloadNorm, routeBonus, scoreResults, type ScoreInput } from '../src/scoring.ts';

test('延迟归一分段边界', () => {
  assert.equal(latencyNorm(0), null);
  assert.equal(latencyNorm(undefined), null);
  assert.equal(latencyNorm(30), 1);
  assert.ok(Math.abs((latencyNorm(125) ?? 0) - 0.8) < 0.01); // 50->200: 1.0->0.6, 中点0.8
  assert.ok(Math.abs((latencyNorm(350) ?? 0) - 0.4) < 0.01); // 200->500: 0.6->0.2, 中点0.4
  assert.ok((latencyNorm(800) ?? 1) < 0.2);
});

test('下载归一 50MB/s 封顶', () => {
  assert.equal(downloadNorm(0), null);
  assert.equal(downloadNorm(50), 1);
  assert.equal(downloadNorm(80), 1);
  assert.equal(downloadNorm(25), 0.5);
});

test('线路加成：热线路/官方/默认', () => {
  assert.equal(routeBonus([{ asn: 'AS4809', line: 'CN2' }]), 1);
  assert.equal(routeBonus([{ asn: 'AS906', line: 'DMIT' }]), 1);
  assert.equal(routeBonus(undefined, true), 0.8);
  assert.equal(routeBonus([]), 0.5);
});

test('默认权重和为1', () => {
  const w = DEFAULT_WEIGHTS;
  assert.ok(Math.abs(w.availability + w.latency + w.download + w.route - 1) < 1e-9);
});

test('全流程：高分低分排序方向 + 不可用垫底', () => {
  const items: ScoreInput[] = [
    { qualified: true, latencyMs: 30, downloadSpeed: 50, speedTested: true, premiumRouteSegments: [{ asn: 'AS4809' }] },
    { qualified: true, latencyMs: 400, downloadSpeed: 5, speedTested: true },
    { qualified: false, latencyMs: 20, downloadSpeed: 50, speedTested: true },
  ];
  const scored = scoreResults(items);
  assert.equal(scored[0].score > scored[1].score, true, '低延迟高速度应更高分');
  assert.equal(scored[2].score, 0);
  assert.equal(scored[2].unavailable, true);
  assert.equal(scored[2].confidence, 'low');
  assert.ok(scored[0].score >= 90 && scored[0].score <= 100);
});

test('缺测：用中位数回退并降置信度', () => {
  const items: ScoreInput[] = [
    { qualified: true, latencyMs: 100, downloadSpeed: 40, speedTested: true },
    { qualified: true, latencyMs: 100, downloadSpeed: 40, speedTested: true },
    { qualified: true, latencyMs: undefined, downloadSpeed: undefined, speedTested: false },
  ];
  const scored = scoreResults(items);
  assert.equal(scored[2].confidence, 'low', '两项缺测应为 low');
  assert.equal(scored[0].confidence, 'full');
  assert.ok(scored[2].score > 0, '缺测不应判0分');
  // 回退到中位数(100ms/40MB)后应与已测样本接近
  assert.ok(Math.abs(scored[2].score - scored[0].score) <= 1, '缺测回退分数应接近中位数样本');
});

test('部分缺测为 partial', () => {
  const items: ScoreInput[] = [
    { qualified: true, latencyMs: 80, downloadSpeed: 20, speedTested: true },
    { qualified: true, latencyMs: 80, speedTested: true }, // 下载缺测
  ];
  const scored = scoreResults(items);
  assert.equal(scored[1].confidence, 'partial');
});
