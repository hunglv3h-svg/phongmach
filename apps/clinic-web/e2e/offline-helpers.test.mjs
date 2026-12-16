// Kiểm ba hàm chờ dùng chung của bài e2e (settle, eventuallyEqual, staysEqual) bằng hàm đọc giả, không cần trình duyệt.
// Phần cuối mô phỏng đúng lỗi bước 5 của e2e:conflict (CI run 49188601696 attempt 9): ô chỉ báo đã ghi 4 mục nhưng danh sách chờ
// đồng bộ còn vẽ 3 dòng; đọc một lần thì đỏ, chờ bằng eventuallyEqual thì xanh.
import { AssertionError } from 'node:assert';
import { describe, expect, it } from 'vitest';
import { eventuallyEqual, nameTag, settle, staysEqual } from './offline-helpers.mjs';
import { classifyQuery } from '@phongmach/fhir-vn-model';

describe('nameTag', () => {
  it('chỉ có chữ cái, nên "Zq … <nhãn>" luôn được tìm theo tên, không thành đuôi số (CI run 49814273176)', () => {
    for (let i = 0; i < 500; i++) {
      const tag = nameTag();
      expect(tag).toMatch(/^[a-z]{5}$/);
      expect(classifyQuery(`Zq Dị Ứng ${tag}`).kind).toBe('name');
    }
    // Ca hỏng cũ: nhãn base36 toàn số làm cả chuỗi thành tên + số.
    expect(classifyQuery('Zq Dị Ứng 56330').kind).not.toBe('name');
  });
});

/** Hàm đọc giả: lần đọc thứ i (tính từ 0) trả `values[i]`, hết mảng thì giữ giá trị cuối. Đếm số lần đọc ở `reads`. */
function sequence(values) {
  const read = async () => values[Math.min(read.reads++, values.length - 1)];
  read.reads = 0;
  return read;
}

/** Hàm đọc giả theo đồng hồ: trả `before` cho tới `afterMs` kể từ lúc tạo, sau đó trả `after`. */
function changesAt(afterMs, before, after) {
  const from = Date.now();
  return async () => (Date.now() - from < afterMs ? before : after);
}

const THREE = [['open', 'conflict'], ['complete', 'held'], ['printed', 'held']];
const FOUR = [...THREE, ['printed', 'held']];

describe('settle', () => {
  it('trả về giá trị đầu tiên thỏa điều kiện', async () => {
    const read = sequence([1, 2, 3, 4]);
    expect(await settle(read, (v) => v >= 3, 5_000)).toBe(3);
    expect(read.reads).toBe(3);
  });

  it('hết giờ thì trả về giá trị đọc lần cuối, không ném lỗi', async () => {
    const read = sequence([1, 2]);
    expect(await settle(read, (v) => v === 9, 600)).toBe(2);
    expect(read.reads).toBeGreaterThanOrEqual(2);
  });

  it('ms = 0 thì đọc đúng một lần', async () => {
    const read = sequence([1, 2, 3]);
    expect(await settle(read, () => false, 0)).toBe(1);
    expect(read.reads).toBe(1);
  });
});

describe('eventuallyEqual', () => {
  it('xong khi giá trị đổi từ 3 dòng sang 4 dòng', async () => {
    const read = sequence([THREE, THREE, FOUR]);
    await eventuallyEqual(read, FOUR, 'danh sách có 4 dòng', 5_000);
    expect(read.reads).toBe(3);
  });

  it('không bao giờ bằng thì ném AssertionError mang đúng thông báo, thời gian đã chờ và giá trị cuối', async () => {
    const err = await eventuallyEqual(sequence([THREE]), FOUR, 'danh sách có 4 dòng', 600).catch((e) => e);
    expect(err).toBeInstanceOf(AssertionError);
    // Node 22 nối thêm bảng khác biệt sau thông báo
    const [, waited] = /^danh sách có 4 dòng \(hết thời gian chờ sau (\d+) ms\)$/.exec(err.message.split('\n')[0]) ?? [];
    expect(Number(waited)).toBeGreaterThanOrEqual(600);
    expect(err.actual).toEqual(THREE);
  });
});

