#!/usr/bin/env node
// Quét các tệp của kho (đã theo dõi, cộng tệp mới chưa bị .gitignore) tìm bí mật lọt vào kho mã (T-SEC0). Không cần gói nào.
//
//   node scripts/scan-secrets.mjs      in từng chỗ nghi ngờ (không in giá trị), mã thoát 1 nếu có
//
// Tìm: khóa riêng PEM, token có định dạng đã biết (GitHub, AWS, Slack, Google, OpenAI/Anthropic, JWT),
// mật khẩu nằm trong URL, và giá trị chữ gán cho tên chứa SECRET / PASSWORD / TOKEN / API_KEY / PRIVATE_KEY / ENC_KEY.
// Giá trị lấy từ biến môi trường (${...}, process.env) không bị tính.
// Dòng cố ý chứa chuỗi giống bí mật (dữ liệu giả của kiểm thử, mật khẩu mặc định công khai của Medplum để kiểm
// rằng nó bị từ chối) thì thêm chú thích `scan-secrets: allow` trên cùng dòng, kèm lý do.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const NAME = String.raw`[A-Za-z0-9_.-]*(?:SECRET|PASSWORD|PASSWD|TOKEN|API_?KEY|PRIVATE_?KEY|ENC_?KEY)[A-Za-z0-9_]*`;

export const RULES = [
  ['khóa riêng PEM', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ['token GitHub', /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,})\b/],
  ['khóa AWS', /\bAKIA[0-9A-Z]{16}\b/],
  ['token Slack', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['khóa Google API', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['khóa OpenAI/Anthropic', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['mật khẩu trong URL', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/'"`]+:[^\s:@/'"`$]{6,}@/i],
  // NAME: 'giá trị' / NAME = "giá trị" / "NAME": "giá trị"
  ['gán giá trị chữ cho tên bí mật', new RegExp(String.raw`\b${NAME}['"]?\s*[:=]\s*['"\`]([^'"\`\s$]{8,})['"\`]`, 'i')],
  // NAME=giá trị (tệp .env) / NAME: giá trị (YAML), không có dấu nháy. Chỉ bắt chuỗi kiểu token đứng hết dòng,
  // để không nhầm với mã (`token: a.token,`, `password: z.string()`).
  ['gán giá trị chữ cho tên bí mật', new RegExp(String.raw`^\s*(?:export\s+)?${NAME}\s*[:=]\s*([A-Za-z0-9_+/=-]{8,})\s*$`, 'i')],
  // Giá trị chữ làm mặc định khi thiếu biến môi trường: process.env.NAME ?? 'giá trị' / || "giá trị" (JS),
  // ${NAME:-giá trị} (shell, compose). Chính kiểu mật khẩu mặc định mà T-SEC0 gỡ khỏi mã.
  ['giá trị mặc định chữ cho tên bí mật', new RegExp(String.raw`\b${NAME}\b.*?(?:\?\?|\|\|)\s*['"\`]([^'"\`\s$]{8,})['"\`]`, 'i')],
  ['giá trị mặc định chữ cho tên bí mật', new RegExp(String.raw`\$\{${NAME}:?-([^}'"\`\s$]{8,})\}`, 'i')],
];

const ALLOW = 'scan-secrets: allow';

/** Các phát hiện trong một tệp văn bản: [{ line, rule }]. Không trả giá trị để không in bí mật ra log. */
export function scanText(text) {
  const found = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.includes(ALLOW)) return;
    for (const [rule, re] of RULES) {
      if (re.test(line)) {
        found.push({ line: i + 1, rule });
        break;
      }
    }
  });
  return found;
}

function main() {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  let count = 0;
  for (const file of files) {
    let buf;
    try {
      buf = readFileSync(`${root}/${file}`);
    } catch {
      continue; // tệp đã xóa trong cây làm việc nhưng chưa commit
    }
    if (buf.includes(0)) continue; // tệp nhị phân (ảnh, .docx)
    for (const f of scanText(buf.toString('utf8'))) {
      console.log(`${file}:${f.line}  ${f.rule}`);
      count++;
    }
  }
  if (count) {
    console.log(`\n✗ ${count} chỗ nghi là bí mật trong ${files.length} tệp của kho. Chuyển sang biến môi trường; dữ liệu giả có chủ đích thì thêm "${ALLOW}" kèm lý do.`);
    process.exit(1);
  }
  console.log(`✓ Không thấy bí mật trong ${files.length} tệp của kho.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
