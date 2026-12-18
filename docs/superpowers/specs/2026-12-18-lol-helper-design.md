# LoL Yardımcı Uygulaması: Tasarım (V1)

Durum: kullanıcı özeti onayladı (2026-12-18). Bu belge o özetin yazılı hâlidir.
Kapsam: yalnızca V1 + önce yapılacak kayıt aracı/spike. V2 bu belgenin dışında.

## Amaç ve neden

League of Legends (Windows) için Electron + React + TypeScript tabanlı, **kişisel kullanım** masaüstü yardımcısı. Sıkıcı, tekrarlayan istemci işlerini (maç kabulü, şampiyon pick/ban, rün sayfası) güvenli ve kontrol edilebilir şekilde otomatikleştirir. Asıl hedef bugünkü özelliklerden çok **genişletilebilirlik**: ileride eğlenceli, farklı modüller eski koda dokunmadan eklenebilmeli.

## Hedefler

- Tüm iletişim LoL istemcisinin yerel LCU API'si (HTTP + WebSocket) üzerinden.
- LCU'ya gereksiz polling yok. WebSocket olaylarıyla tetiklenen, kontrollü istekler.
- Çekirdek (istemci algılama, bağlantı, faz olayları) ile özellik modülleri ayrı. Yeni özellik = yeni modül klasörü.
- Şampiyon listesi, görseller, rün ID'leri koda gömülmez. Data Dragon / istemci verisinden, yama sürümüne göre önbelleklenir.
- Her ekrandan görünen bağlantı durumu, oyun aşaması ve durdurma kontrolleri.

## Hedef olmayanlar (V1)

- Başkalarına dağıtım (Riot kaydı, destek bileti: ayrı iş, takip listesinde).
- Meta/harici kaynaktan rün önerisi veya otomatik uygulama.
- Otomatik güncelleme, kod imzalama, telemetri.
- Özel oyunlarda herhangi bir otomasyon (otomatik kabul dahil).
- Takas tekliflerine (oyuncu/pozisyon) yanıt vermek.
- Uygulama içi rün **önerisi** (editör var, öneri yok).

## Anti-hedefler (başarılı olsa bile başarısızlık sayılır)

- Kullanıcının kendi rün sayfalarından birini silmek, değiştirmek veya üzerine yazmak.
- Kullanıcıyla yarışmak: kullanıcı elle hover/pick/ban yaptıysa o işlemde otomasyon geri çekilmeli.
- İstemci kapalıyken ya da durum belirsizken LCU'ya istek göndermek veya işlem yapmak.
- Ekran tıklama, makro, OCR, oyun belleğine müdahale. Hiçbiri olmayacak.

## Kısıtlar

- Platform: Windows. Geliştirme/test ortamı Linux (bulut), gerçek istemci yalnızca kullanıcının makinesinde.
- LCU API'si Riot tarafından resmi olarak desteklenmiyor. Uç noktalar ve alan adları değişebilir.
- Riot politikası otomatik pick/ban/rün için açık bir izin veya yasak içermiyor (LCU politika sayfasının bir bölümü okunamadı). Hesap riski kullanıcıda. Uygulama bunu açıkça belirtir.
- Arayüz Türkçe. Kod, dosya adları İngilizce.

## Yaklaşımlar

| | Yaklaşım | Artı | Eksi |
|---|---|---|---|
| A (seçildi) | Tek paket, `electron-vite`; çekirdek + modüller Electron'dan bağımsız klasörlerde | En basit; testler Electron'suz çalışır; modül sözleşmesi manifestle zorlanır | Paket sınırı derleyici tarafından değil klasör disipliniyle korunur |
| B | pnpm workspace: `core`, `modules/*`, `app` ayrı paketler | Sınırları derleyici zorlar | V1 için ağır; kurulum/yapı yükü |
| C | Çekirdek ayrı arka plan servisi, arayüz ayrı süreç | Arayüz kapanınca da çalışır | Gereksiz karmaşıklık; tepsi zaten yeterli |

Gerekçe: V1 küçük, tek geliştirici. A sınırı gerekirse sonradan B'ye çevrilebilir (klasörler zaten ayrı).

## Mimari

```
src/
  main/
    core/          istemci algılama, LCU HTTP+WS, olay yayıncısı, faz durum makinesi
    modules/
      auto-accept/
      champ-select/   (pick + ban)
      runes/
    storage/       JSON ayar dosyası (atomik yazma), Data Dragon / perks önbelleği
    ipc/           tipli IPC katmanı
  renderer/        React: yan menü, durum çubuğu, ekranlar
  shared/          tipler, modül manifest şeması
tools/
  lcu-recorder/    geliştirme aracı (uygulamanın parçası değil)
```

**Modül sözleşmesi:** her modül bir manifest döner: `id`, ayar şeması, yan menü ekranı, abone olduğu olaylar. Çekirdek modül listesini manifestlerden kurar. Çekirdek ve modüller Electron API'sine bağımlı olmaz (yalnızca ipc/ ve renderer olur). Böylece testler saf TypeScript ile çalışır.

