import { strings } from '../strings';

export type PageId = 'dashboard' | 'auto-accept' | 'champ-select' | 'runes' | 'log' | 'settings';
export const PAGE_IDS: readonly PageId[] = [
  'dashboard',
  'auto-accept',
  'champ-select',
  'runes',
  'log',
  'settings',
];

const ICONS: Record<PageId, string> = {
  dashboard: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  'auto-accept': 'M5 12l5 5L20 7',
  'champ-select': 'M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z',
  runes: 'M12 2l8 5v10l-8 5-8-5V7zM12 8v8M8 10l4 2 4-2',
  log: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6',
};

export function Sidebar({ page, onNavigate }: { page: PageId; onNavigate: (p: PageId) => void }) {
  return (
    <nav className="sidebar" aria-label={strings.navLabel}>
      <div className="brand">{strings.appName}</div>
      <ul>
        {PAGE_IDS.map((id) => (
          <li key={id}>
            <button
              type="button"
              className="nav-item"
              aria-current={page === id ? 'page' : undefined}
              onClick={() => onNavigate(id)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={ICONS[id]} />
              </svg>
              <span>{strings.nav[id]}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
