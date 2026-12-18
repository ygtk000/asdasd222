# LCU Katmanı + Kayıt Aracı + Spike: Uygulama Planı (Plan 1/2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Depo iskeletini kurmak, uygulamanın çekirdeğinde yeniden kullanılacak LCU bağlantı katmanını yazmak ve kullanıcının Windows'ta bir kez çalıştırıp gerçek istemciden doğrulanmış veri (alan adları, olay şekilleri, rün/hover davranışı) toplayacağı kayıt aracını hazırlamak.

**Architecture:** `src/main/core/lcu/` altında Electron'dan bağımsız saf TypeScript LCU katmanı (kimlik bilgisi bulma, HTTP, WebSocket). `tools/lcu-recorder/` bu katmanı kullanan, uygulamanın parçası olmayan bir geliştirme aracı: olay güdümlü kayıt (polling yok), kişisel veriyi silen sanitizer, salt-okunur API dökümü, ve açık onay isteyen iki küçük yazma denemesi (probe).

**Tech Stack:** Node ≥ 20, TypeScript (strict), pnpm, Vitest, tsx, `ws`, `selfsigned` (test), ESLint + typescript-eslint, Prettier. Sürümleri kurarken güncel dokümana bak.

**Spec:** `docs/superpowers/specs/2026-12-18-lol-helper-design.md`

## Global Constraints

- Tüm iletişim LoL istemcisinin yerel LCU API'si (HTTP + WebSocket) üzerinden. Ekran tıklama, makro, OCR, oyun belleğine müdahale yok.
- LCU'ya gereksiz polling yok: istekler yalnızca bağlantı başlangıcında ve faz değişimi olaylarında.
- İstemci kapalıyken LCU'ya istek gönderilmez. Kimlik bilgisi yoksa araç temiz bir hata ile çıkar.
- Kullanıcının kendi rün sayfaları hiçbir koşulda silinmez/değiştirilmez. Yazma denemeleri yalnızca adı `[App] Probe` olan sayfaya dokunur.
- Kayıt çıktılarında token, hesap adı, kimlik değerleri bulunmaz (sanitizer).
- Arayüz/kullanıcıya dönük metinler Türkçe. Kod, dosya ve tanımlayıcı adları İngilizce.
- Araçlar: pnpm, Vitest, ESLint + Prettier. Telemetri yok.
- Geliştirme ortamı Linux (testler burada çalışır), kayıt aracının gerçek çalıştırılması kullanıcının Windows makinesinde.

## Review Focus

1. İstemci kapalı: araç çökmez, "LoL istemcisi bulunamadı" der, çıkış kodu 2 (Task 2, 7).
2. Komut satırı farklı biçimde gelir (tırnaklı, argüman sırası farklı, token `_` ve `-` içerir): doğru ayrıştırılır, eksikse `null` (Task 2).
3. Sanitizer iç içe dizilerde (`myTeam[].summonerName`) ve tekrarlayan değerlerde sızdırmaz, aynı değer aynı takma adı alır, girdiyi değiştirmez (Task 4).
4. Kayıt sırasında istemci kapanır (WebSocket düşer): dosya yazılır ve kapatılır, araç temiz çıkar (Task 5).
5. Yazma denemesi `--yes` olmadan çalışmaz. Deneme sırasında hata olsa bile oluşturulan `[App] Probe` sayfası silinir, başka sayfa silinmez/değişmez (Task 6, 7).

---

