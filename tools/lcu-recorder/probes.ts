import type { HttpResponse, LcuHttp } from '../../src/main/core/lcu/types';

export class ConfirmationRequired extends Error {
  constructor(message = 'Bu deneme istemciye yazar; confirmed: true gerekir.') {
    super(message);
    this.name = 'ConfirmationRequired';
  }
}

export interface ProbeStep {
  name: string;
  status: number;
  note?: string;
}

export interface ProbeReport {
  probe: string;
  steps: ProbeStep[];
}

const PAGES = '/lol-perks/v1/pages';
const PROBE_NAMES: ReadonlySet<string> = new Set(['[App] Probe', '[App] Probe 2']);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

async function attempt(
  run: () => Promise<HttpResponse>,
): Promise<{ status: number; body: unknown; error?: string }> {
  try {
    const res = await run();
    return { status: res.status, body: res.body };
  } catch (err) {
    return { status: 0, body: null, error: err instanceof Error ? err.message : String(err) };
  }
}

function step(name: string, r: { status: number; error?: string }, note?: string): ProbeStep {
  const text = [note, r.error === undefined ? undefined : `error: ${r.error}`]
    .filter((s): s is string => s !== undefined)
    .join('; ');
  return text === '' ? { name, status: r.status } : { name, status: r.status, note: text };
}

/**
 * Rün sayfası yazma denemesi. Yalnızca kendi oluşturduğu `[App] Probe` /
 * `[App] Probe 2` adlı sayfalara dokunur; kullanıcının başka hiçbir sayfasına
 * PUT/POST/DELETE atmaz. Alan adları doğrulanmamıştır; beklenmedik yanıt çökertmez.
 */
export async function probeRunePage(
  http: LcuHttp,
  opts: { confirmed: boolean },
): Promise<ProbeReport> {
  if (!opts.confirmed) throw new ConfirmationRequired();
  const steps: ProbeStep[] = [];
  const report: ProbeReport = { probe: 'rune-page', steps };

  const current = await attempt(() => http.get('/lol-perks/v1/currentpage'));
  if (current.status !== 200 || !isObj(current.body)) {
    steps.push(step('read-current', current, 'currentpage okunamadı veya beklenmedik şekil'));
    return report;
  }
  steps.push(step('read-current', current));
  const cur = current.body;

  const pagesRes = await attempt(() => http.get(PAGES));
  const pages = Array.isArray(pagesRes.body) ? pagesRes.body.filter(isObj) : [];
  steps.push(step('list-pages', pagesRes));
  const userIds = new Set<unknown>(
    pages.filter((p) => !PROBE_NAMES.has(String(p.name))).map((p) => p.id),
  );
  userIds.add(cur.id);

  // Çökmüş önceki çalışmadan kalan, tam adı eşleşen sayfalar.
  for (const p of pages) {
    if (typeof p.name === 'string' && PROBE_NAMES.has(p.name) && typeof p.id === 'number') {
      if (userIds.has(p.id)) continue;
      const del = await attempt(() => http.request('DELETE', `${PAGES}/${p.id as number}`));
      steps.push(step('cleanup-leftover', del, `id ${p.id as number}`));
    }
  }

  const copy: Obj = {
    name: '[App] Probe',
    primaryStyleId: cur.primaryStyleId,
    subStyleId: cur.subStyleId,
    selectedPerkIds: cur.selectedPerkIds,
    current: false,
  };
  const created = await attempt(() => http.request('POST', PAGES, copy));
  const newId = isObj(created.body) ? created.body.id : undefined;
  if (created.status < 200 || created.status >= 300 || typeof newId !== 'number') {
    steps.push(step('create', created, 'created:false (sayfa oluşturulamadı veya id yok)'));
    return report;
  }
  if (userIds.has(newId)) {
    steps.push(
      step(
        'create',
        created,
        'created:false (dönen id kullanıcı sayfasıyla çakışıyor, durduruldu)',
      ),
    );
    return report;
  }
  steps.push(step('create', created, `created:true id ${newId}`));

  try {
    const updated = await attempt(() =>
      http.request('PUT', `${PAGES}/${newId}`, { ...copy, id: newId, name: '[App] Probe 2' }),
    );
    steps.push(step('update', updated));
  } finally {
    const del = await attempt(() => http.request('DELETE', `${PAGES}/${newId}`));
    steps.push(step('delete', del));
  }
  return report;
}

/** Sırası gelen aksiyona yalnızca `{ championId }` ile hover yapar; asla kilitlemez. */
export async function probeHover(
  http: LcuHttp,
  opts: { confirmed: boolean; championId: number },
): Promise<ProbeReport> {
  if (!opts.confirmed) throw new ConfirmationRequired();
  const steps: ProbeStep[] = [];
  const report: ProbeReport = { probe: 'hover', steps };

  const session = await attempt(() => http.get('/lol-champ-select/v1/session'));
  steps.push(step('read-session', session));
  if (session.status !== 200 || !isObj(session.body)) {
    steps.push({ name: 'hover', status: 0, note: 'no-action-in-progress' });
    return report;
  }
  const cell = session.body.localPlayerCellId;
  const groups = Array.isArray(session.body.actions) ? session.body.actions : [];
  const action = groups
    .flatMap((g) => (Array.isArray(g) ? g : []))
    .filter(isObj)
    .find((a) => a.actorCellId === cell && a.isInProgress === true && typeof a.id === 'number');
  if (action === undefined) {
    steps.push({ name: 'hover', status: 0, note: 'no-action-in-progress' });
    return report;
  }
  const res = await attempt(() =>
    http.request('PATCH', `/lol-champ-select/v1/session/actions/${action.id as number}`, {
      championId: opts.championId,
    }),
  );
  steps.push(step('hover', res));
  return report;
}
