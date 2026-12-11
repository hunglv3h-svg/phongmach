// Một lần đăng nhập siêu quản trị cho CẢ bộ kiểm thử tích hợp (Medplum chỉ cho 5 lần/phút theo IP): số lần đăng nhập không
// tăng theo số tệp kiểm thử. Token chỉ chuyển qua `provide`/`inject` của vitest (trong bộ nhớ, tới các worker), không ghi ra
// đĩa, không in ra log.
import type { TestProject } from 'vitest/node';
import { adminClient } from '../../scripts/medplum-admin.js';

declare module 'vitest' {
  export interface ProvidedContext {
    medplumAdminToken: string;
  }
}

export default async function setup(project: TestProject): Promise<void> {
  const admin = await adminClient();
  const token = admin.getAccessToken();
  if (!token) throw new Error('Không lấy được token siêu quản trị');
  project.provide('medplumAdminToken', token);
}
