// T-EGR (phần BFF): BFF chỉ gọi ra host trong danh sách cho phép, mặc định chặn.
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { EgressBlockedError, egressFetch } from '../../src/egress.js';
import { MedplumTenants } from '../../src/medplum.js';
import type { Tenant } from '../../src/tenants.js';

const ok = () => vi.fn(async () => new Response('{}', { status: 200 }));

describe('egressFetch', () => {
  it('host trong danh sách: gửi đi; host khác (kể cả khác cổng): chặn trước khi gửi, báo đúng host, không đường dẫn', async () => {
    const inner = ok();
    const blocked: string[] = [];
    const f = egressFetch(new Set(['localhost:8103']), (h) => blocked.push(h), inner);
    await f('http://localhost:8103/fhir/R4/Patient?name=An');
    expect(inner).toHaveBeenCalledTimes(1);

    await expect(f('https://api.pwnedpasswords.com/range/ABCDE')).rejects.toBeInstanceOf(EgressBlockedError);
    await expect(f(new URL('http://localhost:8104/fhir/R4/Patient/p1'))).rejects.toBeInstanceOf(EgressBlockedError);
    await expect(f(new Request('http://LOCALHOST.evil.test:8103/x'))).rejects.toBeInstanceOf(EgressBlockedError);
    expect(inner).toHaveBeenCalledTimes(1);
    expect(blocked).toEqual(['api.pwnedpasswords.com', 'localhost:8104', 'localhost.evil.test:8103']);
  });

  it('URL không đọc được: chặn (fail-closed)', async () => {
    const inner = ok();
    await expect(egressFetch(new Set(['localhost:8103']), undefined, inner)('không phải url')).rejects.toBeInstanceOf(EgressBlockedError);
    expect(inner).not.toHaveBeenCalled();
  });
});

describe('EGRESS_ALLOW trong cấu hình', () => {
  it('không đặt: chỉ host của MEDPLUM_URL', () => {
    expect([...loadConfig({ AUTH_MODE: 'demo', MEDPLUM_URL: 'http://Medplum.local:8103/' }).egressAllow]).toEqual(['medplum.local:8103']);
  });

  it('đặt nhiều host: đọc đủ, viết thường; thiếu host của MEDPLUM_URL thì không khởi động', () => {
    expect([...loadConfig({ AUTH_MODE: 'demo', EGRESS_ALLOW: ' localhost:8103 , Cong.example.vn ' }).egressAllow]).toEqual(['localhost:8103', 'cong.example.vn']);
    expect(() => loadConfig({ AUTH_MODE: 'demo', EGRESS_ALLOW: 'cong.example.vn' })).toThrow(/EGRESS_ALLOW/);
    expect(() => loadConfig({ AUTH_MODE: 'demo', EGRESS_ALLOW: '' })).toThrow(/EGRESS_ALLOW/);
  });
});

describe('MedplumTenants đi qua egressFetch', () => {
  const tenant = { slug: 'a', name: 'A', projectId: 'pa', clientId: 'ca', secret: 'sa', status: 'active' } as Tenant;

  it('Medplum ngoài danh sách: đăng nhập bị chặn ngay, không mở kết nối', async () => {
    const blocked: string[] = [];
    const tenants = new MedplumTenants('http://medplum.invalid:8103/', [tenant], undefined, undefined, { allow: new Set(['khac.invalid']), onBlocked: (h) => blocked.push(h) });
    await expect(tenants.store('a')).rejects.toBeInstanceOf(EgressBlockedError);
    // MedplumClient tự thử lại khi fetch lỗi: lần nào cũng bị chặn, cùng một host.
    expect(new Set(blocked)).toEqual(new Set(['medplum.invalid:8103']));
  });
});
