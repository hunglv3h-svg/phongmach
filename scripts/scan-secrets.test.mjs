// node --test scripts/scan-secrets.test.mjs
// Mẫu bí mật được ghép từ nhiều mảnh để chính tệp này không bị script quét bắt.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanText } from './scan-secrets.mjs';

const SK = 'SESSION_' + 'SECRET';
const PW = 'pass' + 'word';

test('bắt các dạng bí mật đã biết', () => {
  const samples = [
    '-----BEGIN ' + 'ENCRYPTED PRIVATE KEY-----',
    'token = "gh' + 'p_' + 'a1B2'.repeat(9) + '"',
    `      ${SK}: phongmach-demo-session-${'secret'}-0123456789`,
    `MEDPLUM_ADMIN_${PW.toUpperCase()}=Zx9` + 'abcdefgh',
    `  body: { email: 'a@b.c', ${PW}: 'medplum_` + `admin' }`,
    `"client${'Secret'}": "` + 'q'.repeat(24) + '"',
    'DATABASE_URL=postgres://medplum:' + 'hunter2hunter' + '@db:5432/medplum',
    // mật khẩu mặc định khi thiếu biến môi trường (kiểu T-SEC0 gỡ khỏi medplum-admin.ts)
    `const ADMIN_${PW.toUpperCase()} = process.env.MEDPLUM_ADMIN_${PW.toUpperCase()} ?? 'medplum_` + `admin';`,
    `  const ${PW} = process.env['MEDPLUM_ADMIN_${PW.toUpperCase()}'] || "hunter2` + `hunter2";`,
    `export DB_${PW.toUpperCase()}="\${DB_${PW.toUpperCase()}:-hunter2` + `hunter2}"`,
  ];
  for (const s of samples) assert.equal(scanText(s).length, 1, s);
});

test('không bắt giá trị lấy từ môi trường, mã thường, hay dòng có chú thích cho phép', () => {
  const samples = [
    `      MEDPLUM_ADMIN_${PW.toUpperCase()}: \${MEDPLUM_ADMIN_${PW.toUpperCase()}:?thiếu}`,
    `const ${PW} = process.env.MEDPLUM_ADMIN_${PW.toUpperCase()};`,
    '    token: A.token,',
    `  ${PW}: z.string().min(8).max(200),`,
    `      ${SK}:`,
    `const x = { ${PW}: 'medplum_` + `admin' }; // scan-secrets: allow — mặc định công khai`,
    `const ${PW} = process.env.A_${PW.toUpperCase()} ?? process.env.B_${PW.toUpperCase()};`,
    `const label = ${PW} ?? 'Chưa đặt mật khẩu';`,
    `      MEDPLUM_URL: \${MEDPLUM_URL:-http://host.docker.internal:8103}`,
  ];
  for (const s of samples) assert.deepEqual(scanText(s), [], s);
});

test('báo đúng số dòng, không trả giá trị', () => {
  const found = scanText(['a', 'b', 'API_KEY=' + 'k'.repeat(20)].join('\r\n'));
  assert.deepEqual(found, [{ line: 3, rule: 'gán giá trị chữ cho tên bí mật' }]);
});
