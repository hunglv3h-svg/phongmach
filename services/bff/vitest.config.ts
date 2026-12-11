import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 30_000,
    // beforeAll của kiểm thử tích hợp gọi adminClient(), có thể chờ hạn mức đăng nhập Medplum hai lần 61 giây
    // (scripts/medplum-admin.ts) trước khi cấp phòng khám.
    hookTimeout: 180_000,
  },
});
