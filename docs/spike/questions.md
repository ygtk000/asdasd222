# Spike soru listesi

Bu liste, LCU kayıt aracının (`tools/lcu-recorder/`) kayıtlarından cevaplanacak soruları toplar. Uç nokta ve alan adlarının çoğu hafızadan yazıldı. Kesin sayılmaz, gerçek kayıtlar belirleyicidir. Plan 2 (uygulama) kullanıcının kayıtları analiz edildikten sonra bu cevaplara göre yazılır.

Genel not: `record` çıktısı `recording.jsonl` dosyasıdır. Başlangıç görüntüleri `kind: "snapshot"`, olaylar ise `uri` alanıyla satırlara yazılır.

## Sorular

- [ ] **1. Uç noktalar:** LCU swagger/openapi dökümünde hangi uç noktalar var (rün sayfaları, öneri/hazır sayfalar, şampiyon seçimi aksiyonları)?
  - Nereye bakılır: `dump-api` -> `api-openapi.json` (yoksa `api-swagger.json` ya da `api-help.json`); gerekirse `explore <yol>` -> `explore-*.json`.
- [ ] **2. Gameflow:** `gameflow-phase` değerleri ve `gameflow/session` içinde harita/oyun modu/özel oyun ayrımını veren alanlar.
  - Nereye bakılır: `record` -> `recording.jsonl` içinde `uri` `/lol-gameflow/v1/gameflow-phase` ve `/lol-gameflow/v1/session` satırları.
- [ ] **3. Süre ve alt faz:** Şampiyon seçimi oturumunda süre alanlarının adları ve alt faz (planlama/ban/pick/bitiş) bilgisi.
  - Nereye bakılır: `record` -> `recording.jsonl` içinde `uri` `/lol-champ-select/v1/session` satırları (zamanlayıcı alanları ve faz değişimi).
- [ ] **4. Aksiyonlar:** `actions` yapısı: ban/pick aksiyonlarının alanları, `isInProgress`, takım arkadaşı hover'larının nereden okunduğu.
  - Nereye bakılır: `record` -> `/lol-champ-select/v1/session` satırlarındaki `actions` ve `myTeam` alanları.
- [ ] **5. Pick niyeti:** Pick niyeti (intent) planlama/ban aşamasında bildirilebiliyor mu?
  - Nereye bakılır: `probe-hover --champion <id> --yes` ekran çıktısı (planlama/ban aşamasında çalıştırılan deneme) ve aynı anın `/lol-champ-select/v1/session` satırları.
- [ ] **6. Rün sayfası yazma:** Rün sayfası oluşturma/düzenleme/silme: alan adları, slot dolunca verilen hata.
  - Nereye bakılır: `probe-runes --yes` ekran çıktısı (adım adım HTTP durum kodları); sayfa şekli için `/lol-perks/v1/pages` satırları ya da `explore /lol-perks/v1/pages` -> `explore-_lol-perks_v1_pages.json`.
- [ ] **7. Hazır/önerilen sayfa:** Hazır/önerilen rün sayfasını düzenleyip slot harcamadan kullanma yolu var mı?
  - Nereye bakılır: `api-*.json` içinde `perks` ile ilgili yollar; `explore /lol-perks/v1/pages` ve `explore /lol-perks/v1/currentpage` çıktıları; `probe-runes` çıktısı.
- [ ] **8. İstatistik parçaları (shards):** Hangi kaynakta ve hangi kimliklerle?
  - Nereye bakılır: `recording.jsonl` içinde `/lol-perks/v1/perks`, `/lol-perks/v1/styles`, `/lol-perks/v1/inventory` snapshot satırları.
- [ ] **9. Şampiyon listeleri:** Sahip olunan ve seçilebilir/yasaklanabilir şampiyon listeleri hangi uç noktalardan.
  - Nereye bakılır: `recording.jsonl` içinde `/lol-champions/v1/owned-champions-minimal`, `/lol-champ-select/v1/pickable-champion-ids`, `/lol-champ-select/v1/bannable-champion-ids` satırları.
- [ ] **10. ReadyCheck:** ReadyCheck durumu ve kabul uç noktası.
  - Nereye bakılır: normal (sıralı olmayan) lobide alınan `recording.jsonl` içinde `/lol-ready-check/v1/ready-check` satırları; kabul yolu için `api-*.json`.

## Kullanıcı ne yapacak

Ayrıntılar için bkz. `tools/lcu-recorder/README.md`.

1. İstemci açıkken `pnpm recorder dump-api` çalıştırın.
2. Pratik Aracı lobisi kurup `pnpm recorder record` başlatın; şampiyon seçiminde hover, pick, ban (varsa takas) yapın, sonra `Ctrl+C` ile durdurun.
3. Mümkünse normal bir lobide ikinci bir kayıt alın (ReadyCheck ve gerçek takım arkadaşı verisi için).
4. İsteğe bağlı: `pnpm recorder probe-runes --yes` ve şampiyon seçimindeyken `pnpm recorder probe-hover --champion <id> --yes` çalıştırıp ekran çıktısını kaydedin. Merak ettiğiniz yollar için `pnpm recorder explore <yol>` kullanın.
5. `recordings/` altındaki dosyalarda çağrıcı adınızı ve tanımlayıcıları arayıp silin, sonra tüm klasörü ve probe çıktılarını paylaşın.
