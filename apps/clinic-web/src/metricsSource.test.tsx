// Nhãn "dữ liệu demo mô phỏng, M0-1 chưa đo" (M0-6) chỉ được hiện khi số đo đúng là từ dữ liệu demo:
// không hiện ở phòng khám thử M0-1 (bác sĩ thật) và ở AUTH_MODE=real, nơi số p50/p90 là số đo thật.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Scope } from './components/Scope';
import { simulatedMetrics } from './metricsSource';

describe('simulatedMetrics', () => {
  it('chế độ demo trên phòng khám demo và phòng khám diễn tập kỹ thuật: dữ liệu mô phỏng', () => {
    expect(simulatedMetrics('demo', 'noi-tong-quat')).toBe(true);
    expect(simulatedMetrics('demo', 'nhi')).toBe(true);
    expect(simulatedMetrics('demo', 'thu-dien-tap-1')).toBe(true);
  });
  it('phòng khám thử M0-1 (bác sĩ thật), AUTH_MODE=real và lúc chưa biết chế độ: không gắn nhãn', () => {
    expect(simulatedMetrics('demo', 'thu-m0-1')).toBe(false);
    expect(simulatedMetrics('real', 'noi-tong-quat')).toBe(false);
    expect(simulatedMetrics(undefined, 'noi-tong-quat')).toBe(false);
  });
});

describe('Scope: dòng M0-1 chưa đo', () => {
  const m01 = (html: string) => (html.match(/<li>M0-1 \(/g) ?? []).length;
  it('có đúng một dòng khi số đo là dữ liệu demo', () => {
    expect(m01(renderToStaticMarkup(<Scope simulatedMetrics={true} />))).toBe(1);
  });
  it('không có khi số đo là thật (phòng khám thử M0-1, AUTH_MODE=real)', () => {
    expect(m01(renderToStaticMarkup(<Scope simulatedMetrics={false} />))).toBe(0);
  });
});
