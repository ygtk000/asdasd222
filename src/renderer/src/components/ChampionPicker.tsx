import { useState } from 'react';
import type { ChampionInfo } from '../../../shared/ipc';
import { strings } from '../strings';
import { ChampionIcon } from './PriorityList';

/** Turkish-insensitive: lower-case with tr-TR rules, fold dotless ı to i, strip diacritics. */
export function normalizeSearch(s: string): string {
  return s
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/ı/g, 'i');
}

export function ChampionPicker({
  champions,
  selectedIds,
  ownedIds,
  onAdd,
}: {
  champions: ChampionInfo[];
  selectedIds: number[];
  ownedIds: Set<number> | null;
  onAdd: (id: number) => void;
}) {
  const t = strings.champSelect;
  const [query, setQuery] = useState('');
  const q = normalizeSearch(query.trim());
  const matches = champions.filter((c) => q === '' || normalizeSearch(c.name).includes(q));
  return (
    <div className="picker">
      <input
        type="search"
        className="text-input"
        aria-label={t.search}
        placeholder={t.searchPlaceholder}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {matches.length === 0 ? (
        <p className="muted">{t.noMatch}</p>
      ) : (
        <ul className="picker-list">
          {matches.map((c) => {
            const inList = selectedIds.includes(c.id);
            const missing = ownedIds !== null && !ownedIds.has(c.id);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  className="picker-item"
                  aria-label={t.add(c.name)}
                  disabled={inList}
                  onClick={() => {
                    if (!inList) onAdd(c.id);
                  }}
                >
                  <ChampionIcon champion={c} />
                  <span className="champ-name">{c.name}</span>
                  {inList && <span className="tag">{t.inList}</span>}
                  {!inList && missing && <span className="tag tag-warn">{t.notOwned}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
