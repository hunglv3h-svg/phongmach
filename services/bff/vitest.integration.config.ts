import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config.js';

// Kiểm thử tích hợp: một lần đăng nhập siêu quản trị cho cả bộ (test/integration/global-setup.ts).
export default mergeConfig(
  base,
  defineConfig({
    test: {
      globalSetup: ['./test/integration/global-setup.ts'],
    },
  })
);
