// node --test infra/medplum/admin-credentials.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { adminCredentials, findStackEnv } from './admin-credentials.mjs';

const dir = mkdtempSync(join(tmpdir(), 'admin-cred-'));
const file = (name, text) => (writeFileSync(join(dir, name), text), join(dir, name));
const dev = file('dev.env', 'POSTGRES_PASSWORD=p\r\nMEDPLUM_PORT=8103\r\nMEDPLUM_ADMIN_EMAIL=dev@x.local\r\nMEDPLUM_ADMIN_PASSWORD=devpw\r\n');
const bench = file('do.env', 'MEDPLUM_PORT=8203\nMEDPLUM_ADMIN_EMAIL=do@x.local\nMEDPLUM_ADMIN_PASSWORD=dopw\n');
const old = file('old.env', 'POSTGRES_PASSWORD=p\nREDIS_PASSWORD=r\n'); // stack trước T-SEC0: không MEDPLUM_PORT, không tài khoản
const missing = join(dir, 'khong-co.env');

function withoutEnv(fn) {
  const saved = { e: process.env.MEDPLUM_ADMIN_EMAIL, p: process.env.MEDPLUM_ADMIN_PASSWORD };
  delete process.env.MEDPLUM_ADMIN_EMAIL;
  delete process.env.MEDPLUM_ADMIN_PASSWORD;
  try {
    return fn();
  } finally {
    if (saved.e !== undefined) process.env.MEDPLUM_ADMIN_EMAIL = saved.e;
    if (saved.p !== undefined) process.env.MEDPLUM_ADMIN_PASSWORD = saved.p;
  }
}

test('chọn .env theo cổng của baseUrl', () =>
  withoutEnv(() => {
    assert.deepEqual(adminCredentials('http://localhost:8103', [missing, bench, dev]), { email: 'dev@x.local', password: 'devpw' });
    assert.deepEqual(adminCredentials('http://localhost:8203/', [missing, dev, bench]), { email: 'do@x.local', password: 'dopw' });
  }));

test('URL không ghi cổng: https là 443, http là 80', () => {
  const tls = file('tls.env', 'MEDPLUM_PORT=443\nMEDPLUM_ADMIN_EMAIL=tls@x.local\nMEDPLUM_ADMIN_PASSWORD=tlspw\n');
  const plain = file('plain.env', 'MEDPLUM_PORT=80\n');
  assert.equal(findStackEnv('https://medplum.local', [plain, tls])?.file, tls);
  assert.equal(findStackEnv('http://medplum.local', [tls, plain])?.file, plain);
});

test('biến môi trường thắng tệp', () => {
  const saved = { ...process.env };
  process.env.MEDPLUM_ADMIN_EMAIL = 'env@x.local';
  process.env.MEDPLUM_ADMIN_PASSWORD = 'envpw';
  try {
    assert.deepEqual(adminCredentials('http://localhost:8103', [dev]), { email: 'env@x.local', password: 'envpw' });
  } finally {
    process.env = saved;
  }
});

test('không có mật khẩu mặc định: stack cũ hay không tìm thấy đều báo lỗi', () =>
  withoutEnv(() => {
    assert.equal(findStackEnv('http://localhost:8103', [old])?.file, old); // MEDPLUM_PORT mặc định 8103
    assert.throws(() => adminCredentials('http://localhost:8103', [old]), /secure-admin\.mjs/);
    assert.throws(() => adminCredentials('http://localhost:9999', [dev, bench]), /MEDPLUM_ADMIN_EMAIL/);
  }));
