# LoL Yardımcısı — Kurulum ve Kullanım

## Kurucuyu indirme

1. Deponun **Actions** sekmesini aç ve en üstteki başarılı (yeşil ✓) **build** çalışmasına tıkla.
2. Sayfanın altındaki **Artifacts** bölümünden `lol-helper-setup` dosyasını indir (zip gelir, içinden çıkar).
3. Çıkan `lol-helper-setup-x.y.z.exe` dosyasını çalıştır.

> İndirmek için GitHub hesabına giriş yapmış olman ve depoya erişimin olması gerekir. Artifact'lar 14 gün sonra silinir.

## Windows SmartScreen uyarısı

Kurucu imzasız olduğu için Windows "Windows bilgisayarınızı korudu" uyarısı gösterir. Bu beklenen bir durumdur:

1. **Daha fazla bilgi**'ye tıkla.
2. **Yine de çalıştır**'a tıkla.

Kurulum sihirbazında yükleme klasörünü seçebilirsin. Kurulum yalnızca senin kullanıcın içindir (yönetici izni gerekmez).

## İlk açılış

- Uygulama ilk açılışta kısa bir **tanıtım** gösterir. Tüm adımlar **atlanabilir**.
- İlk açılışta hiçbir otomasyon açık değildir; hepsini sen açarsın.
- Pencereyi kapatırsan uygulama **sistem tepsisine** küçülür. Tamamen çıkmak için tepsi simgesine sağ tıkla → **Çık**.
- Windows ile başlatma varsayılan olarak kapalıdır (Ayarlar'dan açılabilir).
- League istemcisi açıkken uygulama kendiliğinden bağlanır. Üstteki durum çubuğunda bağlantıyı ve oyun aşamasını görürsün.

## Modüller

- **Panel:** Genel durum ve istemci bağlantısı.
- **Otomatik Kabul:** Maç bulunduğunda kabul eder. Kendi anahtarı vardır.
- **Şampiyon Seçimi:** Pick ve ban için öncelik listelerini ayarlarsın. Seçim sırası gelince listendeki ilk uygun şampiyon seçilir.
- **Rünler:** Rün sayfası düzenlenir. Uygulama yalnızca `[App] Oto Rün` adlı sayfaya dokunur; diğer sayfaların değişmez.
- **Etkinlik Günlüğü:** Uygulamanın ne yaptığını ve neden yapmadığını gösterir.
- **Ayarlar:** Genel ayarlar ve **Hakkında** (risk metni burada).

Üst durum çubuğundaki **Bu seçimi durdur** ve **Bu lobiyi durdur** düğmeleri ile Pick/Ban/Rün anahtarları yalnızca o anki şampiyon seçimi için geçerlidir. Otomatik Kabul bunlardan etkilenmez.

## Risk

Bu uygulama Riot Games ile ilişkili değildir ve onaylanmamıştır. İstemcinin resmi olarak desteklenmeyen yerel API'sini kullanır. Riot bu API'yi istediği zaman değiştirebilir, uygulamayı bozabilir ya da kuralları değiştirebilir. Otomatik pick/ban gibi özelliklerin Riot kuralları karşısındaki durumu belirsizdir ve hesabınla ilgili sorumluluk sana aittir.

## Sorun olursa: tanı metni gönderme

1. Soldaki menüden **Etkinlik Günlüğü**'nü aç.
2. **Kopyala**'ya tıkla.
3. Kopyalanan metni sorunu anlatan mesajınla birlikte gönder.

## Kaldırma

**Ayarlar → Uygulamalar → Yüklü uygulamalar** içinden **LoL Yardımcısı**'nı bul ve **Kaldır**'ı seç. Önce tepsiden uygulamadan çıkmayı unutma.
