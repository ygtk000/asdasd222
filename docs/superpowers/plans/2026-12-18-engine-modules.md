# Motor ve Modüller (Plan 2) Uygulama Planı

> **Ajan işçiler için:** ZORUNLU ALT-BECERİ: superpowers:subagent-driven-development. Adımlar `- [ ]` ile izlenir. Kullanıcı isteği: kontrol işi hafif tutulur (görev başına kısa kontrol, sonda tek hafif genel kontrol). **Kullanıcı artık kayıt almayacak:** doğrulanmamış kısımlar (ban, rol ataması, takım arkadaşı hover'ı, rün yazma) API kataloğuna ve genel LCU bilgisine göre yazılır, belirsizlikte işlem yapılmaz.

**Hedef:** Electron'dan bağımsız, tamamen test edilebilir "motor": LCU bağlantı yöneticisi, faz izleyici, depolama, ve otomatik kabul / pick / ban / rün modülleri.

**Mimari:** `src/main/core` (bağlantı, olaylar, faz), `src/main/storage`, `src/main/modules/*` (her biri bir manifest + saf mantık). Modüller `EngineContext` üzerinden `http`, olay yayıncısı ve ayarları kullanır. Gerçek istemci yok: testler sahte LCU sunucusu ve `practice-champ-select.jsonl` fixture'ı ile çalışır. Electron kabuğu ve arayüz Plan 3'tür.

**Teknoloji:** TypeScript strict ESM, Vitest (sahte saat), `ws`.

**Spec:** `docs/superpowers/specs/2026-12-18-lol-helper-design.md`

## Global Kısıtlar

- LCU'ya polling yok; istemci kapalıyken hiç istek yok. Süreç taraması 3 sn'de bir (LCU isteği değil).
- Belirsiz durumda (alan eksik, beklenmedik şekil) modül **hiçbir şey yapmaz** ve etkinlik günlüğüne yazar.
- İstek hatasında en fazla 2 yeniden deneme, kalan süre yettiği sürece.
- Kullanıcının rün sayfalarına dokunulmaz; yalnızca adı tam `[App] Oto Rün` olan sayfa.
- Özel oyunda (`gameData.isCustomGame === true`) tüm modüller pasif, otomatik kabul dahil.
- `InProgress` fazında hiçbir modül istek atmaz.
- Varsayılanlar: kabul 2 sn, ban 8 sn kala, pick 10 sn kala. Kısa aşamada yarısı. İlk açılışta tüm modüller kapalı.
- Kod ve dosya adları İngilizce, kullanıcıya görünen metinler Türkçe.
- Doğrulanan gerçek şekiller (fixture): faz olayı `uri=/lol-gameflow/v1/gameflow-phase`, `data` düz dize; şampiyon seçimi oturumu `timer.{phase,adjustedTimeLeftInPhase,internalNowInEpochMs,isInfinite}`, `actions[][]` (`actorCellId,championId,completed,id,isAllyAction,isInProgress,type:'pick'|'ban'`), `myTeam[]` (`cellId,assignedPosition,championId,championPickIntent`), `localPlayerCellId`, `bans.{myTeamBans,theirTeamBans,numBans}`, `disallowBanningTeammateHoveredChampions`; `gameflow/session` → `map.id`, `gameData.queue.{gameMode,type,id}`, `gameData.isCustomGame`.
- Uç noktalar (katalogda doğrulandı): kabul `POST /lol-matchmaking/v1/ready-check/accept`; hover/pick `PATCH /lol-champ-select/v1/session/actions/{id}` gövde `{championId}`; kilit `POST /lol-champ-select/v1/session/actions/{id}/complete`; rün `POST /lol-perks/v1/pages`, `PUT /lol-perks/v1/pages/{id}`, `PUT /lol-perks/v1/currentpage`, `GET /lol-perks/v1/pages`, `GET /lol-perks/v1/inventory`, `GET /lol-perks/v1/styles`.

## Review Odağı

- Takım arkadaşı hover'ladığı şampiyon ban listesinde birinciyken: ban ikinciye geçer, hover bırakılırsa kilit anında birinciye döner.
- Kullanıcı kilit zamanından önce elle hover/pick yaptı: o işlemde otomasyon susar, diğer işlem sürer.
- Oturum olayı kilit zamanlayıcısından sonra gelir (süre uzadı/kısaldı): zamanlayıcı yeniden kurulur, çift kilit atılmaz.
- Rün: `inventory.canAddCustomPage === false` ve `[App] Oto Rün` yok → hiçbir yazma isteği yok, uyarı üretilir.
- İstemci şampiyon seçimi ortasında kapanıp açılır: tek sefer senkron, kalan süreye göre devam; aynı eylem iki kez gönderilmez.

---

### Görev 1: Çekirdek tipler, olay yayıncısı, faz izleyici

**Dosyalar:**
- Oluştur: `src/main/core/events.ts`, `src/main/core/phase.ts`, `src/main/core/phase.test.ts`, `src/main/core/activityLog.ts`, `src/main/core/activityLog.test.ts`

**Arayüzler:**
- Üretir: `type GamePhase = 'None'|'Lobby'|'Matchmaking'|'ReadyCheck'|'ChampSelect'|'GameStart'|'InProgress'|'WaitingForStats'|'PreEndOfGame'|'EndOfGame'|'Reconnect'|'TerminatedInError'|string`
- `interface PhaseChange { from: GamePhase; to: GamePhase }`
- `class TypedEmitter<M extends Record<string, unknown>>` (`on(k, cb): () => void`, `emit(k, v)`; dinleyici hatası diğer dinleyicileri engellemez, hata `onError` ile bildirilir)
- `createPhaseTracker(emitter): { handleGameflowPhase(raw: unknown): void; current(): GamePhase }`: yalnızca düz dize kabul eder (değilse yok sayar), değişimde `phase` olayı `{from,to}` yayınlar, aynı faz tekrarında yayınlamaz.
- `createActivityLog(max = 300): { add(entry: { module: string; level: 'info'|'warn'|'error'; message: string }): void; list(): readonly ActivityEntry[]; onAdd(cb): () => void }` (`ActivityEntry` = entry + `t: number`), en eski kayıt taşınca atılır.

- [ ] **Adım 1: Testler.** `phase.test.ts`: `Lobby→Matchmaking→ReadyCheck→ChampSelect` fixture'daki faz dizisi (satırlar `uri=/lol-gameflow/v1/gameflow-phase`) beklenen `{from,to}` olaylarını üretir; tekrar eden faz olay üretmez; `null`/sayı yok sayılır; hatalı bir dinleyici ikincisini engellemez. `activityLog.test.ts`: 301. kayıt ilkini düşürür.
- [ ] **Adım 2:** `pnpm test src/main/core` ile başarısız olduğunu gör.
- [ ] **Adım 3: Uygula.** Yukarıdaki arayüzler.
- [ ] **Adım 4:** testler geçer, `pnpm typecheck && pnpm lint` temiz.
- [ ] **Adım 5: Commit** `feat(core): olay yayıncısı, faz izleyici, etkinlik günlüğü`.

### Görev 2: Depolama (atomik JSON, şema sürümü, yedek)

**Dosyalar:** Oluştur `src/main/storage/jsonStore.ts`, `src/main/storage/jsonStore.test.ts`, `src/main/storage/settings.ts`, `src/main/storage/settings.test.ts`

**Arayüzler:**
- `createJsonStore<T>(opts: { dir: string; name: string; version: number; defaults: T; migrate?: (old: unknown, fromVersion: number) => T }): { load(): Promise<T>; save(v: T): Promise<void> }`. Dosya `{ version, data }`. Kayıt: geçici dosyaya yaz → `<name>.json.bak` kopyala → yeniden adlandır. Bozuk/okunamaz JSON: `.bak` denenir, o da yoksa `defaults`. Sürüm yeniyse (bilinmeyen) üzerine yazmaz, `defaults` döner ve `save` reddedilir.
- `settings.ts`: `interface AppSettings { locale: string; autoAccept: { enabled: boolean; delaySec: number }; pick: { enabled: boolean; lockSecondsBefore: number; byRole: Record<Role, number[]>; general: number[] }; ban: { enabled: boolean; lockSecondsBefore: number; byRole: Record<Role, number[]>; general: number[] }; runes: { enabled: boolean; templates: RuneTemplate[] }; onboardingDone: boolean }`, `type Role = 'TOP'|'JUNGLE'|'MIDDLE'|'BOTTOM'|'UTILITY'`, `defaultSettings` (hepsi `enabled:false`, `delaySec:2`, `lockSecondsBefore` pick 10 / ban 8, listeler boş, `locale:'tr_TR'`), `RuneTemplate = { championId: number; role?: Role; name: string; primaryStyleId: number; subStyleId: number; perkIds: number[] }` (9 kimlik: 4 ana + 2 ikincil + 3 parça).

- [ ] **Adım 1: Testler** (geçici dizinde): yaz→oku gidiş-dönüş; yarım yazılmış dosya (kesik JSON) → `.bak`'a dönüş; ikisi de bozuk → defaults; gelecek sürüm dosyası → defaults ve `save` hata atar; `migrate` eski sürümü yükseltir; `defaultSettings` bütün modülleri kapalı döndürür.
- [ ] **Adım 2:** başarısızlığı gör. **Adım 3:** uygula. **Adım 4:** testler, typecheck, lint temiz.
- [ ] **Adım 5: Commit** `feat(storage): atomik JSON deposu ve ayar şeması`.

### Görev 3: Bağlantı yöneticisi

**Dosyalar:** Oluştur `src/main/core/connection.ts`, `src/main/core/connection.test.ts`; Değiştir `src/main/core/lcu/http.ts` (istek zaman aşımı), `src/main/core/lcu/socket.ts` (dinleyici hata yalıtımı, `onClose` aboneliği bırakma, açılış sonrası hata bildirimi).

**Arayüzler:**
- Tüketir: `discoverCredentials`, `createLcuHttp`, `connectLcuSocket` (Plan 1).
- Üretir: `createConnectionManager(deps: { discover: () => Promise<LcuCredentials | null>; makeHttp: (c) => LcuHttp; connectSocket: (c) => Promise<LcuSocket>; setTimer / clearTimer (test için enjekte); scanIntervalMs?: number /* 3000 */; log: ActivityLog })` → `{ start(); stop(); state(): 'disconnected'|'connecting'|'connected'; onState(cb); onEvent(cb: (e: LcuEvent) => void): () => void; http(): LcuHttp | null }`.
- Davranış: kapalıyken her `scanIntervalMs`'de `discover()` (aynı anda tek tarama); bulununca bağlan, WS `OnJsonApiEvent` aboneliği, ardından **bir kez** başlangıç senkronu için `onConnected` olayı yayınlanır (`state` → `connected`). WS kapanınca `disconnected` ve yeniden tarama. `http()` bağlı değilken `null`. `http.ts`'e `timeoutMs` (varsayılan 8000) eklenir, aşımda reddeder.

- [ ] **Adım 1: Testler** (sahte saat + sahte discover): istemci yokken 3 sn'de bir tarama ve bağlanmama; bulununca `connected`; WS kapanınca tekrar `disconnected` ve yeniden tarama; `stop()` taramayı durdurur; bağlıyken `discover` çağrılmaz; `http.ts` yanıtsız sunucuda zaman aşımıyla reddeder (sahte sunucu ile); `socket.ts`: bir dinleyici atınca ikincisi yine çağrılır. Mevcut `http.test.ts`/`socket.test.ts` bozulmaz.
- [ ] **Adım 2:** başarısızlığı gör. **Adım 3:** uygula (üç dosya). **Adım 4:** tüm testler/typecheck/lint temiz.
- [ ] **Adım 5: Commit** `feat(core): bağlantı yöneticisi, http zaman aşımı, soket yalıtımı`.

### Görev 4: Oyun modu sınıflandırıcı ve oturum ayrıştırıcı

**Dosyalar:** Oluştur `src/main/core/gameMode.ts`, `src/main/core/gameMode.test.ts`, `src/main/modules/champ-select/session.ts`, `src/main/modules/champ-select/session.test.ts`

**Arayüzler:**
- `type ModeClass = 'custom' | 'summoners-rift' | 'other'`; `classifyGameMode(gameflowSession: unknown): ModeClass | 'unknown'`. Kural: `gameData.isCustomGame===true` → `custom`; `map.id===11` ve `gameData.queue.gameMode==='CLASSIC'` → `summoners-rift`; diğer geçerli şekil → `other`; eksik/şekil dışı veri → `'unknown'` (modüller pasif). Kuyruk ID listesi tutulmaz. **Kör seçim** sınıfla değil oturumla anlaşılır: `ChampSelectView.hasBanPhase` (oturumda hiç `type:'ban'` aksiyonu yoksa `false` = kör seçim).
- `parseChampSelect(raw: unknown): ChampSelectView | null` — `ChampSelectView = { phase: string; timeLeftMs: number; nowMs: number; isInfinite: boolean; localCellId: number; myPosition: Role | ''; myPick: { actionId: number; championId: number; inProgress: boolean; completed: boolean } | null; myBan: (aynı şekil) | null; teammateIntents: number[] /* championPickIntent>0 ve championId taşıyanlar, kendin hariç */; teamBans: number[]; enemyBans: number[]; teammatePicks: number[]; enemyPicks: number[]; disallowTeammateHoverBan: boolean }`. Şekil beklenenden farklıysa `null`. `actions` düzleştirilir; `actorCellId===localCellId` ve `type` ile `myPick`/`myBan` seçilir.

- [ ] **Adım 1: Testler (fixture ile):** `practice-champ-select.jsonl` içindeki `gameflow/session` `ChampSelect` satırı → `custom`; elle kurulmuş SR (`map.id 11`, `CLASSIC`, `isCustomGame false`) → `summoners-rift`; ARAM benzeri (`map.id 12`) → `other`; `null`/`{}` → `unknown`. Ayrıştırıcı: fixture'daki 12.3 sn satırı `phase:'BAN_PICK'`, `timeLeftMs:90000`, `myPick.actionId:0`, `inProgress:true`, `championId:0`; hover'lı satır `myPick.championId:39`; kilitli satır `completed:true`; bozuk girdi → `null`; takım arkadaşı hover'ı olan elle kurulmuş oturum `teammateIntents`'e yansır.
- [ ] **Adım 2–4:** kırmızı → uygula → yeşil, typecheck/lint temiz. **Adım 5: Commit** `feat: oyun modu sınıflandırıcı ve şampiyon seçimi oturum ayrıştırıcı`.

### Görev 5: Otomatik kabul modülü

**Dosyalar:** Oluştur `src/main/modules/auto-accept/index.ts`, `src/main/modules/auto-accept/autoAccept.test.ts`, `src/main/shared/module.ts`

**Arayüzler:**
- `shared/module.ts`: `interface EngineContext { http(): LcuHttp | null; log: ActivityLog; settings(): AppSettings; now(): number; setTimer(fn, ms): TimerId; clearTimer(id): void; onPhase(cb: (p: PhaseChange) => void): () => void; onEvent(uri: string | RegExp, cb: (e: LcuEvent) => void): () => void; mode(): ModeClass | 'unknown'; controls: Controls }`; `interface ModuleManifest { id: string; title: string; start(ctx: EngineContext): () => void /* stop */ }`. `Controls`: Görev 8'de tanımlanır; bu görevde yalnızca `autoAcceptEnabled(): boolean` gerekir (`ctx.settings().autoAccept.enabled`).
- Auto-accept: `ReadyCheck` fazına girilince, **mod `custom` değilse** ve ayar açıksa `delaySec` sonra `POST /lol-matchmaking/v1/ready-check/accept`; kart için `onCountdown(cb: (s: { remainingMs: number; cancelled: boolean } | null) => void)` ve `cancelCurrent()` dışa açılır (Plan 3 kartı bunları kullanacak). Her ReadyCheck için en çok bir kabul; faz `ReadyCheck`'ten çıkarsa bekleyen zamanlayıcı iptal.

- [ ] **Adım 1: Testler (sahte saat):** `ReadyCheck` + ayar açık → 2 sn sonra tam bir POST; 1.5 sn'de `cancelCurrent()` → POST yok; faz 1 sn'de `Lobby`'ye dönerse POST yok; ayar kapalıysa POST yok; `custom` modda POST yok; ikinci ReadyCheck yeni kabul (yeni geri sayım); istemci bağlı değilse (`http()` null) POST yok ve günlükte uyarı.
- [ ] **Adım 2–4:** kırmızı → uygula → yeşil. **Adım 5: Commit** `feat(auto-accept): otomatik kabul modülü`.

### Görev 6: Kontroller (durdurma anahtarları ve elle müdahale)

**Dosyalar:** Oluştur `src/main/core/controls.ts`, `src/main/core/controls.test.ts`

**Arayüzler:** `createControls(emitter/phase): Controls` — `stopSelection()`, `stopLobby()`, `isStopped(): boolean`, `setActionEnabled(a: 'pick'|'ban'|'runes', on: boolean)`, `actionEnabled(a): boolean`, `markManual(a: 'pick'|'ban')`, `isManual(a): boolean`, `onChange(cb)`, `handlePhase(c: PhaseChange)`. Kurallar: `ChampSelect`'ten çıkış `stopSelection`, eylem anahtarları ve `manual` bayraklarını sıfırlar; `stopLobby` yalnızca faz `None` veya `Lobby`'den **kapanışta** (yani `None`'a düşüş) sıfırlanır, `ChampSelect→Lobby→Matchmaking→…` döngüsünde kalır; başlangıçta `actionEnabled` hepsi `true` (ayar anahtarı ayrı), `isStopped` false.

- [ ] **Adım 1: Testler:** durdur → `isStopped`; `ChampSelect→Lobby` seçim durdurmayı sıfırlar, lobi durdurmayı sıfırlamaz; `Lobby→None` lobi durdurmayı sıfırlar; `markManual('pick')` `ban` bayrağını etkilemez; çıkışta manuel bayraklar sıfırlanır.
- [ ] **Adım 2–4** kırmızı → uygula → yeşil. **Adım 5: Commit** `feat(core): durdurma kontrolleri ve elle müdahale bayrakları`.

### Görev 7: Pick ve ban kararları (saf mantık)

**Dosyalar:** Oluştur `src/main/modules/champ-select/decide.ts`, `src/main/modules/champ-select/decide.test.ts`

**Arayüzler:**
- `choosePick(i: { view: ChampSelectView; role: Role | ''; byRole: Record<Role, number[]>; general: number[]; pickable: ReadonlySet<number>; blind: boolean }): { championId: number; warnings: string[] } | null` — rol listesi (kör seçimde yalnız `general`), sonra `general`. Sırayla ilk şampiyon: `pickable` içinde, `view.teamBans/enemyBans/teammatePicks/enemyPicks` içinde değil. Sahip olunmayan/seçilemeyen atlanır, `warnings`'e id yazılır. Uygun yoksa `null`.
- `chooseBan(i: { view; role; byRole; general; bannable: ReadonlySet<number> }): { championId: number } | null` — aynı sıra; ek olarak `view.disallowTeammateHoverBan` ise `view.teammateIntents` içindekiler atlanır (oyun da korur, biz de koruruz). Hover canlı izleme: her çağrı güncel `view` ile yeniden hesaplanır.
- `lockDelayMs(i: { timeLeftMs: number; secondsBefore: number }): number | null` — bekleme süresi (ms). `timeLeftMs > secondsBefore*1000` ise `timeLeftMs - secondsBefore*1000`; değilse (kısa aşama) `timeLeftMs/2`. `timeLeftMs` NaN, sonsuz veya ≤ 0 ise `null` (belirsiz = işlem yok).

- [ ] **Adım 1: Testler:** pick: rol listesi ilk sahip olunmayanda ikinciye geçer ve uyarı üretir; ban'lenen/rakip alan atlanır; kör seçimde rol listesi yok sayılıp `general` kullanılır; hepsi uygunsuz → `null`; ban: takım arkadaşı hover'ı olan birinci atlanır, hover kalkınca (yeni `view`) birinci döner (iki çağrı); `lockDelayMs`: 30000/10 → 20000; 6000/10 → 3000; 0 veya negatif → `null`; `NaN` → `null`.
- [ ] **Adım 2–4** kırmızı → uygula → yeşil. **Adım 5: Commit** `feat(champ-select): pick/ban karar mantığı ve kilit zamanı`.

### Görev 8: Şampiyon seçimi modülü (zamanlayıcı ve istekler)

**Dosyalar:** Oluştur `src/main/modules/champ-select/index.ts`, `src/main/modules/champ-select/champSelectModule.test.ts`

**Arayüzler:** `championSelectModule: ModuleManifest` (`id:'champ-select'`). Tüketir: `parseChampSelect`, `choosePick`, `chooseBan`, `lockDelayMs`, `Controls`, `EngineContext`.

Davranış:
- `ChampSelect` fazında ve mod `summoners-rift`, `!controls.isStopped()`, ayar+eylem anahtarı açıkken, her `/lol-champ-select/v1/session` olayında (ve fazla girişte bir kez GET ile senkron) oturumu ayrıştır. Ayrıştırma `null` ise günlüğe uyarı, işlem yok.
- **Hover:** `myPick.inProgress` değilse bile planlama/ban sırasında niyet bildirimi mümkündür (katalog: `PATCH .../actions/{id}`); ancak yalnızca `myPick.actionId` tanımlıysa ve `championId` hedeften farklıysa `PATCH {championId}`. Aynı hedef iki kez gönderilmez.
- **Elle müdahale:** `myPick.championId` (veya `myBan`) bizim son gönderdiğimizden farklı ve ≠ 0 ise `controls.markManual('pick'|'ban')`, o işlemde sonrası sessiz.
- **Kilit:** işlem kullanıcıda (`inProgress`) iken `lockDelayMs` ile **tek** zamanlayıcı; her oturum olayında iptal edilip yeniden kurulur. Tetiklenince son `view` ile yeniden karar → `PATCH` (gerekirse) → `POST .../complete`. İstek hatasında en fazla 2 yeniden deneme, kalan süre yeterse. `completed` ise yeniden kilitlenmez.
- Kör seçim = `!view.hasBanPhase`: ban yok, pick genel listeden. Ban yalnızca `hasBanPhase` ve `myBan` varken. Pick `pickable` listesi `GET /lol-champ-select/v1/pickable-champion-ids`, ban `bannable-champion-ids` (aşama başına bir kez, oturumdaki aşama değişiminde yenilenir).
- Rol değişimi: `myPosition` değişince yeniden değerlendirilir (kilit atılmadıysa). Takas tekliflerine hiç dokunulmaz.
- Faz `ChampSelect`'ten çıkınca bekleyen zamanlayıcı iptal.

- [ ] **Adım 1: Testler** (sahte saat + kayıtlı HTTP sahtesi; fixture oturumundan türetilmiş görünümler): 90 sn'lik pick aşamasında liste `[39, 1]` → önce `PATCH {championId:39}`, sonra `timeLeft−10 sn`'de `POST complete`; hover zaten 39 ise tekrar PATCH yok; kullanıcı 22'ye değiştirince hiç PATCH/complete yok (manuel); oturum olayıyla süre kısalınca zamanlayıcı yeniden kurulur ve tek `complete` gider; `complete` ilk denemede 500 → en çok 2 yeniden deneme; `custom` modda hiç istek yok; ayar kapalı / `stopSelection` → hiç istek yok; ban: takım arkadaşı hover'ı olan birinci atlanıp ikinciye hover, hover kalkınca birinciye döner; kilit 8 sn kala; `hasBanPhase:false` oturumunda ban yok ve pick genel listeden; `ChampSelect→Lobby` bekleyen zamanlayıcıyı iptal eder; yeniden bağlanıp aynı eylem ikinci kez gönderilmez.
- [ ] **Adım 2–4** kırmızı → uygula → yeşil. **Adım 5: Commit** `feat(champ-select): otomatik pick/ban modülü`.

### Görev 9: Rün modülü

**Dosyalar:** Oluştur `src/main/modules/runes/templates.ts`, `src/main/modules/runes/templates.test.ts`, `src/main/modules/runes/index.ts`, `src/main/modules/runes/runesModule.test.ts`

**Arayüzler:**
- `selectTemplate(templates: RuneTemplate[], championId: number, role: Role | ''): RuneTemplate | null` — rol eşleşen şampiyon+rol şablonu genel (rolsüz) şablona üstün.
- `validateTemplate(t: RuneTemplate, styles: unknown): { ok: true } | { ok: false; reason: string }` — `perkIds.length === 9`, ana stilden 4 (1 anahtar taşı + 3), ikincil stilden 2, farklı stiller, her kimlik `perks/styles` verisinde ilgili slotta var, 3 parça kimliği `kStatMod` slotlarında. Stil verisi `GET /lol-perks/v1/styles` (fixture'da `slots[].type: kKeyStone|kMixedRegularSplashable|kStatMod`).
- `runesModule: ModuleManifest` (`id:'runes'`). Davranış: şampiyon kilitlenince (`myPick.completed && championId>0`) ve mod `summoners-rift`, ayar+anahtar açık, `!isStopped`: şablon seç + doğrula → `GET /lol-perks/v1/pages` → adı **tam `[App] Oto Rün`** olan sayfa varsa `PUT /lol-perks/v1/pages/{id}` ile güncelle; yoksa `GET /lol-perks/v1/inventory`, **`canAddCustomPage === true` ise** `POST /lol-perks/v1/pages` oluştur; değilse **hiçbir yazma isteği yok**, günlüğe uyarı "Rün slotu dolu, bir sayfa silersen otomatik rün çalışır" ve lobi için rün pasif. Son olarak `PUT /lol-perks/v1/currentpage` gövde `id` (yalnızca bizim sayfa). Sayfa gövdesi `{ name, primaryStyleId, subStyleId, selectedPerkIds, current: true }`. Aynı şampiyon+rol için iki kez yazma yok.

- [ ] **Adım 1: Testler:** `selectTemplate` rol önceliği; `validateTemplate`: geçerli şablon ok, 8 kimlik/aynı stil iki yerde/geçersiz parça reddedilir (fixture `styles`'ından alınan gerçek kimliklerle); modül: sayfa varsa PUT, yoksa ve `canAddCustomPage:true` ise POST; `canAddCustomPage:false` (fixture `inventory`) ve sayfa yok → sıfır yazma isteği ve uyarı; kullanıcının diğer sayfalarına (fixture `pages`) hiçbir PUT/DELETE gitmez; şablon yoksa veya geçersizse sıfır yazma; `custom` modda sıfır istek.
- [ ] **Adım 2–4** kırmızı → uygula → yeşil. **Adım 5: Commit** `feat(runes): otomatik rün modülü`.

### Görev 10: Motor birleştirme ve uçtan uca test

**Dosyalar:** Oluştur `src/main/engine.ts`, `src/main/engine.test.ts`, `src/main/core/testing/replay.ts`

**Arayüzler:**
- `createEngine(deps: { connection: ConnectionManager; settings: () => AppSettings; modules?: ModuleManifest[]; now?: () => number; setTimer?; clearTimer? }): { start(); stop(); controls: Controls; log: ActivityLog; phase(): GamePhase; mode(): ModeClass | 'unknown'; onChange(cb) }`. Bağlantı olaylarını faz izleyiciye ve modüllere dağıtır; bağlanınca bir kez `gameflow-phase`, `gameflow/session` ve (fazlaysa) champ-select oturumu GET ile senkron; bağlantı kopunca zamanlayıcılar iptal; `InProgress`te modüllere hiç yetki yok.
- `replay.ts`: `fixture` JSONL'ini okuyup `LcuEvent` dizisi veren `loadFixtureEvents(path): { events: LcuEvent[]; snapshots: Map<string, unknown> }`.

- [ ] **Adım 1: Testler:** fixture'ın faz olaylarını motora oynat (özel oyun) → ReadyCheck dahil hiçbir yazma isteği yok (`custom` pasif); aynı olayları `isCustomGame:false` yapılmış kopyayla (harita 11, CLASSIC) oynat, ayarlar açıkken → pick için `PATCH` ve kilit zamanında `complete` gider (sahte saat); bağlantı koparsa bekleyen zamanlayıcı iptal; `InProgress`te hiç istek yok; ilk açılış ayarları (hepsi kapalı) ile sıfır istek.
- [ ] **Adım 2–4** kırmızı → uygula → yeşil; `pnpm test && pnpm typecheck && pnpm lint` tamamen temiz.
- [ ] **Adım 5: Commit** `feat: motor birleştirme ve uçtan uca fixture testleri`.

---

## Kendi İncelememiz

- Kapsam: otomatik kabul (G5), mod ayrımı (G4), pick/ban (G7–8), rün (G9), kontroller (G6), bağlantı/algılama (G3), depolama (G2), günlük (G1), birleştirme (G10). **Plan 3'e kalan:** Electron kabuğu, tipli IPC, React arayüz (yan menü, durum çubuğu, kabul kartı, editör, ilk açılış), tepsi, derleme/NSIS, Data Dragon önbelleği, rün editörü verisi.
- Tip tutarlılığı: `Role`, `AppSettings`, `RuneTemplate` G2'de; `ChampSelectView` G4'te; `Controls` G6'da, `EngineContext` G5'te `controls` alanıyla (G6 tamamlanınca doldurulur: G5 bu alanı opsiyonel tutar, G8–G10 zorunlu kullanır).
- Bilinen belirsizlikler (kayıt yok, kod savunmacı): ban aşaması alan adları, `assignedPosition` değerleri, takım arkadaşı hover'ının hangi alanda geldiği (`championPickIntent`), rün yazma gövdesi. Hepsinde beklenmedik şekil → işlem yok + günlük.
