# Uygulama Kabuğu ve Arayüz (Plan 3) Uygulama Planı

> **Ajan işçiler için:** ZORUNLU ALT-BECERİ: superpowers:subagent-driven-development. Adımlar `- [ ]` ile izlenir. Kullanıcı isteği: kontrol işi hafif (görev başına kısa kontrol, sonda tek hafif genel kontrol). **Kullanıcı kayıt almayacak ve elle uğraşmak istemiyor.** Uygulamayı yalnızca arkadaş grubu kullanacak (imzasız kurucu, SmartScreen uyarısı README'de anlatılır).

**Hedef:** Plan 2'nin motorunu çalışan bir Windows masaüstü uygulamasına çevirmek: Electron kabuğu, tipli IPC, React arayüzü (yan menü, sabit durum çubuğu, ekranlar), kabul kartı, tepsi, ilk açılış tanıtımı, Data Dragon önbelleği, rün editörü ve GitHub Actions ile NSIS kurucusu.

**Mimari:** `electron-vite` tek paket. `src/main` (Electron API'si yalnızca `src/main/app/*` ve `src/main/index.ts`'te), `src/preload`, `src/renderer`, `src/shared` (IPC sözleşmesi, tipler). Motor (Plan 2) `createEngine` ile `AppService` üzerinden kullanılır; renderer LCU'ya **hiç doğrudan erişmez**, yalnızca whitelist'li sorgu kanalları ve komutlar vardır. Renderer, `window.api` köprüsünü kullanır; testlerde ve ekran görüntülerinde sahte köprü (`mockBridge`) takılır, böylece Linux'ta tarayıcıyla doğrulanır.

**Teknoloji:** Electron, electron-vite, React 18+, TypeScript strict, Vitest (+ jsdom + Testing Library), electron-builder (NSIS), GitHub Actions. **Sürümleri ve yapılandırma sözdizimini Context7 ile güncel dokümandan doğrula** (hafızadan yazma).

**Spec:** `docs/superpowers/specs/2026-12-18-lol-helper-design.md` (Arayüz, Süreç ve test, Özellikler 1–6 bölümleri). Motor: `docs/superpowers/plans/2026-12-18-engine-modules.md`.

## Global Kısıtlar

- Plan 2'nin tüm kısıtları geçerli (polling yok, belirsizde işlem yok, `[App] Oto Rün` dışında rün sayfasına dokunma yok, özel oyunda pasif, `InProgress`'te istek yok).
- Arayüz Türkçe; kod/dosya adları İngilizce. Yan menü: Panel, Otomatik Kabul, Şampiyon Seçimi, Rünler, Etkinlik Günlüğü, Ayarlar (Hakkında Ayarlar içinde). Sabit üst durum çubuğu her ekranda: istemci bağlantısı, oyun aşaması, **Bu seçimi durdur**, **Bu lobiyi durdur**, Pick/Ban/Rün anahtarları (yalnızca bu şampiyon seçimine özel). Otomatik kabul kendi anahtarına sahip, bu kontrollerden etkilenmez.
- Güvenlik: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; renderer'a yalnızca `contextBridge` ile tipli, dar bir API. Renderer'dan gelen her IPC girdisi main'de doğrulanır (şekil + sınırlar). LCU sorgu kanalı yalnızca şu GET yollarını sunar: `/lol-champions/v1/owned-champions-minimal`, `/lol-perks/v1/styles`. Başka yol reddedilir.
- Uzak içerik yüklenmez; CSP: `default-src 'self'; img-src 'self' https://ddragon.leagueoflegends.com data:`. Dış bağlantılar `shell.openExternal` ile yalnızca `https:` ve elle verilmiş izin listesiyle.
- Kapat = tepsiye küçül; çıkış tepsi menüsünde. Tek örnek kilidi. Windows ile başlatma varsayılan **kapalı**. İlk açılışta hiçbir otomasyon açık değil; tanıtımın **tüm adımları atlanabilir**.
- Risk metni (Ayarlar > Hakkında ve tanıtımda) spec'teki taslakla aynı; "Riot Games tarafından onaylanmamıştır" notu. Metne arkadaşlar için ek cümle: "Hesabınla ilgili sorumluluk sana aittir."
- Data Dragon: sürüm `https://ddragon.leagueoflegends.com/api/versions.json`, şampiyonlar `/cdn/{ver}/data/{locale}/champion.json`, ikonlar `/cdn/{ver}/img/champion/{id}.png`. Dil `tr_TR`. Yama sürümü değişince önbellek yenilenir; ağ yoksa son önbellek kullanılır, o da yoksa şampiyon listesi `LCU owned-champions-minimal`'dan ad/id ile kurulur.
- Windows hedefli; geliştirme Linux. Electron'u Linux'ta çalıştırmaya çalışma: doğrulama birim testleri + sahte köprülü tarayıcı ekran görüntüleridir. Kurucu yalnızca Actions'ta Windows ortamında derlenir.

