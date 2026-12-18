import type { EngineContext, ModuleManifest } from '../../shared/module';
import type { Role, RuneTemplate } from '../../storage/settings';
import { parseChampSelect } from '../champ-select/session';
import { selectTemplate, validateTemplate } from './templates';

const MODULE = 'runes';
const SESSION_RE = /^\/lol-champ-select\/v1\/session$/;
/** The only page this module may ever write. */
export const PAGE_NAME = '[App] Oto Rün';
const PAGES = '/lol-perks/v1/pages';
const INVENTORY = '/lol-perks/v1/inventory';
const STYLES = '/lol-perks/v1/styles';
const CURRENT = '/lol-perks/v1/currentpage';
const FULL_WARNING = 'Rün slotu dolu, bir sayfa silersen otomatik rün çalışır';
const RETRY_MS = 500;
const MAX_RETRIES = 2;

type Rec = Record<string, unknown>;
const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

function start(ctx: EngineContext): () => void {
  /** "championId:role" keys already handled in this selection. */
  let handled = new Set<string>();
  let inSelect: boolean | null = null;
  let epoch = 0;
  let stylesCache: Promise<unknown> | null = null;
  let warnedNoControls = false;

  const log = (level: 'info' | 'warn' | 'error', message: string): void =>
    ctx.log.add({ module: MODULE, level, message });

  const reset = (): void => {
    epoch++;
    handled = new Set();
  };

  const getStyles = (): Promise<unknown> => {
    if (stylesCache) return stylesCache;
    const p = (async (): Promise<unknown> => {
      try {
        const http = ctx.http();
        if (!http) throw new Error('İstemci bağlı değil');
        const res = await http.get(STYLES);
        if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
        return res.body;
      } catch (e) {
        stylesCache = null; // try again on a later event
        log('warn', `Rün stilleri alınamadı: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }
    })();
    stylesCache = p;
    return p;
  };

  /** Writes with at most MAX_RETRIES retries while the deadline allows. Returns the 2xx body. */
  const write = async (
    method: 'POST' | 'PUT',
    path: string,
    body: unknown,
    deadline: number,
    myEpoch: number,
  ): Promise<{ ok: true; body: unknown } | { ok: false }> => {
    let error = '';
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const http = ctx.http();
        if (!http) throw new Error('İstemci bağlı değil');
        const res = await http.request(method, path, body);
        if (res.status >= 200 && res.status < 300) return { ok: true, body: res.body };
        error = `HTTP ${res.status}`;
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      if (attempt === MAX_RETRIES || myEpoch !== epoch || ctx.now() + RETRY_MS >= deadline) break;
      await new Promise<void>((resolve) => {
        ctx.setTimer(resolve, RETRY_MS);
      });
      if (myEpoch !== epoch) break;
    }
    log('error', `Rün isteği başarısız (${method} ${path}): ${error}`);
    return { ok: false };
  };

  const apply = async (tpl: RuneTemplate, deadline: number, myEpoch: number): Promise<void> => {
    const http = ctx.http();
    if (!http) return;
    const pagesRes = await http.get(PAGES);
    if (myEpoch !== epoch) return;
    if (pagesRes.status !== 200 || !Array.isArray(pagesRes.body)) {
      log('warn', 'Rün sayfaları beklenmeyen biçimde, işlem yapılmadı.');
      return;
    }
    const ours = pagesRes.body.find((p): p is Rec => isRecord(p) && p.name === PAGE_NAME);
    const body = {
      name: PAGE_NAME,
      primaryStyleId: tpl.primaryStyleId,
      subStyleId: tpl.subStyleId,
      selectedPerkIds: tpl.perkIds,
      current: true,
    };

    let pageId: number;
    if (ours) {
      if (typeof ours.id !== 'number') {
        log('warn', 'Rün sayfası kimliği okunamadı, işlem yapılmadı.');
        return;
      }
      pageId = ours.id;
      const r = await write('PUT', `${PAGES}/${pageId}`, body, deadline, myEpoch);
      if (!r.ok || myEpoch !== epoch) return;
    } else {
      const inv = await http.get(INVENTORY);
      if (myEpoch !== epoch) return;
      if (
        inv.status !== 200 ||
        !isRecord(inv.body) ||
        typeof inv.body.canAddCustomPage !== 'boolean'
      ) {
        log('warn', 'Rün envanteri beklenmeyen biçimde, işlem yapılmadı.');
        return;
      }
      if (inv.body.canAddCustomPage !== true) {
        log('warn', FULL_WARNING);
        return;
      }
      const r = await write('POST', PAGES, body, deadline, myEpoch);
      if (!r.ok || myEpoch !== epoch) return;
      if (!isRecord(r.body) || typeof r.body.id !== 'number' || r.body.name !== PAGE_NAME) {
        log('warn', 'Oluşturulan rün sayfası okunamadı, aktif edilmedi.');
        return;
      }
      pageId = r.body.id;
    }
    const cur = await write('PUT', CURRENT, pageId, deadline, myEpoch);
    if (cur.ok && myEpoch === epoch) log('info', `Rün sayfası "${PAGE_NAME}" ayarlandı.`);
  };

  const evaluate = async (raw: unknown): Promise<void> => {
    const controls = ctx.controls;
    if (!controls) {
      if (!warnedNoControls) {
        warnedNoControls = true;
        log('warn', 'Kontroller hazır değil, rün modülü çalışmıyor.');
      }
      return;
    }
    if (inSelect === false) return;
    if (
      !ctx.settings().runes.enabled ||
      !controls.actionEnabled('runes') ||
      controls.isStopped() ||
      ctx.mode() !== 'summoners-rift'
    ) {
      return;
    }
    const view = parseChampSelect(raw);
    if (!view || view.phase === '' || !view.myPick) return;
    const pick = view.myPick;
    if (!pick.completed || pick.championId <= 0) return;
    const role: Role | '' = view.myPosition;
    const key = `${pick.championId}:${role}`;
    if (handled.has(key)) return;

    const tpl = selectTemplate(ctx.settings().runes.templates, pick.championId, role);
    if (!tpl) return;
    handled.add(key); // from here on: at most one attempt per champion+role
    const myEpoch = epoch;
    try {
      const styles = await getStyles();
      if (myEpoch !== epoch) return;
      const v = validateTemplate(tpl, styles);
      if (!v.ok) {
        log('warn', `Rün şablonu "${tpl.name}" geçersiz: ${v.reason}`);
        return;
      }
      const deadline = view.isInfinite ? Infinity : ctx.now() + view.timeLeftMs;
      await apply(tpl, deadline, myEpoch);
    } catch (e) {
      log('error', `Rün modülü hatası: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const offPhase = ctx.onPhase(({ from, to }) => {
    if (to === 'ChampSelect' && from !== 'ChampSelect') {
      reset();
      inSelect = true;
    } else if (from === 'ChampSelect' && to !== 'ChampSelect') {
      inSelect = false;
      reset();
    }
  });
  const offEvent = ctx.onEvent(SESSION_RE, (e) => {
    if (e.eventType === 'Delete') {
      reset();
      return;
    }
    void evaluate(e.data);
  });

  return () => {
    offPhase();
    offEvent();
    reset();
  };
}

export const runesModule: ModuleManifest = {
  id: MODULE,
  title: 'Otomatik Rün',
  start,
};
