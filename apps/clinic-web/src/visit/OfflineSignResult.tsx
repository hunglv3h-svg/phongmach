import { useEffect, useState } from 'react';
import type { CompleteResponse, RulesRejected } from '../api';
import { clock } from '../format';
import type { SignOutcome } from '../local/client';
import { depState, needsAttention } from '../local/deps';
import type { AnyOp } from '../local/ops';
import { useOffline } from '../local/OfflineProvider';
import { printLocal, printSaved } from '../print';
import { ZaloButton } from './ZaloPreview';

type SyncView = { status: 'pending' | 'done' | 'conflict' | 'rules' | 'error' | 'held' | 'resolved'; op?: AnyOp };

/**
 * Kết quả ký khi mất mạng: đơn đã lưu bền trên máy và đã in từ dữ liệu trên máy (nhãn "KÝ KHI MẤT MẠNG").
 * Theo dõi mục hoàn tất trong hàng đợi: chờ đồng bộ → đã đồng bộ, hoặc cần xử lý (OFF-7). Danh sách đầy đủ: `components/SyncPanel.tsx`.
 */
export function OfflineSignResult({ result, onBack }: { result: Extract<SignOutcome, { kind: 'offline' }>; onBack: () => void }) {
  const { client, sync, online } = useOffline();
  const { opId, detail } = result;
  const [view, setView] = useState<SyncView>({ status: 'pending' });
  const [printErr, setPrintErr] = useState(result.printError);
  const [reprinted, setReprinted] = useState(false);

  useEffect(() => {
    let live = true;
    void client.engine.ops().then((ops) => {
      const op = ops.find((o) => o.id === opId);
      if (!live) return;
      if (!op) return setView({ status: 'pending' });
      // `resolved`: người dùng đã đánh dấu đã xử lý mục này ở danh sách "Chờ đồng bộ" (hiếm khi màn này còn mở). Coi là đã kết thúc.
      if (op.meta.status === 'done' || op.meta.status === 'resolved' || needsAttention(op.meta.status)) return setView({ status: op.meta.status as SyncView['status'], op });
      // Mục hoàn tất bị giữ vì một mục trước nó (cấp số, mở hồ sơ, kể cả qua nhiều bậc) đang cần xử lý: cùng cách tính với danh sách chờ đồng bộ.
      const dep = depState(op, new Map(ops.map((o) => [o.id, o])));
      const blocker = dep.kind === 'held' ? ops.find((o) => o.id === dep.by) : undefined;
      setView(blocker ? { status: 'held', op: blocker } : { status: 'pending', op });
    });
    return () => {
      live = false;
    };
  }, [client, opId, sync.version]);

  const server = view.status === 'done' ? (view.op?.body.result as CompleteResponse | undefined) : undefined;
  const serverRx = server?.prescription;
  const seconds = server?.visit.visitSeconds;

  const reprint = async () => {
    if (!detail) return;
    setPrintErr(undefined);
    try {
      if (serverRx && online) {
        // Đã đồng bộ và có mạng: in qua máy chủ như mọi đơn khác (máy chủ ghi nhật ký in).
        const via = await printSaved(client.auth().token, { ...detail, prescription: { ...detail.prescription, ...serverRx } }, client.clinicName());
        if (via === 'local') await client.recordLocalPrint(serverRx.id);
      } else {
        await printLocal(detail, client.clinicName(), !serverRx);
        await client.recordLocalPrint(detail.prescription.id, opId, { patientName: detail.patient.fullName, code: detail.prescription.code });
      }
      setReprinted(true);
    } catch (e) {
      setPrintErr((e as Error).message);
    }
  };

  const error = view.op?.body.error;
  return (
    <main className="page">
      <section className="card done" aria-labelledby="done-title" data-testid="offline-sign-result">
        <h1 id="done-title">{`${detail ? 'Đã ký đơn' : 'Đã kết thúc khám'} ${result.blocked ? 'trên máy: chưa gửi lên máy chủ được' : result.serverError ? 'trên máy: máy chủ chưa nhận' : 'khi mất mạng'}`}</h1>
        <p className="offline-note">
          Đã lưu trên máy này (mã hóa){detail ? ' và in từ dữ liệu trên máy' : ''}.{' '}
          {result.blocked ? 'Đồng bộ đang dừng hoặc có mục cần xử lý: xem danh sách chờ đồng bộ' : `Máy sẽ tự gửi lên máy chủ ${result.serverError ? 'khi máy chủ nhận' : 'khi có mạng'}`}; gửi lại nhiều lần cũng không lưu trùng.
        </p>
        {detail && (
          <p>
            Mã đơn: <b className="mono" data-testid="rx-code">{detail.prescription.code}</b> <span className="badge warn">chữ ký số MÔ PHỎNG</span> <span className="badge warn">chưa liên thông</span>
          </p>
        )}
        <p data-testid="offline-sync-state" data-status={view.status}>
          Đồng bộ:{' '}
          {view.status === 'pending' && <span className="badge warn">Chờ đồng bộ</span>}
          {view.status === 'done' && <span className="badge ok">Đã đồng bộ lên máy chủ</span>}
          {view.status === 'conflict' && <span className="badge bad">Xung đột</span>}
          {view.status === 'rules' && <span className="badge bad">Cần bác sĩ xác nhận</span>}
          {view.status === 'error' && <span className="badge bad">Cần xử lý</span>}
          {view.status === 'held' && <span className="badge bad">Bị giữ: thao tác trước đó cần xử lý</span>}
          {view.status === 'resolved' && <span className="badge warn">Đã đánh dấu đã xử lý (không gửi lên máy chủ)</span>}
        </p>
        {serverRx && detail && serverRx.code !== detail.prescription.code && (
          <p className="error" role="alert" data-testid="code-mismatch">
            Mã đơn trên máy chủ ({serverRx.code}) khác mã đã in ({detail.prescription.code}) vì đồng hồ máy này lệch qua nửa đêm. Hãy in lại đơn.
          </p>
        )}
        {(view.status === 'conflict' || view.status === 'held') && (
          <p className="error" role="alert" data-testid="sync-conflict">
            Lượt khám này đã do người khác mở hoặc kết thúc khi bạn mất mạng; kết quả khám của bạn chưa được lưu lên hệ thống. Bản khám vẫn giữ trên máy và in lại được.
            {error?.message ? ` (${error.message})` : ''}
          </p>
        )}
        {view.status === 'rules' && (
          <div className="error" role="alert" data-testid="sync-rules">
            Máy chủ kiểm tra lại và cần bác sĩ xác nhận trước khi lưu đơn (đơn đã in: liên hệ bệnh nhân nếu cần đổi thuốc):
            <ul>{((error?.body as RulesRejected | undefined)?.unacknowledged ?? []).map((f) => <li key={f.key}>{f.message}</li>)}</ul>
            Mở "Chờ đồng bộ" ở thanh trên để ghi lý do và gửi lại.
          </div>
        )}
        {view.status === 'error' && <p className="error" role="alert">{error?.message}</p>}
        {seconds !== undefined && <p data-testid="visit-seconds">Thời gian phiên khám (đo ở máy này): <b>{clock(seconds)}</b> <small>({seconds} giây)</small></p>}
        {printErr && <p className="error" role="alert">Không in được: {printErr}</p>}
        {reprinted && <p className="notice" role="status">Đã in lại.</p>}
        <div className="actions">
          {detail && <button className="secondary" onClick={() => void reprint()} data-testid="reprint">In lại đơn</button>}
          {/* Đã đồng bộ thì dùng mã đơn của máy chủ (khác mã đã in khi đồng hồ máy lệch qua nửa đêm), như "In lại đơn". */}
          {detail && <ZaloButton detail={serverRx ? { ...detail, prescription: { ...detail.prescription, ...serverRx } } : detail} clinicName={client.clinicName()} />}
          <button className="primary" onClick={onBack} data-testid="back-to-queue">Về hàng chờ</button>
        </div>
      </section>
    </main>
  );
}

