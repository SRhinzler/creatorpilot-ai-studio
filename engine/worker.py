#!/usr/bin/env python3
"""CreatorPilot local inference worker.

The Electron desktop app starts this file and talks to it with JSON lines on stdin (commands)
and stdout (events). It loads Stable Diffusion XL from a verified local folder with PyTorch.
It uses an NVIDIA GPU (CUDA), an Intel GPU (XPU) or the CPU, in that order.
Nothing is uploaded and no model is downloaded here.

Commands:
  {"type": "generate", "job_id": "...", "adapter": "sdxl", "model_dir": "...",
   "request": {"prompt", "negativePrompt", "width", "height", "steps", "guidance", "seed",
               "batch", "output_dir", "output_prefix"}}
  {"type": "cancel", "job_id": "..."}
  {"type": "unload"}
  {"type": "shutdown"}

Run `python worker.py --hello` to print one JSON line with the Python, PyTorch and device status.
"""
from __future__ import annotations

import argparse
import gc
import json
import os
import platform
import queue
import sys
import threading
import traceback

PACKAGES = ("transformers", "accelerate", "safetensors", "PIL")


def emit(payload: dict) -> None:
    """Write one JSON line to stdout and flush it so the app sees it immediately."""
    sys.stdout.write(json.dumps(payload) + "\n")
    sys.stdout.flush()


def detect_backend(torch) -> dict:  # noqa: ANN001
    """Pick the best available device: NVIDIA CUDA, Intel XPU or the CPU."""
    info: dict = {"backend": "cpu", "device": "cpu", "gpu": "CPU"}
    try:
        if torch.cuda.is_available():
            props = torch.cuda.get_device_properties(0)
            info.update(
                {
                    "backend": "cuda",
                    "device": "cuda",
                    "gpu": props.name,
                    "vramGb": round(props.total_memory / (1024 ** 3), 2),
                    "cudaVersion": torch.version.cuda,
                }
            )
            return info
    except Exception as exc:  # noqa: BLE001
        info["cudaError"] = f"CUDA check failed: {exc}"
    try:
        xpu = getattr(torch, "xpu", None)
        if xpu is not None and xpu.is_available():
            name = "Intel GPU"
            memory = None
            try:
                props = xpu.get_device_properties(0)
                name = getattr(props, "name", name) or name
                total = getattr(props, "total_memory", None)
                if total:
                    memory = round(total / (1024 ** 3), 2)
            except Exception:  # noqa: BLE001
                pass
            info.update({"backend": "xpu", "device": "xpu", "gpu": name})
            if memory:
                info["vramGb"] = memory
            return info
    except Exception as exc:  # noqa: BLE001
        info["xpuError"] = f"XPU check failed: {exc}"
    return info


def clear_device_cache(torch) -> None:  # noqa: ANN001
    """Free cached GPU memory for CUDA and Intel XPU. It is safe on any device."""
    try:
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:  # noqa: BLE001
        pass
    try:
        xpu = getattr(torch, "xpu", None)
        if xpu is not None and xpu.is_available():
            xpu.empty_cache()
    except Exception:  # noqa: BLE001
        pass


def module_info() -> dict:
    """Report Python, PyTorch, device and package details without loading any model."""
    info: dict = {
        "python": platform.python_version(),
        "executable": sys.executable,
        "missing": [],
        "cuda": False,
        "xpu": False,
        "backend": None,
        "device": None,
        "ok": False,
    }
    try:
        import torch  # type: ignore
    except Exception as exc:  # noqa: BLE001
        info["missing"].append("torch")
        info["error"] = (
            f"PyTorch is not installed for this Python ({sys.executable}): {exc}. "
            f"Run engine\\setup-windows.ps1 -Python \"{sys.executable}\" to install it."
        )
        return info
    info["torch"] = torch.__version__

    try:
        import diffusers  # type: ignore

        info["diffusers"] = diffusers.__version__
    except Exception:  # noqa: BLE001
        info["missing"].append("diffusers")
    for name in PACKAGES:
        try:
            __import__(name)
        except Exception:  # noqa: BLE001
            info["missing"].append(name)

    device = detect_backend(torch)
    info["backend"] = device["backend"]
    info["device"] = device["device"]
    info["gpu"] = device.get("gpu")
    info["cuda"] = device["backend"] == "cuda"
    info["xpu"] = device["backend"] == "xpu"
    for key in ("vramGb", "cudaVersion", "cudaError", "xpuError"):
        if key in device:
            info[key] = device[key]

    if info["missing"]:
        info["error"] = (
            "Python packages are missing: "
            + ", ".join(info["missing"])
            + f". Run engine\\setup-windows.ps1 -Python \"{sys.executable}\"."
        )
    else:
        # CUDA, Intel XPU and the CPU are all valid backends. The CPU always works.
        info["ok"] = True
    return info


