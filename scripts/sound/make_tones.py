#!/usr/bin/env python3
"""Generate six distinct, warm, studio-clean 44.1kHz acoustic chime WAVs for ServeMyFood.

Each chime uses a physical-inspired bell/marimba harmonic model:
- Fundamental + fast-decaying 2nd/3rd/4th overtones (warmth without harsh buzz)
- Raised-cosine attack (8ms) and release fade-out (45ms) for zero clicks/pops
- Global peak normalization to -1.1 dBFS (0.88) so overlapping chords never clip
"""

from __future__ import annotations

import math
import os
import struct
import wave

SAMPLE_RATE = 44100
MAX_BYTES = 120 * 1024
MAX_DURATION = 1.25


def _synth_chime(
    notes: list[tuple[float, float, float, float]],
    voice: str = "bell",
    peak_target: float = 0.88,
) -> bytes:
    """Synthesize overlapping (start_s, dur_s, freq_hz, weight) chime notes into 16-bit PCM."""
    total_dur = max(start + dur for start, dur, _, _ in notes)
    if total_dur > MAX_DURATION:
        raise ValueError(f"Tone duration {total_dur:.2f}s exceeds {MAX_DURATION}s limit")

    total_samples = int(SAMPLE_RATE * total_dur)
    samples = [0.0] * total_samples

    # Harmonic partials: (freq_multiplier, relative_amp, decay_rate)
    if voice == "marimba":
        partials = [
            (1.0, 1.00, 3.8),
            (2.0, 0.24, 9.5),
            (3.98, 0.12, 16.0),
        ]
    elif voice == "soft_bell":
        partials = [
            (1.0, 1.00, 2.8),
            (2.0, 0.34, 6.2),
            (3.0, 0.14, 11.5),
            (4.0, 0.05, 18.0),
        ]
    else:  # "bell" — crisp hospitality bell
        partials = [
            (1.0, 1.00, 3.2),
            (2.0, 0.38, 7.0),
            (3.0, 0.18, 12.0),
            (4.02, 0.07, 19.0),
        ]

    attack_samples = max(1, int(0.008 * SAMPLE_RATE))
    release_samples = max(1, int(0.045 * SAMPLE_RATE))

    for start_s, dur_s, freq_hz, weight in notes:
        start_idx = int(start_s * SAMPLE_RATE)
        end_idx = min(total_samples, int((start_s + dur_s) * SAMPLE_RATE))
        length = max(1, end_idx - start_idx)

        for idx in range(start_idx, end_idx):
            local_i = idx - start_idx
            t = local_i / SAMPLE_RATE

            # Raised-cosine attack & release (eliminates clicks/pops)
            if local_i < attack_samples:
                env_edge = 0.5 * (1.0 - math.cos(math.pi * local_i / attack_samples))
            elif local_i > length - release_samples:
                rem = max(0, length - local_i)
                env_edge = 0.5 * (1.0 - math.cos(math.pi * rem / release_samples))
            else:
                env_edge = 1.0

            val = 0.0
            for mult, rel_amp, decay_rate in partials:
                val += (
                    rel_amp
                    * math.sin(2.0 * math.pi * (freq_hz * mult) * t)
                    * math.exp(-decay_rate * t)
                )

            samples[idx] += weight * env_edge * val

    # Global peak normalization (zero clipping, consistent perceived loudness)
    peak = max((abs(s) for s in samples), default=1.0)
    scale = peak_target / peak if peak > 1e-6 else 1.0

    pcm = bytearray()
    for s in samples:
        clamped = max(-0.95, min(0.95, s * scale))
        pcm.extend(struct.pack("<h", int(clamped * 32767)))
    return bytes(pcm)


def _write_wav(path: str, pcm_bytes: bytes) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm_bytes)
    size = os.path.getsize(path)
    if size > MAX_BYTES:
        raise ValueError(f"{path} size {size} exceeds {MAX_BYTES} bytes")


def main() -> None:
    repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    out_dir = os.path.join(repo_root, "frontend", "public", "sound")

    catalog: dict[str, tuple[str, list[tuple[float, float, float, float]]]] = {
        # Warm restaurant service bell: G5 -> B5 -> D6
        "new-order.wav": (
            "bell",
            [
                (0.00, 0.34, 783.99, 0.85),
                (0.12, 0.36, 987.77, 0.90),
                (0.24, 0.56, 1174.66, 1.00),
            ],
        ),
        # Uplifting customer & waiter ready chime: C5 -> E5 -> G5 -> C6
        "ready.wav": (
            "soft_bell",
            [
                (0.00, 0.32, 523.25, 0.80),
                (0.11, 0.34, 659.25, 0.88),
                (0.22, 0.38, 783.99, 0.94),
                (0.34, 0.62, 1046.50, 1.00),
            ],
        ),
        # Polite hospitality two-tone bell: E5 -> A5
        "request.wav": (
            "soft_bell",
            [
                (0.00, 0.36, 659.25, 0.88),
                (0.16, 0.58, 880.00, 1.00),
            ],
        ),
        # Clear warm double-chime for urgent attention: F5 -> A5 -> F5
        "attention.wav": (
            "marimba",
            [
                (0.00, 0.24, 698.46, 0.90),
                (0.16, 0.24, 880.00, 1.00),
                (0.34, 0.38, 698.46, 0.95),
            ],
        ),
        # Classic cafe / counter pickup chime: F5 -> A5 -> C6
        "token-ready.wav": (
            "bell",
            [
                (0.00, 0.32, 698.46, 0.86),
                (0.13, 0.34, 880.00, 0.92),
                (0.26, 0.60, 1046.50, 1.00),
            ],
        ),
        # Crisp gentle confirmation: C5 -> G5
        "success.wav": (
            "marimba",
            [
                (0.00, 0.22, 523.25, 0.82),
                (0.10, 0.38, 783.99, 1.00),
            ],
        ),
    }

    for filename, (voice, notes) in catalog.items():
        target = os.path.join(out_dir, filename)
        pcm = _synth_chime(notes, voice=voice)
        _write_wav(target, pcm)
        print(f"Generated {filename}: {os.path.getsize(target)} bytes ({voice})")


if __name__ == "__main__":
    main()