describe('staysEqual', () => {
  it('xanh khi giá trị đứng yên suốt cửa sổ, và đọc lại nhiều lần chứ không đọc một lần', async () => {
    const read = sequence([FOUR]);
    await staysEqual(read, FOUR, 'giữ nguyên', 1_000);
    expect(read.reads).toBeGreaterThanOrEqual(4);
  });

  it('đỏ ngay khi giá trị đổi giữa cửa sổ, kèm giá trị lệch', async () => {
    const read = sequence([FOUR, FOUR, THREE, FOUR]);
    const err = await staysEqual(read, FOUR, 'không tự biến mất', 5_000).catch((e) => e);
    expect(err).toBeInstanceOf(AssertionError);
    expect(err.message.split('\n')[0]).toBe('không tự biến mất');
    expect(err.actual).toEqual(THREE);
    expect(read.reads).toBe(3);
  });

  it('đỏ ngay ở lần đọc đầu nếu từ đầu đã lệch', async () => {
    const read = sequence([THREE]);
    const err = await staysEqual(read, FOUR, 'giữ nguyên', 5_000).catch((e) => e);
    expect(err).toBeInstanceOf(AssertionError);
    expect(read.reads).toBe(1);
  });
});

describe('mô phỏng bước 5 của e2e:conflict (danh sách vẽ chậm hơn ô chỉ báo 600 ms)', () => {
  it('cách cũ (đọc một lần ngay sau khi ô chỉ báo ghi 4) tái hiện lỗi: chỉ thấy 3 dòng', async () => {
    const rowsOf = changesAt(600, THREE, FOUR);
    // Đúng phép kiểm cũ: assert.deepEqual(await rowsOf(A), FOUR, ...)
    expect(await rowsOf()).toEqual(THREE);
  });

  it('cách mới: chờ đủ 4 dòng rồi kiểm danh sách giữ nguyên và không có lần gửi lại nào', async () => {
    const rowsOf = changesAt(600, THREE, FOUR);
    const visitPosts = [];
    await eventuallyEqual(rowsOf, FOUR, 'danh sách có thêm mục ghi nhận in', 5_000);
    await staysEqual(async () => ({ rows: await rowsOf(), visitPosts: [...visitPosts] }), { rows: FOUR, visitPosts: [] }, 'xung đột không tự gửi lại, không tự biến mất', 1_000);
  });

  it('cách mới vẫn bắt được lần gửi lại mục xung đột trong cửa sổ (cách cũ không thấy, vì máy chủ lại trả 409 và trạng thái vẫn là xung đột)', async () => {
    const visitPosts = [];
    setTimeout(() => visitPosts.push('/api/visits/x/open'), 400);
    const err = await staysEqual(async () => ({ rows: FOUR, visitPosts: [...visitPosts] }), { rows: FOUR, visitPosts: [] }, 'xung đột không tự gửi lại, không tự biến mất', 2_000).catch((e) => e);
    expect(err).toBeInstanceOf(AssertionError);
    expect(err.actual.visitPosts).toEqual(['/api/visits/x/open']);
  });

  it('cách mới vẫn bắt được mục xung đột tự biến mất sau khi đã đủ 4 dòng', async () => {
    const rowsOf = changesAt(500, FOUR, FOUR.slice(1));
    await eventuallyEqual(rowsOf, FOUR, 'đủ 4 dòng', 5_000);
    const err = await staysEqual(rowsOf, FOUR, 'không tự biến mất', 2_000).catch((e) => e);
    expect(err).toBeInstanceOf(AssertionError);
    expect(err.actual).toEqual(FOUR.slice(1));
  });
});