class Cancelled(Exception):
    """Raised when the app cancels the running job."""


class SDXLAdapter:
    """Image adapter for Stable Diffusion XL (diffusers, PyTorch, CUDA / XPU / CPU)."""

    adapter_id = "sdxl"

    def __init__(self) -> None:
        self.pipe = None
        self.model_dir: str | None = None
        self.device = "cpu"

    def load(self, model_dir: str) -> None:
        import torch  # type: ignore
        from diffusers import StableDiffusionXLPipeline  # type: ignore

        if self.pipe is not None and self.model_dir == model_dir:
            return
        self.unload()

        device = detect_backend(torch)
        backend = device["backend"]
        # CUDA and Intel XPU run in half precision. The CPU runs in float32.
        dtype = torch.float32 if backend == "cpu" else torch.float16
        # The catalogue ships the fp16 weight files for every backend. Always ask for the
        # fp16 variant so diffusers finds model.fp16.safetensors (and the other .fp16
        # files) instead of looking for the missing model.safetensors. On the CPU the
        # weights are loaded from those files and cast to float32 by torch_dtype.
        load_kwargs = dict(
            torch_dtype=dtype,
            use_safetensors=True,
            local_files_only=True,
            add_watermarker=False,
            variant="fp16",
        )
        pipe = StableDiffusionXLPipeline.from_pretrained(model_dir, **load_kwargs)
        if backend == "cuda":
            if device.get("vramGb", 0) < 12:
                # Keep only the active sub-model on the GPU so SDXL fits on 8 GB cards.
                pipe.enable_model_cpu_offload()
            else:
                pipe.to("cuda")
        elif backend == "xpu":
            pipe.to("xpu")
        # On the CPU the pipeline stays on the CPU. Slicing keeps memory use low.
        # Method names differ between diffusers versions, so guard each call. VAE tiling
        # can fail on some builds; ignore that and keep going without tiling.
        if hasattr(pipe, "enable_attention_slicing"):
            try:
                pipe.enable_attention_slicing()
            except Exception:  # noqa: BLE001
                pass
        tiling_done = False
        if hasattr(pipe, "enable_vae_tiling"):
            try:
                pipe.enable_vae_tiling()
                tiling_done = True
            except Exception:  # noqa: BLE001
                tiling_done = False
        if not tiling_done and hasattr(pipe, "vae") and hasattr(pipe.vae, "enable_tiling"):
            try:
                pipe.vae.enable_tiling()
            except Exception:  # noqa: BLE001
                pass
        self.pipe = pipe
        self.model_dir = model_dir
        self.device = backend

    def unload(self) -> None:
        if self.pipe is not None:
            del self.pipe
            self.pipe = None
        self.model_dir = None
        gc.collect()
        try:
            import torch  # type: ignore
        except Exception:  # noqa: BLE001
            return
        clear_device_cache(torch)

    def generate(self, request: dict, job_id: str, cancel_event: threading.Event) -> list[dict]:
        import torch  # type: ignore

        pipe = self.pipe
        if pipe is None:
            raise RuntimeError("The model is not loaded.")

        prompt = request["prompt"]
        negative = request.get("negativePrompt") or None
        width = int(request["width"])
        height = int(request["height"])
        steps = int(request["steps"])
        guidance = float(request["guidance"])
        seed = int(request["seed"])
        batch = int(request["batch"])
        out_dir = request["output_dir"]
        prefix = request["output_prefix"]
        overall_total = steps * batch
        outputs: list[dict] = []

        for index in range(batch):
            image_seed = seed + index

            def on_step(pipeline, step, timestep, callback_kwargs, index=index):  # noqa: ANN001, ARG001
                if cancel_event.is_set():
                    raise Cancelled()
                emit(
                    {
                        "type": "progress",
                        "job_id": job_id,
                        "step": step + 1,
                        "total": steps,
                        "image_index": index + 1,
                        "image_total": batch,
                        "overall_step": index * steps + step + 1,
                        "overall_total": overall_total,
                    }
                )
                if step + 1 >= steps:
                    emit(
                        {
                            "type": "state",
                            "job_id": job_id,
                            "state": "postprocessing",
                            "note": "Decoding the latent frame and writing the PNG file.",
                        }
                    )
                return callback_kwargs

            generator_device = self.device if self.device in ("cuda", "xpu") else "cpu"
            generator = torch.Generator(device=generator_device).manual_seed(image_seed)
            result = pipe(
                prompt=prompt,
                negative_prompt=negative,
                width=width,
                height=height,
                num_inference_steps=steps,
                guidance_scale=guidance,
                generator=generator,
                num_images_per_prompt=1,
                output_type="pil",
                callback_on_step_end=on_step,
            )
            if cancel_event.is_set():
                raise Cancelled()
            image = result.images[0]
            out_path = os.path.join(out_dir, f"{prefix}-{index}.png")
            image.save(out_path, format="PNG")
            outputs.append(
                {
                    "path": out_path,
                    "width": int(image.width),
                    "height": int(image.height),
                    "bytes": os.path.getsize(out_path),
                    "seed": image_seed,
                }
            )
            del result, image
        return outputs


