// Tóm tắt thời gian từng bước của POST /api/visits/:id/complete từ dòng `syncParStep` (đo tạm gắn vào completeVisit, không commit vào mã).
// Chạy: node .agents/tasks/sync-par-2026-12-16/complete-steps.mjs services/bff/.data/e2e-cycles/bff.log
import fs from 'node:fs';
const rows = fs.readFileSync(process.argv[2], 'utf8').split('\n').flatMap((l) => { try { const j = JSON.parse(l); return j.syncParStep ? [j.syncParStep] : []; } catch { return []; } });
const keys = ['read', 'plan', 'records', 'list', 'signed', 'close', 'load', 'total'];
const q = (v, p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
console.log(`n=${rows.length} lượt complete; mục/lô: records trung vị ${q(rows.map((r) => r.nrec).sort((a, b) => a - b), 0.5)}, signed ${q(rows.map((r) => r.nsigned).sort((a, b) => a - b), 0.5)}`);
const tot = rows.reduce((s, r) => s + r.total, 0);
for (const k of keys) {
  const v = rows.map((r) => r[k] ?? 0).sort((a, b) => a - b), sum = v.reduce((a, b) => a + b, 0);
  console.log(`${k.padEnd(8)} trung vị=${String(q(v, 0.5)).padStart(5)} ms  p90=${String(q(v, 0.9)).padStart(6)} ms  lâu nhất=${String(v.at(-1)).padStart(6)} ms  tổng=${(sum / 1000).toFixed(1).padStart(6)} s  (${((100 * sum) / tot).toFixed(0)}%)`);
}