**İstemci algılama:** istemci kapalıyken LCU'ya hiç istek gitmez. Yerel süreç listesinde `LeagueClientUx` süreci 3 sn'de bir aranır, komut satırından port/token alınır. Bağlanınca bir kez faz ve (varsa) şampiyon seçimi oturumu çekilir, sonrası yalnızca WebSocket. İstemci kapanırsa dinleme bırakılır, yeniden aranır. Şampiyon seçimi sırasında yeniden bağlanmada otomasyon kaldığı yerden değerlendirir.

**Zamanlama:** polling yok. Oturumdaki süre alanlarından tek yerel zamanlayıcı kurulur ("kalan süre − 8/10 sn"), her yeni oturum olayında yeniden hesaplanır. Kilit isteği hatasında kalan süre yettiği sürece en fazla 2 yeniden deneme, olmazsa dur + günlüğe yaz + uyarı. Durum belirsizse otomasyon hiçbir şey yapmaz.

**Faz durum makinesi:** çekirdek `{from, to}` faz olayları ve şampiyon seçimi alt fazlarını (planlama, ban, pick, bitiş) yayınlar. Kurallar:
- Şampiyon seçiminden çıkan her geçiş (dodge, iptal, oyun başlangıcı) bekleyen zamanlayıcıları iptal eder, "bu seçime özel" durum ve anahtarları sıfırlar.
- "Bu lobiyi durdur" yalnızca lobi kapanınca sıfırlanır.
- Otomatik kabul her ReadyCheck için en fazla bir kez kabul eder. Yeni ReadyCheck yeni iptal penceresi.
- `InProgress` sırasında hiçbir modül istek atmaz.
- Hover LCU'nun izin verdiği en erken anda (planlama/ban sırasında niyet bildirimi mümkünse onunla, değilse sıra gelince).

**Veri:** `%APPDATA%` altında şema sürümlü tek JSON (ayarlar, rol listeleri, rün şablonları), atomik yazma (geçici dosya + yeniden adlandırma), bozulursa yedeğe dönüş. Data Dragon ve istemci perks önbelleği ayrı dosya/klasörde, yama sürümü değişince yenilenir. Dil: `tr_TR` (ayarlanabilir).

## Özellikler

### 1. Otomatik kabul
- Özel oyunlar hariç tüm modlarda. ReadyCheck'te varsayılan 2 sn bekler (ayar: 1–5 sn).
- Odağı çalmayan, her zaman üstte duran küçük kart: geri sayım + İptal. İptal yalnızca o ReadyCheck için, kullanıcı elle kabul eder.

### 2. Oyun modu ayrımı
- Sihirdar Vadisi haritası + klasik mod (draft, dereceli, esnek, kör seçim) tanınır. Kuyruk ID listesi tutulmaz.
- Diğer modlar (ARAM, Arena, TFT vb.): yalnızca otomatik kabul.
- Özel oyun: uygulama tamamen pasif.
- Kör seçim: ban yok, pick atanmış role bağlı olmadan **genel pick listesinden**.

### 3. Pick (Sihirdar Vadisi)
- Rol bazlı öncelik listesi (`TOP`, `JUNGLE`, `MIDDLE`, `BOTTOM`, `UTILITY`) + genel yedek liste. Atanmış role göre ilk uygun şampiyon hover edilir.
- Yasaklanan/rakip tarafından alınan/sahip olunmayan/seçilemeyen şampiyon atlanır, sıradaki denenir. Listede sahip olunmayanların yanında uyarı simgesi.
- Kilit: sıra kullanıcıdayken süreye 10 sn kala. Kalan süre zaten 10 sn'den azsa kalanın yarısında. Süre ayarlanabilir.
- Rol takası/atanmış rol değişimi: kilit atılmadıysa yeni rol için yeniden değerlendirilir. Takas tekliflerine dokunulmaz.

### 4. Ban (Sihirdar Vadisi, kör seçim hariç)
- Rol bazlı liste + genel yedek. Takım arkadaşlarının hover'ladığı şampiyon asla yasaklanmaz, sıradakine geçilir.
- Kilit: süre bitimine 8 sn kala (kısa aşamada yarısında), ayarlanabilir. O ana kadar takım hover'ları canlı izlenir, takım arkadaşı vazgeçerse asıl tercihe dönülür.

### 5. Rün (Sihirdar Vadisi)
- Yalnızca kullanıcının uygulama içi editörle oluşturduğu şablonlar uygulanır. Meta/harici kaynak yok.
- Editör: ana ağaç, anahtar taşı, 3 ana rün, ikincil ağaç + 2 rün, 3 istatistik parçası. Parçalar istemcinin rün listesinden (Data Dragon'da yok varsayımı, spike'ta doğrulanır) çekilir, yama sürümüne göre önbelleklenir. Editör kaydetmeden önce geçerliliği doğrular (aynı ağaçtan çift seçim, eksik slot).
- Şablon şampiyon bazlı, isteğe bağlı rol bazlı. Rol bazlı şablon genel şablona üstün.
- Güvenlik: yalnızca `[App] Oto Rün` sayfasına dokunulur. Sayfa yoksa ve slot da yoksa hiçbir sayfa silinmez/yazılmaz: rün o lobi için pasif, UI'da uyarı ("Rün slotu dolu, bir sayfa silersen otomatik rün çalışır").
- Spike hedefi: istemcinin hazır rün sayfasını düzenleyip slot harcamadan istenen sayfayı elde etmek mümkünse o yol tercih edilir, değilse yukarıdaki davranış.

