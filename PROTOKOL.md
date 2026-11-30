# Çekim protokolü

**Soru:** Beyaz kâğıtla kalibrasyon, aynı kişinin farklı ışıklarda aynı renk sonucunu almasını sağlıyor mu?

Renk analizi uygulamalarındaki en yaygın şikâyet, aynı kişiye her seferinde başka mevsim çıkması. Bu deney, "birkaç fotoğraf + beyaz kâğıt" fikrinin bu sorunu gerçekten çözüp çözmediğini kod yazmadan önce ölçer. Doğruluğu (mevsim doğru mu) ölçmez; yalnız tekrarlanabilirliği ölçer.

Toplam süre: kişi başına yaklaşık 5 dakika çekim, sonra birkaç dakika ölçüm.

## Gerekenler

- **8–10 kişi** (en az 6). Ten ve saç rengi birbirinden farklı kişiler olursa sonuç daha anlamlı olur.
- **Tek bir telefon.** Bütün fotoğraflar aynı telefonla çekilir.
- **Düz beyaz A4 kâğıt.** Sıradan fotokopi kâğıdı; parlak ya da kuşe olmasın.
- **Dört ışık ortamı** (aşağıda).

## Işık koşulları

Her kişi dört ortamda da çekilir. Klasör adları herkes için aynı olmalı.

| Klasör adı | Ortam |
|---|---|
| `gun-isigi` | Gündüz, pencere önü. Yüz pencereye dönük, doğrudan güneş vurmuyor. |
| `sicak-ampul` | Sarı ışıklı oda (akşam ya da perdeler kapalı). |
| `beyaz-isik` | Beyaz LED ya da floresan (mutfak, banyo, ofis). |
| `golge` | Dışarıda gölgede ya da bulutlu havada. |

Dört ortam bulunamazsa en az üçü yeter. Ortamlar birbirinden ne kadar farklıysa deney o kadar sıkı olur.

## Her fotoğraf

1. Telefonun kendi kamera uygulamasını kullan. Filtre, güzelleştirme, portre modu ve flaş kapalı olsun.
2. Kişi kâğıdı **göğsüne yaslar**: yatay, düz, kameraya dönük; üst kenarı köprücük kemiği hizasında.
3. Kadraja **baş ve göğüs** girsin. Kâğıt, çenenin yaklaşık bir baş boyu altına kadar görünmeli.
4. Kâğıdın üstünde el, gölge ya da parlama olmasın. Kâğıt yüzle aynı ışığı almalı.
5. Gözlük çıkarılır, saç yüzü kapatmaz. Fondöten cilt rengini değiştirdiği için mümkünse makyajsız.
6. Her ortamda **3 fotoğraf** çek. Her fotoğraftan sonra telefonu indir ve yeniden kadrajla.

Kişi başına 12 fotoğraf eder.

## Dosyaları yerleştirme

Fotoğrafları `foto` klasörüne, kişi ve ışık adına göre koy:

```
foto/
  kisi-01/
    gun-isigi/     1.jpg  2.jpg  3.jpg
    sicak-ampul/   1.jpg  2.jpg  3.jpg
    beyaz-isik/    1.jpg  2.jpg  3.jpg
    golge/         1.jpg  2.jpg  3.jpg
  kisi-02/
    ...
```

- Dosya adları önemli değil; klasör adları önemli.
- Dosyalar **JPEG ya da PNG** olmalı. iPhone HEIC kaydediyorsa: Ayarlar > Kamera > Biçimler > En Uyumlu.
- İsim yerine `kisi-01` gibi takma ad kullanabilirsin.
- Fotoğraflar bu bilgisayardan çıkmaz. `foto` klasörü depoya girmez.
- Katılımcılara fotoğraflarının yalnız bu ölçüm için kullanılacağını söyle.

## Ölçümü çalıştırma

```powershell
npm start
```

Sonra tarayıcıda <http://localhost:5199> adresini aç ve **Ölç**'e bas. İlk açılışta iki küçük model dosyası internetten iner; fotoğraflar inmez, gitmez.

## Sonucu okuma

Sayfanın başındaki kutu dört hükümden birini verir:

| Hüküm | Anlamı | Sonraki adım |
|---|---|---|
| **GEÇTİ** | Kalibre ölçüm ışıktan bağımsız ve kalibrasyonsuzdan belirgin iyi. | Fikir bu engeli aştı; mimari plan aşamasına geçilebilir. |
| **KALDI** | Kalibre ölçüm hâlâ ışığa göre değişiyor. | Fikrin ayırt edici özelliği çalışmıyor; bırak. |
| **FARK YOK** | Kalibre ölçüm tutarlı ama kalibrasyonsuz ölçüm de öyle. | Kalibrasyon bir fark yaratmıyor; ayırt edici özellik yok. |
| **VERİ YETERSİZ** | 6 kişiden az ya da kişi başına 3 ışıktan az. | Eksik çekimleri tamamla. |

### Geçme ölçütü

Aşağıdaki eşikler veri toplanmadan önce sabitlendi (`lib/stats.js` içinde `CRITERIA`):

| Ölçüt | Eşik |
|---|---|
| Veri | En az 6 kişi, kişi başına en az 3 ışık koşulu |
| Kalibre ölçümde her ışıkta aynı mevsimi alma olasılığı | En az %80 |
| Cilt alt tonu güvenilirliği (ICC) | En az 0,75 |
| Cilt açıklığı güvenilirliği (ICC) | En az 0,75 |
| Kalibrasyonun kazancı (kalibre − kalibrasyonsuz) | En az 20 puan |

### Çekimleri denetleme

Sayfanın sonundaki **Denetim** bölümünde her fotoğrafın küçük hâli var. Yeşil halkalar ciltten okunan noktaları, küçük sarı kare kâğıt olarak alınan bölgeyi gösterir. Sarı kare kâğıdın üstünde değilse (gömlek, duvar, el) o fotoğrafı yeniden çek.

Ölçülemeyen fotoğraflar nedeniyle birlikte ayrı bir listede görünür.

### Sonucu saklama

Sayfadaki **Ölçümleri indir (CSV)** bağlantısı her fotoğrafın ham ve kalibre renk değerlerini verir. Bu dosyayı sakla; sonuç sonradan başka biçimde de incelenebilir.

## Bu deney neyi söylemez

- **Doğruluk ölçülmez.** Sonuç tutarlı çıksa bile mevsimin doğru olduğu anlamına gelmez.
- **Tek telefon.** Farklı telefonlar arasındaki fark bu çekimle ölçülmez.
- **Küçük örneklem.** 8–10 kişi yön gösterir, kesin oran vermez.
- **Mevsim kuralı vekildir.** Mevsim, cilt alt tonu ve cilt açıklığından türetilir; gerçek bir uygulamanın kuralı farklı olabilir. Güvenilirlik (ICC) ve renk farkı (ΔE) satırları bu kuraldan bağımsızdır.
- **Pazar sorusu ayrı.** Deney geçse bile ürünün satıp satmayacağını göstermez.
