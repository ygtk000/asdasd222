import type { EngineContext, ModuleManifest, TimerId } from '../../shared/module';
import { chooseBan, choosePick, lockDelayMs } from './decide';
import { sendWithRetry } from './request';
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

interface KindState {
  actionId: number | null;
  /** Every championId we have successfully hovered on this action. */
  sent: Set<number>;
  lastSent: number;
  /** "actionId:championId" of a hover we gave up on; not retried from events. */
  gaveUp: string;
  hovering: boolean;
  locked: boolean;
  timer: TimerId | null;
  deadline: number;
}

const freshState = (): KindState => ({
  actionId: null,
  sent: new Set(),
  lastSent: 0,
  gaveUp: '',
  hovering: false,
  locked: false,
  timer: null,
  deadline: 0,
});

const actionOf = (kind: Kind, view: ChampSelectView): ActionView | null =>
  kind === 'pick' ? view.myPick : view.hasBanPhase ? view.myBan : null;

function start(ctx: EngineContext): () => void {
  const state: Record<Kind, KindState> = { pick: freshState(), ban: freshState() };
  const lists = new Map<string, Promise<Set<number> | null>>();
  let latest: ChampSelectView | null = null;
  let latestRaw: unknown = null;
  /** false once we know we left ChampSelect; unknown (null) is allowed. */
  let inSelect: boolean | null = null;
  let seq = 0; // bumped per evaluation: older async evaluations drop out
  let epoch = 0; // bumped on reset: everything in flight is void
  let warnedNoControls = false;

  const log = (level: 'info' | 'warn' | 'error', message: string): void =>
    ctx.log.add({ module: MODULE, level, message });

  const clearTimerOf = (kind: Kind): void => {
    const st = state[kind];
    if (st.timer !== null) ctx.clearTimer(st.timer);
    st.timer = null;
  };

  const resetAll = (): void => {
    epoch++;
    seq++;
    for (const k of KINDS) {
      clearTimerOf(k);
      state[k] = freshState();
    }
    lists.clear();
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

  const getList = (kind: Kind, phase: string): Promise<Set<number> | null> => {
    const key = `${kind}:${phase}`;
    const cached = lists.get(key);
    if (cached) return cached;
    const p = (async (): Promise<Set<number> | null> => {
      try {
        const http = ctx.http();
        if (!http) return null;
        const res = await http.get(LIST_PATH[kind]);
        if (res.status !== 200 || !Array.isArray(res.body)) throw new Error(`HTTP ${res.status}`);
        return new Set(res.body.filter((x): x is number => typeof x === 'number'));
      } catch (e) {
        lists.delete(key); // retry on a later event
        log(
          'warn',
          `${LABEL[kind]} listesi alınamadı: ${e instanceof Error ? e.message : String(e)}`,
        );
        return null;
      }
    })();
    lists.set(key, p);
    return p;
  };

  const decide = async (
    kind: Kind,
    view: ChampSelectView,
  ): Promise<{ championId: number; warnings: string[] } | null | undefined> => {
    const set = await getList(kind, view.phase);
    if (!set) return undefined; // unknown: do nothing
    const s = ctx.settings()[kind];
    const base = { view, role: view.myPosition, byRole: s.byRole, general: s.general };
    if (kind === 'pick') {
      return choosePick({ ...base, pickable: set, blind: !view.hasBanPhase });
    }
    const r = chooseBan({ ...base, bannable: set });
    return r ? { ...r, warnings: [] } : null;
  };

  const markManual = (kind: Kind): void => {
    clearTimerOf(kind);
    log('info', `${LABEL[kind]} elle değiştirildi, otomasyon bu işlem için durdu.`);
    ctx.controls?.markManual(kind);
  };

  const deadlineOf = (view: ChampSelectView): number =>
    view.isInfinite ? Infinity : ctx.now() + view.timeLeftMs;

  const hover = async (
    kind: Kind,
    actionId: number,
    championId: number,
    deadline: number,
    warnings: string[],
  ): Promise<boolean> => {
    const st = state[kind];
    const myEpoch = epoch;
    st.hovering = true;
    try {
      for (const w of warnings) log('warn', w);
      const res = await sendWithRetry(
        ctx,
        {
          method: 'PATCH',
          path: `/lol-champ-select/v1/session/actions/${actionId}`,
          body: { championId },
        },
        { deadline, alive: () => myEpoch === epoch },
      );
      if (myEpoch !== epoch) return false;
      if (res.ok) {
        st.sent.add(championId);
        st.lastSent = championId;
        log('info', `${LABEL[kind]} için şampiyon ${championId} seçildi.`);
        return true;
      }
      st.gaveUp = `${actionId}:${championId}`;
      log('error', `${LABEL[kind]} isteği başarısız: ${res.error ?? ''}`);
      return false;
    } finally {
      st.hovering = false;
    }
  };

  const fire = async (kind: Kind): Promise<void> => {
    const st = state[kind];
    st.timer = null;
    const view = latest;
    const myEpoch = epoch;
    if (!view || !active(kind)) return;
    const a = actionOf(kind, view);
    if (!a || a.completed || st.locked || st.actionId !== a.actionId) return;
    const target = await decide(kind, view);
    if (myEpoch !== epoch || st.locked || !active(kind)) return;
    if (target === undefined) return;
    if (!target) {
      log('warn', `${LABEL[kind]} için uygun şampiyon bulunamadı, kilitlenmedi.`);
      return;
    }
    if (a.championId !== 0 && !st.sent.has(a.championId) && a.championId !== target.championId) {
      markManual(kind);
      return;
    }
    const deadline = st.deadline;
    if (a.championId !== target.championId && st.lastSent !== target.championId) {
      if (st.hovering) return;
      const ok = await hover(kind, a.actionId, target.championId, deadline, target.warnings);
      if (!ok || myEpoch !== epoch) return;
    }
    if (st.locked) return;
    st.locked = true;
    const res = await sendWithRetry(
      ctx,
      { method: 'POST', path: `/lol-champ-select/v1/session/actions/${a.actionId}/complete` },
      { deadline, alive: () => myEpoch === epoch },
    );
    if (myEpoch !== epoch) return;
    if (res.ok) log('info', `${LABEL[kind]} kilitlendi.`);
    else log('error', `${LABEL[kind]} kilitleme isteği başarısız: ${res.error ?? ''}`);
  };

  const handle = async (kind: Kind, view: ChampSelectView, mySeq: number): Promise<void> => {
    const st = state[kind];
    clearTimerOf(kind);
    const a = actionOf(kind, view);
    if (!a) return;
    if (st.actionId !== a.actionId) {
      state[kind] = freshState();
      state[kind].actionId = a.actionId;
    }
    const cur = state[kind];
    if (a.completed || cur.locked || !active(kind)) return;

    const target = await decide(kind, view);
    if (mySeq !== seq) return;
    if (target === undefined) return;

    if (a.championId !== 0 && !cur.sent.has(a.championId)) {
      if (target && target.championId === a.championId) {
        cur.sent.add(a.championId);
        cur.lastSent = a.championId;
      } else {
        markManual(kind);
        return;
      }
    }

    if (a.inProgress && !view.isInfinite) {
      const delay = lockDelayMs({
        timeLeftMs: view.timeLeftMs,
        secondsBefore: ctx.settings()[kind].lockSecondsBefore,
      });
      if (delay !== null) {
        cur.deadline = deadlineOf(view);
        cur.timer = ctx.setTimer(() => void fire(kind), delay);
      }
    }

    if (
      target &&
      a.championId !== target.championId &&
      cur.lastSent !== target.championId &&
      cur.gaveUp !== `${a.actionId}:${target.championId}` &&
      !cur.hovering
    ) {
      await hover(kind, a.actionId, target.championId, deadlineOf(view), target.warnings);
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
