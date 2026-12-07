import { classifyQuery, digitsOnly, type PatientSummary, type SearchIntent } from '@phongmach/fhir-vn-model';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ApiError, api } from '../api';
import { INTENT_LABEL, ageText } from '../format';
import { useOffline } from '../local/OfflineProvider';
import { PatientDetail } from './PatientDetail';
import { PatientForm, type FormInitial } from './PatientForm';

/**
 * `forQuery` là chuỗi tìm mà `results` trả lời; khác với ô nhập hiện tại nghĩa là kết quả đã cũ.
 * `local`: mất mạng, tìm trong `total` hồ sơ trên máy này (OFF-4).
 */
type Search = {
  status: 'idle' | 'loading' | 'done' | 'error';
  results: PatientSummary[];
  forQuery?: string;
  error?: string;
  local?: { total: number };
  /** Còn người khớp-đúng ngoài 20 (do BFF quyết định; offline cũng trả nhưng không hiển thị). */
  hasMore?: boolean;
  /** Loại ý định đã tạo ra kết quả này, để quyết định có hiện câu nhắc "còn người trùng tên" hay không. */
  kind?: SearchIntent['kind'];
  /** id các hồ sơ máy này đã tạo mà máy chủ chưa nhận: hiện kèm nhãn "chưa đồng bộ" (N3). */
  pending?: string[];
};

const MORE_HINT = 'còn người trùng tên, gõ thêm năm sinh hoặc 4 số cuối';
type Panel = { kind: 'none' } | { kind: 'detail'; patient: PatientSummary } | { kind: 'new'; initial: FormInitial; key: number };

/** Mô tả cách ô tìm kiếm hiểu những gì đang gõ (4 số cuối khác với đoạn số khác). */
function hint(query: string): string | undefined {
  const intent = classifyQuery(query);
  switch (intent.kind) {
    case 'empty':
      return undefined;
    case 'phone-fragment':
      return intent.digits.length === 4 ? 'Đang tìm theo 4 số cuối điện thoại' : `Đang tìm theo ${INTENT_LABEL['phone-fragment']}`;
    default:
      return `Đang tìm theo ${INTENT_LABEL[intent.kind]}`;
  }
}

