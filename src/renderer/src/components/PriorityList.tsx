import type { ChampionInfo } from '../../../shared/ipc';
import { strings } from '../strings';

export function ChampionIcon({ champion }: { champion: ChampionInfo }) {
  return (
    <img
      className="champ-icon"
      src={champion.iconUrl}
      alt={strings.champSelect.iconAlt(champion.name)}
      width={32}
      height={32}
      loading="lazy"
    />
  );
}

function move<T>(arr: T[], from: number, to: number): T[] {
  const next = [...arr];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}

export function PriorityList({
  ids,
  champions,
  ownedIds,
  onChange,
}: {
  ids: number[];
  champions: ChampionInfo[];
  ownedIds: Set<number> | null;
  onChange: (ids: number[]) => void;
}) {
  const t = strings.champSelect;
  const byId = new Map(champions.map((c) => [c.id, c]));
  return (
    <ol className="priority-list" aria-label={t.listLabel}>
      {ids.map((id, i) => {
        const champ = byId.get(id);
        const name = champ?.name ?? t.unknownChampion(id);
        const missing = ownedIds !== null && !ownedIds.has(id);
        return (
          <li key={id} className={missing ? 'is-missing' : undefined}>
            <span className="rank" aria-hidden="true">
              {i + 1}
            </span>
            {champ ? (
              <ChampionIcon champion={champ} />
            ) : (
              <span className="champ-icon" aria-hidden="true" />
            )}
            <span className="champ-name">{name}</span>
            {missing && (
              <span className="owned-warn">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 3l10 18H2zM12 10v5M12 18v.5" />
                </svg>
                {t.notOwned}
              </span>
            )}
            <span className="row-actions">
              <button
                type="button"
                className="icon-btn"
                aria-label={t.moveUp(name)}
                disabled={i === 0}
                onClick={() => onChange(move(ids, i, i - 1))}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 15l6-6 6 6" />
                </svg>
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={t.moveDown(name)}
                disabled={i === ids.length - 1}
                onClick={() => onChange(move(ids, i, i + 1))}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={t.remove(name)}
                onClick={() => onChange(ids.filter((x) => x !== id))}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
