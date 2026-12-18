import type { EngineContext, ModuleManifest, TimerId } from '../../shared/module';
import { chooseBan, choosePick, explainCandidates, lockDelayMs, remainingMs } from './decide';
import { logRequest, sendWithRetry } from './request';
import { parseChampSelect, type ActionView, type ChampSelectView } from './session';

const MODULE = 'champ-select';
const SESSION_RE = /^\/lol-champ-select\/v1\/session$/;
const SESSION_PATH = '/lol-champ-select/v1/session';
const LIST_PATH = {
  pick: '/lol-champ-select/v1/pickable-champion-ids',
  ban: '/lol-champ-select/v1/bannable-champion-ids',
} as const;

type Kind = 'pick' | 'ban';
const KINDS: Kind[] = ['pick', 'ban'];
const LABEL: Record<Kind, string> = { pick: 'Seçim', ban: 'Yasak' };

/** How long we wait before re-reading the session to verify a hover or a lock. */
const VERIFY_MS = 700;
/** A hover is tried once, plus one more attempt when the client did not reflect it. */
const MAX_HOVER_ATTEMPTS = 2;
/** One full alternatives-sequence plus one re-attempt per (action, phase). */
const COMPLETE_VERIFY_MS = 1_200;
const MAX_LOCK_SEQUENCES = 2;
const LOCK_RETRY_MS = 2_000;
const LOCK_RETRY_MIN_LEFT_MS = 3_000;
/** A cached candidate list older than this (or empty) is never used for a decision. */
const LIST_MAX_AGE_MS = 2_000;
/** A decision that found no target is re-evaluated this often (at most). */
const NO_TARGET_RETRY_MS = 2_000;
/** A lock that could not read the list is tried once more after this. */
const LIST_RETRY_MS = 1_000;

type HoverOutcome = 'confirmed' | 'unconfirmed' | 'failed';

interface KindState {
  actionId: number | null;
  /** Every championId we have successfully hovered on this action. */
  sent: Set<number>;
  lastSent: number;
  /** "actionId:championId" of a hover we gave up on; not retried from events. */
  gaveUp: string;
  /** Hover attempts that were accepted (2xx) but never showed up in the session. */
  unconfirmed: number;
  /** A hover we sent that is waiting to show up in the session. */
  pending: number | null;
  /** The running hover+verify sequence, if any. */
  flight: Promise<HoverOutcome> | null;
  /** Wakes the current verification wait early (an event confirmed it). */
  wake: (() => void) | null;
  /** Last response of our hover PATCH, for the diagnostics. */
  lastHover: { status?: number; body?: string };
  /** The client reported this action as completed. */
  sawCompleted: boolean;
  lastDecision: string;
  /** Last "no candidate" explanation that was logged (not repeated while unchanged). */
  lastExplain: string;
  /** A lock attempt that could not read the list was already re-scheduled once. */
  listRetried: boolean;
  lockAt: number;
  locked: boolean;
  /** The timer phase this state belongs to (state is per action AND phase). */
  phase: string;
  waitLogged: boolean;
  /** A lock sequence is running right now. */
  locking: boolean;
  /** Full lock sequences started on this (action, phase). */
  lockSeqs: number;
  timer: TimerId | null;
  deadline: number;
}

const freshState = (): KindState => ({
  actionId: null,
  sent: new Set(),
  lastSent: 0,
  gaveUp: '',
  unconfirmed: 0,
  pending: null,
  flight: null,
  wake: null,
  lastHover: {},
  sawCompleted: false,
  lastDecision: '',
  lastExplain: '',
  listRetried: false,
  lockAt: 0,
  locked: false,
  phase: '',
  waitLogged: false,
  locking: false,
  lockSeqs: 0,
  timer: null,
  deadline: 0,
});

const describeAction = (kind: Kind, a: ActionView | undefined): string =>
  a
    ? `{id=${a.actionId}, tür=${kind}, devam=${a.inProgress}, tamam=${a.completed}, şampiyon=${a.championId}}`
    : '{yok}';

/** Does the client's session show our hover (and, for picks, the pick intent)? */
const reflectsHover = (
  kind: Kind,
  view: ChampSelectView,
  actionId: number,
  championId: number,
): boolean =>
  view.actions.find((x) => x.actionId === actionId)?.championId === championId &&
  (kind === 'ban' || view.myPickIntent === championId);