### Task 1: Depo iskeleti ve araç zinciri

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `eslint.config.js`, `.prettierrc`, `.gitignore`
- Create: `src/shared/smoke.test.ts` (geçici duman testi, Task 2'de silinir)

**Interfaces:**
- Produces: `pnpm test` (Vitest, tek seferlik), `pnpm lint`, `pnpm typecheck` komutları. `pnpm recorder` betiği Task 7'de eklenir.

- [ ] **Step 1: Failing test.** `src/shared/smoke.test.ts` içinde `it('çalışır', () => expect(1 + 1).toBe(2))`.
- [ ] **Step 2: Çalıştır, FAIL gör.** `pnpm test` → "komut yok / vitest bulunamadı".
- [ ] **Step 3: İskeleti kur.** `package.json` (`"type": "module"`, `"packageManager"` pnpm, betikler: `test` = `vitest run`, `lint`, `typecheck` = `tsc --noEmit`), strict `tsconfig.json` (ESM, `moduleResolution: bundler`, `include: ["src", "tools"]`), `.gitignore` (`node_modules`, `dist`, `recordings/`, `.env`). Dev bağımlılıkları: `typescript vitest tsx eslint typescript-eslint prettier @types/node ws @types/ws selfsigned`. `ws` çalışma zamanı bağımlılığıdır (`dependencies`).
- [ ] **Step 4: Çalıştır, PASS gör.** `pnpm test && pnpm typecheck && pnpm lint` → hepsi yeşil.
- [ ] **Step 5: Commit.** `git add -A && git commit -m "chore: proje iskeleti ve araç zinciri"`

---

### Task 2: LCU kimlik bilgisi bulma

**Files:**
- Create: `src/main/core/lcu/types.ts`, `src/main/core/lcu/credentials.ts`
- Test: `src/main/core/lcu/credentials.test.ts`
- Delete: `src/shared/smoke.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  ```ts
  export interface LcuCredentials { port: number; token: string }
  export interface HttpResponse { status: number; body: unknown }
  export interface LcuHttp {
    get(path: string): Promise<HttpResponse>
    request(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<HttpResponse>
  }
  export interface LcuEvent { uri: string; eventType: 'Create' | 'Update' | 'Delete'; data: unknown }
  export interface LcuSocket {
    onEvent(cb: (e: LcuEvent) => void): () => void   // dönen fonksiyon aboneliği bırakır
    onClose(cb: () => void): void
    close(): void
  }
  ```
- Produces (`credentials.ts`):
  - `parseClientCommandLine(commandLine: string): LcuCredentials | null`
  - `type CommandRunner = (command: string, args: readonly string[]) => Promise<string>`
  - `discoverCredentials(run?: CommandRunner): Promise<LcuCredentials | null>`

- [ ] **Step 1: Failing test.** `parseClientCommandLine` için: (a) `'"C:\\...\\LeagueClientUx.exe" "--app-port=51234" "--remote-auth-token=ab_C-d12"'` → `{ port: 51234, token: 'ab_C-d12' }`; (b) argüman sırası ters ve tırnaksız → aynı sonuç; (c) token yok → `null`; (d) port sayı değil → `null`. `discoverCredentials` için sahte `run`: çıktı geçerli komut satırı → kimlik bilgisi; boş çıktı → `null`; `run` hata fırlatırsa → `null` (çökmez).
- [ ] **Step 2: Çalıştır, FAIL gör.** `pnpm vitest run src/main/core/lcu/credentials.test.ts` → modül bulunamadı.
- [ ] **Step 3: Uygula.** `types.ts` yukarıdaki gibi. `parseClientCommandLine`: iki regex (`--app-port=(\d+)`, `--remote-auth-token=([^"\s]+)`). `discoverCredentials`: varsayılan `run` Windows'ta `powershell.exe -NoProfile -Command` ile `Get-CimInstance Win32_Process -Filter "Name='LeagueClientUx.exe'" | Select-Object -ExpandProperty CommandLine` çalıştırır. Birden fazla satır gelirse ilk geçerli olanı döndürür.
- [ ] **Step 4: Çalıştır, PASS gör.**
- [ ] **Step 5: Commit.** `git commit -m "feat(lcu): istemci komut satırından kimlik bilgisi bulma"`

---

### Task 3: LCU HTTP ve WebSocket istemcileri

**Files:**
- Create: `src/main/core/lcu/http.ts`, `src/main/core/lcu/socket.ts`
- Test: `src/main/core/lcu/http.test.ts`, `src/main/core/lcu/socket.test.ts`
- Create (test yardımcısı): `src/main/core/lcu/testing/fakeLcuServer.ts`

**Interfaces:**
- Consumes: `LcuCredentials`, `LcuHttp`, `LcuSocket`, `LcuEvent` (Task 2).
- Produces: `createLcuHttp(creds: LcuCredentials): LcuHttp`, `connectLcuSocket(creds: LcuCredentials): Promise<LcuSocket>`, `startFakeLcuServer(opts: { token: string }): Promise<{ port: number; push(e: LcuEvent): void; closeSockets(): void; requests: { method: string; path: string; body: unknown }[]; setResponse(method: string, path: string, res: HttpResponse): void; stop(): Promise<void> }>` (`selfsigned` sertifikasıyla `127.0.0.1` üzerinde https + wss).

- [ ] **Step 1: Failing test (http).** Sahte sunucuya karşı: `get('/x')` isteği `Authorization: Basic base64('riot:'+token)` başlığıyla gider ve JSON gövde döner; 204 → `body` `undefined`; JSON olmayan gövde → ham string; `request('PATCH', path, {a:1})` gövdeyi JSON gönderir.
- [ ] **Step 2: Failing test (socket).** `connectLcuSocket` bağlanınca sunucu `[5,"OnJsonApiEvent"]` mesajını alır. Sunucu `[8,"OnJsonApiEvent",{uri,eventType,data}]` yollayınca `onEvent` geri çağrısı `LcuEvent` alır. Boş ya da bozuk JSON mesajı yok sayılır (çökmez). `closeSockets()` → `onClose` tetiklenir. `onEvent`'in döndürdüğü fonksiyon aboneliği bırakır.
- [ ] **Step 3: Çalıştır, FAIL gör.** `pnpm vitest run src/main/core/lcu`
- [ ] **Step 4: Uygula.** İkisi de yalnızca `127.0.0.1`'e bağlanır (host sabit, parametre değil). Riot'un self-signed sertifikası için `rejectUnauthorized: false` yalnızca bu loopback ajanında. HTTP için `node:https`, socket için `ws`.
- [ ] **Step 5: Çalıştır, PASS gör.**
- [ ] **Step 6: Commit.** `git commit -m "feat(lcu): HTTP ve WebSocket istemcileri + sahte LCU sunucusu"`

---

### Task 4: Sanitizer

**Files:**
- Create: `tools/lcu-recorder/sanitize.ts`
- Test: `tools/lcu-recorder/sanitize.test.ts`

**Interfaces:**
- Produces: `createSanitizer(): (value: unknown) => unknown`. Aynı sanitizer örneği içinde aynı değer aynı takma adı alır.

- [ ] **Step 1: Failing test.**
  - `{ token: 'abc', authorization: 'Basic x', password: 'p' }` → üç değer de `'[REDACTED]'`.
  - Anahtar adları büyük/küçük harf duyarsız: `puuid, summonerId, accountId, summonerName, gameName, tagLine, riotId, riotIdGameName, riotIdTagline, displayName, obfuscatedPuuid, obfuscatedSummonerId` değerleri `<anahtar>-<n>` ya da `Player-<n>` biçimli takma adlara dönüşür. Ad alanları `Player-<n>`, kimlik alanları `<anahtar>-<n>`.
  - Derin iç içe: `{ myTeam: [{ summonerName: 'A', cellId: 0, championId: 5 }, { summonerName: 'B', cellId: 1 }] }` → adlar değişir, `cellId` ve `championId` aynen kalır. Aynı ad iki yerde → aynı takma ad, farklı ad → farklı takma ad.
  - Girdi nesnesi değişmez (derin kopya döner). `null`, sayı, string, boş dizi aynen geçer.
- [ ] **Step 2: Çalıştır, FAIL gör.** `pnpm vitest run tools/lcu-recorder/sanitize.test.ts`
- [ ] **Step 3: Uygula** `createSanitizer`. Özyinelemeli gezinme; hassas anahtar listesi sabit bir `ReadonlySet<string>` (küçük harfli).
- [ ] **Step 4: Çalıştır, PASS gör.**
- [ ] **Step 5: Commit.** `git commit -m "feat(recorder): kişisel veriyi silen sanitizer"`

---

### Task 5: Kayıt çekirdeği ve JSONL yazıcı

**Files:**
- Create: `tools/lcu-recorder/sink.ts`, `tools/lcu-recorder/recorder.ts`
- Test: `tools/lcu-recorder/sink.test.ts`, `tools/lcu-recorder/recorder.test.ts`

**Interfaces:**
- Consumes: `LcuHttp`, `LcuSocket`, `LcuEvent` (Task 2), `createSanitizer` (Task 4).
- Produces:
  ```ts
  export interface RecordLine {
    t: number; kind: 'snapshot' | 'event'
    uri: string; eventType?: string; status?: number; error?: string; data?: unknown
  }
  export interface RecordSink { write(line: RecordLine): void; close(): Promise<void> }
  export function createJsonlSink(filePath: string): RecordSink
  export const DEFAULT_SNAPSHOT_PATHS: readonly string[]
  export const DEFAULT_EVENT_PREFIXES: readonly string[]
  export interface RecorderDeps {
    http: LcuHttp; socket: LcuSocket; sink: RecordSink
    sanitize: (v: unknown) => unknown; clock: () => number
    snapshotPaths: readonly string[]; eventPrefixes: readonly string[]
  }
  export function startRecording(deps: RecorderDeps): { stop(): Promise<void>; done: Promise<void> }
  ```
- `DEFAULT_SNAPSHOT_PATHS` (hafızadan, doğrulanmamış; 404'ler de kayıt olarak değerlidir): `/lol-gameflow/v1/gameflow-phase`, `/lol-gameflow/v1/session`, `/lol-lobby/v2/lobby`, `/lol-champ-select/v1/session`, `/lol-champ-select/v1/pickable-champion-ids`, `/lol-champ-select/v1/bannable-champion-ids`, `/lol-champions/v1/owned-champions-minimal`, `/lol-perks/v1/pages`, `/lol-perks/v1/currentpage`, `/lol-perks/v1/inventory`, `/lol-perks/v1/perks`, `/lol-perks/v1/styles`, `/lol-ready-check/v1/ready-check`.
- `DEFAULT_EVENT_PREFIXES`: `/lol-gameflow`, `/lol-lobby`, `/lol-champ-select`, `/lol-ready-check`, `/lol-perks`.

- [ ] **Step 1: Failing test (sink).** Geçici klasörde `createJsonlSink(join(dir,'a.jsonl'))`: iki `write` + `close` sonrası dosyada iki satır, her biri geçerli JSON ve `RecordLine`'a eşit. `close` iki kez çağrılırsa hata yok.
- [ ] **Step 2: Failing test (recorder), sahte http/socket ile.**
  - Başlangıçta `snapshotPaths` sayısı kadar GET atılır ve her biri `kind:'snapshot'` satırı yazar.
  - `eventPrefixes` ile eşleşmeyen olay yazılmaz, eşleşen `kind:'event'` yazar.
  - `/lol-gameflow/v1/gameflow-phase` `Update` olayı yeni bir snapshot turu başlatır (toplam GET = 2 × yol sayısı). 50 faz-dışı olay sonrası GET sayısı değişmez (**polling yok**).
  - Tek bir GET hata fırlatırsa o satır `status: 0, error` olur, diğerleri devam eder.
  - Yazılan `data` sanitize edilmiştir (`summonerName` takma ad).
  - `socket.onClose` → `done` çözülür, sink bir kez kapanır. `stop()` aynı şeyi yapar ve ikinci çağrıda hata vermez.
- [ ] **Step 3: Çalıştır, FAIL gör.** `pnpm vitest run tools/lcu-recorder`
- [ ] **Step 4: Uygula.** `createJsonlSink`: `node:fs` yazma akışı, `write` satır sonu ekler. `startRecording`: başlangıç snapshot'ı, `socket.onEvent` aboneliği, faz olayında yeniden snapshot (aynı anda bir tur, çakışan tur birleşir), kapanışta kaynakları serbest bırak.
- [ ] **Step 5: Çalıştır, PASS gör.**
- [ ] **Step 6: Commit.** `git commit -m "feat(recorder): olay güdümlü kayıt çekirdeği ve JSONL yazıcı"`

---

### Task 6: API dökümü, explore ve yazma denemeleri (probe)

**Files:**
- Create: `tools/lcu-recorder/dumpApi.ts`, `tools/lcu-recorder/probes.ts`
- Test: `tools/lcu-recorder/dumpApi.test.ts`, `tools/lcu-recorder/probes.test.ts`

**Interfaces:**
- Consumes: `LcuHttp` (Task 2), `createSanitizer` (Task 4).
- Produces:
  ```ts
  export function dumpApi(http: LcuHttp, outDir: string): Promise<{ file: string; sourcePath: string } | null>
  export function explore(http: LcuHttp, path: string, outDir: string): Promise<string>  // yazılan dosya yolu
  export class ConfirmationRequired extends Error {}
  export interface ProbeStep { name: string; status: number; note?: string }
  export interface ProbeReport { probe: string; steps: ProbeStep[] }
  export function probeRunePage(http: LcuHttp, opts: { confirmed: boolean }): Promise<ProbeReport>
  export function probeHover(http: LcuHttp, opts: { confirmed: boolean; championId: number }): Promise<ProbeReport>
  ```

- [ ] **Step 1: Failing test (dumpApi/explore).** `dumpApi`: sırayla `/swagger/v3/openapi.json`, `/swagger/v2/swagger.json`, `/help` denenir, ilk 200'ü `outDir/api-<ad>.json` yazar ve döner. Hepsi 404 ise `null`. `explore`: yalnızca GET atar, yanıtı sanitize edip `outDir/explore-<yol-güvenli-ad>.json` yazar (yol `/` karakterleri `_`).
- [ ] **Step 2: Failing test (probeRunePage), sahte http ile.**
  - `confirmed:false` → `ConfirmationRequired` fırlatır ve hiç istek atılmaz.
  - Akış: `GET /lol-perks/v1/currentpage` → bu sayfanın rünlerinden kopyayla `POST /lol-perks/v1/pages` `{ name: '[App] Probe', ... }` → `PUT /lol-perks/v1/pages/{id}` (ad `[App] Probe 2`) → `DELETE /lol-perks/v1/pages/{id}`. Rapor her adımın durumunu içerir.
  - `POST` 4xx dönerse (slot yok): rapor `created:false` notu içerir, `PUT`/`DELETE` atılmaz.
  - `PUT` hata alırsa bile `DELETE` yine atılır (finally). Kullanıcının başka sayfaları için hiçbir `PUT`/`DELETE` atılmaz (sahte sunucudaki diğer sayfa kimlikleri istek listesinde yok).
- [ ] **Step 3: Failing test (probeHover).** `confirmed:false` → `ConfirmationRequired`. Oturumda `localPlayerCellId` için `isInProgress` bir aksiyon varsa `PATCH /lol-champ-select/v1/session/actions/{id}` gövdesi tam olarak `{ championId }`'dir (`completed`/kilit alanı yok). Aksiyon yoksa PATCH atılmaz, rapor `no-action-in-progress` notu içerir.
- [ ] **Step 4: Çalıştır, FAIL gör.** `pnpm vitest run tools/lcu-recorder`
- [ ] **Step 5: Uygula.** Sayfa kimliği ve alan adları (`id`, `name`, `primaryStyleId`, `subStyleId`, `selectedPerkIds`, `current`) hafızadan, doğrulanmamış. Kopya `currentpage` yanıtındaki alanlardan kurulur ve rapora ham yanıt durumu yazılır. Yanıt alanları beklenenden farklıysa deneme hata fırlatmaz, adımı `note` ile raporlar.
- [ ] **Step 6: Çalıştır, PASS gör.**
- [ ] **Step 7: Commit.** `git commit -m "feat(recorder): API dökümü, explore ve onaylı yazma denemeleri"`

---

### Task 7: Komut satırı, README ve derleme betiği

**Files:**
- Create: `tools/lcu-recorder/cli.ts`, `tools/lcu-recorder/README.md`
- Modify: `package.json` (betik: `"recorder": "tsx tools/lcu-recorder/cli.ts"`)
- Test: `tools/lcu-recorder/cli.test.ts`

**Interfaces:**
- Consumes: Task 2–6'daki tüm sağlayıcılar.
- Produces:
  ```ts
  export type CliCommand =
    | { name: 'record'; out?: string }
    | { name: 'dump-api'; out?: string }
    | { name: 'explore'; path: string; out?: string }
    | { name: 'probe-runes'; yes: boolean }
    | { name: 'probe-hover'; yes: boolean; championId: number }
  export class UsageError extends Error {}
  export function parseCliArgs(argv: readonly string[]): CliCommand
  export function defaultOutDir(now: Date): string   // 'recordings/2026-12-18T12-00-00Z', ':' içermez
  export function run(argv: readonly string[], deps?: Partial<CliDeps>): Promise<number>  // çıkış kodu
  ```
  `CliDeps`: `discover`, `createHttp`, `connectSocket`, `now`, `log` (test için değiştirilebilir).

- [ ] **Step 1: Failing test.** `parseCliArgs`: `['record']`, `['record','--out','x']`, `['explore','/lol-perks/v1/pages']`, `['probe-runes','--yes']`, `['probe-hover','--champion','103','--yes']` doğru ayrışır. Bilinmeyen komut/eksik `--champion` → `UsageError` (mesaj Türkçe kullanım metni). `defaultOutDir` çıktısı `:` içermez. `run(['record'], { discover: async () => null })` → `2` ve log `LoL istemcisi bulunamadı` içerir, hiç http/socket oluşturulmaz. `run(['probe-runes'])` (`--yes` yok) → çıkış kodu `1`, hiç istek atılmaz. `run(['record'])` sahte bağımlılıklarla: kayıt başlar, soket kapanınca `0` döner.
- [ ] **Step 2: Çalıştır, FAIL gör.** `pnpm vitest run tools/lcu-recorder/cli.test.ts`
- [ ] **Step 3: Uygula** `parseCliArgs`, `defaultOutDir`, `run`. `record` Ctrl+C ile (`SIGINT`) `stop()` çağırır.
- [ ] **Step 4: README yaz (Türkçe).** İçerik: gereksinimler (Windows, Node ≥ 20, pnpm), `pnpm install`, komutlar ve ne yaptıkları, **Pratik Aracı** lobisiyle önerilen kayıt akışı (ReadyCheck yok ama şampiyon seçimi var; mümkünse sıradaki bir sıralı olmayan lobide de bir kayıt), yazma denemelerinin ne yaptığı ve `--yes` gerekliliği, çıktıyı paylaşmadan önce `recordings/` dosyalarını gözle kontrol et uyarısı, hangi dosyaları göndereceği.
- [ ] **Step 5: Çalıştır, PASS gör.** `pnpm test && pnpm typecheck && pnpm lint` yeşil.
- [ ] **Step 6: Commit.** `git commit -m "feat(recorder): komut satırı ve kullanım kılavuzu"`

---

### Task 8: Spike soru listesi ve devir

**Files:**
- Create: `docs/spike/questions.md`

**Interfaces:**
- Produces: kullanıcının kayıtlarından cevaplanacak soru listesi. Plan 2 bu cevaplara göre yazılır.

- [ ] **Step 1: Soruları yaz** (her biri `- [ ]`, cevap dosyası/alan adıyla):
  1. LCU swagger/openapi dökümünde hangi uç noktalar var (rün sayfaları, öneri/hazır sayfalar, şampiyon seçimi aksiyonları)?
  2. `gameflow-phase` değerleri ve `gameflow/session` içinde harita/oyun modu/özel oyun ayrımını veren alanlar.
  3. Şampiyon seçimi oturumunda süre alanlarının adları ve alt faz (planlama/ban/pick/bitiş) bilgisi.
  4. `actions` yapısı: ban/pick aksiyonlarının alanları, `isInProgress`, takım arkadaşı hover'larının nereden okunduğu.
  5. Pick niyeti (intent) planlama/ban aşamasında bildirilebiliyor mu (`probe-hover` sonucu)?
  6. Rün sayfası oluşturma/düzenleme/silme: alan adları, slot dolunca verilen hata (`probe-runes` sonucu).
  7. Hazır/önerilen rün sayfasını düzenleyip slot harcamadan kullanma yolu var mı?
  8. İstatistik parçaları (shards) hangi kaynakta ve hangi kimliklerle?
  9. Sahip olunan ve seçilebilir/yasaklanabilir şampiyon listeleri hangi uç noktalardan.
  10. ReadyCheck durumu ve kabul uç noktası.
- [ ] **Step 2: Commit ve devir.** `git commit -m "docs: spike soru listesi"`. Ardından kullanıcıya: README adımlarıyla kaydı alıp `recordings/` içeriğini paylaşması söylenir. **Plan 2** (uygulama) kayıtlar geldikten sonra yazılır.

---

## Self-Review notları

- **Kapsam:** Spec'in "Süreç ve test → 1. Kayıt aracı + spike" maddesi ve çekirdeğin LCU katmanı bu planda. Uygulamanın geri kalanı (faz durum makinesi, modüller, arayüz, depolama, paketleme, Actions) bilinçli olarak Plan 2'de: alan adları spike'a bağlı.
- **Tip tutarlılığı:** `LcuCredentials`, `LcuHttp`, `LcuSocket`, `LcuEvent`, `RecordSink`, `RecordLine`, `ProbeReport` adları görevler arasında aynı.
- **Orantı:** Kod blokları yalnızca arayüzleri taşıyor, gövdeleri yazılmadı.
- **Açık varsayımlar:** uç nokta ve alan adları hafızadan. Plan bunları kesin saymıyor. Kayıt aracı 404/farklı şekilleri kayıt olarak değerli sayıyor.