## Review Odağı

- Renderer'ın başka bir LCU yoluna ya da rastgele IPC kanalına ulaşamaması (whitelist ve girdi doğrulama testleri).
- Kabul kartı odağı çalmamalı ve her zaman üstte olmalı; İptal yalnızca o ReadyCheck'i etkiler (`cancelCurrent`).
- Bozuk/eksik ayar dosyası uygulamayı açılmaz bırakmamalı (Plan 2 depo: varsayılana döner); kullanıcıya tek satır bilgi.
- Data Dragon çevrimdışıyken arayüzün boş kalmaması (önbellek/LCU yedeği).
- Rün editörü geçersiz şablonu kaydetmemeli (Plan 2 `validateTemplate`), hata Türkçe ve alan bazlı gösterilmeli.

---

### Task 1: İskele (electron-vite + React), paylaşılan IPC sözleşmesi, test altyapısı

**Dosyalar:**
- Oluştur: `electron.vite.config.ts`, `src/shared/ipc.ts`, `src/shared/state.ts`, `src/preload/index.ts`, `src/renderer/index.html`, `src/renderer/src/main.tsx`, `src/renderer/src/App.tsx`, `src/main/index.ts` (yalnızca pencere açan iskelet), `tsconfig.node.json`/`tsconfig.web.json` (gerekirse), `src/shared/ipc.test.ts`
- Değiştir: `package.json` (scriptler `dev`, `build`, bağımlılıklar), `tsconfig.json`, `vitest.config.ts` (renderer testleri için jsdom ortamı, `*.test.tsx`), `eslint.config.js` (tsx/react), `.gitignore` (`out/`, `release/`)