const actionOf = (kind: Kind, view: ChampSelectView): ActionView | null =>
  kind === 'pick' ? view.myPick : view.hasBanPhase ? view.myBan : null;

/** Bans only act in BAN_PICK; picks lock in BAN_PICK (or FINALIZATION), hover any time. */
const lockPhaseOk = (kind: Kind, phase: string): boolean =>
  kind === 'ban' ? phase === 'BAN_PICK' : phase === 'BAN_PICK' || phase === 'FINALIZATION';

function start(ctx: EngineContext): () => void {
  const state: Record<Kind, KindState> = { pick: freshState(), ban: freshState() };
  interface ListCache {
    set: Set<number> | null;
    at: number;
    phase: string;
    flight: Promise<Set<number> | null> | null;
    failLogged: boolean;
  }
  const freshCache = (): ListCache => ({
    set: null,
    at: 0,
    phase: '',
    flight: null,
    failLogged: false,
  });
  const lists: Record<Kind, ListCache> = { pick: freshCache(), ban: freshCache() };
  const retryTimers: Record<Kind, TimerId | null> = { pick: null, ban: null };
  let latest: ChampSelectView | null = null;
  let latestRaw: unknown = null;
  /** false once we know we left ChampSelect; unknown (null) is allowed. */
  let inSelect: boolean | null = null;
  let seq = 0; // bumped per evaluation: older async evaluations drop out
  let epoch = 0; // bumped on reset: everything in flight is void
  let warnedNoControls = false;
  const phaseNow = (): string | undefined => latest?.phase;

  const log = (level: 'info' | 'warn' | 'error', message: string): void =>
    ctx.log.add({ module: MODULE, level, message });

  const clearTimerOf = (kind: Kind): void => {
    const st = state[kind];
    if (st.timer !== null) ctx.clearTimer(st.timer);
    st.timer = null;
  };

  const clearRetry = (kind: Kind): void => {
    if (retryTimers[kind] !== null) ctx.clearTimer(retryTimers[kind]);
    retryTimers[kind] = null;
  };

  const resetAll = (): void => {
    epoch++;
    seq++;
    for (const k of KINDS) {
      clearTimerOf(k);
      clearRetry(k);
      state[k].wake?.(); // drop any verification wait (its timer too)
      state[k] = freshState();
    }
    lists.pick = freshCache();
    lists.ban = freshCache();
    latest = null;
    latestRaw = null;
  };

  const active = (kind: Kind): boolean => {
    const c = ctx.controls;
    if (!c) return false;
    return (
      inSelect !== false &&
      ctx.settings()[kind].enabled &&
      c.actionEnabled(kind) &&
      !c.isManual(kind) &&
      !c.isStopped() &&
      ctx.mode() === 'summoners-rift'
    );
  };

  /** One GET of the list; a single request per kind is ever in flight. */
  const fetchList = (kind: Kind, phase: string): Promise<Set<number> | null> => {
    const c = lists[kind];
    if (c.flight) return c.flight;
    const myEpoch = epoch;
    const run = async (): Promise<Set<number> | null> => {
      try {
        const http = ctx.http();
        if (!http) return null;
        const res = await http.get(LIST_PATH[kind]);
        logRequest(ctx, 'GET', LIST_PATH[kind], res, phase);
        if (res.status !== 200 || !Array.isArray(res.body)) throw new Error(`HTTP ${res.status}`);
        const set = new Set(res.body.filter((x): x is number => typeof x === 'number'));
        if (myEpoch === epoch) {
          c.set = set;
          c.at = ctx.now();
          c.phase = phase;
          c.failLogged = false;
        }
        return set;
      } catch (e) {
        if (myEpoch === epoch && !c.failLogged) {
          c.failLogged = true;
          log(
            'warn',
            `${LABEL[kind]} listesi alınamadı: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
        return null;
      }
    };
    const p: Promise<Set<number> | null> = run().finally(() => {
      if (c.flight === p) c.flight = null;
    });
    c.flight = p;
    return p;
  };

  /**
   * The list for a decision. A cached copy is reused only when it is non-empty, from this
   * phase and at most LIST_MAX_AGE_MS old; `force` (lock time) always fetches.
   */
  const getList = (kind: Kind, phase: string, force: boolean): Promise<Set<number> | null> => {
    const c = lists[kind];
    const usable =
      c.set !== null && c.set.size > 0 && c.phase === phase && ctx.now() - c.at <= LIST_MAX_AGE_MS;
    if (!force && usable) return Promise.resolve(c.set);
    return fetchList(kind, phase);
  };

  interface Decision {
    target: { championId: number; warnings: string[] } | null;
    listSize: number;
  }

  /** `undefined`: the list is unknown (fetch failed), do nothing. */
  const decide = async (
    kind: Kind,
    view: ChampSelectView,
    force: boolean,
  ): Promise<Decision | undefined> => {
    const set = await getList(kind, view.phase, force);
    if (!set) return undefined;
    const s = ctx.settings()[kind];
    const base = { view, role: view.myPosition, byRole: s.byRole, general: s.general };
    const blind = !view.hasBanPhase;
    let target: Decision['target'];
    if (kind === 'pick') {
      target = choosePick({ ...base, pickable: set, blind });
    } else {
      const r = chooseBan({ ...base, bannable: set });
      target = r ? { ...r, warnings: [] } : null;
    }
    if (!target) {
      const line = explainCandidates({ ...base, kind, allowed: set, blind });
      const st = state[kind];
      if (st.lastExplain !== line) {
        st.lastExplain = line;
        log('warn', line);
      }
    }
    return { target, listSize: set.size };
  };

  const markManual = (kind: Kind, view: ChampSelectView, shown: number): void => {
    clearTimerOf(kind);
    log(
      'info',
      `tanı: elle değişiklik kanıtı: istemcide şampiyon=${shown}, ` +
        `bizim gönderdiklerimiz=[${[...state[kind].sent].join(',')}], ` +
        `intent=${kind === 'pick' ? view.myPickIntent : '-'}`,
    );
    log('info', `${LABEL[kind]} elle değiştirildi, otomasyon bu işlem için durdu.`);
    ctx.controls?.markManual(kind);
  };

  const deadlineOf = (view: ChampSelectView): number =>
    view.isInfinite ? Infinity : ctx.now() + remainingMs(view, ctx.now());

  /** Re-reads the session (logged); null when it cannot be read or parsed. */
  const readSession = async (): Promise<ChampSelectView | null> => {
    try {
      const http = ctx.http();
      if (!http) return null;
      const res = await http.get(SESSION_PATH);
      logRequest(ctx, 'GET', SESSION_PATH, res, phaseNow());
      return res.status === 200 ? parseChampSelect(res.body) : null;
    } catch (e) {
      logRequest(
        ctx,
        'GET',
        SESSION_PATH,
        { error: e instanceof Error ? e.message : String(e) },
        phaseNow(),
      );
      return null;
    }
  };

  /** Waits `ms`; `st.wake()` ends the wait early. */
  const wait = (st: KindState, ms: number): Promise<void> =>
    new Promise<void>((resolve) => {
      const id = ctx.setTimer(() => {
        st.wake = null;
        resolve();
      }, ms);
      st.wake = () => {
        ctx.clearTimer(id);
        st.wake = null;
        resolve();
      };
    });

  const confirmHover = (kind: Kind, st: KindState, championId: number): void => {
    st.lastSent = championId;
    st.pending = null;
    log('info', `${LABEL[kind]} için şampiyon ${championId} istemcide doğrulandı.`);
  };

  /** One hover PATCH. Success (2xx) is NOT trusted: the hover stays `pending`. */
  const hoverOnce = async (
    kind: Kind,
    st: KindState,
    actionId: number,
    championId: number,
    deadline: number,
    warnings: string[],
    myEpoch: number,
  ): Promise<boolean> => {
    for (const w of warnings) log('warn', w);
    const res = await sendWithRetry(
      ctx,
      {
        method: 'PATCH',
        path: `/lol-champ-select/v1/session/actions/${actionId}`,
        body: { championId },
      },
      { deadline, alive: () => myEpoch === epoch, phase: phaseNow() },
    );
    if (myEpoch !== epoch) return false;
    if (res.ok) st.sent.add(championId); // shared across phases of the action
    if (state[kind] !== st) return false;
    st.lastHover = { status: res.status, body: res.bodySnippet };
    if (res.ok) {
      st.pending = championId;
      log(
        'info',
        `${LABEL[kind]} için şampiyon ${championId} seçildi, istemci doğrulaması bekleniyor.`,
      );
      return true;
    }
    st.gaveUp = `${actionId}:${championId}`;
    log('error', `${LABEL[kind]} isteği başarısız: ${res.error ?? ''}`);
    return false;
  };

  /** After a 2xx hover: did the client really apply it? */
  const verifyHover = async (
    kind: Kind,
    st: KindState,
    actionId: number,
    championId: number,
    myEpoch: number,
  ): Promise<boolean> => {
    const stale = (): boolean => myEpoch !== epoch || state[kind] !== st;
    await wait(st, VERIFY_MS);
    if (stale() || !active(kind)) return false;
    if (st.lastSent === championId) return true; // an event already confirmed it
    const view = await readSession();
    if (stale() || !active(kind)) return false;
    if (st.lastSent === championId) return true;
    if (view && reflectsHover(kind, view, actionId, championId)) {
      confirmHover(kind, st, championId);
      return true;
    }
    st.unconfirmed++;
    st.pending = null;
    const a = view?.actions.find((x) => x.actionId === actionId);
    const again = st.unconfirmed < MAX_HOVER_ATTEMPTS;
    if (!again) st.gaveUp = `${actionId}:${championId}`;
    log(
      'warn',
      `${LABEL[kind]} hover doğrulanamadı: PATCH yanıtı HTTP ${st.lastHover.status ?? '?'} ` +
        `gövde: ${st.lastHover.body || '(boş)'}; istemcide şampiyon=${a?.championId ?? 'okunamadı'}` +
        `${kind === 'pick' ? ` niyet=${view?.myPickIntent ?? 'okunamadı'}` : ''} ` +
        `(gönderilen ${championId}); ${again ? 'bir kez daha denenecek' : 'tekrar denenmeyecek'}.`,
    );
    return false;
  };

  /** Hover, verify, and (once) re-hover. Resolves when settled; never throws. */
  const hoverFlow = (
    kind: Kind,
    st: KindState,
    actionId: number,
    championId: number,
    deadline: number,
    warnings: string[],
  ): Promise<HoverOutcome> => {
    const myEpoch = epoch;
    const run = async (): Promise<HoverOutcome> => {
      let first = true;
      for (;;) {
        if (st.lastSent === championId) return 'confirmed';
        if (st.unconfirmed >= MAX_HOVER_ATTEMPTS) return 'unconfirmed';
        if (!first && (!active(kind) || st.locked || ctx.now() >= deadline)) return 'unconfirmed';
        const sent = await hoverOnce(
          kind,
          st,
          actionId,
          championId,
          deadline,
          first ? warnings : [],
          myEpoch,
        );
        first = false;
        if (!sent) return 'failed';
        if (await verifyHover(kind, st, actionId, championId, myEpoch)) return 'confirmed';
        if (myEpoch !== epoch || state[kind] !== st) return 'failed';
      }
    };
    const p: Promise<HoverOutcome> = run()
      .catch((e: unknown): HoverOutcome => {
        log('warn', `${LABEL[kind]} hover hatası: ${e instanceof Error ? e.message : String(e)}`);
        return 'failed';
      })
      .finally(() => {
        if (st.flight === p) st.flight = null;
      });
    st.flight = p;
    return p;
  };

  const fire = async (kind: Kind): Promise<void> => {
    const st = state[kind];
    st.timer = null;
    const myEpoch = epoch;
    const stale = (): boolean => myEpoch !== epoch || state[kind] !== st;
    if (!latest || !active(kind)) return;
    const a0 = actionOf(kind, latest);
    if (!a0 || a0.completed || st.locked || st.locking || st.actionId !== a0.actionId) return;
    if (st.lockSeqs >= MAX_LOCK_SEQUENCES) return;
    if (st.lockSeqs > 0 && st.deadline - ctx.now() < LOCK_RETRY_MIN_LEFT_MS) return;
    st.locking = true;
    try {
      await lockNow(kind, st, a0, myEpoch, stale);
    } finally {
      st.locking = false;
    }
  };

  /** The client holds a champion that neither we nor our current target explain. */
  const isForeign = (st: KindState, shown: number, target: number | null): boolean =>
    shown !== 0 &&
    !st.sent.has(shown) &&
    shown !== st.lastSent &&
    shown !== st.pending &&
    shown !== target;

  const lockNow = async (
    kind: Kind,
    st: KindState,
    a0: ActionView,
    myEpoch: number,
    stale: () => boolean,
  ): Promise<void> => {
    if (st.flight) {
      await st.flight;
      if (stale() || st.locked || !active(kind)) return;
    }
    // Lock time: trust the client's current state, not the last event.
    const fresh = await readSession();
    if (stale() || st.locked || !active(kind)) return;
    const view = fresh ?? latest;
    if (!view) return;
    const a = view.actions.find((x) => x.actionId === a0.actionId) ?? a0;
    log(
      'info',
      `tanı: ${LABEL[kind]} kilit anı, ${fresh ? 'taze' : 'okunamadı, son olaydan'} durum: ` +
        `faz=${view.phase} kalanMs=${view.timeLeftMs} ` +
        `gerçekKalanMs=${Math.round(remainingMs(view, ctx.now()))} eylem=${describeAction(kind, a)}`,
    );
    if (a.completed) {
      st.locked = true;
      log(
        'info',
        `tanı: ${LABEL[kind]} eylemi istemcide zaten tamamlanmış, istek gönderilmedi. faz=${view.phase}`,
      );
      return;
    }
    if (!lockPhaseOk(kind, view.phase)) {
      log('info', `tanı: ${LABEL[kind]} kilit atlandı, bu fazda kilitlenemez (faz=${view.phase}).`);
      return;
    }
    if (!a.inProgress) {
      log(
        'warn',
        `${LABEL[kind]} sırası henüz/artık bizde değil, kilitlenmedi. (faz=${view.phase})`,
      );
      return;
    }
    // Always a fresh list right before the lock decision.
    const decision = await decide(kind, view, true);
    if (stale() || st.locked || !active(kind)) return;
    if (decision === undefined) {
      const left = st.deadline - ctx.now();
      if (!st.listRetried && left > LIST_RETRY_MS + 1_500) {
        st.listRetried = true;
        st.timer = ctx.setTimer(() => void fire(kind), LIST_RETRY_MS);
      }
      return;
    }
    const target = decision.target;
    if (!target) {
      log('warn', `${LABEL[kind]} için uygun şampiyon bulunamadı, kilitlenmedi.`);
      return;
    }
    if (isForeign(st, a.championId, target.championId)) {
      markManual(kind, view, a.championId);
      return;
    }
    const deadline = st.deadline;
    const id = target.championId;
    const hovered = a.championId === id || st.lastSent === id;
    if (!hovered && st.unconfirmed < MAX_HOVER_ATTEMPTS && st.gaveUp !== `${a.actionId}:${id}`) {
      const outcome = await hoverFlow(kind, st, a.actionId, id, deadline, target.warnings);
      if (stale() || !active(kind)) return;
      if (outcome === 'failed') return;
    }
    if (st.locked) return;
    st.lockSeqs++;

    const path = `/lol-champ-select/v1/session/actions/${a.actionId}`;
    const steps: {
      name: string;
      method: 'POST' | 'PATCH';
      path: string;
      body?: unknown;
      verifyMs: number;
    }[] = [
      {
        name: 'PATCH completed:true',
        method: 'PATCH',
        path,
        body: { championId: id, completed: true },
        verifyMs: VERIFY_MS,
      },
      {
        name: 'POST /complete',
        method: 'POST',
        path: `${path}/complete`,
        verifyMs: COMPLETE_VERIFY_MS,
      },
      {
        name: 'POST /complete (tam eylem gövdesi)',
        method: 'POST',
        path: `${path}/complete`,
        body: { ...(view.rawActions[a.actionId] ?? {}), championId: id, completed: true },
        verifyMs: VERIFY_MS,
      },
    ];
    let tried = 0;
    for (const step of steps) {
      if (tried > 0 && ctx.now() + step.verifyMs >= deadline) {
        log(
          'warn',
          `tanı: ${LABEL[kind]} kalan süre alternatif yöntem için yetmiyor, denenmedi. faz=${view.phase}`,
        );
        break;
      }
      tried++;
      const res = await sendWithRetry(
        ctx,
        { method: step.method, path: step.path, body: step.body },
        { deadline, alive: () => myEpoch === epoch, phase: view.phase },
      );
      if (stale()) return;
      if (!res.ok) {
        log(
          'error',
          `${LABEL[kind]} kilitleme isteği başarısız (${step.name}): ${res.error ?? ''}`,
        );
        continue;
      }
      if (!st.sawCompleted) {
        await wait(st, step.verifyMs);
        if (stale()) return;
      }
      let done = st.sawCompleted;
      let seen: ActionView | undefined;
      if (!done) {
        const after = await readSession();
        if (stale()) return;
        seen = after?.actions.find((x) => x.actionId === a.actionId);
        done = seen?.completed === true || st.sawCompleted;
      }
      if (done) {
        st.locked = true;
        log('info', `${LABEL[kind]} kilitlendi.`);
        return;
      }
      log(
        'warn',
        `${LABEL[kind]} kilitleme doğrulanamadı (${step.name}, HTTP ${res.status ?? '?'}, faz=${view.phase}): ` +
          `istemcideki eylem=${describeAction(kind, seen)}`,
      );
    }
    if (
      st.lockSeqs < MAX_LOCK_SEQUENCES &&
      deadline - ctx.now() - LOCK_RETRY_MS >= LOCK_RETRY_MIN_LEFT_MS
    ) {
      log(
        'warn',
        `tanı: ${LABEL[kind]} kilitlenemedi (faz=${view.phase}), ${LOCK_RETRY_MS} ms sonra bir kez daha denenecek.`,
      );
      st.timer = ctx.setTimer(() => void fire(kind), LOCK_RETRY_MS);
      return;
    }
    log(
      'error',
      `${LABEL[kind]} kilitlenemedi: denenen yöntemlerin hiçbiri istemcide doğrulanmadı. (faz=${view.phase})`,
    );
  };

  const handle = async (kind: Kind, view: ChampSelectView, mySeq: number): Promise<void> => {
    clearTimerOf(kind);
    const a = actionOf(kind, view);
    if (!a) return;
    let cur = state[kind];
    if (cur.actionId !== a.actionId || cur.phase !== view.phase) {
      // Per-attempt state belongs to one (action, phase); what we sent stays known.
      const next = freshState();
      next.actionId = a.actionId;
      next.phase = view.phase;
      if (cur.actionId === a.actionId) {
        next.sent = cur.sent;
        next.sawCompleted = cur.sawCompleted;
      }
      cur.wake?.();
      state[kind] = next;
      cur = next;
    }
    if (a.completed) cur.sawCompleted = true;
    if (a.completed || cur.locked || !active(kind)) return;

    // A ban can only be hovered or locked while it is in progress in BAN_PICK.
    if (kind === 'ban' && !(view.phase === 'BAN_PICK' && a.inProgress)) {
      if (!cur.waitLogged) {
        cur.waitLogged = true;
        log('info', `tanı: yasak sırası bekleniyor (faz=${view.phase})`);
      }
      return;
    }

    // The client now shows the hover we sent: confirm it without waiting for the re-read.
    if (cur.pending !== null && reflectsHover(kind, view, a.actionId, cur.pending)) {
      confirmHover(kind, cur, cur.pending);
      cur.flight = null;
      cur.wake?.();
    }

    const decision = await decide(kind, view, false);
    if (mySeq !== seq) return;
    if (decision === undefined) return;
    const { target, listSize } = decision;

    // No target yet (e.g. the client had not filled the list): look again shortly.
    clearRetry(kind);
    if (!target) {
      retryTimers[kind] = ctx.setTimer(() => {
        retryTimers[kind] = null;
        if (latestRaw !== null && inSelect !== false) void evaluate(latestRaw);
      }, NO_TARGET_RETRY_MS);
    }

    if (isForeign(cur, a.championId, target?.championId ?? null)) {
      markManual(kind, view, a.championId);
      return;
    }
    if (a.championId !== 0 && !cur.sent.has(a.championId) && target?.championId === a.championId) {
      cur.sent.add(a.championId);
      cur.lastSent = a.championId;
    }

    const lead = ctx.settings()[kind].lockSecondsBefore * 1000;
    const left = remainingMs(view, ctx.now());
    let delay: number | null = null;
    if (
      a.inProgress &&
      !view.isInfinite &&
      lockPhaseOk(kind, view.phase) &&
      !cur.locking &&
      cur.lockSeqs < MAX_LOCK_SEQUENCES
    ) {
      delay = lockDelayMs({ timeLeftMs: left, secondsBefore: lead / 1000 });
      if (delay !== null) {
        cur.deadline = deadlineOf(view);
        cur.timer = ctx.setTimer(() => void fire(kind), delay);
      }
    }
    const lockAt = delay === null ? 0 : ctx.now() + delay;
    const short = delay !== null && left <= lead;
    const sig = [
      view.phase,
      a.actionId,
      a.inProgress,
      a.completed,
      a.championId,
      target ? target.championId : 'yok',
      listSize,
      delay !== null,
      short,
    ].join('|');
    if (sig !== cur.lastDecision) {
      cur.lastDecision = sig;
      cur.lockAt = lockAt;
      log(
        'info',
        `tanı: ${LABEL[kind]} karar: faz=${view.phase} kalanMs=${view.timeLeftMs} ` +
          `gerçekKalanMs=${Math.round(left)} ` +
          `eylem=${describeAction(kind, a)} hedef=${target ? target.championId : 'yok'} ` +
          `${kind === 'ban' ? 'bannable' : 'pickable'}=${listSize} ` +
          `kilitGecikmeMs=${delay === null ? 'yok' : Math.round(delay)} ` +
          `kilitZamanı=${lockAt === 0 ? 'yok' : new Date(lockAt).toISOString()}`,
      );
      if (short) {
        log(
          'info',
          `${LABEL[kind]}: kalan süre kısa, yarısında kilitlenecek (kalan ${Math.round(left)} ms ≤ ${lead} ms).`,
        );
      }
    } else if (lockAt !== 0 && Math.abs(lockAt - cur.lockAt) > 2_000) {
      cur.lockAt = lockAt;
      log(
        'info',
        `tanı: ${LABEL[kind]} kilit zamanı değişti: faz=${view.phase} kilitGecikmeMs=${Math.round(delay ?? 0)} ` +
          `kilitZamanı=${new Date(lockAt).toISOString()} kalanMs=${view.timeLeftMs} gerçekKalanMs=${Math.round(left)}`,
      );
    }

    // Pick intent works any time; a ban only gets here while in progress in BAN_PICK.
    if (
      target &&
      a.championId !== target.championId &&
      cur.lastSent !== target.championId &&
      cur.gaveUp !== `${a.actionId}:${target.championId}` &&
      cur.flight === null &&
      cur.unconfirmed < MAX_HOVER_ATTEMPTS
    ) {
      void hoverFlow(kind, cur, a.actionId, target.championId, deadlineOf(view), target.warnings);
    }
  };

  const evaluate = async (raw: unknown): Promise<void> => {
    if (!ctx.controls) {
      if (!warnedNoControls) {
        warnedNoControls = true;
        log('warn', 'Kontroller hazır değil, şampiyon seçimi modülü çalışmıyor.');
      }
      return;
    }
    const view = parseChampSelect(raw);
    if (!view) {
      log('warn', 'Şampiyon seçimi oturumu çözümlenemedi, işlem yapılmadı.');
      return;
    }
    latest = view;
    latestRaw = raw;
    const mySeq = ++seq;
    for (const kind of KINDS) {
      if (mySeq !== seq) return;
      await handle(kind, view, mySeq);
    }
  };

  const sync = async (): Promise<void> => {
    const myEpoch = epoch;
    try {
      const http = ctx.http();
      if (!http) return;
      const res = await http.get(SESSION_PATH);
      logRequest(ctx, 'GET', SESSION_PATH, res, phaseNow());
      if (myEpoch !== epoch || res.status !== 200) return;
      await evaluate(res.body);
    } catch (e) {
      log('warn', `Oturum senkronu başarısız: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const offPhase = ctx.onPhase(({ from, to }) => {
    if (to === 'ChampSelect' && from !== 'ChampSelect') {
      resetAll();
      inSelect = true;
      void sync();
    } else if (from === 'ChampSelect' && to !== 'ChampSelect') {
      inSelect = false;
      resetAll();
    }
  });

  const offEvent = ctx.onEvent(SESSION_RE, (e) => {
    if (e.eventType === 'Delete') {
      resetAll();
      return;
    }
    if (inSelect === false) return;
    void evaluate(e.data);
  });

  const offControls = ctx.controls?.onChange(() => {
    if (latestRaw !== null && inSelect !== false) void evaluate(latestRaw);
  });

  return () => {
    offPhase();
    offEvent();
    offControls?.();
    resetAll();
  };
}

export const championSelectModule: ModuleManifest = {
  id: MODULE,
  title: 'Şampiyon Seçimi',
  start,
};
