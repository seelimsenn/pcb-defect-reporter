# PCB defect reporter

Give it close-up photos of bare circuit boards and it says which defects are on them and where. A small object detector, trained from random weights on a laptop, finds the defects and names them as one of nine types. A local web page shows it at work: it goes through photos one at a time or all at once, says how sure it is, and shows where it is wrong. It does not ask you to decide anything.

![One photo at a time: a box on the flaw and, below it, its name and how sure the finder is](docs/screenshot.png)

![All 120 photos at once, sorted by defect type, with the wrong answers outlined after comparing with the labels](docs/screenshot-all.png)

*Real screenshots. The page has 120 test photos, the first 120 in one random order with seed 27, not picked by hand. On them the finder reports 173 defects; the labels have 201. It gets 141 of the labelled ones right, gives 18 the wrong type, misses 42, and reports 14 that the labels do not have. These are one small sample; the results on all test photos are [below](#results).*

## The page

| Screen | What it does |
|---|---|
| **One by one** (opens first) | Photos ride past one at a time. The finder looks, draws a box, names the flaw, explains in a sentence what it is and why it matters, and says how sure it is. |
| **All at once** | The same photos in one view: every finding as a small cut, sorted by type, or the whole photos side by side. "Compare with the labels" outlines the wrong answers and adds the missed flaws. |
| **Your photos** | Pick one photo, many, or a folder. The finder runs on your computer and the answers appear on the same two screens. There are no labels, so there is nothing to compare with. |
| **How it works** | How a box is chosen, the nine types with one real example each, the results, where it goes wrong, and the limits. |

Turkish (default) or English, dark or light. With "reduce motion" switched on, nothing moves until you ask.

![Your own photos: pick files or a folder, with the file types and sizes accepted](docs/screenshot-own.png)

![How it works: the candidate boxes, the ones that are kept, and their names](docs/screenshot-how.png)

### How sure it is, and how long it takes

The words "sure" and "not sure" come from the validation photos, not from the finder's own score. Each validation finding (763 photos) was checked against the labels: right type, and a box sharing at least 30% with the labelled one.

| Score of the box | Right | What the page says |
|---|---|---|
| 0.48 to 0.55 | 133 of 249 (53%) | Not sure |
| 0.55 to 0.65 | 316 of 381 (83%) | Fairly sure |
| 0.65 and more | 469 of 474 (99%) | Sure |

One photo takes 0.13 seconds (median; the slowest 0.16) on an Apple M5, processor only, 4 threads. That is the time to run the finder and keep its boxes for one photo at a time, after one warm-up run, over the first 40 of the 120. Reading the file and drawing the page are not in it.

`uv run python -m pcbreport.gallery` makes the page's photos and boxes (`examples/`), the first table (`results/confidence.json`) and the time (`results/speed.json`). It needs the trained weights.

## Results

1,819 test photos. Place counts when the reported box and the labelled box share at least 30% of the area they cover together (intersection over union 0.3).

| Method | Type, macro F1 (95% interval) | Place found | Place found, off-centre defects | Type and place, F1 | Whole report right |
|---|---|---|---|---|---|
| Always the most common type, typical place | 0.041 (0.038 to 0.043) | 5.8% | 0.1% | 0.008 | 0.7% |
| First version (language model) | 0.583 (0.561 to 0.601) | 13.3% | 6.6% | 0.115 | 10.1% |
| Object finder | 0.842 (0.828 to 0.855) | 79.5% | 77.2% | 0.775 | 62.0% |

- **Type, macro F1:** is each defect type named for the photo, averaged over the nine types.
- **Place found:** share of labelled defects with a reported box on them. At the stricter 50% overlap the finder places 73.7% and the first version 5.6%.
- **Type and place, F1:** both right for the same defect.
- **Whole report right:** every defect with its type and place, and nothing extra.

The threshold and the method were chosen on the validation photos and the test was run once for the finder. The test photos had been looked at before, when the first version was scored, and that result (the boxes were mostly in the middle) is why the finder was built.

### What the first version got wrong, and whether a language model still helps

The first version of this project fine-tuned a 500M-parameter vision-language model ([SmolVLM-500M-Instruct](https://huggingface.co/HuggingFaceTB/SmolVLM-500M-Instruct)) to write the whole report as text. It named types fairly well but could not place them: 38% of all its boxes were the very same one, `[46, 46, 54, 54]`, in the middle of the photo.

For the second version three arrangements were compared on validation: the finder alone, and the finder for the place with the language model naming the type from a cut around each box, at two cut sizes.

| Method | Type, macro F1 (95% interval) | Place found | Place found, off-centre defects | Type and place, F1 | Whole report right |
|---|---|---|---|---|---|
| First version (language model) | 0.553 (0.521 to 0.582) | 12.2% | 5.1% | 0.099 | 8.9% |
| Object finder | 0.828 (0.803 to 0.850) | 78.7% | 76.0% | 0.779 | 65.9% |
| Finder's place, language model's type (cut 70% of the photo) | 0.565 (0.535 to 0.593) | 78.7% | 76.0% | 0.526 | 44.2% |
| Finder's place, language model's type (cut 100% of the photo) | 0.570 (0.538 to 0.599) | 78.7% | 76.0% | 0.515 | 45.5% |

**The language model added nothing.** Letting it name the type made the type score much worse (0.565 and 0.570 against 0.828). So the page and the upload use the finder alone. The sentence in a report is written by a fixed rule from the type and the place, so it cannot invent a cause.

### Per type, and next to the dataset's paper

AP at 50% overlap on the 1,846 whole test photos, the usual score for object detectors.

| Defect type | This project | Co-DETR (paper) | YOLOv6-L6 (paper) |
|---|---|---|---|
| Short | 0.776 | 0.885 | 0.898 |
| Spur | 0.683 | 0.842 | 0.826 |
| Spurious copper | 0.526 | 0.825 | 0.830 |
| Open | 0.703 | 0.898 | 0.923 |
| Mouse bite | 0.636 | 0.836 | 0.843 |
| Hole breakout | 0.964 | 0.973 | 0.971 |
| Conductor scratch | 0.573 | 0.727 | 0.746 |
| Conductor foreign object | 0.479 | 0.741 | 0.743 |
| Base material foreign object | 0.777 | 0.900 | 0.881 |
| **Mean (mAP50)** | **0.680** | **0.848** | **0.851** |

The paper's numbers are a yardstick, not a ranking. It used much larger models and inputs (1333x800 and 1280x1280 against 384x384 here), and it split all photos at random 8:2, while the split here removes near-identical photos (`results/paper_baseline.json` records where the numbers were read). The finder is clearly behind, most on spurious copper and foreign matter on copper.

## Run it

You need [uv](https://docs.astral.sh/uv/). Looking at the page and its saved examples needs no download of photos or weights:

```bash
uv sync
```

```bash
uv run pcb-report
```

Then open <http://127.0.0.1:8573>. "Your photos" is switched on once the finder has been trained on your computer: the weights are not in the repository. Photos you pick are sent only to the program on your own computer and are not saved by it.

### Train the finder again

Measured on an Apple M5 MacBook Air with 16 GB. The code uses the Apple GPU, or the processor if there is none, which would be far slower; it does not use NVIDIA GPUs.

```bash
uv run python -m pcbreport.download
```

```bash
uv run python -m pcbreport.prepare
```

```bash
uv run python -m pcbreport.detector_train --log runs/detector/log.jsonl
```

`download` fetches the dataset from figshare (129 MB) and checks every photo against its published hash. Training is 12,000 steps and can be stopped and started with the same command; `--max-minutes 20` stops it by itself. The saved run (`results/logs/detector_training.jsonl`) added up to about 2.6 hours of step time, not counting validation or pauses. An interrupted and a new run see the same photos, but results on another machine will differ slightly.

### Measure again

```bash
uv run python -m pcbreport.detector_eval test
```

This needs the trained weights and overwrites `results/detector_summary.json` with your numbers. The first version's answers are saved in `results/predictions/`, so it does not have to be run again. Measuring on validation (`detector_eval val`) also asks the language model, so it needs `uv sync --extra model` and the first version's trained layers (`python -m pcbreport.model download`, then `python -m pcbreport.train --run main` until it prints `finished`; about 2 hours, Apple silicon only).

The page's photos, boxes and numbers are rebuilt with `uv run python -m pcbreport.gallery` (see [above](#how-sure-it-is-and-how-long-it-takes)); the time changes from machine to machine.

## How it works

**Data.** [DsPCBSD+](https://doi.org/10.1038/s41597-024-03656-8) has 10,259 close-up photos from an automated optical inspection machine, with 20,276 boxes in nine defect types.

**Split.** It starts from the published leakage-safer split ([10.6084/m9.figshare.34355967](https://doi.org/10.6084/m9.figshare.34355967.v1)) and adds its own audit for shifted, flipped and near-identical copies (`split.py`). The audit leans towards dropping: 967 photos left train and validation. It never drops a test photo. The finder uses 6,657 training, 789 validation and 1,846 test photos; the comparison table uses the 763 validation and 1,819 test photos that the first version could be scored on. The split is frozen in `splits/split.csv`.

**The centre shortcut.** The inspection machine cuts its photos around the defect, so most photos have a defect dead centre, and a model can score well by always pointing there. Every training photo is therefore cut off-centre, zoomed, flipped, turned and recoloured, anew each time (`detector_data.py`). Both versions are compared on the same off-centre views.

**Finder.** FCOS with a ResNet-18 backbone from torchvision, 19.1 million parameters, random starting weights, 384x384 input, batches of 16, AdamW, a running average of the weights. No pretrained weights were downloaded.

**From candidates to a report.** The finder proposes many boxes with a score. A box is kept at a score of 0.48 or more (chosen on validation), overlapping boxes count as one, and at most four are reported.

**The page.** The photos are 226 pixels wide or smaller cuts of them, shown enlarged with a plain resampling; nothing is generated. "Candidates" in the animation are the 40 strongest of the 100 places the finder proposes. A finding counts as right when the type matches and the boxes overlap enough (`gallery.py`).

**Turkish type names.** "Kısa devre", "Açık devre", "Fare ısırığı" and "Çıkıntı" follow Turkish papers on circuit board inspection ([EJOSAT](https://dergipark.org.tr/en/pub/ejosat/issue/72892/1178188), [MAUN Journal of Science](https://dergipark.org.tr/tr/pub/msufbd/article/1908942)). Sources differ for spurious copper; "Bakır artığı" is used. No Turkish source was found for hole breakout, conductor scratch and the two foreign object types, so those names are plain translations.

## Limits

- One manufacturer, one kind of machine, inner and outer layers of bare boards after etching. A photo of a whole board, or from another camera, may get confident nonsense.
- About one labelled defect in five is not placed, and about four photos in ten have something wrong somewhere in the report.
- Nothing says how bad a defect is or why it happened: the labels do not say.
- Photos of the same board that do not overlap cannot be detected from the published files, so some leakage between splits may remain.
- At most four defects are reported per photo.

## How I made it

I chose the subject and decided how the page should work: the model inspects, says what it found and shows it, and the person looking never has to choose or approve anything. I tried the versions myself, turned down the ones that did not fit that idea and asked for the screen that inspects all photos at once. I worked with an AI coding assistant (Claude) on the code, the training runs, the tests and the texts.

## Licences and credits

- Code: MIT, see `LICENSE`.
- Data: DsPCBSD+, CC BY 4.0. Lv, S., Ouyang, B., Deng, Z. et al. "A dataset for deep learning based detection of printed circuit board surface defect." *Scientific Data* 11, 811 (2024). The photos in `examples/` and the screenshots show crops of it. The dataset itself is not in the repository.
- Split: "DsPCBSD+ leakage-safer V3 train/validation/test split", CC BY 4.0, doi 10.6084/m9.figshare.34355967.v1.
- Detector code: torchvision (BSD 3-Clause). Language model of the first version: SmolVLM-500M-Instruct by Hugging Face, Apache 2.0.
- Font: Source Sans (renamed subset), SIL Open Font License, see `src/pcbreport/app/web/fonts/OFL.txt`.

## Türkçe özet

Çıplak devre kartının yakın çekim fotoğraflarında kusurları bulup adını ve yerini söyleyen küçük bir proje. Nesne bulucu (FCOS, ResNet-18) dizüstü bilgisayarda sıfırdan eğitildi. Yerel web sayfasında model fotoğrafları tek tek ya da topluca inceliyor, ne kadar emin olduğunu ve nerede yanıldığını gösteriyor; kendi fotoğraflarını ya da bir klasörü de verebiliyorsun.

Test fotoğraflarında (1.819) kusurun yeri ilk sürümde %13,3 oranında doğruyken şimdi %79,5; tür puanı (makro F1) 0,583'ten 0,842'ye, baştan sona doğru rapor %10,1'den %62,0'ye çıktı. İlk sürümdeki dil modeli türü bulucudan daha kötü söylediği için artık kullanılmıyor. Her beş kusurdan yaklaşık biri hâlâ bulunamıyor.

Açmak için: `uv sync`, sonra `uv run pcb-report`, ardından <http://127.0.0.1:8573>.

Konuyu ben seçtim, sayfanın nasıl çalışacağına ben karar verdim: model inceler, söyler ve gösterir; bakan kişi hiçbir şeyi onaylamak zorunda kalmaz. Sürümleri kendim denedim, bu fikre uymayanları geri çevirdim. Kod, eğitim, testler ve metinlerde yapay zekâ asistanıyla (Claude) çalıştım.
