# Devre kartı kusur raporu

**Türkçe** · [English](README.en.md)

Çıplak devre kartının yakın çekim fotoğraflarını veriyorsun, hangi kusurların nerede olduğunu söylüyor. Kusurları, dizüstü bilgisayarda rastgele ağırlıklardan başlayarak eğitilmiş küçük bir nesne bulucu buluyor ve dokuz türden biriyle adlandırıyor. Yerel bir web sayfası onu iş başında gösteriyor: fotoğrafları tek tek ya da hepsini birden inceliyor, ne kadar emin olduğunu söylüyor ve nerede yanıldığını gösteriyor. Senden hiçbir karar istemiyor.

![Tek tek inceleme: kusurun üstünde bir kutu, altında adı ve bulucunun ne kadar emin olduğu](docs/screenshot-tr.png)

![120 fotoğrafın hepsi bir arada, kusur türüne göre ayrılmış; etiketlerle karşılaştırınca yanlış cevaplar çerçeveleniyor](docs/screenshot-all-tr.png)

*Gerçek ekran görüntüleri. Sayfada 120 test fotoğrafı var: tohumu 27 olan rastgele bir sıranın ilk 120 fotoğrafı, elle seçilmedi. Bulucu bunlarda 173 kusur bildiriyor; etiketlerde 201 kusur var. Etiketli kusurların 141 tanesini doğru buluyor, 18 tanesinin türünü yanlış söylüyor, 42 tanesini kaçırıyor ve etiketlerde olmayan 14 kusur bildiriyor. Bu küçük bir örnek; bütün test fotoğraflarındaki sonuçlar [aşağıda](#sonuçlar).*

## Sayfa

| Ekran | Ne yapıyor |
|---|---|
| **Tek tek inceleme** (ilk açılan) | Fotoğraflar sırayla geçiyor. Bulucu bakıyor, kutuyu çiziyor, kusurun adını söylüyor, ne olduğunu ve neden önemli olduğunu bir cümleyle açıklıyor ve ne kadar emin olduğunu yazıyor. |
| **Toplu inceleme** | Aynı fotoğraflar tek ekranda: her bulgu türüne göre ayrılmış küçük bir parça olarak ya da bütün fotoğraflar yan yana. "Etiketle karşılaştır" yanlış cevapları çerçeveliyor ve kaçan kusurları ekliyor. |
| **Kendi fotoğrafların** | Bir fotoğraf, birkaç fotoğraf ya da bir klasör seçiyorsun. Bulucu senin bilgisayarında çalışıyor ve cevaplar aynı iki ekranda görünüyor. Etiket olmadığı için karşılaştıracak bir şey yok. |
| **Nasıl çalışıyor** | Bir kutunun nasıl seçildiği, her biri gerçek bir örnekle dokuz tür, sonuçlar, yanıldığı yerler ve sınırları. |

Türkçe (varsayılan) ya da İngilizce, koyu ya da açık tema. Bilgisayarda "hareketi azalt" açıksa sen istemeden hiçbir şey kıpırdamıyor.

![Kendi fotoğrafların: dosya ya da klasör seçme, kabul edilen dosya türleri ve boyutlar](docs/screenshot-own-tr.png)

![Nasıl çalışıyor: aday kutular, tutulanlar ve adları](docs/screenshot-how-tr.png)

### Ne kadar emin, ne kadar sürüyor

"Emin" ve "emin değil" sözleri bulucunun kendi puanından değil, doğrulama fotoğraflarından geliyor. Doğrulamadaki her bulgu (763 fotoğraf) etiketlerle karşılaştırıldı: türü doğru mu, kutusu etiketli kutuyla en az %30 örtüşüyor mu?

| Kutunun puanı | Doğru çıkan | Sayfa ne diyor |
|---|---|---|
| 0,48 - 0,55 | 249 bulgunun 133'ü (%53) | Emin değil |
| 0,55 - 0,65 | 381 bulgunun 316'sı (%83) | Oldukça emin |
| 0,65 ve üstü | 474 bulgunun 469'u (%99) | Emin |

Bir fotoğraf 0,13 saniye sürüyor (ortanca; en yavaşı 0,16). Ölçüm Apple M5'te, yalnız işlemciyle ve 4 iş parçacığıyla yapıldı. Bu, bir ısınma turundan sonra, 120 fotoğrafın ilk 40'ında, her seferinde tek fotoğraf için bulucuyu çalıştırıp kutularını seçme süresi. Dosyayı okumak ve sayfayı çizmek dahil değil.

`uv run python -m pcbreport.gallery` komutu sayfanın fotoğraflarını ve kutularını (`examples/`), yukarıdaki tabloyu (`results/confidence.json`) ve süreyi (`results/speed.json`) üretiyor. Bunun için eğitilmiş ağırlıklar gerekiyor.

## Sonuçlar

1.819 test fotoğrafı. Bildirilen kutu ile etiketli kutu, birlikte kapladıkları alanın en az %30'unu paylaşıyorsa yer doğru sayılıyor (IoU 0,3).

| Yöntem | Tür, makro F1 (%95 aralığı) | Yeri bulunan | Yeri bulunan, ortadan uzak kusurlar | Tür ve yer, F1 | Raporun tamamı doğru |
|---|---|---|---|---|---|
| Hep en sık görülen tür, tipik yer | 0,041 (0,038 - 0,043) | %5,8 | %0,1 | 0,008 | %0,7 |
| İlk sürüm (dil modeli) | 0,583 (0,561 - 0,601) | %13,3 | %6,6 | 0,115 | %10,1 |
| Nesne bulucu | 0,842 (0,828 - 0,855) | %79,5 | %77,2 | 0,775 | %62,0 |

- **Tür, makro F1:** fotoğraftaki her kusur türü söylenmiş mi; dokuz türün ortalaması.
- **Yeri bulunan:** etiketli kusurlardan, üstünde bildirilen bir kutu olanların payı. Daha sıkı olan %50 örtüşmede bulucu kusurların %73,7'sinin yerini buluyor, ilk sürüm %5,6'sının.
- **Tür ve yer, F1:** aynı kusur için ikisi de doğru.
- **Raporun tamamı doğru:** her kusur türüyle ve yeriyle doğru, fazladan hiçbir şey yok.

Eşik ve yöntem doğrulama fotoğraflarında seçildi; bulucu için test bir kez çalıştırıldı. Test fotoğraflarına daha önce, ilk sürüm ölçülürken bakılmıştı ve bulucunun yapılma nedeni de o sonuç (kutular çoğunlukla ortadaydı).

### İlk sürüm nerede yanıldı, dil modeli hâlâ işe yarar mı

Bu projenin ilk sürümü, 500 milyon parametreli bir görüntü-dil modeline ([SmolVLM-500M-Instruct](https://huggingface.co/HuggingFaceTB/SmolVLM-500M-Instruct)) ince ayar yapıp bütün raporu metin olarak yazdırıyordu. Türleri fena söylemedi ama yerlerini bulamadı: bütün kutularının %38'i birebir aynıydı, fotoğrafın ortasındaki `[46, 46, 54, 54]`.

İkinci sürüm için doğrulamada üç düzen karşılaştırıldı: yalnız bulucu ve yeri bulucunun bulduğu, türü ise dil modelinin her kutunun çevresinden kesilen bir parçaya bakarak söylediği, iki kesme boyunda denenen düzen.

| Yöntem | Tür, makro F1 (%95 aralığı) | Yeri bulunan | Yeri bulunan, ortadan uzak kusurlar | Tür ve yer, F1 | Raporun tamamı doğru |
|---|---|---|---|---|---|
| İlk sürüm (dil modeli) | 0,553 (0,521 - 0,582) | %12,2 | %5,1 | 0,099 | %8,9 |
| Nesne bulucu | 0,828 (0,803 - 0,850) | %78,7 | %76,0 | 0,779 | %65,9 |
| Yer bulucudan, tür dil modelinden (parça boyu fotoğrafın %70'i) | 0,565 (0,535 - 0,593) | %78,7 | %76,0 | 0,526 | %44,2 |
| Yer bulucudan, tür dil modelinden (parça boyu fotoğrafın %100'ü) | 0,570 (0,538 - 0,599) | %78,7 | %76,0 | 0,515 | %45,5 |

**Dil modeli hiçbir şey katmadı.** Türü ona söyletmek tür puanını çok düşürdü (0,828 yerine 0,565 ve 0,570). Bu yüzden hem sayfa hem yüklediğin fotoğraflar yalnız bulucuyu kullanıyor. Rapordaki cümle, tür ve yerden sabit bir kuralla yazılıyor; yani bir neden uyduramaz.

### Tür tür ve veri setinin makalesiyle yan yana

1.846 tam test fotoğrafında %50 örtüşmedeki AP; nesne bulucuların alışılmış puanı.

| Kusur türü | Bu proje | Co-DETR (makale) | YOLOv6-L6 (makale) |
|---|---|---|---|
| Kısa devre | 0,776 | 0,885 | 0,898 |
| Çıkıntı | 0,683 | 0,842 | 0,826 |
| Bakır artığı | 0,526 | 0,825 | 0,830 |
| Açık devre | 0,703 | 0,898 | 0,923 |
| Fare ısırığı | 0,636 | 0,836 | 0,843 |
| Delik kaçıklığı | 0,964 | 0,973 | 0,971 |
| Yol çiziği | 0,573 | 0,727 | 0,746 |
| Yolda yabancı madde | 0,479 | 0,741 | 0,743 |
| Tabanda yabancı madde | 0,777 | 0,900 | 0,881 |
| **Ortalama (mAP50)** | **0,680** | **0,848** | **0,851** |

Makalenin sayıları bir sıralama değil, ölçü çubuğu. Makale çok daha büyük modeller ve girdiler kullandı (buradaki 384x384'e karşı 1333x800 ve 1280x1280) ve bütün fotoğrafları rastgele 8:2 böldü; buradaki bölme ise neredeyse aynı olan fotoğrafları ayıklıyor (sayıların nereden okunduğu `results/paper_baseline.json` içinde). Bulucu açıkça geride; en çok da bakır artığında ve yoldaki yabancı maddede.

## Çalıştırma

[uv](https://docs.astral.sh/uv/) gerekiyor. Sayfaya ve hazır örneklerine bakmak için fotoğraf ya da ağırlık indirmek gerekmiyor:

```bash
uv sync
```

```bash
uv run pcb-report
```

Sonra <http://127.0.0.1:8573> adresini aç. "Kendi fotoğrafların" ekranı, bulucu senin bilgisayarında eğitildikten sonra çalışır: ağırlıklar depoda yok. Seçtiğin fotoğraflar yalnız kendi bilgisayarındaki programa gider ve program onları kaydetmez.

### Bulucuyu yeniden eğitmek

16 GB bellekli Apple M5 MacBook Air'de ölçüldü. Kod Apple'ın grafik işlemcisini (GPU), o yoksa normal işlemciyi kullanır (çok daha yavaş olur); NVIDIA ekran kartlarını kullanmaz.

```bash
uv run python -m pcbreport.download
```

```bash
uv run python -m pcbreport.prepare
```

```bash
uv run python -m pcbreport.detector_train --log runs/detector/log.jsonl
```

`download`, veri setini figshare'den indirir (129 MB) ve her fotoğrafı yayımlanmış özetiyle (hash) karşılaştırır. Eğitim 12.000 adımdır, durdurulup aynı komutla sürdürülebilir; `--max-minutes 20` kendiliğinden durdurur. Kayıtlı eğitim (`results/logs/detector_training.jsonl`) doğrulama ve molalar hariç yaklaşık 2,6 saat adım süresi tuttu. Yarıda kesilen eğitim de baştan yapılan da aynı fotoğrafları görür, ama başka bir bilgisayarda sonuç biraz farklı çıkar.

### Yeniden ölçmek

```bash
uv run python -m pcbreport.detector_eval test
```

Bunun için eğitilmiş ağırlıklar gerekir ve `results/detector_summary.json` dosyasının üstüne senin sayılarını yazar. İlk sürümün cevapları `results/predictions/` içinde kayıtlı, yani onu yeniden çalıştırmak gerekmez. Doğrulamada ölçmek (`detector_eval val`) dil modeline de soru sorar; bu yüzden `uv sync --extra model` ve ilk sürümün eğitilmiş katmanları gerekir (`python -m pcbreport.model download`, sonra `finished` yazana kadar `python -m pcbreport.train --run main`; yaklaşık 2 saat, yalnız Apple işlemcilerde).

Sayfanın fotoğrafları, kutuları ve sayıları `uv run python -m pcbreport.gallery` ile yeniden üretilir ([yukarıya](#ne-kadar-emin-ne-kadar-sürüyor) bak); süre bilgisayardan bilgisayara değişir.

## Nasıl çalışıyor

**Veri.** [DsPCBSD+](https://doi.org/10.1038/s41597-024-03656-8), otomatik bir optik denetim makinesinden 10.259 yakın çekim fotoğraf ve dokuz kusur türünde 20.276 kutu içeriyor.

**Bölme.** Yayımlanmış, sızıntıya karşı daha güvenli bölmeden ([10.6084/m9.figshare.34355967](https://doi.org/10.6084/m9.figshare.34355967.v1)) başlıyor; üstüne kaydırılmış, çevrilmiş ve neredeyse aynı kopyalar için kendi denetimini ekliyor (`split.py`). Denetim, kuşkuda kalınca atmaya yatkın: eğitim ve doğrulamadan 967 fotoğraf çıktı. Test fotoğrafı hiç atılmıyor. Bulucu 6.657 eğitim, 789 doğrulama ve 1.846 test fotoğrafı kullanıyor; karşılaştırma tablosu ise ilk sürümün ölçülebildiği 763 doğrulama ve 1.819 test fotoğrafını kullanıyor. Bölme `splits/split.csv` içinde sabit.

**Ortalama kestirmesi.** Denetim makinesi fotoğrafı kusurun çevresinden kesiyor; bu yüzden çoğu fotoğrafta kusur tam ortada ve hep ortayı gösteren bir model iyi puan alabiliyor. Bunun için her eğitim fotoğrafı her seferinde yeniden, ortadan kaydırılarak kesiliyor, yakınlaştırılıyor, çevriliyor, döndürülüyor ve renkleri değiştiriliyor (`detector_data.py`). İki sürüm de aynı kaydırılmış görüntülerde karşılaştırılıyor.

**Bulucu.** torchvision'dan ResNet-18 gövdeli FCOS, 19,1 milyon parametre, rastgele başlangıç ağırlıkları, 384x384 girdi, 16'lık gruplar, AdamW ve ağırlıkların hareketli ortalaması. Önceden eğitilmiş hiçbir ağırlık indirilmedi.

**Adaylardan rapora.** Bulucu puanlı birçok kutu öneriyor. Puanı 0,48 ya da üstündeyse kutu kalıyor (doğrulamada seçildi), üst üste binen kutular tek sayılıyor ve en çok dört tanesi bildiriliyor.

**Sayfa.** Fotoğraflar en çok 226 piksel genişliğinde ya da bunlardan kesilmiş daha küçük parçalar; düz bir yeniden örneklemeyle büyütülerek gösteriliyor, hiçbir şey üretilmiyor. Animasyondaki "adaylar", bulucunun önerdiği 100 yerin en güçlü 40'ı. Bir bulgu, türü tutuyorsa ve kutular yeterince örtüşüyorsa doğru sayılıyor (`gallery.py`).

**Türkçe tür adları.** "Kısa devre", "Açık devre", "Fare ısırığı" ve "Çıkıntı", devre kartı denetimi üzerine Türkçe makaleleri izliyor ([EJOSAT](https://dergipark.org.tr/en/pub/ejosat/issue/72892/1178188), [MAUN Fen Bilimleri Dergisi](https://dergipark.org.tr/tr/pub/msufbd/article/1908942)). "Spurious copper" için kaynaklar ayrışıyor; burada "Bakır artığı" kullanıldı. "Hole breakout", "conductor scratch" ve iki yabancı madde türü için Türkçe kaynak bulunamadı; bu adlar düz çeviri.

## Sınırlar

- Tek üretici, tek tür makine, aşındırma sonrası çıplak kartların iç ve dış katmanları. Bütün bir kartın ya da başka bir kameranın fotoğrafında kendinden emin saçmalıklar çıkabilir.
- Etiketli her beş kusurdan yaklaşık birinin yeri bulunamıyor ve her on fotoğraftan yaklaşık dördünün raporunda bir yerde yanlış var.
- Kusurun ne kadar kötü olduğu ya da neden oluştuğu söylenmiyor: etiketlerde bu yok.
- Aynı kartın birbiriyle örtüşmeyen fotoğrafları yayımlanmış dosyalardan anlaşılamıyor; bu yüzden parçalar arasında biraz sızıntı kalmış olabilir.
- Fotoğraf başına en çok dört kusur bildiriliyor.

## Nasıl yaptım

Konuyu ben seçtim ve sayfanın nasıl çalışacağına ben karar verdim: model inceliyor, ne bulduğunu söylüyor ve gösteriyor; bakan kişi hiçbir şeyi seçmek ya da onaylamak zorunda kalmıyor. Sürümleri kendim denedim, bu fikre uymayanları geri çevirdim ve bütün fotoğrafları birden inceleyen ekranı istedim. Kod, eğitim, testler ve metinlerde yapay zekâ asistanıyla (Claude) çalıştım.

## Lisanslar ve kaynaklar

- Kod: MIT, bkz. `LICENSE`.
- Veri: DsPCBSD+, CC BY 4.0. Lv, S., Ouyang, B., Deng, Z. ve diğerleri, "A dataset for deep learning based detection of printed circuit board surface defect." *Scientific Data* 11, 811 (2024). `examples/` içindeki fotoğraflar ve ekran görüntüleri bu setten kesilmiş parçalar gösteriyor. Veri setinin kendisi depoda değil.
- Bölme: "DsPCBSD+ leakage-safer V3 train/validation/test split", CC BY 4.0, doi 10.6084/m9.figshare.34355967.v1.
- Bulucunun kodu: torchvision (BSD 3-Clause). İlk sürümün dil modeli: Hugging Face'in SmolVLM-500M-Instruct modeli, Apache 2.0.
- Yazı tipi: Source Sans (adı değiştirilmiş alt küme), SIL Open Font License, bkz. `src/pcbreport/app/web/fonts/OFL.txt`.