### 6. Durdurma kontrolleri
- Üst durum çubuğu: **Bu seçimi durdur** (şampiyon seçimine özel), **Bu lobiyi durdur** (lobi kapanana kadar, aynı lobiden kuyruğa tekrar girsen de pasif), ayrıca **Pick / Ban / Rün** anahtarları (yalnızca bu şampiyon seçimine özel).
- Otomatik kabul bu kontrollerden etkilenmez, ayrı anahtarı var.
- Kullanıcı elle hover/pick/ban yaparsa o işlem için otomasyon geri çekilir, diğerleri devam eder. Arayüzde tek satır bilgi.

## Arayüz

- Yan menü: Panel, Otomatik Kabul, Şampiyon Seçimi, Rünler, Etkinlik Günlüğü, Ayarlar. Modül girişleri manifestten gelir.
- Sabit üst durum çubuğu: istemci bağlantısı, oyun aşaması, durdurma kontrolleri.
- Etkinlik Günlüğü: otomasyonun ne yaptığı ve nedeni, son birkaç yüz kayıt bellekte.
- Ayarlar: genel (dil, tepsi, başlangıç) + her modülün ayarı. Hakkında: sürüm, risk metni, "Riot Games tarafından onaylanmamıştır" notu.
- Kapat = tepsiye küçül, çıkış tepsi menüsünde. Tek örnek kilidi. Windows ile başlatma varsayılan kapalı.
- İlk açılış: kısa tanıtım (ne yapar / ne yapmaz / risk bilgilendirmesi / modülleri açma). **Tüm adımlar atlanabilir.** İlk açılışta hiçbir otomasyon kendiliğinden açık değil.
- Varsayılanlar: otomatik kabul gecikmesi 2 sn, ban 8 sn kala, pick 10 sn kala. Boş listeli rolde o işlemde hiçbir şey yapılmaz.

**Risk metni taslağı:** "Bu uygulama Riot Games ile ilişkili değildir ve onaylanmamıştır. İstemcinin resmi olarak desteklenmeyen yerel API'sini kullanır. Riot bu API'yi istediği zaman değiştirebilir, uygulamayı bozabilir ya da kuralları değiştirebilir. Otomatik pick/ban gibi özelliklerin Riot kuralları karşısındaki durumu belirsizdir ve hesabınla ilgili sorumluluk sana aittir."

## Süreç ve test

1. **Kayıt aracı + spike (önce).** `tools/lcu-recorder`: kullanıcı Windows'ta Pratik Aracı/özel oyun lobisiyle bir kez çalıştırır, lobi/şampiyon seçimi/rün olaylarını ve ilgili uç nokta yanıtlarını JSON'a döker (token, hesap adı, oyuncu kimlikleri silinmiş). Doğrular: alan adları, zamanlayıcı alanları, hover/niyet davranışı, hazır rün sayfası düzenleme fikri, istatistik parçası kaynağı. Çıktı test fixture'ı olur.
2. **Uygulama.** Çekirdek → auto-accept → champ-select → runes → arayüz.
3. **Testler.** Vitest birim testleri (durum makinesi, öncelik listeleri, zamanlama kuralları, sahte saatle) + sahte LCU sunucusu (kayıtlı oturumları tekrar oynatan HTTP+WS) + gerçek istemcide Pratik Aracıyla el ile doğrulama. Testleri Claude yapar/yaptırır. Resmi "V1 bitti" ölçütü yok, hazır olunca V2'ye geçilir.
4. **Derleme.** GitHub Actions Windows ortamında electron-builder NSIS kurucusu, artifact olarak.

Araçlar: pnpm, Vitest, ESLint + Prettier, electron-builder. Otomatik güncelleme, imzalama, telemetri yok.

## Açık riskler (spike'ta kesinleşir)

- LCU uç nokta ve alan adlarının çoğu hafızadan, doğrulanmadı.
- Hazır rün sayfasını düzenleyerek slot harcamama fikrinin API'den yapılıp yapılamayacağı.
- Planlama/ban sırasında pick niyetinin bildirilip bildirilemeyeceği.
- İstatistik parçalarının kaynağı (Data Dragon'da yok varsayımı).
- Riot politikası: LCU sayfasının bir bölümü okunamadı. Başkasına dağıtım düşünülürse Riot'a kayıt ve destek bileti şart.

## Builder'a bırakılanlar (Claude'un kararları)

- Süreç bulma yöntemi (PowerShell/WMI vs. alternatif), tipli IPC kütüphanesi, bileşen/state yönetimi seçimi.
- Etkinlik günlüğünün tutma boyutu, JSON şema sürümleme ayrıntıları.
- Matt Pocock skill kurulumu (GitHub Issues + varsayılan etiketler) bu proje için tamamlanacak.
