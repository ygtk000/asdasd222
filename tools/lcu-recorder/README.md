# LCU Kayıt Aracı

League istemcisinin (LCU) yerel API'sinden ve olay akışından, şampiyon seçimi sırasında neler olduğunu kaydeder. Amaç: gerçek veri şekillerini görmek. Kayıtlar kişisel kullanım içindir.

## Gereksinimler

- Windows (istemci süreci PowerShell ile bulunur)
- Node.js >= 20
- pnpm

```
pnpm install
```

## Komutlar

Hepsi `pnpm recorder <komut>` ile çalışır. İstemci açık değilse `LoL istemcisi bulunamadı` yazar ve çıkış kodu `2` olur.

| Komut | Ne yapar |
| --- | --- |
| `record [--out <klasör>]` | Başlangıç görüntülerini alır, sonra olayları `recording.jsonl` dosyasına yazar. `Ctrl+C` ile ya da istemci kapanınca temiz biçimde durur. |
| `dump-api [--out <klasör>]` | İstemcinin API tanımını (openapi / swagger / help) temizleyip `api-*.json` olarak yazar. |
| `explore <yol> [--out <klasör>]` | Verilen yola tek bir GET atar, yanıtı `explore-*.json` olarak yazar. Örnek: `pnpm recorder explore /lol-perks/v1/pages` |
| `probe-runes --yes` | Rün sayfası yazma denemesi (aşağıya bakın). |
| `probe-hover --champion <id> --yes` | Şampiyon seçiminde sırası gelen aksiyona hover denemesi (aşağıya bakın). |

Varsayılan çıktı klasörü `recordings/<ISO zaman damgası>` biçimindedir (`:` yerine `-`, ör. `recordings/2026-12-18T12-00-00Z`).

## Önerilen kayıt akışı

1. İstemciyi açın. Bir terminalde `pnpm recorder dump-api` çalıştırın.
2. **Pratik Aracı** lobisi kurun (şampiyon seçimi vardır; ReadyCheck yoktur). Başka bir terminalde `pnpm recorder record` başlatın.
3. Lobiyi başlatın, şampiyon seçimini yapın (hover, pick, ban; takas varsa onu da deneyin), oyuna girin ya da lobiden çıkın.
4. `Ctrl+C` ile kaydı durdurun.
5. Mümkünse sıralı olmayan (normal) bir lobide de bir kayıt daha alın; ReadyCheck ve gerçek takım arkadaşlı şampiyon seçimi verisi için.
6. İsterseniz `explore` ile merak ettiğiniz yolları okuyun.

## Yazma denemeleri

Bu iki komut istemciye yazar, bu yüzden `--yes` olmadan hiçbir istek atmadan çıkış kodu `1` ile durur.

- `probe-runes --yes`: Yalnızca adı `[App] Probe` (ve `[App] Probe 2`) olan bir rün sayfası oluşturur, günceller ve siler. Sizin sayfalarınıza dokunmaz.
- `probe-hover --champion <id> --yes`: Şampiyon seçimindeyken sırası gelen aksiyona yalnızca hover yapar; asla kilitlemez. Sırası gelen aksiyon yoksa hiçbir şey yapmaz.

Sonuç adım adım HTTP durum kodlarıyla ekrana yazılır.

## UYARI: paylaşmadan önce kontrol edin

Temizleyici (sanitizer) alanları yalnızca anahtar adındaki desenlere göre ayıklar (ör. `token`, `password`, `...SummonerName`, `...Puuid`); değerin içeriğine bakmaz. Bu desenler dışındaki alanlarda **çağrıcı adınız (summoner name), Riot ID'niz ya da başka bir tanımlayıcı** kalmış olabilir. Göndermeden önce `recordings/` altındaki dosyaları açıp kendi adınızı ve tanımlayıcıları arayın; bulursanız silin.

Özellikle `/lol-perks/v1/pages` kayıtları **kendi rün sayfası adlarınızı** içerir; bunlar serbest metindir ve temizlenmez. Rün sayfası adlarında ya da başka serbest metin alanlarında adınız geçebilir, dosyaları göndermeden önce gözle tarayın.

`recordings/` klasörü git tarafından yok sayılır, bu yüzden dosyaları elle paylaşmanız gerekir.

## Geri gönderilecek dosyalar

Kayıt klasörünün altındaki **her şey**:

- `recording.jsonl` (her kayıt için)
- `api-*.json` (`dump-api` çıktısı)
- `explore-*.json` (varsa)

Probe komutlarının ekran çıktısını da metin olarak ekleyin.