**Arayüzler (üretir):**
- `src/shared/state.ts`: `interface AppSnapshot { connection: 'disconnected'|'connecting'|'connected'; phase: string; mode: 'custom'|'summoners-rift'|'other'|'unknown'; controls: { stopped: boolean; selectionStopped: boolean; lobbyStopped: boolean; actions: { pick: boolean; ban: boolean; runes: boolean }; manual: { pick: boolean; ban: boolean } }; settings: AppSettings; log: ActivityEntry[]; warnings: string[]; countdown: { remainingMs: number; cancelled: boolean } | null; version: string }` (AppSettings/ActivityEntry Plan 2'den).
- `src/shared/ipc.ts`: `const IPC = { getSnapshot, snapshot /*push*/, setSettings, stopSelection, stopLobby, setAction, cancelAccept, queryLcu, getChampions, saveRuneTemplate, deleteRuneTemplate, openExternal, completeOnboarding } as const` kanal adları; `interface Bridge { getSnapshot(): Promise<AppSnapshot>; onSnapshot(cb): () => void; setSettings(patch: DeepPartial<AppSettings>): Promise<void>; stopSelection(): Promise<void>; stopLobby(): Promise<void>; setAction(a: 'pick'|'ban'|'runes', on: boolean): Promise<void>; cancelAccept(): Promise<void>; queryLcu(path: LcuQueryPath): Promise<{ ok: boolean; data?: unknown }>; getChampions(): Promise<ChampionInfo[]>; saveRuneTemplate(t: RuneTemplate): Promise<{ ok: true } | { ok: false; errors: string[] }>; deleteRuneTemplate(key: { championId: number; role?: Role }): Promise<void>; openExternal(url: string): Promise<void>; completeOnboarding(): Promise<void> }`, `ChampionInfo = { id: number; name: string; iconUrl: string }`, `LcuQueryPath = '/lol-champions/v1/owned-champions-minimal' | '/lol-perks/v1/styles'`; `validateSettingsPatch(raw: unknown): { ok: true; patch: DeepPartial<AppSettings> } | { ok: false; reason: string }` (sınır kontrolü: gecikme 1–5 sn, `lockSecondsBefore` 1–60, her liste en çok 50 sayı pozitif tamsayı, şablon 9 kimlik).
- `declare global { interface Window { api: Bridge } }`.

- [ ] **Adım 1: Context7 ile** electron-vite (güncel proje yapısı/config), React ve Vitest+jsdom+Testing Library kurulumunu doğrula; bağımlılıkları ekle (`pnpm add`).
- [ ] **Adım 2: Testler** `ipc.test.ts`: `validateSettingsPatch` geçerli yama kabul; `delaySec: 99`, 51 elemanlı liste, negatif/NaN/dize kimlik, bilinmeyen üst anahtar → ret. Bir jsdom duman testi (`App` "LoL Yardımcısı" metnini render eder).
- [ ] **Adım 3: Uygula.** İskelet pencere açar (`BrowserWindow` güvenlik bayrakları yukarıdaki gibi), preload `contextBridge.exposeInMainWorld('api', …)` henüz yalnızca `getSnapshot` iskeleti; ayrıntılı bağlama Görev 3–4'te.
- [ ] **Adım 4:** `pnpm test && pnpm typecheck && pnpm lint && pnpm build` temiz (build Linux'ta paketler, çalıştırılmaz).
- [ ] **Adım 5: Commit** `feat(app): electron-vite iskeleti, IPC sözleşmesi ve test altyapısı`.

### Task 2: Data Dragon servisi ve önbellek

**Dosyalar:** Oluştur `src/main/app/dataDragon.ts`, `src/main/app/dataDragon.test.ts`

**Arayüzler:** `createDataDragon(deps: { fetchJson: (url: string) => Promise<unknown>; dir: string; locale: () => string; ownedFallback: () => Promise<{ id: number; name: string }[] | null>; now?: () => number }): { getChampions(): Promise<ChampionInfo[]>; version(): Promise<string | null> }`. Davranış: `versions.json`'ın ilk elemanı güncel sürüm; `champion.json` önbellek dosyası `<dir>/champions-<ver>-<locale>.json`; sürüm aynıysa diskten, değiştiyse ağdan ve eski önbellek silinir; ağ hatasında en son önbellek; o da yoksa `ownedFallback` ile ad/id (ikonsuz `iconUrl: ''`); hepsi yoksa `[]`. `key` alanı sayısal şampiyon kimliğidir (`data[x].key`), `id` metin adıdır (ikon için). Sonuç ada göre (tr sıralama) sıralı. Ağ çağrısı sayısı sınırlı: en çok bir `versions` + bir `champion` isteği/oturum (bellek önbelleği).

- [ ] **Adım 1: Testler** (sahte `fetchJson`, geçici dizin): yeni sürümde iki istek ve dosya yazımı; ikinci çağrıda ağ yok; sürüm değişince eski dosya silinir; ağ hatasında eski önbellek; hiç önbellek yoksa `ownedFallback`; bozuk önbellek JSON'u yok sayılır; Türkçe karakterli adlara göre sıralama (`'Ç'`, `'İ'`).
- [ ] **Adım 2–4:** kırmızı → uygula → yeşil, typecheck/lint temiz. **Adım 5: Commit** `feat(app): Data Dragon servisi ve yamaya göre önbellek`.

### Task 3: AppService (motor + depo + komutlar)

**Dosyalar:** Oluştur `src/main/app/appService.ts`, `src/main/app/appService.test.ts`, `src/main/app/lcuQuery.ts`, `src/main/app/lcuQuery.test.ts`

**Arayüzler:**
- `createAppService(deps: { engine: Engine /*Plan 2 createEngine dönüşü*/; store: { load(): Promise<AppSettings>; save(s: AppSettings): Promise<void> }; connection: ConnectionManager; autoAccept: AutoAcceptApi accessor ( () => AutoAcceptApi | null ); dataDragon; version: string }): AppService` → `{ init(): Promise<void>; snapshot(): AppSnapshot; onSnapshot(cb): () => void; setSettings(patch): Promise<void>; stopSelection(); stopLobby(); setAction(a, on); cancelAccept(); queryLcu(path): Promise<{ ok: boolean; data?: unknown }>; saveRuneTemplate(t); deleteRuneTemplate(key); completeOnboarding() }`.
- `lcuQuery.ts`: `createLcuQuery(http: () => LcuHttp | null): (path: unknown) => Promise<{ ok: boolean; data?: unknown }>` — yalnızca `LcuQueryPath` değerleri; başka yol, `http()` null veya durum ≠ 200 → `{ ok: false }`.
- `AppSettings`'e `general: { launchAtLogin: boolean }` alanı **bu görevde** eklenir (`src/main/storage/settings.ts`, `defaultSettings.general.launchAtLogin = false`; mevcut depo testleri/şema sürümü bozulmaz, eksik alan varsayılanla birleştirilir).
- Davranış: `init` ayarları yükler (bozuk → varsayılan, `warnings`'e "Ayar dosyası okunamadı, varsayılanlar kullanıldı" eklenir); `setSettings` derin birleştirir, `validateSettingsPatch` ile doğrular, kaydeder ve motorun `settings()` getter'ına yansıtır; her faz/mod/bağlantı/kontrol/günlük/geri sayım değişiminde `onSnapshot` dinleyicilerine **en çok 10/sn** hızında (birleştirilmiş) yeni snapshot gider; `saveRuneTemplate` Plan 2 `validateTemplate` ile doğrular (stiller `queryLcu`'dan; stiller alınamazsa kaydetmeyi reddeder: "İstemciye bağlı değilken rün şablonu doğrulanamaz"); aynı `championId`+`role` şablonu yerini alır.

- [ ] **Adım 1: Testler** (sahte motor/depo/bağlantı, sahte saat): bozuk depo → varsayılan + uyarı; `setSettings` kalıcılaştırır ve motorun gördüğü ayarı günceller; geçersiz yama reddedilir ve depo yazılmaz; snapshot hız sınırı (20 değişiklik/100 ms → ≤2 yayın); `queryLcu` whitelist dışı yol, `null` http, 404 → `{ok:false}`; yetkili iki yol `{ok:true,data}`; `saveRuneTemplate` geçerli şablon kaydeder, geçersiz/stil yok → `{ok:false,errors}` ve depo yazılmaz; aynı anahtarlı şablon yer değiştirir; `deleteRuneTemplate`.
- [ ] **Adım 2–4:** kırmızı → uygula → yeşil. **Adım 5: Commit** `feat(app): AppService ve whitelist'li LCU sorgusu`.

### Task 4: IPC bağlama (main) ve preload köprüsü

**Dosyalar:** Oluştur `src/main/app/ipc.ts`, `src/main/app/ipc.test.ts`; Değiştir `src/preload/index.ts`

**Arayüzler:** `registerIpc(ipcMain: IpcMainLike, service: AppService, getWebContents: () => WebContentsLike | null, extras: { openExternal(url: string): Promise<void>; getChampions(): Promise<ChampionInfo[]> }): () => void /*unregister*/`. Her `ipcMain.handle(IPC.x)` girdi doğrular (`validateSettingsPatch`, `setAction` argümanı yalnızca `'pick'|'ban'|'runes'` + boolean, `openExternal` yalnızca `https://` ve izin listesinde: `https://github.com/` önekiyle sınırlı, `queryLcu` yalnızca whitelist). Geçersiz girdi → reddedilmiş Promise (`Error` iletisi Türkçe). Snapshot'lar `webContents.send(IPC.snapshot, …)` ile itilir. Preload `Bridge`'in tamamını `ipcRenderer.invoke/on` ile uygular, `onSnapshot` abonelikten çıkış döndürür.

- [ ] **Adım 1: Testler** (sahte `ipcMain` kaydı): her kanal kayıtlı; geçersiz `setSettings`/`setAction`/`queryLcu`/`openExternal` reddedilir ve servise ulaşmaz; geçerli çağrı doğru servis metoduna gider; unregister tüm kanalları kaldırır; snapshot itme `webContents` yoksa (kapalı pencere) hata atmaz.
- [ ] **Adım 2–4:** kırmızı → uygula → yeşil. **Adım 5: Commit** `feat(app): tipli IPC bağlama ve preload köprüsü`.

### Task 5: Renderer kabuğu: yan menü, durum çubuğu, Panel ve Etkinlik Günlüğü

**Dosyalar:** Oluştur `src/renderer/src/bridge/useApp.ts`, `src/renderer/src/bridge/mockBridge.ts`, `src/renderer/src/components/{Sidebar,StatusBar,Page}.tsx`, `src/renderer/src/pages/{Dashboard,ActivityLog}.tsx`, `src/renderer/src/strings.ts`, `src/renderer/src/styles.css`, ilgili `*.test.tsx`; Değiştir `App.tsx`

**Arayüzler:** `useApp(): { snapshot: AppSnapshot | null; api: Bridge }` (başlangıçta `getSnapshot`, ardından `onSnapshot` aboneliği); `createMockBridge(initial?: Partial<AppSnapshot>): Bridge & { emit(s: Partial<AppSnapshot>): void; calls: Record<string, unknown[][]> }`. Sayfa yönlendirmesi basit durum (`useState<PageId>`), `PageId = 'dashboard'|'auto-accept'|'champ-select'|'runes'|'log'|'settings'`. `strings.ts` tüm Türkçe metinler (sabit nesne).
- `StatusBar`: bağlantı (Bağlı/Bağlanıyor/İstemci kapalı), faz etiketi Türkçe (`Lobby→Lobi`, `Matchmaking→Eşleşme aranıyor`, `ReadyCheck→Maç bulundu`, `ChampSelect→Şampiyon seçimi`, `InProgress→Oyunda`, `EndOfGame→Oyun sonu`, diğer → ham ad), **Bu seçimi durdur** (yalnızca `phase==='ChampSelect'` iken etkin), **Bu lobiyi durdur**, Pick/Ban/Rün anahtarları (yalnızca şampiyon seçiminde etkin), durdurulmuşsa görünür rozet; mod `custom` ise "Özel oyun: uygulama pasif".
- `Dashboard`: modül özeti (her modül açık/kapalı), son 5 etkinlik, uyarılar (`warnings`).
- `ActivityLog`: son kayıtlar (en yeni üstte), düzey rozetleri, "Kopyala" düğmesi (tanı için panoya düz metin).

- [ ] **Adım 1: Testler** (jsdom, sahte köprü): durum çubuğu her bağlantı/faz kombinasyonunda doğru Türkçe metin; "Bu seçimi durdur" yalnızca `ChampSelect`'te etkin ve tıklanınca `stopSelection` çağrılır; "Bu lobiyi durdur" `stopLobby` çağırır; anahtarlar `setAction` çağırır; `custom` modda pasiflik notu; günlük sırası ve kopyala metni; yan menü her girişte sayfa değiştirir; durum çubuğu **her sayfada** görünür.
- [ ] **Adım 2:** kırmızı. **Adım 3: Uygula** (sade, koyu temalı, tutarlı bir tasarım; `frontend-design` becerisine başvur). **Adım 4:** yeşil. **Adım 5: Ekran görüntüsü:** `pnpm dlx`/Playwright ile (önceden kurulu Chromium, `deviceScaleFactor: 1`) renderer'ı vite dev sunucusunda sahte köprüyle aç (`?mock=1` ya da `import.meta.env.DEV` yolu), Panel ve Günlük görüntülerini `docs/screens/` altına kaydet, bir bakışta bozuk düzen var mı kontrol et. **Adım 6: Commit** `feat(ui): yan menü, durum çubuğu, panel ve etkinlik günlüğü`.

### Task 6: Otomatik Kabul ekranı ve kabul kartı penceresi

**Dosyalar:** Oluştur `src/renderer/src/pages/AutoAccept.tsx`, `src/renderer/src/card/{index.html,main.tsx,Card.tsx}`, `src/main/app/acceptCard.ts`, `src/main/app/acceptCard.test.ts`, `*.test.tsx`

**Arayüzler:**
- Ekran: anahtar (`settings.autoAccept.enabled`), gecikme 1–5 sn kaydırıcı, açıklama ("Özel oyunlarda çalışmaz").
- `createAcceptCard(deps: { createWindow: (opts) => CardWindowLike; countdown: (cb) => () => void }): { start(): () => void }` — geri sayım `null`'dan başka değere geçince kart penceresi gösterilir (`focusable: false`, `alwaysOnTop: 'screen-saver'`, çerçevesiz, ekranın sağ-alt köşesi, odak çalmaz `showInactive`), `null`'a dönünce gizlenir; kart: kalan süre + **İptal** (`cancelAccept`), iptal edilince "İptal edildi, elle kabul edebilirsin" gösterilir ve kısa süre sonra kapanır.
- Kart renderer'ı aynı `window.api`'yi kullanır (yalnızca `onSnapshot` + `cancelAccept`).

- [ ] **Adım 1: Testler:** `AutoAccept` sayfası ayarı yazar (sınırlar); `acceptCard`: `null→{…}` pencereyi `showInactive` ile gösterir, `{…}→null` gizler, ikinci ReadyCheck yeniden gösterir; pencere seçenekleri `focusable:false` ve `alwaysOnTop` içerir; `Card` metni ve İptal tıklaması `cancelAccept` çağırır, iptal sonrası mesaj.
- [ ] **Adım 2–4:** kırmızı → uygula → yeşil. **Adım 5: Ekran görüntüsü** (sahte köprü, `?card=1`). **Adım 6: Commit** `feat(ui): otomatik kabul ekranı ve kabul kartı`.

### Task 7: Şampiyon Seçimi ekranı (pick/ban listeleri)

**Dosyalar:** Oluştur `src/renderer/src/pages/ChampSelect.tsx`, `src/renderer/src/components/{ChampionPicker,PriorityList}.tsx`, `src/renderer/src/bridge/useChampions.ts`, `*.test.tsx`

**Arayüzler:** `useChampions(api): { champions: ChampionInfo[]; ownedIds: Set<number> | null; loading: boolean }` (`getChampions()` + bağlıysa `queryLcu('/lol-champions/v1/owned-champions-minimal')`; sahip olunanlar `ownership.owned===true` olanlar). Ekran: **Pick** ve **Ban** için ayrı sekme; her sekmede rol sekmeleri (Üst, Orman, Orta, Nişancı, Destek) + "Genel yedek" listesi; her liste sıralı (yukarı/aşağı ve sil), şampiyon arama kutulu seçici (Türkçe ad), listedeki sahip olunmayan şampiyonun yanında **uyarı simgesi** + açıklama ("Sahip değilsin: atlanacak"); `ownedIds` bilinmiyorsa (istemci kapalı) uyarı gösterilmez ama bilgi satırı; kaydetmek `setSettings` ile (debounce'suz, her değişimde); anahtarlar (`pick.enabled`, `ban.enabled`) ve kilit süresi alanları (`lockSecondsBefore` 1–60).

- [ ] **Adım 1: Testler:** şampiyon ekleme/çıkarma/yeniden sıralama doğru `setSettings` yamasını üretir; yinelenen şampiyon eklenmez; arama Türkçe karakterlere duyarsız (`i/İ`); sahip olunmayan şampiyon uyarı simgesini gösterir, `ownedIds===null` iken göstermez; süre sınır dışı değer reddedilir (alan hata gösterir); boş listede "bu rolde hiçbir şey yapılmaz" notu.
- [ ] **Adım 2–4:** kırmızı → uygula → yeşil. **Adım 5: Ekran görüntüsü** (sahte köprü, ~20 şampiyon). **Adım 6: Commit** `feat(ui): şampiyon seçimi ekranı`.

### Task 8: Rünler ekranı ve şablon editörü

**Dosyalar:** Oluştur `src/renderer/src/pages/Runes.tsx`, `src/renderer/src/components/RuneEditor.tsx`, `src/renderer/src/bridge/useRuneStyles.ts`, `*.test.tsx`

**Arayüzler:** `useRuneStyles(api): { styles: RuneStyle[] | null; error?: string }` (`queryLcu('/lol-perks/v1/styles')`; şekil Plan 2'deki gibi: `{ id, name, slots: [{ type, perks }] }`; perk adları/ikonları için stil verisinde yoksa kimlik gösterilir). Editör: şampiyon seçici (Görev 7'nin `ChampionPicker`'ı), rol (isteğe bağlı), ana ağaç → anahtar taşı + 3 rün, ikincil ağaç → 2 rün (farklı slotlardan), 3 istatistik parçası; **kaydet** `saveRuneTemplate`'ı çağırır, `{ok:false,errors}` alan bazlı gösterilir; liste ekranı şablonları şampiyon/role göre gösterir, düzenle/sil; istemci kapalıyken stil verisi yoktur: "Rün editörü için istemciye bağlı olmalısın" bilgisi ve düzenleme kapalı (mevcut şablonlar yine listelenir). Rün anahtarı (`runes.enabled`) ve "Yalnızca `[App] Oto Rün` sayfası kullanılır; mevcut sayfalarına dokunulmaz" açıklaması; `warnings` içinde "Rün slotu dolu…" varsa ekranda uyarı.

- [ ] **Adım 1: Testler:** geçerli seçimle kaydet `saveRuneTemplate`'ı 9 kimlikle çağırır (sıra: 4 ana, 2 ikincil, 3 parça); aynı slottan iki ikincil seçimi engellenir; ana ve ikincil aynı ağaç engellenir; eksik slot varken kaydet etkin değil; sunucu `errors` Türkçe gösterilir; stil verisi yokken düzenleme kapalı, liste açık; şablon silme `deleteRuneTemplate` çağırır; slot-dolu uyarısı görünür.
- [ ] **Adım 2–4:** kırmızı → uygula → yeşil. **Adım 5: Ekran görüntüsü** (sahte stiller: Plan 2'deki 8400 stil örneği + bir ikinci ağaç). **Adım 6: Commit** `feat(ui): rün şablonu editörü`.

### Task 9: Ayarlar, Hakkında ve ilk açılış tanıtımı

**Dosyalar:** Oluştur `src/renderer/src/pages/Settings.tsx`, `src/renderer/src/components/Onboarding.tsx`, `src/renderer/src/components/RiskNotice.tsx`, `*.test.tsx`

**Arayüzler:** `Settings`: genel (dil seçimi `tr_TR`/`en_US`, Windows ile başlat anahtarı → `settings.general.launchAtLogin` (AppSettings'e **eklenir**; Plan 2 `AppSettings`'e `general: { launchAtLogin: boolean }` alanı ve `defaultSettings.general.launchAtLogin=false` Görev 3'te eklenmiş olmalı; yoksa bu görevde ekle ve `jsonStore` şema sürümünü **artırmadan** varsayılanla birleştir), tepsiye küçül bilgisi), modül ayarları kısayolları, **Hakkında**: sürüm, `RiskNotice` (spec risk metni + arkadaşlar için ek cümle), "Riot Games tarafından onaylanmamıştır", depo bağlantısı (`openExternal`). `Onboarding`: tam ekran, adımlar: (1) Ne yapar / ne yapmaz (2) Risk bilgilendirmesi (3) Modülleri aç (her biri isteğe bağlı anahtar) (4) Bitti. **Her adımda "Atla" ve tüm tanıtım için "Tanıtımı atla"**; bitiş/atlama `completeOnboarding` çağırır (`onboardingDone=true`); atlanınca hiçbir modül açılmaz. Risk adımı da atlanabilir.

- [ ] **Adım 1: Testler:** `onboardingDone=false` iken tanıtım görünür, `true` iken görünmez; "Tanıtımı atla" `completeOnboarding` çağırır ve hiçbir `setSettings` yamasıyla modül açmaz; adım adım ilerleme ve her adımda Atla; adım 3'te açılan anahtar yalnızca ilgili ayarı yazar; Hakkında risk metnini ve sürümü gösterir; `openExternal` yalnızca `https://github.com/` bağlantısı için çağrılır.
- [ ] **Adım 2–4:** kırmızı → uygula → yeşil. **Adım 5: Ekran görüntüsü** (tanıtım adımları, Ayarlar). **Adım 6: Commit** `feat(ui): ayarlar, hakkında ve ilk açılış tanıtımı`.

### Task 10: Ana süreç birleştirme: tepsi, tek örnek, pencere davranışı

**Dosyalar:** Oluştur `src/main/app/tray.ts`, `src/main/app/windowManager.ts`, `src/main/app/windowManager.test.ts`; Değiştir `src/main/index.ts` (kompozisyon kökü)

**Arayüzler:** `index.ts`: `app.requestSingleInstanceLock()` (ikinci örnek mevcut pencereyi öne getirip çıkar); `createJsonStore` (`app.getPath('userData')`), `createLcuDiscover` (Plan 1 `discoverCredentials`), `createConnectionManager`, `createEngine`, `createAppService`, `createDataDragon` (gerçek `fetch` tabanlı `fetchJson`, zaman aşımı 10 sn), `registerIpc`, `createAcceptCard`, tepsi (`Tray` menüsü: Göster, "Bu lobiyi durdur", Çıkış), `app.setLoginItemSettings({ openAtLogin })` ayar değişince. `windowManager.ts`: `createWindowManager(deps)` — `close` olayı `app.isQuitting` değilse pencereyi gizler (`preventDefault`), `show()`, `quit()`; saf mantık Electron'suz sınanır (sahte pencere). Ana pencere CSP başlığı yukarıdaki. Çökme koruması: `process.on('uncaughtException'/'unhandledRejection')` günlüğe yazar (`ActivityLog`) ve uygulamayı düşürmez.

- [ ] **Adım 1: Testler** (`windowManager`): kapat → gizle (çıkış değil); `quit()` sonra kapatma gerçekten kapatır; ikinci örnek `show()` çağırır; tepsiden "Göster" pencereyi gösterir; `setLoginItem` yalnızca ayar değişince çağrılır.
- [ ] **Adım 2–4:** kırmızı → uygula → yeşil; `pnpm build` temiz. **Adım 5: Commit** `feat(app): ana süreç birleştirme, tepsi, tek örnek ve pencere davranışı`.

### Task 11: Paketleme (NSIS) ve GitHub Actions, kullanım yönergesi

**Dosyalar:** Oluştur `electron-builder.yml`, `.github/workflows/build.yml`, `docs/KURULUM.md`; Değiştir `package.json` (`dist` scripti), `README.md` (varsa kısa bağlantı)

**Davranış:** `electron-builder.yml`: appId `io.github.lol-helper`, productName `LoL Yardımcısı`, NSIS, tek kullanıcı kurulumu, `directories.output: release`, ikon yoksa varsayılan; kod imzalama **yok**; otomatik güncelleme **yok** (`publish: null`). Workflow: `on: push (branch claude/**, main), workflow_dispatch`; iki iş: (1) `test` (ubuntu): pnpm kur, `pnpm test`, `pnpm typecheck`, `pnpm lint`; (2) `build-windows` (windows-latest, `needs: test`): `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm exec electron-builder --win nsis --publish never`, `actions/upload-artifact` ile `release/*.exe`. Sürümler/ayrıntı Context7 ile doğrulanır (pnpm/action-setup, node sürümü `>=20`). `docs/KURULUM.md` (Türkçe, arkadaşlar için): Actions'tan kurucuyu indirme, SmartScreen "Yine de çalıştır" (imzasız olduğu için), ilk açılış, risk metni, hata olursa Etkinlik Günlüğü'nde "Kopyala" ile tanı metni gönderme.

- [ ] **Adım 1:** yapılandırmayı yaz, `pnpm exec electron-builder --help` ile CLI bayraklarını doğrula (Linux'ta build etme; yalnızca YAML geçerliliğini `pnpm dlx js-yaml`/`yaml` ile doğrula).
- [ ] **Adım 2:** Workflow YAML'ını `actionlint` varsa onunla, yoksa YAML ayrıştırıcıyla doğrula. Gerçek derleme dala itildiğinde Actions'ta çalışır; sonucu `gh api repos/{owner}/{repo}/actions/runs` ile oku ve **kırmızıysa kaydı düzelt** (yalnızca `gh api`; yeniden çalıştırma gerekirse `rerun-failed-jobs`).
- [ ] **Adım 3: Commit** `build: NSIS kurucusu ve GitHub Actions iş akışı`.

---

## Kendi İncelememiz

- Kapsam (spec Arayüz + Süreç/derleme): yan menü + sabit durum çubuğu (G5), otomatik kabul kartı (G6), şampiyon listeleri/uyarı simgesi (G7), rün editörü ve doğrulama (G8), ayarlar/Hakkında/tanıtım (G9), tepsi/tek örnek (G10), NSIS + Actions (G11), Data Dragon önbelleği (G2), IPC ve güvenlik (G1, G3, G4). Rün editörü verisi istemciden (stiller); şampiyon listesi Data Dragon.
- Tip tutarlılığı: `AppSnapshot`/`Bridge` G1'de tanımlı, G3–G9 yalnızca bunları tüketir. `AppSettings.general` alanı G9'da kullanılıyor: G3 `AppSettings`'i genişletirken `general.launchAtLogin` eklemeli (G9'un kendi notu bunu garanti eder).
- Bilinen sınır: Electron'un kendisi Linux'ta çalıştırılmıyor; gerçek pencere/tepsi/kart davranışı yalnızca Actions'ta derlenen kurucuyla kullanıcının makinesinde görülür. Bu yüzden saf mantık (windowManager, acceptCard, ipc) Electron'suz sınanıyor ve arayüz sahte köprüyle tarayıcıda doğrulanıyor.
