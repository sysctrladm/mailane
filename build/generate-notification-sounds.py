#!/usr/bin/env python3
"""Original synthesized Mailane chimes; no samples or external dependencies.

Run from any directory to regenerate the committed mono PCM WAV files.
"""
import math
import struct
import wave
from pathlib import Path

RATE = 22050
OUT = Path(__file__).resolve().parents[1] / 'src-tauri' / 'sounds'
# Each voice is (start, frequency, relative amplitude, decay time, partials).
# Partials are frequency ratios with relative amplitude and decay multipliers.
BELL = ((1, 1, 1), (2.01, .12, .48), (3.03, .045, .24))
WOOD = ((1, 1, 1), (3.98, .13, .20), (9.04, .025, .10))
PLUCK = ((1, 1, 1), (2, .16, .45), (3, .055, .23))
POP = ((1, 1, 1), (2, .09, .35))
TONES = {
    'mailane': (.72, [(0, 660, .8, .13, BELL), (.135, 880, 1, .16, BELL)]),
    'soft-bell': (1.04, [(0, 698.46, 1, .22, BELL), (.045, 1046.50, .23, .19, BELL)]),
    'marimba': (.77, [(0, 523.25, 1, .10, WOOD), (.13, 659.25, .8, .12, WOOD), (.26, 783.99, .85, .13, WOOD)]),
    'new-mail': (1.03, [(0, 587.33, .8, .13, PLUCK), (.17, 739.99, .8, .15, PLUCK), (.34, 880, 1, .17, BELL)]),
    'message-pop': (.42, [(0, 440, 1, .055, POP), (.115, 587.33, .9, .065, POP)]),
    'kalimba': (.95, [(0, 659.25, 1, .16, PLUCK), (.18, 523.25, .8, .14, PLUCK), (.34, 783.99, .75, .14, PLUCK)]),
}


def generate(duration, voices):
    n = round(duration * RATE)
    values = [0.0] * n
    for start, frequency, gain, decay, partials in voices:
        for i in range(round(start * RATE), n):
            t = i / RATE - start
            attack = min(1.0, max(0.0, t / .009)) ** 2
            values[i] += gain * attack * sum(
                amplitude * math.exp(-t / (decay * rate)) * math.sin(math.tau * frequency * ratio * t)
                for ratio, amplitude, rate in partials
            )
    # Smooth ending, comparable short-term loudness, and conservative peak limit.
    for i in range(n):
        values[i] *= min(1.0, (n - 1 - i) / (RATE * .045))
    block = round(.10 * RATE)
    rms = max(math.sqrt(sum(x * x for x in values[i:i + block]) / block)
              for i in range(0, n, block))
    scale = min(.13 / rms, .40 / max(abs(x) for x in values))
    return [round(x * scale * 32767) for x in values]


def main():
    OUT.mkdir(exist_ok=True)
    for name, (duration, voices) in TONES.items():
        samples = generate(duration, voices)
        with wave.open(str(OUT / f'mailane-{name}.wav'), 'wb') as wav:
            wav.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
            wav.writeframes(struct.pack(f'<{len(samples)}h', *samples))


if __name__ == '__main__':
    main()
