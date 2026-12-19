// Trình duyệt hủy lời cấp số treo sau thời hạn rồi gửi lại cùng clientUuid, nhưng hủy ở trình duyệt không dừng BFF: lời cũ có thể
// còn chạy. Lời gửi lại tìm theo clientUuid (chưa thấy), lời cũ ghi xong số 1, rồi lời gửi lại mới đọc hàng chờ trong ngày.
import type { MedplumClient } from '@medplum/core';
import type { Encounter } from '@medplum/fhirtypes';
import { buildCheckIn } from '@phongmach/clinical';
import { describe, expect, it } from 'vitest';
import { MedplumClinicStore } from '../../src/medplum.js';

describe('cấp số gửi lại chồng lên lời cũ còn chạy', () => {
  it('lời cũ ghi xong giữa hai lần đọc của lời gửi lại: trả lượt đã có, không cấp số thứ hai', async () => {
    const now = new Date('2026-12-19T03:00:00Z');
    const input = { clientUuid: '6f1c8a52-3c4e-4c1a-9b7e-1d2f3a4b5c6d', patientId: 'p1', specialty: 'noi', priority: 'normal' } as const;
    const first: Encounter = { ...buildCheckIn(input, { day: '2026-12-19', number: 1, now }), id: 'e1' };
    const created: Encounter[] = [];
    const medplum = {
      readResource: async () => ({ resourceType: 'Patient', id: 'p1', name: [{ text: 'Trần Văn Khám' }] }),
      searchOne: async () => undefined,
      searchResources: async () => [first],
      createResourceIfNoneExist: async (r: Encounter) => (created.push(r), { ...r, id: 'e2' }),
    } as unknown as MedplumClient;
    const res = await new MedplumClinicStore(medplum).checkIn(input, now);
    expect(created).toEqual([]);
    expect(res).toMatchObject({ created: false, item: { id: 'e1', number: 1 } });
  });
});
