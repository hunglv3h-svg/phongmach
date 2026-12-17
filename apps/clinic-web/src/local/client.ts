// Các luồng làm được khi mất mạng (kế hoạch, N1, N4, OFF-2 đến OFF-4), dùng chung cho lúc có mạng: mọi thao tác ghi trong phạm vi
// ngoại tuyến đi qua hàng đợi trên máy rồi mới gửi. Có mạng thì gửi ngay và trả kết quả của máy chủ như trước M0-S3;
// mất mạng (hoặc gửi ngay mà mất mạng) thì làm tiếp bằng dữ liệu trên máy và để bộ máy đồng bộ gửi sau.
// Không phụ thuộc React để kiểm thử được bằng IndexedDB giả.
import { localPrescriptionDetail, vnDay, type AckView, type AllergyView, type PrescriptionDetail, type QueueItem, type QueuePriority, type Specialty, type VisitContext } from '@phongmach/clinical';
import { buildPatient, normalizeCccd, toPatientSummary, type PatientSummary } from '@phongmach/fhir-vn-model';
import { ApiError, api, type AuthState, type CompleteRequest, type CompleteResponse, type NewPatient, type RulesRejected } from '../api';
import { localPrescriptionCode, printLocal } from '../print';
import { parseNum, toCompleteRequest, toLineInput, type Draft } from '../visit/draft';
import { adoptedVisits, mergeQueue, nextLocalNumber, searchLocal, type CachedPatient, type LocalQueueItem, type QueueSnapshot, type SignedOffline } from './cache';
import { depState } from './deps';
import { isTmp, newTmpId, type AnyOp, type NewOp, type Op, type OpDisplay, type Payloads } from './ops';
import { isTerminal, type Change, type LocalStore } from './store';
import type { Outcome, SyncEngine } from './sync';
import type { SyncData } from './syncList';

export interface OfflineClientOptions {
  store: LocalStore;
  engine: SyncEngine;
  auth: () => AuthState;
  now?: () => number;
  /** In đơn từ dữ liệu trên máy (tiêm vào được để kiểm thử thứ tự "lưu bền rồi mới in"). */
  printLocal?: (detail: PrescriptionDetail, clinicName: string, pendingSync: boolean) => Promise<void>;
}

/** Hồ sơ vừa mở để khám. */
export interface Opened {
  context: VisitContext;
  /** Lúc mở theo đồng hồ của máy này (OFF-3). */
  openedAt: string;
  offline: boolean;
  /** Vì sao mở bằng dữ liệu trên máy khi vẫn có mạng (xem `NotSent`). */
  serverError?: true;
  blocked?: true;
  /** false: máy không có dữ liệu dị ứng của bệnh nhân này, phải xác nhận `allergy-unknown`. */
  allergiesKnown: boolean;
  /** false: tiền sử và lịch sử khám chưa có trên máy ("chưa tải"). */
  historyLoaded: boolean;
  /**
   * false: máy không có bản tóm tắt bệnh nhân (mở hồ sơ bằng bản dựng từ dòng hàng chờ), nên KHÔNG biết bệnh nhân có CCCD hay
   * không. Quy tắc phải đòi xác nhận `cccd-unknown` chứ không được kết luận "bệnh nhân chưa có CCCD".
   */
  cccdKnown: boolean;
}

/**
 * Vì sao một kết quả nằm lại trên máy khi vẫn có mạng (kế hoạch 5.9, giới hạn (m)(3)). Không có trường nào: mất mạng.
 * `serverError`: máy chủ lỗi tạm (5xx, 503 `busy`, 429) hoặc mục trước còn chờ máy chủ; máy tự gửi lại.
 * `blocked`: đồng bộ đang dừng (401, phiên không phải chủ kho) hoặc mục bị một mục cần xử lý giữ lại; máy KHÔNG tự gửi.
 */
export type NotSent = { serverError?: true; blocked?: true };

export type SignOutcome =
  /** Máy chủ đã nhận (có mạng): như trước M0-S3. */
  | { kind: 'online'; response: CompleteResponse; detail?: PrescriptionDetail }
  /** Ký khi mất mạng: đã lưu bền trên máy rồi mới in từ dữ liệu trên máy; chờ đồng bộ. `serverError`: vì máy chủ chưa nhận, không vì mất mạng. */
  | ({ kind: 'offline'; opId: string; detail?: PrescriptionDetail; printError?: string } & NotSent)
  /** Máy chủ kiểm tra lại và không cho ký (có mạng): hiện tại chỗ, bản nháp còn nguyên. */
  | { kind: 'rules'; rejected: RulesRejected }
  | { kind: 'failed'; message: string };

/** Lỗi do máy chủ từ chối một thao tác gửi ngay lúc có mạng (mục đã được bỏ khỏi hàng đợi, dữ liệu còn trên màn hình). */
export class RejectedError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = 'RejectedError';
  }
}

