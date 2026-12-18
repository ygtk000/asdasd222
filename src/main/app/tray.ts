export interface TrayMenuItem {
  label?: string;
  type?: 'separator';
  click?: () => void;
}

export interface TrayActions {
  show: () => void;
  stopLobby: () => void;
  quit: () => void;
}

/** Pure menu template; index.ts feeds it to Menu.buildFromTemplate. */
export function buildTrayMenu(a: TrayActions): TrayMenuItem[] {
  return [
    { label: 'Göster', click: a.show },
    { label: 'Bu lobiyi durdur', click: a.stopLobby },
    { type: 'separator' },
    { label: 'Çık', click: a.quit },
  ];
}
