// SYNC-PAR (review PR #48): `completeVisit` dựng phản hồi từ bản ghi vừa ghi khi lượt khám chỉ có bản ghi của lần này; có bản ghi khác
// (lần ký trước ghi dở rồi sửa và ký lại) thì phản hồi phải khớp tờ in lại; lần tìm lỗi không thành lời hứa bị từ chối mà không ai bắt.
import { OperationOutcomeError, serverError, type MedplumClient } from '@medplum/core';
import type { Bundle, Condition, Encounter, List, MedicationRequest, Resource } from '@medplum/fhirtypes';
import { getIcd10 } from '@phongmach/catalogs';
import { buildCheckIn, markCalled } from '@phongmach/clinical';
import { SYSTEMS } from '@phongmach/fhir-vn-model';
import { describe, expect, it, vi } from 'vitest';
import { MedplumClinicStore } from '../../src/medplum.js';

const NOW = new Date('2026-12-17T03:00:00Z');
const encounter: Encounter = {
  ...markCalled(buildCheckIn({ patientId: 'p1', clientUuid: '6f1c8a52-3c4e-4c1a-9b7e-1d2f3a4b5c6d', specialty: 'noi', priority: 'normal' }, { day: '2026-12-17', number: 1, now: NOW }), { id: 'dr1', name: 'BS. Hà', userId: 'u-dr' }, NOW),
  id: 'e1',
  meta: { versionId: '1' },
};

const dx = (id: string, code: string): Condition => ({
  resourceType: 'Condition',
  id,
  subject: { reference: 'Patient/p1' },
  encounter: { reference: 'Encounter/e1' },
  category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-category', code: 'encounter-diagnosis' }] }],
  code: { coding: [{ system: SYSTEMS.icd10, code, display: getIcd10(code)!.name }] },
});

/**
 * Medplum giả có kho bản ghi: lô ghi thêm bản ghi vào kho, lần tìm trả lượt khám kèm mọi bản ghi gắn với nó (như `_revinclude`) và bệnh nhân.
 * `prior`: bản ghi của lần ký trước đã có sẵn; `late`: bản ghi của lần ký trước ghi xong TRONG LÚC lần này đang ghi; `searchFails`: lần tìm đầu lỗi.
 */
function storeWith(opts: { prior?: Resource[]; late?: Resource[]; searchFails?: boolean } = {}) {
  const searches: string[] = [];
  const db: Resource[] = [...(opts.prior ?? [])];
  let n = 0;
  const medplum = {
    readResource: async () => encounter,
    executeBatch: async (b: Bundle): Promise<Bundle> => {
      db.push(...(opts.late ?? []).splice(0));
      const entry = (b.entry ?? []).map((e) => ({ resource: { ...e.resource!, id: `r${n++}` }, response: { status: '201' } }));
      db.push(...entry.map((e) => e.resource));
      return { resourceType: 'Bundle', type: 'batch-response', entry };
    },
    // Lời đóng mất một nhịp hẹn giờ như qua mạng: lần tìm lỗi xong trước, lúc chưa ai chờ nó.
    updateResource: async (r: Encounter) => {
      await new Promise((ok) => setTimeout(ok, 5));
      return { ...r, meta: { versionId: '2' } };
    },
    search: async (type: string): Promise<Bundle> => {
      searches.push(type);
      if (opts.searchFails && searches.length === 1) throw new OperationOutcomeError(serverError(new Error('Medplum bận')));
      const include = (r: Resource) => ({ resource: r, search: { mode: 'include' as const } });
      return {
        resourceType: 'Bundle',
        type: 'searchset',
        entry: [{ resource: { ...encounter, status: 'in-progress' }, search: { mode: 'match' } }, ...db.map(include), include({ resourceType: 'Patient', id: 'p1', name: [{ text: 'Trần Văn Khám' }] })],
      };
    },
    searchResources: async () => [],
  } as unknown as MedplumClient;
  const store = new MedplumClinicStore(medplum);
  const complete = () =>
    store.completeVisit({
      clientUuid: '0b5d7c1e-8f2a-4e3b-9c6d-7a8b9c0d1e2f',
      encounterId: 'e1',
      doctor: { practitionerId: 'dr1', userId: 'u-dr', name: 'BS. Hà' },
      now: NOW,
      exam: { reason: 'Đau họng', vitals: {} },
      diagnoses: [getIcd10('J02.9')!],
    });
  const codes = (res: Awaited<ReturnType<typeof complete>>) => (res.kind === 'ok' ? res.visit.diagnoses.map((d) => d.code) : []);
  // Đường chậm: dựng từ kết quả tìm (cùng cách `loadVisits`), có tìm Task khi có đơn.
  const slow = vi.spyOn(store as unknown as { visitsFrom: (b: Bundle) => Promise<unknown> }, 'visitsFrom');
  return { searches, complete, codes, slow };
}

