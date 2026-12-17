// SYNC-PAR (review PR #48): `completeVisit` dựng phản hồi từ bản ghi vừa ghi thay vì tìm lại lượt khám. Đọc bệnh nhân lỗi (khác 404)
// thì phải đọc lại như trước (không trả đơn thiếu tên), và lỗi đó không được thành lời hứa bị từ chối mà không ai bắt.
import { OperationOutcomeError, serverError, type MedplumClient } from '@medplum/core';
import type { Bundle, Condition, Encounter, List, MedicationRequest, Resource } from '@medplum/fhirtypes';
import { getIcd10 } from '@phongmach/catalogs';
import { buildCheckIn, markCalled } from '@phongmach/clinical';
import { SYSTEMS } from '@phongmach/fhir-vn-model';
import { describe, expect, it } from 'vitest';
import { MedplumClinicStore } from '../../src/medplum.js';

const NOW = new Date('2026-12-17T03:00:00Z');
const encounter: Encounter = {
  ...markCalled(buildCheckIn({ patientId: 'p1', clientUuid: '6f1c8a52-3c4e-4c1a-9b7e-1d2f3a4b5c6d', specialty: 'noi', priority: 'normal' }, { day: '2026-12-17', number: 1, now: NOW }), { id: 'dr1', name: 'BS. Hà', userId: 'u-dr' }, NOW),
  id: 'e1',
  meta: { versionId: '1' },
};

function storeWith(patient: () => Promise<Resource>, prior: Resource[] | 'error' = []) {
  const searches: string[] = [];
  const medplum = {
    readResource: async (type: string) => (type === 'Encounter' ? encounter : patient()),
    // Lô ghi: trả lại từng tài nguyên kèm id, như Medplum.
    executeBatch: async (b: Bundle): Promise<Bundle> => ({
      resourceType: 'Bundle',
      type: 'batch-response',
      entry: (b.entry ?? []).map((e, i) => ({ resource: { ...e.resource!, id: `r${i}` }, response: { status: '201' } })),
    }),
    // Lời đóng mất một nhịp hẹn giờ như qua mạng: lời đọc bệnh nhân lỗi xong trước, lúc chưa ai chờ nó.
    updateResource: async (r: Encounter) => {
      await new Promise((ok) => setTimeout(ok, 5));
      return { ...r, meta: { versionId: '2' } };
    },
    search: async (type: string): Promise<Bundle> => {
      searches.push(type);
      if (prior === 'error' && searches.length === 1) throw new OperationOutcomeError(serverError(new Error('Medplum bận')));
      // Bản ghi gắn lượt khám đã có từ trước lần ký này (`prior`) đi kèm như `_revinclude` của Medplum.
      return { resourceType: 'Bundle', type: 'searchset', entry: [{ resource: { ...encounter, status: 'finished' }, search: { mode: 'match' } }, ...(prior === 'error' ? [] : prior).map((r) => ({ resource: r, search: { mode: 'include' as const } }))] };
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
  return { searches, complete };
}

describe('phản hồi của completeVisit', () => {
  it('đọc được bệnh nhân: dựng từ bản ghi vừa ghi, không tìm lại lượt khám', async () => {
    const { searches, complete } = storeWith(async () => ({ resourceType: 'Patient', id: 'p1', name: [{ text: 'Trần Văn Khám' }] }));
    const res = await complete();
    expect(res).toMatchObject({ kind: 'ok', replayed: false, visit: { encounterId: 'e1', diagnoses: [{ code: 'J02.9' }] } });
    // Chỉ một lần tìm (bản ghi đã gắn lượt khám, chạy song song với lời ghi đầu), không đọc lại sau khi đóng.
    expect(searches).toEqual(['Encounter']);
  });

  it('lượt khám đã có bản ghi từ lần ký trước (ghi dở, bác sĩ sửa R50.9 thành J02.9 rồi ký lại): đọc lại, phản hồi có cả R50.9 như khi in lại', async () => {
    const old: Condition = {
      resourceType: 'Condition',
      id: 'old-dx',
      subject: { reference: 'Patient/p1' },
      encounter: { reference: 'Encounter/e1' },
      category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-category', code: 'encounter-diagnosis' }] }],
      code: { coding: [{ system: SYSTEMS.icd10, code: 'R50.9', display: getIcd10('R50.9')!.name }] },
    };
    const { searches, complete } = storeWith(async () => ({ resourceType: 'Patient', id: 'p1', name: [{ text: 'Trần Văn Khám' }] }), [old]);
    const res = await complete();
    expect(res).toMatchObject({ kind: 'ok', replayed: false });
    expect(res.kind === 'ok' && res.visit.diagnoses.map((d) => d.code)).toContain('R50.9');
    expect(searches).toEqual(['Encounter', 'Encounter']);
  });

  it('không tìm được bản ghi đã gắn lượt khám (Medplum lỗi): đọc lại như trước, không đoán là không có', async () => {
    const { searches, complete } = storeWith(async () => ({ resourceType: 'Patient', id: 'p1', name: [{ text: 'Trần Văn Khám' }] }), 'error');
    expect(await complete()).toMatchObject({ kind: 'ok', replayed: false, visit: { encounterId: 'e1' } });
    expect(searches).toEqual(['Encounter', 'Encounter']);
  });

  it('đọc bệnh nhân lỗi 500: đọc lại lượt khám như trước, không có lời hứa bị từ chối mà không ai bắt', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (err: unknown) => unhandled.push(err);
    process.on('unhandledRejection', onUnhandled);
    try {
      // Lỗi đến TRƯỚC khi lời đóng xong: đúng lúc chưa ai chờ lời đọc bệnh nhân.
      const { searches, complete } = storeWith(() => Promise.reject(new OperationOutcomeError(serverError(new Error('Medplum bận')))));
      const res = await complete();
      expect(res).toMatchObject({ kind: 'ok', replayed: false, visit: { encounterId: 'e1' } });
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
