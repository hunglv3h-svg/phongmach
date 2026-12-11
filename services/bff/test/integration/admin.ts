import type { MedplumClient } from '@medplum/core';
import { inject } from 'vitest';
import { adminClient, adminClientFromToken } from '../../scripts/medplum-admin.js';

/**
 * Client siêu quản trị dùng chung token do global-setup.ts đăng nhập một lần cho cả bộ. Chạy một tệp mà không qua cấu hình
 * tích hợp (không có token được cấp) thì tự đăng nhập như trước.
 */
export async function sharedAdminClient(): Promise<MedplumClient> {
  const token = inject('medplumAdminToken');
  return token ? adminClientFromToken(token) : adminClient();
}