describe('phản hồi của completeVisit', () => {
  it('lần tìm thấy đúng các bản ghi vừa ghi: dựng từ phản hồi lời ghi, chỉ một lần tìm, lượt khám là bản đã đóng', async () => {
    const { searches, complete, codes, slow } = storeWith();
    const res = await complete();
    expect(res).toMatchObject({ kind: 'ok', replayed: false, visit: { encounterId: 'e1' } });
    expect(codes(res)).toEqual(['J02.9']);
    expect(searches).toEqual(['Encounter']);
    expect(slow).not.toHaveBeenCalled();
  });

  it('lượt khám đã có bản ghi từ lần ký trước (ghi dở, bác sĩ sửa R50.9 thành J02.9 rồi ký lại): phản hồi có cả hai như tờ in lại, không tìm lần hai', async () => {
    const { searches, complete, codes } = storeWith({ prior: [dx('old-dx', 'R50.9')] });
    expect(codes(await complete())).toEqual(['J02.9', 'R50.9']);
    expect(searches).toEqual(['Encounter']);
  });

  it('lần ký trước còn đang ghi khi lần này bắt đầu (hai lời ký chồng nhau): bản ghi của nó vẫn có trong phản hồi', async () => {
    const { complete, codes } = storeWith({ late: [dx('late-dx', 'R50.9')] });
    expect(codes(await complete())).toEqual(['J02.9', 'R50.9']);
  });

  it('lần tìm lỗi: đọc lại sau khi đóng, không đoán là không có bản ghi khác, không có lời hứa bị từ chối mà không ai bắt', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (err: unknown) => unhandled.push(err);
    process.on('unhandledRejection', onUnhandled);
    try {
      const { searches, complete, codes } = storeWith({ searchFails: true, prior: [dx('old-dx', 'R50.9')] });
      expect(codes(await complete())).toEqual(['J02.9', 'R50.9']);
      expect(searches).toEqual(['Encounter', 'Encounter']);
      await new Promise((r) => setTimeout(r, 10));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});

describe('thứ tự chẩn đoán khi in lại đơn (review PR #48)', () => {
  it('giữ thứ tự bác sĩ nhập (theo reasonCode của thuốc) dù Medplum trả Condition theo thứ tự khác', async () => {
    const cond = (code: string): Condition => ({
      resourceType: 'Condition',
      id: `c-${code}`,
      subject: { reference: 'Patient/p1' },
      category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-category', code: 'encounter-diagnosis' }] }],
      code: { coding: [{ system: SYSTEMS.icd10, code, display: getIcd10(code)!.name }] },
    });
    const mr: MedicationRequest = {
      resourceType: 'MedicationRequest',
      id: 'mr1',
      status: 'active',
      intent: 'order',
      subject: { reference: 'Patient/p1' },
      reasonCode: ['R50.9', 'J02.9'].map((code) => ({ coding: [{ system: SYSTEMS.icd10, code }] })),
    };
    const list: List = {
      resourceType: 'List',
      id: 'l1',
      status: 'current',
      mode: 'working',
      date: NOW.toISOString(),
      subject: { reference: 'Patient/p1' },
      encounter: { reference: 'Encounter/e1' },
      identifier: [{ system: SYSTEMS.prescriptionLocal, value: 'PM-261217-AAAAAA' }],
      entry: [{ item: { reference: 'MedicationRequest/mr1' } }],
    };
    const medplum = {
      readResource: async (type: string) => (type === 'List' ? list : { resourceType: 'Patient', id: 'p1', name: [{ text: 'Trần Văn Khám' }] }),
      searchResources: async (type: string) => (type === 'MedicationRequest' ? [mr] : type === 'Condition' ? [cond('J02.9'), cond('R50.9')] : []),
      searchOne: async () => undefined,
    } as unknown as MedplumClient;
    const detail = await new MedplumClinicStore(medplum).readPrescription('l1');
    expect(detail?.diagnoses.map((d) => d.code)).toEqual(['R50.9', 'J02.9']);
  });
});
