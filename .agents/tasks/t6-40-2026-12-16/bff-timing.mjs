// Tóm tắt log BFF (pino) của một lần pnpm e2e:burst: thời gian phục vụ theo từng đường /api trong cửa sổ ghi, số lời ghi chạy song song nhiều nhất.
// Chạy: node .agents/tasks/t6-40-2026-12-16/bff-timing.mjs services/bff/.data/e2e-cycles/bff.log
import fs from 'node:fs';
const L = fs.readFileSync(process.argv[2], 'utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
const req = {}; for (const j of L) if (j.req) req[j.reqId] = { m: j.req.method, p: j.req.path.replace(/[0-9a-f-]{20,}/g, ':id').split('?')[0], t: j.time };
const done = L.filter((j) => j.responseTime !== undefined).map((j) => ({ ...req[j.reqId], ms: j.responseTime, code: j.res.statusCode, end: j.time }));
const writes = done.filter((d) => d.m !== 'GET');
const start = Math.min(...writes.map((w) => w.t)), end = Math.max(...writes.map((w) => w.end));
console.log(`cửa sổ ghi: ${((end - start) / 1000).toFixed(1)} s, ${writes.length} lời ghi; GET trong cửa sổ: ${done.filter((d) => d.m === 'GET' && d.t >= start && d.t <= end).length}`);
const by = {}; for (const d of done.filter((d) => d.t >= start && d.t <= end)) (by[`${d.m} ${d.p} ${d.code}`] ??= []).push(d.ms);
for (const [k, v] of Object.entries(by).sort((a, b) => b[1].reduce((x, y) => x + y) - a[1].reduce((x, y) => x + y))) { v.sort((a, b) => a - b); console.log(`${k.padEnd(48)} n=${String(v.length).padStart(3)} trung vị=${v[v.length >> 1].toFixed(0).padStart(5)} ms  lâu nhất=${v.at(-1).toFixed(0).padStart(6)} ms  tổng=${(v.reduce((x, y) => x + y) / 1000).toFixed(1)} s`); }
// concurrency: max overlapping writes
const ev = writes.flatMap((w) => [[w.t, 1], [w.end, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]); let c = 0, mx = 0; for (const [, d] of ev) mx = Math.max(mx, (c += d));
const busy = writes.reduce((s, w) => s + (w.end - w.t), 0);
console.log(`lời ghi chạy song song nhiều nhất: ${mx}; tổng thời gian phục vụ lời ghi ${(busy / 1000).toFixed(1)} s / cửa sổ ${((end - start) / 1000).toFixed(1)} s`);
