# Kulucka CRM Desktop

Kuluçka için tek bilgisayar kullanımına uygun masaüstü CRM uygulaması.

## Teknoloji

- Electron + React + TypeScript
- Local SQLite (`better-sqlite3`)
- Offline veri saklama ve tek cihaz yönetim modeli

## Geliştirme

```bash
npm install
npm run dev
```

`npm run dev` komutu Vite ve Electron'u beraber başlatır.

## Üretim Çıktısı

### Windows (bu bilgisayarda)

```bash
npm run build:desktop:win
```

`release/` klasörüne portable `.exe` üretir.

### Mac DMG (GitHub Actions)

Mac paketi Windows’ta üretilemez. GitHub Actions ile alınır:

1. Repo’yu GitHub’a push et
2. GitHub → **Settings → Secrets and variables → Actions** içine ekle:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
3. **Actions → Build Desktop → Run workflow**
4. Bitince **Artifacts** bölümünden `KuluckaCRM-mac` indir (`.dmg` + `.zip`)

İlk açılışta macOS uyarısı gelirse: **Sistem Ayarları → Gizlilik ve Güvenlik → Yine de Aç**

Yerel Mac’te üretmek için:

```bash
npm run build:desktop:mac
```


## Veritabanı

Uygulama veritabanı her cihazda aşağıdaki dizine oluşur:

- `%APPDATA%/<uygulama>/data/kulucka-crm.db`

Arayüzdeki **Veritabanı yedeği al** butonu ile `.db` dosyasının harici kopyası alınabilir.

## Yedekleme ve Geri Yükleme

- Dahili yedekler: `%APPDATA%/<uygulama>/backups/`
- Uygulama her gün otomatik bir dahili yedek oluşturur.
- `Yedekleme` sekmesinden otomatik yedek saklama limiti (`son N yedek`) ayarlanabilir.
- `Yedekleme` sekmesi son otomatik yedek ve bir sonraki otomatik kontrol zamanını gösterir.
- `Yedekleme` sekmesindeki **Yedek Klasörünü Aç** butonu ile klasöre doğrudan erişebilirsiniz.
- `Yedekleme` sekmesinden manuel dahili yedek alabilir ve listeden geri yükleyebilirsiniz.
- Geri yükleme işleminden hemen önce mevcut veritabanının otomatik emniyet yedeği alınır.
- Harici `.db` yedeği alma seçeneği de korunmuştur.

## Aktivite Zaman Çizelgesi

- `Aktivite` sekmesi son işlemleri kronolojik olarak gösterir.
- Aday, görev, iletişim, evrak, başvuru checklist, burs, ödeme, rapor ve yedekleme işlemleri otomatik olarak loglanır.
- Otomatik yedekleme işlemleri de zaman çizelgesine `Sistem` aktörü ile eklenir.

## Uyarı Merkezi

- `Dashboard` içinde gecikmiş ödemeler kırmızı uyarı kartında listelenir.
- Bugün vadeli ve önümüzdeki 3 gün içinde yaklaşan ödeme/checklist kayıtları ayrı kartlarda gösterilir.
- Uyarı satırlarından tek tıkla ilgili adaya veya ödeme kaydına geçiş yapılabilir.
- Bugün vadeli checklist/ödeme/iletişim için masaüstü hatırlatma bildirimi gösterilir.
- Dashboard uyarı kartlarından hızlı aksiyonlar kullanılabilir: **Ertele (1 gün)** / **Tamamlandı**.

## İletişim Geçmişi ve Takip

- `İletişim` sekmesinden aday bazlı arama/WhatsApp/e-posta gibi görüşmeler kaydedilir.
- Kayıtlara `sonraki takip tarihi` atanabilir; takip tamamlandığında tek tıkla temizlenebilir.
- `Dashboard` içinde bugün iletişim kurulacak adaylar ayrı kartta listelenir.
- İletişim işlemleri `Aktivite` zaman çizelgesine otomatik loglanır.

## Evrak Merkezi

- `Evrak Merkezi` sekmesinden aday bazlı dosya seçip yükleme yapılır.
- Evraklar checklist maddelerine manuel veya başlığa göre otomatik bağlanabilir.
- Checklist bağlı evrak yüklenince ilgili madde otomatik tamamlanır.
- Checklist'e bağlı son evrak silinirse madde otomatik olarak tekrar beklemeye alınır.
- Zorunlu evrak şablonları tek tuşla checklist'e eklenebilir ve durum tablosunda takip edilir.
- Uygulama içi evrak önizleme (PDF, görsel, metin) desteklenir.
- Evrak arşivi ekranından dosya açma/silme işlemleri yapılabilir.
- Eksik evrak takibi bölümünde dosyası olmayan checklist maddeleri listelenir.

## Veli PDF Raporu (MVP)

- `Öğrenci Adayları` listesindeki **Veli PDF** butonu ile aday bazlı rapor üretilebilir.
- Rapor; süreç özeti, son iletişim ve genel notları tek PDF dosyasında toplar.
- Veli raporunda finansal (burs/ödeme) bilgi yer almaz.
- PDF içinde kurum logosu, danışman bilgisi ve veli/danışman imza alanları bulunur.
- PDF dışa aktarma işlemi `Aktivite` zaman çizelgesine otomatik loglanır.

## Finans PDF Raporu

- `Burs ve Ödeme` sekmesindeki **Finans PDF** butonu ile seçili aday için ayrı finans raporu üretilir.
- Finans raporu burs durumu, ödeme özeti ve taksit detaylarını içerir.
- İki mod desteklenir: **Veliye Uygun** ve **İç Kullanım Detay**.

## Raporlama 2.0

- `Dashboard` içinde aşama dönüşüm oranları (pipeline conversion) kartları gösterilir.
- Son 12 ay için yerleşim ve tahsilat trend grafikleri sunulur.
- Üst çubuktaki **Yönetici Özeti PDF** butonu ile tek tıkta yönetici raporu alınır.

## Veri Operasyonları

- `Veri Operasyonları` sekmesinden Excel/CSV ile toplu aday içe aktarma yapılabilir.
- İçe aktarma sonucu `eklenen / çift / geçersiz` satır sayıları özetlenir.
- Sistem telefon ve e-posta bazlı çift kayıt gruplarını otomatik tespit eder.
- Her grup için ana kayıt seçilerek diğer kayıtlar tek tıkla birleştirilebilir.
- Adaylar `Çöpe Taşı` aksiyonu ile soft delete edilir ve `Çöp Kutusu`ndan geri alınabilir.

## Ayarlar Paneli

- `Ayarlar` sekmesinden rapor markalama bilgileri yönetilir: kurum adı, danışman adı, imza notu ve logo.
- Rapor logo dosyası UI üzerinden yüklenir; istenirse tek tıkla temizlenip varsayılan logoya dönülür.
- Kurum dili ayarları (`Kurumsal / Samimi / Resmi`) seçilebilir.
- Şablon metinleri özelleştirilebilir: veli PDF giriş metni, finans PDF giriş metni, yönetici özeti giriş metni ve rapor alt notu.
- Öğrenci/aday/veli/danışman terimleri UI’dan güncellenebilir ve PDF raporlara otomatik yansır.
- Arka plan watermark yoğunluğu canlı önizleme ile ayarlanabilir ve kalıcı olarak saklanır.
