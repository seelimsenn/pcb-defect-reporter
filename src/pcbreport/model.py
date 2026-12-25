"""Loading the model, asking it about a photo, and checking what is installed.

mlx is imported inside functions on purpose: the web page must run without it.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
from collections.abc import Iterator
from pathlib import Path
from typing import TYPE_CHECKING, Any, Literal

from pcbreport.prompt import PROMPT
from pcbreport.schema import REPORT_SCHEMA

if TYPE_CHECKING:
    import numpy as np
    from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
MODEL_ID = "HuggingFaceTB/SmolVLM-500M-Instruct"
MODEL_REVISION = "753c1752602b5e739af7a7fa6947a635051897a3"
MODEL_DIR = ROOT / "models" / "SmolVLM-500M-Instruct"
ADAPTER_DIR = ROOT / "adapters" / "final"
IMAGE_SIDE = 512  # the photo is enlarged to this side before the model reads it
MAX_NEW_TOKENS = 320
CACHE_BYTES = 256 * 1024**2
# "base": untouched model. "base_json": untouched model, but only allowed to write text that fits
# the report format, which shows what it knows once the format is no longer the problem.
System = Literal["base", "base_json", "tuned"]


def availability(root: Path = ROOT) -> dict[str, Any]:
    """Can the model run here? Cheap: looks at files, never loads anything."""
    if importlib.util.find_spec("mlx_vlm") is None:
        return {"ready": False, "reason": "packages"}
    if not (root / "models" / MODEL_DIR.name / "model.safetensors").is_file():
        return {"ready": False, "reason": "weights"}
    if not (root / "adapters" / "final" / "adapters.safetensors").is_file():
        return {"ready": False, "reason": "adapter"}
    return {"ready": True, "reason": None}


def download(target: Path = MODEL_DIR) -> Path:
    """Fetch the pinned model files (about 1 GB). Files already present are kept."""
    from huggingface_hub import snapshot_download

    snapshot_download(
        MODEL_ID,
        revision=MODEL_REVISION,
        local_dir=target,
        allow_patterns=["*.json", "merges.txt", "model.safetensors"],
    )
    return target


def load_model(model_dir: Path = MODEL_DIR, image_side: int = IMAGE_SIDE):
    """The untouched model and its processor, set to our image size."""
    import mlx.core as mx
    from mlx_vlm import load

    # Without a limit mlx keeps freed memory for itself, which pushed a 16 GB machine into swap.
    mx.set_cache_limit(CACHE_BYTES)
    model, processor = load(str(model_dir))
    set_image_side(processor, image_side)
    return model, processor


def set_image_side(processor, side: int) -> None:
    processor.image_processor.size = {"longest_edge": side}


def question(processor) -> str:
    """The prompt in the model's own chat format, ending where the answer starts."""
    messages = [{"role": "user", "content": [{"type": "image"}, {"type": "text", "text": PROMPT}]}]
    template = json.loads((MODEL_DIR / "chat_template.json").read_text())["chat_template"]
    return processor.tokenizer.apply_chat_template(
        messages, chat_template=template, add_generation_prompt=True, tokenize=False
    )


def encode(processor, image: Image.Image) -> dict[str, np.ndarray]:
    """Token ids (with places reserved for the image) and pixel tiles for one photo."""
    import numpy as np

    inputs = processor(
        text=[question(processor)], images=[[image.convert("RGB")]], add_special_tokens=False
    )
    return {
        "pixels": np.array(inputs["pixel_values"])[0],
        "question": np.array(inputs["input_ids"])[0].astype(np.int32),
    }


def embed(model, pixels, question):
    """Join photo and question into one input sequence.

    pixels: (photos, tiles, 3, side, side); question: (photos, length) token ids. Every question
    is the same text, so the places reserved for the image are the same in every row.
    """
    import mlx.core as mx
    import numpy as np

    photos, tiles, channels, height, width = pixels.shape
    language = model.language_model
    kind = language.norm.weight.dtype
    pixels = pixels.reshape(photos * tiles, channels, height, width).transpose(0, 2, 3, 1)
    seen, *_ = model.vision_model(pixels.astype(kind))
    image = model.connector(seen).reshape(photos, -1, language.config.hidden_size)
    joined = language.embed_tokens(question)
    places = np.flatnonzero(np.array(question[0]) == model.config.image_token_index)
    joined[:, mx.array(places)] = image.astype(kind)
    return joined


