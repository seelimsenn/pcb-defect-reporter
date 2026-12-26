# PCB defect reporter

A 500M-parameter vision-language model ([SmolVLM-500M-Instruct](https://huggingface.co/HuggingFaceTB/SmolVLM-500M-Instruct)), fine-tuned with LoRA on a laptop, looks at a close-up photo of a bare circuit board and writes a structured defect report: type, rough location, box and a short description. A local web page draws a line from every report item to the spot on the photo the model points at, and lets you switch between the answer before and after training.

![The web page](docs/screenshot.png)

*One of the examples the model got fully right. Most test photos are not: see [Results](#results).*

The report is JSON and is checked against a schema:

```json
{"defects": [{"type": "open", "region": "middle left", "box": [11, 29, 45, 62],
              "description": "Large break that interrupts a conductor."}]}
```

`box` is x1, y1, x2, y2 in percent of the photo. There is no cause and no severity: the labels do not say, so the model is not asked to.

## Results

All 1,819 test photos, looked at once, after the settings were fixed.

| System | Valid report | Type, macro F1 (95% interval) | Place found | Place found, off-centre defects | Type and place, F1 |
|---|---|---|---|---|---|
| Always the most common type, typical place | 100.0% | 0.041 (0.038 to 0.043) | 5.8% | 0.1% | 0.008 |
| Before training | 0.0% | 0.000 (0.000 to 0.000) | 0.0% | 0.0% | 0.000 |
| Before training, type names read from its text | n/a | 0.166 (0.157 to 0.175) | n/a | n/a | n/a |
| Before training, format forced | 0.0% | 0.000 (0.000 to 0.000) | 0.0% | 0.0% | 0.000 |
| Before training, format forced, box rule ignored | n/a | 0.149 (0.139 to 0.158) | 4.3% | 3.8% | 0.000 |
| After training | 100.0% | 0.583 (0.561 to 0.601) | 13.3% | 6.6% | 0.115 |

- **Valid report:** the answer is exactly one report that passes the schema and every box has an area.
- **Type, macro F1:** is each defect type named for the photo, averaged over the nine types.
- **Place found:** share of labelled defects whose box overlaps a reported box (intersection over union 0.3 or more).
- **Type and place, F1:** both right for the same defect.

**What training changed.** The model now always writes a valid report and names the type far better than a fixed answer (0.583 against 0.041).

**What "before" means.** Untrained, the model never writes a report, so the strict rows are zero. Two kinder readings are given:

- It does name defect types in free text. Counting those names gives 0.166.
- Forced into the report format, it draws mostly boxes with no area. Ignoring that rule, its types score 0.149.

Both are far below the trained model. These two rows were added after seeing the test results, because the strict rows were hiding what the untrained model could do. They make the comparison harder for the trained model, which was not changed.

**What it did not learn well: the place.** The box lands on the labelled spot for only 13.3% of defects, against 5.8% for a box that never moves, and 6.6% for defects away from the middle. Only 10.1% of test photos are answered fully right (every defect, type and place, nothing extra). It leans on the middle: 63% of its boxes are in the centre cell of a 3 by 3 grid (labels: 41%), and 38% of all its boxes are the very same one, `[46, 46, 54, 54]`. Do not use the boxes to locate anything.

| Defect type | F1 after training | Test photos with it |
|---|---|---|
| Hole breakout | 0.89 | 249 |
| Conductor scratch | 0.85 | 271 |
| Base material foreign object | 0.67 | 281 |
| Spurious copper | 0.62 | 245 |
| Spur | 0.54 | 408 |
| Mouse bite | 0.50 | 351 |
| Open | 0.47 | 273 |
| Conductor foreign object | 0.41 | 219 |
| Short | 0.29 | 101 |

Short is the hardest: of the 46 photos whose only defect type is a short, it wrote spur first in 17 and short in 9.

## Run it

You need [uv](https://docs.astral.sh/uv/). Looking at the page and its saved examples works on any computer:

```bash
uv sync
```

```bash
uv run pcb-report
```

Then open <http://127.0.0.1:8573>. The examples replay answers the model really gave earlier, and the page says so.

### Running the model yourself

Needs a Mac with Apple silicon. The model weights (about 1 GB) and the trained layers are not in the repository.

```bash
uv sync --extra model
```

```bash
uv run python -m pcbreport.model download
```

```bash
uv run python -m pcbreport.download
```

```bash
uv run python -m pcbreport.prepare
```

```bash
uv run python -m pcbreport.train --run main --max-minutes 30
```

`download` fetches the dataset from figshare (129 MB) and checks every photo against its published hash. Run the training command again until it prints `finished`: it continues from the last checkpoint. It is 4,000 steps; on an M5 MacBook Air with 16 GB they added up to 1 hour 53 minutes of step time (`results/logs/training.jsonl`), not counting pauses. After that the page offers to run the model on any photo you give it.

### Measuring again

```bash
uv run python -m pcbreport.predict --split test --system tuned --out runs/again/test_tuned.jsonl
```

Do the same with `--system base` and `--system base_json`, changing the file name to match, then:

```bash
uv run python -m pcbreport.evaluate --split test --predictions runs/again
```

This writes `runs/summary.json` and leaves the saved results alone. An adapter you train yourself will give slightly different numbers.

The answers behind the table are in `results/predictions/`, so it can also be recomputed without running the model: run the `pcbreport.download` and `pcbreport.prepare` steps above for the labels, then `uv run python -m pcbreport.evaluate --split test`.

## How it works

**Data.** [DsPCBSD+](https://doi.org/10.1038/s41597-024-03656-8) has 10,259 close-up photos from an automated optical inspection machine, with 20,276 boxes in nine defect types. A report is built from the boxes by a fixed rule (`targets.py`): type from the label, box in percent, region from the box centre, description from a template per type and size.

**The centre shortcut.** The machine crops around the defect, so about 85% of photos have a defect dead centre, and always answering "center" would score well without looking. Every photo is therefore seen through an off-centre crop, which brings that share down to about 34% (`splits/stats.json`), and the comparison includes a baseline that always gives the same answer.

**Split.** It starts from the published leakage-safer split ([10.6084/m9.figshare.34355967](https://doi.org/10.6084/m9.figshare.34355967.v1)) and adds its own audit for shifted, flipped and near-identical copies (`split.py`). The audit leans towards dropping: 967 photos left train and validation, many of them look-alikes of the same design and not proven copies. The audit never drops a test photo; 27 of the 1,846 have more than four labelled defects and are left out, like such photos in the other splits. After also leaving out photos with no usable crop there are 6,558 training, 763 validation and 1,819 test photos. The result is frozen in `splits/split.csv`, with what was dropped and why in `splits/audit.json`.

**Training.** LoRA (rank 16) on the language half and on the small layer that connects the image half to it; the image encoder stays frozen. Photos are enlarged to 512 px. Each step draws a new crop and flip.

**How the settings were chosen.** By short measurements of speed and memory on the laptop and the learnability check below, not by a full comparison on validation data. In a short speed test, 1024 px and training the image encoder each took about twice as long per step or more (`results/logs/speed_test.txt`); neither was trained long enough to know whether it would score higher.

**What was tried first.** A 200-step trial looked fine by its training loss but had not learned to look: swapping in another photo barely changed it (0.3765 against 0.3784). The loss is dominated by the fixed wording of the report. Forcing the model to learn 32 photos by heart did make it depend on the image (`results/logs/memorise_32_photos.txt`), so the pipeline was not broken. The trial was far shorter than needed; it also used a lower learning rate and did not yet train the small layer that connects the image half to the language half. All three were changed together, so their separate effects are not known. Training logs the loss with the right and with the wrong photo to keep this visible. In the final run the two moved apart, from 0.367 against 0.372 at step 250 to 0.291 against 0.355 at step 4,000 (`results/logs/`).

## Limits

- One manufacturer, one kind of machine, inner and outer layers of bare boards after etching. Other photos may get confident nonsense.
- The labels are boxes, so the descriptions are templates. The model cannot say why a defect happened or how bad it is.
- Photos of the same board that do not overlap cannot be detected from the published files, and shifted copies told apart only by faint detail can be missed, so some leakage between splits may remain.
- A crop with more than four labelled defects is left out.
- Scratches are long, so their photos are shown whole more often (45%) than other types (18% to 24%). The model could partly learn "whole photo means scratch".
- Box placement is weak (see Results), so the lines on the page often point at the wrong spot. That is what the model said, not a drawing fault.

## Licences and credits

- Code: MIT, see `LICENSE`.
- Data: DsPCBSD+, CC BY 4.0. Lv, S., Ouyang, B., Deng, Z. et al. "A dataset for deep learning based detection of printed circuit board surface defect." *Scientific Data* 11, 811 (2024). The few photos in `gallery/` and `tests/fixtures/` are crops of it. The dataset itself is not in the repository.
- Split: "DsPCBSD+ leakage-safer V3 train/validation/test split", CC BY 4.0, doi 10.6084/m9.figshare.34355967.v1.
- Model: SmolVLM-500M-Instruct by Hugging Face, Apache 2.0.
- Fonts: Source Sans (renamed subset) and JetBrains Mono, SIL Open Font License, see `src/pcbreport/app/static/fonts/OFL.txt`.
- Lettering of the defect names: the Hershey Fonts, originally created by Dr. A. V. Hershey while working at the U. S. National Bureau of Standards; the format of the font data in the original distribution was created by James Hurt, Cognition, Inc.

## Türkçe özet

Küçük bir görüntü-dil modelini (SmolVLM-500M) dizüstü bilgisayarda ince ayarlayıp çıplak devre kartı fotoğrafından yapılı hata raporu yazdırdım. Yerel bir web sayfası rapordaki her satırı fotoğrafta gösterdiği noktaya bağlıyor, eğitim öncesi ve sonrası arasında geçiş yaptırıyor.

Test kümesinde (1.819 fotoğraf, bir kez bakıldı) hata türünde makro F1 0,583; hep aynı cevabı veren basit yöntem 0,041, eğitimsiz modelin serbest yazdığı metindeki tür adları 0,166. Zayıf yanı yer bulma: kutu etiketli noktaya yalnız %13,3 oranında oturuyor ve model kutuları çoğunlukla ortaya koyuyor. Fotoğrafların yalnız %10,1 kadarında rapor baştan sona doğru.

Açmak için: `uv sync`, sonra `uv run pcb-report`, ardından <http://127.0.0.1:8573>.