const NEED_NETWORK = 'Cần mạng';
/** Hai lần tải hàng chờ gần nhau hơn mức này dùng chung một lần (màn hàng chờ tự tải lại mỗi 5 giây). */
const REFRESH_GAP_MS = 4000;
const iso = (t: number) => new Date(t).toISOString();

export class OfflineClient {
  readonly store: LocalStore;
  readonly engine: SyncEngine;
  readonly auth: () => AuthState;
  private readonly now: () => number;
  private readonly print: NonNullable<OfflineClientOptions['printLocal']>;
  private lastRefresh: { at: number; promise: Promise<{ day: string; items: QueueItem[] } | undefined> } | undefined;
  private prefetching: Promise<number> | undefined;

  constructor(opts: OfflineClientOptions) {
    this.store = opts.store;
    this.engine = opts.engine;
    this.auth = opts.auth;
    this.now = opts.now ?? (() => Date.now());
    this.print = opts.printLocal ?? printLocal;
  }

  /** Theo trình duyệt và lần gửi gần nhất. Mất mạng thì giao diện đi đường ngoại tuyến (không thử gọi máy chủ). */
  get online(): boolean {
    return this.engine.state.online && globalThis.navigator?.onLine !== false;
  }

  /**
   * Gắn vào kết quả của mục `opId` còn nằm lại trên máy, để giao diện không báo "Mất mạng" khi vẫn có mạng, cũng không hứa "máy sẽ
   * tự gửi lại" khi đồng bộ đang dừng hay mục bị giữ (xem `NotSent`). Đọc trước khi đánh thức bộ máy gửi. Kho vừa bị đóng (đăng
   * xuất vì 401 đúng lúc ký) thì coi là đồng bộ dừng.
   */
  private async notSent(opId: string): Promise<NotSent> {
    if (!this.online) return {};
    if (this.engine.state.paused) return { blocked: true };
    const ops = await this.engine.ops().catch(() => undefined);
    const op = ops?.find((o) => o.id === opId);
    if (!ops || (op && depState(op, new Map(ops.map((o) => [o.id, o]))).kind === 'held')) return { blocked: true };
    return { serverError: true };
  }

  clinicName(): string {
    return this.auth().tenant.name;
  }

  today(): string {
    return vnDay(new Date(this.now()));
  }

  /** Khởi động: dọn bộ đệm ngày cũ, ghi tên nhân viên cho màn hình đăng nhập, gửi những gì còn lại. */
  async start(): Promise<void> {
    await this.store.purgeBefore(this.today()).catch(() => undefined);
    await this.store.setOwnerName(this.auth().user.name).catch(() => undefined);
    await this.engine.start();
  }