class FormatGuard:
    """Blocks every token that would break the report format, for each photo separately."""

    def __init__(self, tokenizer, stop: int) -> None:
        from llguidance import LLMatcher
        from llguidance.hf import from_tokenizer

        self._stop = stop
        self._tokenizer = from_tokenizer(tokenizer, eos_token=stop)
        self._grammar = LLMatcher.grammar_from_json_schema(
            REPORT_SCHEMA,
            defaults={
                "whitespace_flexible": False,
                "item_separator": ", ",
                "key_separator": ": ",
            },
        )

    def start(self, photos: int) -> None:
        from llguidance import LLMatcher

        self._writers = [LLMatcher(self._tokenizer, self._grammar) for _ in range(photos)]

    def allow(self, scores):
        from llguidance.mlx import apply_token_bitmask
        from llguidance.numpy import allocate_token_bitmask, fill_next_token_bitmask

        mask = allocate_token_bitmask(len(self._writers), self._tokenizer.vocab_size)
        for row, writer in enumerate(self._writers):
            if writer.is_stopped():  # the report is complete: only the end mark is left
                mask[row].view("uint32")[self._stop // 32] = 1 << (self._stop % 32)
            else:
                fill_next_token_bitmask(writer, mask, row)
        return apply_token_bitmask(scores, mask)

    def wrote(self, tokens: list[int]) -> None:
        for writer, token in zip(self._writers, tokens, strict=True):
            if not writer.is_stopped():
                writer.consume_token(token)


def greedy(
    model, pixels, question, stop: int, guard: FormatGuard | None = None
) -> Iterator[list[int]]:
    """Write one token per photo at a time, always the most likely one."""
    import mlx.core as mx
    from mlx_vlm.models.cache import make_prompt_cache

    language = model.language_model
    cache = make_prompt_cache(language)
    logits = language(None, inputs_embeds=embed(model, pixels, question), cache=cache).logits
    done = [False] * len(question)
    if guard:
        guard.start(len(question))
    for _ in range(MAX_NEW_TOKENS):
        scores = logits[:, -1].astype(mx.float32)
        token = mx.argmax(guard.allow(scores) if guard else scores, axis=-1)
        written = token.tolist()
        if guard:
            guard.wrote(written)
        done = [was or value == stop for was, value in zip(done, written, strict=True)]
        yield [stop if over else value for over, value in zip(done, written, strict=True)]
        if all(done):
            return
        logits = language(token[:, None], cache=cache).logits


class Reporter:
    """One loaded model that can answer with or without what it learned."""

    def __init__(self, model, processor) -> None:
        self.model = model
        self.processor = processor
        self.stop = processor.tokenizer.convert_tokens_to_ids("<end_of_utterance>")
        self._adapters = [
            (module, module.scale)
            for _, module in model.named_modules()
            if hasattr(module, "lora_a")
        ]

    @classmethod
    def load(cls, adapter: Path | None = ADAPTER_DIR, image_side: int | None = None) -> Reporter:
        settings = json.loads((adapter / "adapter_config.json").read_text()) if adapter else {}
        side = image_side or settings.get("image_side", IMAGE_SIDE)
        model, processor = load_model(image_side=side)
        if adapter:
            from mlx_vlm.trainer import prepare_model_for_training

            prepare_model_for_training(model, checkpoint_path=adapter, verbose=False)
        model.eval()
        return cls(model, processor)

    def use(self, system: System) -> None:
        """Turn the learned layers on or off. Off is exactly the untrained model."""
        if system == "tuned" and not self._adapters:
            raise RuntimeError("no adapter is loaded")
        for module, scale in self._adapters:
            module.scale = scale if system == "tuned" else 0.0

    def guard(self, system: System) -> FormatGuard | None:
        return FormatGuard(self.processor.tokenizer, self.stop) if system == "base_json" else None

    def stream(self, image: Image.Image, system: System) -> Iterator[str]:
        """Yield the answer to one photo piece by piece."""
        import mlx.core as mx

        self.use(system)
        inputs = encode(self.processor, image)
        ids: list[int] = []
        shown = ""
        for (token,) in greedy(
            self.model,
            mx.array(inputs["pixels"][None]),
            mx.array(inputs["question"][None]),
            self.stop,
            self.guard(system),
        ):
            if token == self.stop:
                break
            ids.append(token)
            text = self.text(ids)
            if text.startswith(shown) and not text.endswith("\ufffd"):
                yield text[len(shown) :]
                shown = text

    def answer_all(self, images: list[Image.Image], system: System) -> list[str]:
        """Answers for several photos at once, faster than one by one.

        The numbers are 16-bit, so rounding can differ with the batch size. Now and then a token
        that was almost a tie comes out differently from `stream`.
        """
        import mlx.core as mx
        import numpy as np

        self.use(system)
        inputs = [encode(self.processor, image) for image in images]
        ids: list[list[int]] = [[] for _ in images]
        for tokens in greedy(
            self.model,
            mx.array(np.stack([x["pixels"] for x in inputs])),
            mx.array(np.stack([x["question"] for x in inputs])),
            self.stop,
            self.guard(system),
        ):
            for answer, token in zip(ids, tokens, strict=True):
                if token != self.stop:
                    answer.append(token)
        return [self.text(answer) for answer in ids]

    def text(self, ids: list[int]) -> str:
        return self.processor.tokenizer.decode(ids, skip_special_tokens=False)


def main() -> None:
    parser = argparse.ArgumentParser(description="Model files")
    parser.add_argument("command", choices=["download", "status"])
    if parser.parse_args().command == "download":
        print(download())
    else:
        print(availability())


if __name__ == "__main__":
    main()