export function Reception({ token }: { token: string }) {
  const { client, online } = useOffline();
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<Search>({ status: 'idle', results: [] });
  const [active, setActive] = useState(0);
  const [panel, setPanel] = useState<Panel>({ kind: 'none' });
  const [notice, setNotice] = useState<string>();
  const formKey = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (classifyQuery(query).kind === 'empty') {
      setSearch({ status: 'idle', results: [] });
      return;
    }
    const abort = new AbortController();
    // Chờ 150 ms sau lần gõ cuối (TL34 D.5) và bỏ kết quả của truy vấn cũ khi gõ tiếp.
    const timer = setTimeout(async () => {
      setSearch((s) => ({ ...s, status: 'loading' }));
      // Mất mạng (hoặc vừa gọi thì mất mạng): tìm trong bộ đệm trên máy, không có chỉ mục tên dạng rõ trên đĩa.
      const searchLocal = async () => {
        const r = await client.searchCache(query);
        if (abort.signal.aborted) return;
        setSearch({ status: 'done', results: r.results, forQuery: query, local: { total: r.total }, hasMore: r.hasMore, kind: classifyQuery(query).kind });
        setActive(0);
      };
      try {
        if (!online) return await searchLocal();
        const r = await client.searchOnline(query, token, abort.signal);
        if (abort.signal.aborted) return;
        setSearch({ status: 'done', results: r.results, forQuery: query, hasMore: r.hasMore, kind: r.intent as SearchIntent['kind'], pending: r.pending });
        setActive(0);
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        if (e instanceof ApiError && e.status === 0) return void (await searchLocal().catch(() => undefined));
        setSearch({ status: 'error', results: [], error: (e as Error).message });
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, token, client, online]);

  const open = (patient: PatientSummary) => {
    setNotice(undefined);
    setPanel({ kind: 'detail', patient });
  };

  const startNew = () => {
    const intent = classifyQuery(query);
    // Bỏ các mảnh toàn-số khỏi chuỗi, giữ nguyên các từ còn lại (giữ dấu/hoa-thường) — phần số là tiêu chí lọc, không phải tên.
    const nameOnly = (s: string) => s.trim().split(/\s+/).filter((p) => digitsOnly(p) !== p).join(' ');
    const initial: FormInitial =
      intent.kind === 'name'
        ? { fullName: query.trim() }
        : intent.kind === 'name+number'
          ? { fullName: nameOnly(query) }
          : intent.kind === 'phone'
            ? { phone: intent.phone }
            : intent.kind === 'cccd'
              ? { cccd: intent.cccd }
              : {};
    formKey.current += 1;
    setNotice(undefined);
    setPanel({ kind: 'new', initial, key: formKey.current });
  };

  // Chọn bằng chuột dùng onMouseMove chứ không phải onMouseEnter: con trỏ nằm yên trên danh sách (trình duyệt vẫn
  // phát sự kiện enter khi danh sách đổi) không được giành mất mục đang chọn bằng bàn phím.
  // Kết quả của truy vấn cũ vẫn hiện (mờ) cho đỡ nhấp nháy nhưng KHÔNG được chọn: gõ tên rồi bấm Enter
  // đúng lúc đó không được mở nhầm hồ sơ của bệnh nhân từ lần tìm trước.
  const fresh = search.status === 'done' && search.forQuery === query;

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const results = fresh ? search.results : [];
    if (e.key === 'ArrowDown' && results.length) {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === 'ArrowUp' && results.length) {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && results[active]) {
      e.preventDefault();
      open(results[active]);
    } else if (e.key === 'Escape') {
      setQuery('');
    }
  };

  const hintText = hint(query);
  const empty = fresh && search.results.length === 0;
  // Chỉ hiện câu nhắc "còn người trùng tên" khi: kết quả còn mới, BFF báo còn người, có mạng (không phải bộ đệm), và không phải
  // ý định tên+số (người dùng đã cho số). Đọc từ state (search.kind/hasMore do phản hồi đặt), không phân loại lại ô nhập.
  const showMoreHint = fresh && search.hasMore === true && !search.local && search.kind !== 'name+number';

  return (
    <main className="reception">
      <h1 className="sr-only">Tiếp đón</h1>
      <section className="search-pane" aria-label="Tìm bệnh nhân">
        <label htmlFor="q" className="sr-only">Tìm bệnh nhân</label>
        <input
          id="q"
          ref={input}
          autoFocus
          autoComplete="off"
          inputMode="search"
          className="search-input"
          placeholder="Tên, số điện thoại, 4 số cuối hoặc CCCD"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          aria-controls="results"
          aria-describedby="search-status"
          data-testid="search"
        />
        <p id="search-status" className="search-status" aria-live="polite" data-testid="search-status">
          {search.status === 'error'
            ? <span className="error">{search.error}</span>
            : !hintText
              ? 'Gõ tên (có dấu hay không đều được), số điện thoại, 4 số cuối hoặc CCCD'
              : fresh
                ? search.local
                  ? `Mất mạng: chỉ tìm trong ${search.local.total} hồ sơ trên máy này · ${search.results.length} kết quả`
                  : `${search.results.length} kết quả${showMoreHint ? ` · ${MORE_HINT}` : ''}`
                : 'Đang tìm…'}
          {hintText && <span className="chip">{hintText}</span>}
        </p>

        <ul id="results" role="listbox" className={fresh ? 'results' : 'results stale'} aria-label="Kết quả tìm kiếm" aria-busy={!fresh} data-testid="results">
          {search.results.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === active}>
              <button className={i === active ? 'result active' : 'result'} disabled={!fresh} onClick={() => open(p)} onMouseMove={() => active !== i && setActive(i)} data-testid="result">
                <span className="result-name">{p.fullName}</span>
                <span className="result-meta">
                  {[p.phone, ageText(p.birthDate), p.cccdMasked].filter(Boolean).join(' · ')}
                  {/* Hồ sơ máy này tạo khi mất mạng, máy chủ chưa nhận: nói rõ ra, không để người dùng tưởng đã lên máy chủ. */}
                  {search.pending?.includes(p.id) && <span className="chip" data-testid="result-unsynced">chưa đồng bộ</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {empty && <p className="muted">Không có bệnh nhân khớp.</p>}
        {(empty || search.status === 'idle' || fresh) && (
          <button className="secondary" onClick={startNew} data-testid="new-patient">+ Thêm bệnh nhân mới</button>
        )}
      </section>

      <section className="detail-pane" aria-label="Chi tiết" aria-live="polite">
        {notice && <p className="notice" role="status" data-testid="notice">{notice}</p>}
        {panel.kind === 'none' && <p className="muted">Chọn một bệnh nhân hoặc thêm bệnh nhân mới.</p>}
        {panel.kind === 'detail' && <PatientDetail key={panel.patient.id} token={token} summary={panel.patient} onQueued={(message) => { setNotice(message); input.current?.focus(); }} />}
        {panel.kind === 'new' && (
          <PatientForm
            key={panel.key}
            token={token}
            initial={panel.initial}
            onCancel={() => setPanel({ kind: 'none' })}
            onCreated={(patient, created, tentative, why) => {
              setNotice(
                tentative
                  ? why.blocked
                    ? 'Chưa gửi lên máy chủ được: đã tạo bệnh nhân trên máy này (đã mã hóa). Đồng bộ đang dừng hoặc có mục cần xử lý: xem danh sách chờ đồng bộ.'
                    : why.serverError
                      ? 'Máy chủ chưa nhận (đang bận hoặc lỗi): đã tạo bệnh nhân trên máy này (đã mã hóa), máy sẽ tự gửi lại.'
                      : 'Mất mạng: đã tạo bệnh nhân trên máy này (đã mã hóa), sẽ gửi lên máy chủ khi có mạng.'
                  : created
                    ? 'Đã tạo bệnh nhân mới.'
                    : 'Bệnh nhân này đã được tạo trước đó, không tạo trùng.'
              );
              setPanel({ kind: 'detail', patient });
              input.current?.focus();
            }}
          />
        )}
      </section>
    </main>
  );
}