  /** Gọi máy chủ ngoài hàng đợi (đọc): báo cho bộ máy biết có mạng hay không. */
  async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      const r = await fn();
      this.engine.observe(true);
      return r;
    } catch (e) {
      if (e instanceof ApiError) this.engine.observe(e.status !== 0);
      throw e;
    }
  }

  // ----------------------------------------------------------------------------------------- id và bộ đệm

  /** Mọi id của cùng một bản ghi: id đang dùng, id máy chủ của nó, các id tạm trỏ về nó. */
  async aliases(id: string): Promise<string[]> {
    const ids = await this.store.ids();
    const server = ids.get(id) ?? id;
    return [...new Set([id, server, ...[...ids].filter(([, s]) => s === server).map(([tmp]) => tmp)])];
  }

  /** id máy chủ nếu đã có (id tạm đã đồng bộ), không thì undefined. */
  async serverId(id: string): Promise<string | undefined> {
    return isTmp(id) ? (await this.store.ids()).get(id) : id;
  }

  async cachedPatient(id: string): Promise<CachedPatient | undefined> {
    for (const alias of await this.aliases(id)) {
      const row = await this.store.get<'patients', CachedPatient>('patients', alias);
      if (row) return row.value;
    }
    return undefined;
  }

  /** Hồ sơ mở ở Tiếp đón lúc có mạng (OFF-4 b): giữ tóm tắt và dị ứng cho lúc mất mạng. */
  async cachePatient(patient: PatientSummary, allergies?: AllergyView[]): Promise<void> {
    const prev = await this.store.get<'patients', CachedPatient>('patients', patient.id);
    const value: CachedPatient = { ...prev?.value, patient, ...(allergies ? { allergies } : {}) };
    await this.store.commit([{ table: 'patients', id: patient.id, plain: { day: this.today() }, value }]);
  }

  /** Tìm trong bộ đệm (mất mạng). `total`: số hồ sơ trên máy, để ghi "chỉ tìm trong N hồ sơ trên máy này". */
  async searchCache(query: string): Promise<{ results: PatientSummary[]; total: number; hasMore: boolean }> {
    const entries = (await this.store.list<'patients', CachedPatient>('patients')).map((r) => r.value);
    const { results, hasMore } = searchLocal(query, entries);
    return { results, total: entries.length, hasMore };
  }

  /**
   * Tìm bệnh nhân lúc có mạng: kết quả của máy chủ, NỐI THÊM hồ sơ máy này đã tạo mà máy chủ chưa nhận (còn id tạm).
   * Thiếu phần nối thêm thì người vừa được tiếp đón lúc mất mạng biến mất khỏi ô tìm ngay khi có mạng lại — hồ sơ vẫn nằm
   * trên máy nhưng không ai thấy để cấp số (N3: không âm thầm). Danh sách "chưa gửi" đọc TRƯỚC khi gọi máy chủ để mục vừa
   * gửi xong đúng lúc đó không rơi vào khe hở giữa hai lần đọc; lọc trùng sau đó theo id máy chủ của chính mục ấy.
   */
  async searchOnline(query: string, token: string, signal?: AbortSignal): Promise<{ results: PatientSummary[]; pending: string[]; hasMore: boolean; intent: string }> {
    const unsent = await this.unsyncedMatches(query);
    const r = await this.call(() => api.search(token, query, signal));
    const ids = await this.store.ids();
    const seen = new Set(r.results.map((p) => p.id));
    const extra = unsent.filter((p) => !seen.has(p.id) && !seen.has(ids.get(p.id) ?? ''));
    return { results: [...r.results, ...extra], pending: extra.map((p) => p.id), hasMore: r.hasMore, intent: r.intent };
  }

  /** Hồ sơ trong bộ đệm khớp ô tìm mà mục "tạo bệnh nhân" của nó chưa được máy chủ nhận. */
  private async unsyncedMatches(query: string): Promise<PatientSummary[]> {
    const unsent = new Set((await this.engine.ops()).filter((o) => o.meta.kind === 'patient' && !isTerminal(o.meta.status)).map((o) => (o as Op<'patient'>).body.payload.tmpId));
    if (unsent.size === 0) return [];
    return (await this.searchCache(query)).results.filter((p) => unsent.has(p.id));
  }

  // ------------------------------------------------------------------------------------------- hàng chờ

  /**
   * Giữ ảnh chụp hàng chờ của máy chủ. Nếu trong đó có lượt khám của một mục cấp số còn chưa xong trên máy (yêu cầu tới được
   * máy chủ nhưng phản hồi không về; nhận ra theo `clientUuid`) thì ghi luôn ánh xạ id tạm → id máy chủ trong CÙNG giao dịch:
   * từ lúc dòng của máy chủ hiện ra, mọi chỗ tra bí danh (bản nháp, mục mở hồ sơ, mục phụ thuộc) đã coi hai id là một lượt.
   * Mục cấp số vẫn nằm trong hàng đợi và vẫn được gửi lại cùng `clientUuid`; ánh xạ này chính là cái nó sẽ ghi khi xong.
   */
  async saveSnapshot(day: string, items: QueueItem[]): Promise<void> {
    const value: QueueSnapshot = { day, items, fetchedAt: iso(this.now()) };
    const changes: Change[] = [{ table: 'snapshots', id: day, plain: { day }, value }];
    // Không còn mục cấp số nào chưa xong thì không có gì để khớp: khỏi giải mã hàng đợi ở mỗi lần tải hàng chờ (đếm theo phần dạng
    // rõ của kho, tính cả tab khác).
    if ((await this.store.pendingCount('checkin')) > 0) {
      const adopted = adoptedVisits(items, await this.engine.ops());
      const ids = adopted.size ? await this.store.ids() : undefined;
      for (const [localId, serverId] of adopted) {
        if (ids?.get(localId) !== serverId) changes.push({ table: 'ids', id: localId, serverId, day: this.today() });
      }
    }
    await this.store.commit(changes);
  }

  async snapshot(): Promise<QueueSnapshot | undefined> {
    return (await this.store.get<'snapshots', QueueSnapshot>('snapshots', this.today()))?.value;
  }

  /** Hàng chờ hôm nay trên máy này: của máy chủ (vừa tải hoặc ảnh chụp gần nhất) gộp với thao tác chưa đồng bộ. */
  async localQueue(serverItems?: QueueItem[]): Promise<LocalQueueItem[]> {
    const day = this.today();
    const items = serverItems ?? (await this.snapshot())?.items ?? [];
    const ops = (await this.engine.ops()).filter((o) => o.meta.day === day);
    const { user } = this.auth();
    return mergeQueue(items, ops, await this.store.ids(), { id: user.id, name: user.name });
  }

  /**
   * Dữ liệu cho danh sách chờ đồng bộ và thông báo: hàng đợi, ánh xạ id, hàng chờ trên máy và đơn đã ký khi mất mạng.
   * Chỉ đọc kho trên máy và giải mã trong bộ nhớ: không gọi máy chủ, không ghi gì.
   */
  async syncData(): Promise<SyncData> {
    const day = this.today();
    const ops = await this.engine.ops();
    const ids = await this.store.ids();
    const snapshot = (await this.snapshot())?.items ?? [];
    const { user } = this.auth();
    const queue = mergeQueue(snapshot, ops.filter((o) => o.meta.day === day), ids, { id: user.id, name: user.name });
    const signed = new Map((await this.store.list<'signed', SignedOffline>('signed')).map((r) => [r.id, r.value]));
    return { ops, ids, queue, signed };
  }

  /** Nạp trước (OFF-4 a): tóm tắt và dị ứng của người mới vào hàng chờ mà máy chưa có. Lần gọi trùng lúc dùng chung một lần nạp. */
  prefetch(items: QueueItem[]): Promise<number> {
    if (!this.online) return Promise.resolve(0);
    const run = (this.prefetching ?? Promise.resolve(0)).then(() => this.prefetchNow(items));
    const mine = run.finally(() => {
      if (this.prefetching === mine) this.prefetching = undefined;
    });
    this.prefetching = mine;
    return mine;
  }

  private async prefetchNow(items: QueueItem[]): Promise<number> {
    const active = [...new Set(items.filter((i) => i.status === 'waiting' || i.status === 'in-exam').map((i) => i.patientId))];
    const missing: string[] = [];
    for (const id of active) if ((await this.cachedPatient(id))?.allergies === undefined) missing.push(id);
    let fetched = 0;
    // Chuỗi truy vấn của BFF tối đa 4000 ký tự: tối đa 90 id (36 ký tự + dấu phẩy) mỗi lần.
    for (let i = 0; i < missing.length; i += 90) {
      const { patients } = await this.call(() => api.prefetch(this.auth().token, missing.slice(i, i + 90)));
      const changes: Change[] = [];
      for (const qp of patients) {
        const prev = await this.store.get<'patients', CachedPatient>('patients', qp.patient.id);
        changes.push({ table: 'patients', id: qp.patient.id, plain: { day: this.today() }, value: { ...prev?.value, patient: qp.patient, allergies: qp.allergies } satisfies CachedPatient });
      }
      await this.store.commit(changes);
      fetched += patients.length;
    }
    return fetched;
  }

  /**
   * Tải hàng chờ từ máy chủ, giữ ảnh chụp và nạp trước người mới. Lỗi mạng thì trả undefined.
   * Mỗi lần tải là một dòng nhật ký truy cập: các lần gọi cách nhau dưới `minGapMs` (màn hàng chờ, nạp trước định kỳ,
   * React chạy hiệu ứng hai lần) dùng chung một lần tải.
   */
  refreshQueue(signal?: AbortSignal, minGapMs = REFRESH_GAP_MS): Promise<{ day: string; items: QueueItem[] } | undefined> {
    const last = this.lastRefresh;
    if (last && this.now() - last.at < minGapMs) return last.promise;
    const entry: NonNullable<typeof this.lastRefresh> = { at: this.now(), promise: Promise.resolve(undefined) };
    entry.promise = (async () => {
      try {
        const r = await this.call(() => api.queue(this.auth().token, signal));
        await this.saveSnapshot(r.day, r.items);
        void this.prefetch(r.items).catch(() => undefined);
        return r;
      } catch (e) {
        // Lỗi thì không giữ lại: lần gọi sau thử tải lại ngay.
        if (this.lastRefresh === entry) this.lastRefresh = undefined;
        if (e instanceof ApiError && e.status === 0) return undefined;
        throw e;
      }
    })();
    this.lastRefresh = entry;
    return entry.promise;
  }

  private async opsFor(visitId: string): Promise<{ ops: AnyOp[]; aliases: string[] }> {
    const aliases = await this.aliases(visitId);
    const ops = (await this.engine.ops()).filter((o) => {
      if (o.meta.kind === 'checkin') return aliases.includes((o as Op<'checkin'>).body.payload.visitTmpId ?? '');
      if (o.meta.kind === 'open' || o.meta.kind === 'complete') return aliases.includes((o as Op<'open'>).body.payload.visitId);
      return false;
    });
    return { ops, aliases };
  }

  /** Mục chưa xong mà một thao tác mới trên lượt khám này phải chờ (cấp số lúc mất mạng, mở hồ sơ lúc mất mạng). */
  private async visitDeps(visitId: string, kinds: Array<AnyOp['meta']['kind']> = ['checkin', 'open']): Promise<string[]> {
    return (await this.opsFor(visitId)).ops.filter((o) => !isTerminal(o.meta.status) && kinds.includes(o.meta.kind)).map((o) => o.id);
  }

  // ------------------------------------------------------------------------------------------- tiếp đón

  /**
   * Tạo bệnh nhân. Có mạng: gửi ngay, trả bệnh nhân của máy chủ. Mất mạng: trả bản trên máy với id tạm, giữ trong bộ đệm
   * (kèm CCCD đầy đủ để tìm được khi mất mạng). Máy chủ từ chối khi gửi ngay: ném `RejectedError` (biểu mẫu còn nguyên).
   */
  async createPatient(input: NewPatient): Promise<{ patient: PatientSummary; created: boolean; tentative: boolean } & NotSent> {
    const tmpId = newTmpId();
    const local: PatientSummary = { ...toPatientSummary(buildPatient(input)), id: tmpId };
    const cccd = input.cccd ? normalizeCccd(input.cccd) : undefined;
    const cache: Change = { table: 'patients', id: tmpId, plain: { day: this.today() }, value: { patient: local, ...(cccd ? { cccd } : {}) } satisfies CachedPatient };
    const op: NewOp = { id: input.clientUuid, kind: 'patient', payload: { tmpId, input } };
    await this.engine.enqueue([op], [cache]);
    if (!this.online) {
      void this.engine.run();
      return { patient: local, created: true, tentative: true };
    }
    const out = await this.engine.submit(op.id);
    if (out.kind === 'done') {
      const r = out.result as { patient: PatientSummary; created: boolean };
      return { patient: r.patient, created: r.created, tentative: false };
    }
    if (out.kind === 'rejected') {
      await this.engine.discard(op.id);
      await this.store.commit([{ table: 'patients', id: tmpId, delete: true }]);
      throw new RejectedError(out.error.message, out.error.status, out.error.code);
    }
    return { patient: local, created: true, tentative: true, ...(await this.notSent(op.id)) };
  }

  /**
   * Cấp số. Mất mạng (OFF-2): số tạm = số lớn nhất máy này biết + 1, gửi kèm giờ đến và số tạm; máy chủ cố giữ số đó.
   * `clientUuid`: một UUID cho mỗi lần bấm "Cấp số" (bấm đúp không cấp hai số).
   */
  async checkIn(
    patient: PatientSummary,
    sel: { clientUuid: string; specialty: Specialty; priority: QueuePriority; reason?: string }
  ): Promise<{ item: LocalQueueItem; created: boolean; tentative: boolean } & NotSent> {
    const clickAt = iso(this.now());
    const visitTmpId = newTmpId();
    const deps = (await this.engine.ops()).filter((o) => o.meta.kind === 'patient' && !isTerminal(o.meta.status) && (o as Op<'patient'>).body.payload.tmpId === patient.id).map((o) => o.id);
    const body = { clientUuid: sel.clientUuid, patientId: patient.id, specialty: sel.specialty, priority: sel.priority, ...(sel.reason ? { reason: sel.reason } : {}) };
    const display = { patientName: patient.fullName, ...(patient.birthDate ? { birthDate: patient.birthDate } : {}) };
    // Yêu cầu tới được máy chủ nhưng phản hồi không về, và hàng chờ của máy chủ đã về trước: lượt này đã có dòng của máy chủ
    // (nhận ra theo clientUuid, xem `saveSnapshot`). Số của dòng đó là số thật, không đề xuất số khác.
    // Chỉ dòng của máy chủ: dòng tạm của chính lần cấp số này cũng mang clientUuid (khóa dòng, Q-ROW).
    const adopted = (queue: LocalQueueItem[]) => queue.find((i) => !i.local?.tentative && i.clientUuid?.toLowerCase() === sel.clientUuid.toLowerCase());
    const offlinePayload = async (): Promise<Payloads['checkin']> => {
      const queue = await this.localQueue();
      return { visitTmpId, display, body: { ...body, arrivedAt: clickAt, proposedNumber: adopted(queue)?.number ?? nextLocalNumber(queue) } };
    };
    const tentative = async () => {
      const flag = await this.notSent(sel.clientUuid);
      const queue = await this.localQueue();
      // Máy chủ đã có lượt này: số là số thật, không báo "(tạm)" hay "máy chủ chưa nhận". Mục cấp số vẫn gửi lại cùng UUID.
      const server = adopted(queue);
      if (server) return { item: server, created: true, tentative: false };
      const item = queue.find((i) => i.id === visitTmpId);
      if (!item) throw new Error('Không thấy lượt vừa cấp trong hàng chờ trên máy');
      return { item, created: true, tentative: true, ...flag };
    };

    if (!this.online) {
      await this.engine.enqueue([{ id: sel.clientUuid, kind: 'checkin', deps, payload: await offlinePayload() }]);
      void this.engine.run();
      return tentative();
    }
    await this.engine.enqueue([{ id: sel.clientUuid, kind: 'checkin', deps, payload: { visitTmpId, display, body } }]);
    const out = await this.engine.submit(sel.clientUuid, async () => ({ payload: await offlinePayload() }));
    if (out.kind === 'done') {
      const r = out.result as { item: QueueItem; created: boolean };
      return { item: r.item, created: r.created, tentative: false };
    }
    if (out.kind === 'rejected') {
      await this.engine.discard(sel.clientUuid);
      throw new RejectedError(out.error.message, out.error.status, out.error.code);
    }
    // Máy chủ chưa nhận ngay (mất mạng, lỗi tạm, mục trước chưa xong): bộ máy đã chuyển sang dạng ngoại tuyến (số tạm, giờ đến,
    // cùng UUID) trong lúc giữ khóa (OFF-8). Không ghi lại ở đây: lần ghi lại cũ đặt nextAt=0, gửi lại sớm sai thời gian chờ.
    return tentative();
  }

  // ------------------------------------------------------------------------------------------------ khám

  /** Gọi vào khám / tiếp tục khám. Mất mạng: mở bằng dữ liệu trên máy, ghi mục mở hồ sơ kèm giờ máy này. */
  async openVisit(item: LocalQueueItem): Promise<Opened> {
    const clickAt = iso(this.now());
    const { ops } = await this.opsFor(item.id);
    const pendingOpen = ops.find((o) => o.meta.kind === 'open' && !isTerminal(o.meta.status)) as Op<'open'> | undefined;
    const deps = ops.filter((o) => o.meta.kind === 'checkin' && !isTerminal(o.meta.status)).map((o) => o.id);
    const display: OpDisplay = { patientName: item.patientName, number: item.number };

    if (this.online && !pendingOpen) {
      const op: NewOp = { id: crypto.randomUUID(), kind: 'open', deps, payload: { visitId: item.id, display } };
      await this.engine.enqueue([op]);
      const out: Outcome = await this.engine.submit(op.id, (p) => ({ payload: { ...(p as Payloads['open']), openedAt: clickAt } }));
      if (out.kind === 'done') {
        // Mở có mạng: mốc mở lấy lúc nhận phản hồi (OFF-3), máy chủ đo bằng giờ của nó.
        return { context: out.result as VisitContext, openedAt: iso(this.now()), offline: false, allergiesKnown: true, historyLoaded: true, cccdKnown: true };
      }
      if (out.kind === 'rejected') {
        await this.engine.discard(op.id);
        throw new RejectedError(out.error.message, out.error.status, out.error.code);
      }
      // Máy chủ chưa nhận ngay (mất mạng, lỗi tạm, chờ mục trước): bộ máy đã chuyển mục sang dạng ngoại tuyến trong lúc giữ khóa
      // (OFF-8). Không ghi lại mục ở đây: lần ghi lại cũ đặt nextAt=0, làm mục vừa bị lỗi tạm gửi lại sớm sai thời gian chờ.
      return this.offlineOpen(item, clickAt, op.id);
    }
    if (pendingOpen) return this.offlineOpen(item, pendingOpen.body.payload.openedAt ?? clickAt, pendingOpen.id);
    const opId = crypto.randomUUID();
    await this.engine.enqueue([{ id: opId, kind: 'open', deps, payload: { visitId: item.id, openedAt: clickAt, display } }]);
    void this.engine.run();
    return this.offlineOpen(item, clickAt, opId);
  }

  private async offlineOpen(item: LocalQueueItem, openedAt: string, opId: string): Promise<Opened> {
    const flag = await this.notSent(opId);
    const cached = await this.cachedPatient(item.patientId);
    // Lớp dự phòng thứ hai (OFF-4): bộ đệm tra theo id trượt thì dựng lại từ mục "tạo bệnh nhân" còn trong hàng đợi trên máy.
    const queued = cached?.patient ? undefined : await this.queuedPatient(item.patientId);
    const known = cached?.patient ?? queued;
    const { user } = this.auth();
    const patient: PatientSummary = known ?? { id: item.patientId, fullName: item.patientName, ...(item.birthDate ? { birthDate: item.birthDate } : {}) };
    const context: VisitContext = {
      visit: { ...item, status: 'in-exam', doctorUserId: user.id, doctorName: user.name, calledAt: item.calledAt ?? openedAt },
      patient,
      allergies: cached?.allergies ?? [],
      history: cached?.history ?? [],
      previous: cached?.previous ?? [],
    };
    return { context, openedAt, offline: true, ...flag, allergiesKnown: cached?.allergies !== undefined, historyLoaded: cached?.history !== undefined, cccdKnown: !!known };
  }

  /**
   * Bản tóm tắt dựng lại từ mục "tạo bệnh nhân" còn trong hàng đợi trên máy: bệnh nhân do chính máy này tiếp đón thì những gì
   * nhân viên đã nhập (CCCD, ngày sinh, giới) vẫn nằm trong hàng đợi, kể cả khi lần tra bộ đệm theo id trượt (tải lại trang
   * giữa lúc id tạm đang được đổi sang id máy chủ). Chỉ đọc kho trên máy; không bao giờ đoán dữ liệu không có.
   */
  private async queuedPatient(patientId: string): Promise<PatientSummary | undefined> {
    const aliases = new Set(await this.aliases(patientId));
    const op = (await this.engine.ops()).find((o) => o.meta.kind === 'patient' && aliases.has((o as Op<'patient'>).body.payload.tmpId)) as Op<'patient'> | undefined;
    if (!op) return undefined;
    return { ...toPatientSummary(buildPatient(op.body.payload.input)), id: patientId };
  }

  /** Bản nháp mới nhất của lượt khám (có thể nằm dưới id tạm nếu mở lúc mất mạng rồi đã đồng bộ). */
  async latestDraft(visitId: string): Promise<Draft | undefined> {
    return (await this.store.latestDraft(await this.aliases(visitId)))?.draft;
  }

  /**
   * Ký đơn hoặc kết thúc khám.
   * - Mất mạng: dựng đơn từ dữ liệu trên máy (mã đơn theo giờ ký của máy này), ghi mục hoàn tất, mục ghi nhận in, đơn để in lại
   *   và xóa bản nháp trong CÙNG MỘT giao dịch, rồi mới in. Ghi lỗi thì không in (N1).
   * - Có mạng: gửi ngay; bị từ chối thì hiện tại chỗ như trước (bản nháp còn); gửi mà mất mạng thì chuyển sang ký khi mất mạng.
   */
  async complete(input: { visit: QueueItem; patient: PatientSummary; draft: Draft; withRx: boolean; allergiesKnown: boolean; acks: AckView[] }): Promise<SignOutcome> {
    const { visit, patient, draft, withRx, allergiesKnown, acks } = input;
    const { user, tenant } = this.auth();
    const signedAt = iso(this.now());
    const opId = draft.clientUuid;
    const base: CompleteRequest = toCompleteRequest(draft, withRx);
    const unknown = withRx && !allergiesKnown ? { allergiesUnknown: true } : {};
    const clientTimes = { openedAt: draft.openedAt ?? signedAt, signedAt };
    const deps = await this.visitDeps(visit.id);
    const display: OpDisplay = { patientName: patient.fullName, number: visit.number };

    const offlinePart = async () => {
      const rxTmpId = withRx ? newTmpId() : undefined;
      const followUp = parseNum(draft.followUpDays);
      const detail = rxTmpId
        ? localPrescriptionDetail({
            id: rxTmpId,
            encounterId: visit.id,
            code: await localPrescriptionCode(opId, signedAt),
            signedAt,
            signerName: user.name,
            patient,
            diagnoses: draft.diagnoses,
            lines: draft.lines.map(toLineInput),
            advice: draft.advice,
            followUpDays: followUp !== undefined && !Number.isNaN(followUp) ? followUp : undefined,
            acknowledgements: acks,
          })
        : undefined;
      const changes: Change[] = (await this.aliases(visit.id)).map((id) => ({ table: 'drafts' as const, id, delete: true as const }));
      if (rxTmpId && detail) {
        changes.push({ table: 'signed', id: rxTmpId, plain: { day: this.today() }, value: { detail, clinicName: tenant.name, completeOpId: opId } satisfies SignedOffline });
        changes.push(this.engine.newOpChange({ id: crypto.randomUUID(), kind: 'printed', deps: [opId], payload: { prescriptionId: rxTmpId, printedAt: signedAt, display: { ...display, code: detail.prescription.code } } }));
      }
      const payload: Payloads['complete'] = {
        visitId: visit.id,
        ...(rxTmpId ? { rxTmpId } : {}),
        body: { ...base, ...unknown, clientTimes },
        display: { ...display, ...(detail ? { code: detail.prescription.code } : {}) },
      };
      return { payload, changes, detail };
    };
    const printOffline = async (detail: PrescriptionDetail | undefined): Promise<SignOutcome> => {
      const flag = await this.notSent(opId);
      void this.engine.run();
      const printError = detail ? await this.print(detail, tenant.name, true).then(() => undefined, (e: Error) => e.message) : undefined;
      return { kind: 'offline', opId, ...flag, ...(detail ? { detail } : {}), ...(printError ? { printError } : {}) };
    };
    const notSaved: SignOutcome = { kind: 'failed', message: 'Không lưu được trên máy (bộ nhớ trình duyệt đầy hoặc bị chặn): CHƯA in. Bản nháp vẫn còn; giải phóng bộ nhớ rồi ký lại.' };

    const dateFenced: SignOutcome = { kind: 'failed', message: 'Máy chủ có thể đã ghi dở lượt khám này ở một ngày khác: CHƯA in để tránh đơn hai mã. Đã giữ trên máy, máy sẽ tự gửi lại; bấm lại khi máy chủ ổn.' };

    if (!this.online) {
      // Nhánh mất mạng thuần chịu CÙNG hàng rào ngày (A-1): mục đã tới máy chủ ở một ngày khác thì không chuyển, không in.
      if (await this.engine.dateFenceBlocks(opId, signedAt)) return dateFenced;
      const off = await offlinePart();
      try {
        await this.engine.enqueue([{ id: opId, kind: 'complete', deps, payload: off.payload }], off.changes);
      } catch {
        return notSaved;
      }
      return printOffline(off.detail);
    }

    const body: CompleteRequest = { ...base, ...unknown, ...(draft.openedOffline ? { clientTimes } : {}) };
    try {
      await this.engine.enqueue([{ id: opId, kind: 'complete', deps, payload: { visitId: visit.id, body, display } }]);
    } catch {
      return notSaved;
    }
    let promoted: Awaited<ReturnType<typeof offlinePart>> | undefined;
    const out = await this.engine.submit(opId, async () => {
      promoted = await offlinePart();
      return { payload: promoted.payload, changes: promoted.changes };
    });
    switch (out.kind) {
      case 'done': {
        const response = out.result as CompleteResponse;
        const detail = response.prescription ? { prescription: response.prescription, patient, diagnoses: response.visit.diagnoses, encounterId: visit.id } : undefined;
        return { kind: 'online', response, ...(detail ? { detail } : {}) };
      }
      // Máy chủ chưa nhận ngay (mất mạng, mục trước đang chờ, 503/429, 401, bị giữ): bộ máy đã thử chuyển sang ký khi mất mạng
      // trong lúc giữ khóa (OFF-8). Chuyển được (`offline`) thì in từ máy; không chuyển được thì KHÔNG in và báo rõ "CHƯA in".
      case 'offline':
        // `promoted` chắc chắn có khi bộ máy đã chuyển (nó gọi chính `offlinePart` ở trên để dựng payload và bản đơn).
        return printOffline(promoted?.detail);
      case 'rejected':
        await this.engine.discard(opId);
        if (out.status === 'rules') return { kind: 'rules', rejected: out.error.body as RulesRejected };
        return { kind: 'failed', message: out.error.message };
      case 'retrying':
        // Hàng rào ngày A-1 từ chối chuyển (mục đã tới máy chủ, khác ngày hoặc không đọc được giờ máy chủ): giữ nguyên dạng có mạng, vẫn tự gửi lại.
        return { kind: 'failed', message: 'Máy chủ đang lỗi và lượt khám này có thể đã ghi dở ở một ngày khác: CHƯA in để tránh đơn hai mã. Đã giữ trên máy, máy sẽ tự gửi lại; bấm lại khi máy chủ ổn.' };
      case 'held':
        return { kind: 'failed', message: 'Một thao tác trước đó của lượt khám này đang cần xử lý (xung đột hoặc lỗi): CHƯA in. Bản khám được giữ trên máy.' };
      case 'paused':
        return { kind: 'failed', message: 'Phiên đã hết hạn, chưa lưu được bản ký trên máy: CHƯA in. Đăng nhập lại rồi ký lại. Bản khám được giữ trên máy.' };
      case 'waiting':
        return { kind: 'failed', message: 'Chưa lưu được bản ký trên máy: CHƯA in. Đã giữ trên máy, máy sẽ tự gửi; bấm lại để in.' };
    }
  }

  /** In (lại) một đơn từ dữ liệu trên máy khi mất mạng: ghi mục ghi nhận in để máy chủ có dòng nhật ký khi có mạng (OFF-1). */
  async recordLocalPrint(prescriptionId: string, completeOpId?: string, display?: OpDisplay): Promise<void> {
    const ops = await this.engine.ops();
    const dep = completeOpId && ops.some((o) => o.id === completeOpId && !isTerminal(o.meta.status)) ? [completeOpId] : [];
    await this.engine.enqueue([{ id: crypto.randomUUID(), kind: 'printed', deps: dep, payload: { prescriptionId, printedAt: iso(this.now()), ...(display ? { display } : {}) } }]);
    void this.engine.run();
  }

  /**
   * In lại một đơn đã ký khi mất mạng mà máy chủ chưa nhận (đang chờ, xung đột, chờ xác nhận): in từ bản giữ trên máy, có nhãn
   * "ký khi mất mạng", rồi ghi mục ghi nhận in (mục này chờ mục hoàn tất như mọi lần in ngoại tuyến).
   */
  async reprintSigned(rxTmpId: string): Promise<void> {
    const signed = await this.signedOffline(rxTmpId);
    if (!signed) throw new Error('Máy này không còn giữ bản đơn đó để in lại');
    await this.print(signed.detail, signed.clinicName, true);
    await this.recordLocalPrint(rxTmpId, signed.completeOpId, { patientName: signed.detail.patient.fullName, code: signed.detail.prescription.code });
  }

  /** Đơn ký khi mất mạng (để in lại) và mục hoàn tất của nó. */
  async signedOffline(rxTmpId: string): Promise<SignedOffline | undefined> {
    return (await this.store.get<'signed', SignedOffline>('signed', rxTmpId))?.value;
  }

  /** Mục hàng đợi theo id (đã giải mã), để màn hình theo dõi trạng thái đồng bộ của nó. */
  async op(id: string): Promise<AnyOp | undefined> {
    return (await this.engine.ops()).find((o) => o.id === id);
  }
}

export { NEED_NETWORK };