def friendly_error(exc: Exception) -> str:
    """Turn common engine failures into one clear sentence for the job record."""
    name = type(exc).__name__
    text = str(exc)
    lowered = text.lower()
    if (
        "out of memory" in lowered
        or "outofmemory" in name.lower()
        or "can't allocate memory" in lowered
        or "not enough memory" in lowered
    ):
        return (
            "The device ran out of memory. Close other apps, choose Draft quality, use a smaller image size, "
            "or lower the batch to 1. The CPU has less memory than a GPU, so small sizes work best."
        )
    if isinstance(exc, FileNotFoundError):
        return f"A model file or folder is missing: {text}. Run Install again in Model Manager to repair the model."
    return f"{name}: {text}" if text else name


def run_worker() -> None:
    emit({"type": "hello", **module_info()})

    commands: "queue.Queue[dict | None]" = queue.Queue()
    cancel_events: dict[str, threading.Event] = {}
    cancel_lock = threading.Lock()

    def reader() -> None:
        for raw in sys.stdin:
            raw = raw.strip()
            if not raw:
                continue
            try:
                message = json.loads(raw)
            except Exception:  # noqa: BLE001
                emit({"type": "error", "message": "The engine received a malformed command."})
                continue
            if message.get("type") == "cancel":
                with cancel_lock:
                    event = cancel_events.get(str(message.get("job_id")))
                if event is not None:
                    event.set()
                continue
            commands.put(message)
        commands.put(None)

    threading.Thread(target=reader, daemon=True).start()

    adapter = SDXLAdapter()
    while True:
        message = commands.get()
        if message is None:
            break
        kind = message.get("type")
        if kind == "shutdown":
            break
        if kind == "unload":
            adapter.unload()
            emit({"type": "unloaded"})
            continue
        if kind != "generate":
            emit({"type": "error", "message": f"Unknown command: {kind}"})
            continue

        job_id = str(message.get("job_id"))
        request = message.get("request") or {}
        cancel_event = threading.Event()
        with cancel_lock:
            cancel_events[job_id] = cancel_event
        try:
            if message.get("adapter") != "sdxl":
                raise RuntimeError(f"Unsupported model adapter: {message.get('adapter')}")
            emit({"type": "state", "job_id": job_id, "state": "preparing", "note": "Checking the request and output folder."})
            os.makedirs(request["output_dir"], exist_ok=True)
            if adapter.pipe is None or adapter.model_dir != message.get("model_dir"):
                emit(
                    {
                        "type": "state",
                        "job_id": job_id,
                        "state": "loading_model",
                        "note": "Loading SDXL weights from local disk. This can take up to a minute the first time.",
                    }
                )
                adapter.load(message["model_dir"])
                emit({"type": "model_loaded", "job_id": job_id, "model_dir": message["model_dir"]})
            device_label = {
                "cuda": "the GPU",
                "xpu": "the Intel GPU",
                "cpu": "the CPU (this is slow)",
            }.get(adapter.device, "the device")
            emit({"type": "state", "job_id": job_id, "state": "running", "note": f"Running diffusion steps on {device_label}."})
            outputs = adapter.generate(request, job_id, cancel_event)
            emit({"type": "result", "job_id": job_id, "outputs": outputs})
        except Cancelled:
            emit({"type": "cancelled", "job_id": job_id})
        except Exception as exc:  # noqa: BLE001
            emit(
                {
                    "type": "error",
                    "job_id": job_id,
                    "message": friendly_error(exc),
                    "detail": traceback.format_exc()[-2000:],
                }
            )
            gc.collect()
            try:
                import torch  # type: ignore

                clear_device_cache(torch)
            except Exception:  # noqa: BLE001
                pass
        finally:
            with cancel_lock:
                cancel_events.pop(job_id, None)

    adapter.unload()


def main() -> int:
    parser = argparse.ArgumentParser(description="CreatorPilot local engine worker")
    parser.add_argument("--hello", action="store_true", help="Print Python, PyTorch and device status as JSON and exit.")
    args = parser.parse_args()
    if args.hello:
        print(json.dumps(module_info()))
        return 0
    try:
        run_worker()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
