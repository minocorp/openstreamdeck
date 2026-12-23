"""Makes the film's music and sounds from nothing, on the film's own clock.

uv run --with numpy --with scipy --with pyloudnorm python film/sound.py <en|ko> <out.wav>
"""
import json
import subprocess
import sys

import numpy as np
import pyloudnorm
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt, sosfiltfilt

locale, out = sys.argv[1:]
SR = 48000
clock = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", """
import { BEATS, MAKE, PRESSES, GRID, FRONT, UNDO, seconds, filmTime } from "./film/timeline.mjs";
const n = 3000, map = Array.from({ length: n + 1 }, (_, i) => { const b = UNDO.from + (UNDO.to - UNDO.from) * i / n, x = i / n; return UNDO.from + (UNDO.back - UNDO.from) * (1 - (1 - x) ** 1.6); });
console.log(JSON.stringify({ beat: seconds(1), beats: BEATS, presses: PRESSES.map(([b]) => b), grid: GRID.map(([b]) => b), front: FRONT.map(([b]) => b), make: MAKE, undo: UNDO, map }));
"""]))
BEAT = clock["beat"]
N = int(round(clock["beats"] * BEAT * SR))
TAIL = SR * 3
rng = np.random.default_rng(15)

def zeros(): return np.zeros((N + TAIL, 2))
def t(length): return np.arange(int(length * SR)) / SR
def hz(note): return 440 * 2 ** ((note - 69) / 12)
def noise(length): return rng.uniform(-1, 1, int(length * SR))
def filt(x, kind, freq, order=2): return sosfilt(butter(order, freq, kind, fs=SR, output="sos"), x, axis=0)
def saw(phase): return 2 * (phase % 1) - 1

def put(bus, sound, beat, gain=1.0, pan=0.0, early=0.0):
    """Adds a sound at a beat. `pan` runs from -1 (left) to 1 (right)."""
    i = int(round((beat * BEAT - early) * SR))
    if sound.ndim == 1:
        angle = (pan + 1) * np.pi / 4
        sound = np.stack([sound * np.cos(angle), sound * np.sin(angle)], 1) * np.sqrt(2)
    if i < 0: sound, i = sound[-i:], 0
    end = min(len(bus), i + len(sound))
    if end > i: bus[i:end] += sound[: end - i] * gain

# --- Instruments -----------------------------------------------------------
def kick():
    x = t(0.42)
    freq = 47 + 150 * np.exp(-x * 34) + 700 * np.exp(-x * 330)
    body = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-x * 8.5)
    return np.tanh(2.1 * body) * np.minimum(1, (0.42 - x) / 0.05) + 0.10 * filt(noise(0.42), "high", 3500) * np.exp(-x * 260)

def clap():
    x = t(0.32)
    hits = sum(np.where(x >= d, np.exp(-np.maximum(0, x - d) * r), 0) for d, r in ((0, 170), (0.011, 170), (0.023, 21)))
    left, right = (filt(noise(0.32), "bandpass", (950, 7200)) * hits for _ in range(2))
    body = np.sin(2 * np.pi * (185 * x + 6 * (1 - np.exp(-x * 40)))) * np.exp(-x * 26) * 0.55
    return np.stack([left + body, right + body], 1) * 0.62

def hat(decay=62): x = t(0.16); return filt(noise(0.16), "high", 7800, 4) * np.exp(-x * decay)

def bass(note, length=0.24):
    x = t(length); f = hz(note)
    raw = 0.6 * saw(f * x) + 0.4 * saw(f * 1.004 * x + 0.3)
    bright = filt(raw, "low", 1500) * np.exp(-x * 17) + filt(raw, "low", 360) * 0.95
    return np.tanh(1.5 * (bright + 0.75 * np.sin(2 * np.pi * f * x))) * np.minimum(1, x / 0.004) * np.minimum(1, (length - x) / 0.03)

def stab(notes, length=0.5, cut=4800, fall=8.0):
    x = t(length); sides = []
    for side in (-1, 1):
        raw = sum(saw(hz(n) * (1 + side * d) * x + p) for n in notes for d, p in ((0.0016, 0.1), (-0.0042, 0.43), (0.0067, 0.77)))
        sides.append(filt(raw, "low", cut) * np.exp(-x * fall) + 0.35 * filt(raw, "low", 700) * np.exp(-x * fall * 0.5))
    return np.stack(sides, 1) * (np.minimum(1, x / 0.004) * np.minimum(1, (length - x) / 0.05))[:, None] / len(notes) / 1.6

def pluck(note, length=0.7, bright=1.0):
    """A struck bar, close to a marimba: the voice of the keys."""
    x = t(length); f = hz(note)
    mod = np.sin(2 * np.pi * f * 3.98 * x) * 1.5 * bright * np.exp(-x * 30)
    return (np.sin(2 * np.pi * f * x + mod) * np.exp(-x * 7.5) + 0.22 * np.sin(2 * np.pi * f * 2 * x) * np.exp(-x * 13)) * np.minimum(1, x / 0.0015) * np.minimum(1, (length - x) / 0.05)

def pad(notes, length):
    x = t(length); sides = []
    for side in (-1, 1):
        raw = sum(saw(hz(n) * (1 + side * d) * x + rng.random()) for n in notes for d in (0.002, -0.005, 0.008))
        sides.append(filt(raw, "low", 1050))
    return np.stack(sides, 1) * (np.minimum(1, x / 0.35) * np.minimum(1, (length - x) / 0.5))[:, None] / len(notes) / 3

def press(weight=1.0):
    """The one sound every key makes: a tick on the glass, a short body, and the way back up."""
    x = t(0.16)
    tick = filt(noise(0.16), "bandpass", (1900, 6400)) * np.exp(-x * 270)
    body = np.sin(2 * np.pi * (150 * x + 1.5 * (1 - np.exp(-x * 110)))) * np.exp(-x * 48)
    ring = np.sin(2 * np.pi * 1180 * x) * np.exp(-x * 120)
    back = np.where(x > 0.092, np.exp(-np.maximum(0, x - 0.092) * 420), 0) * filt(noise(0.16), "bandpass", (2800, 8200))
    return (1.9 * tick + 0.95 * body * weight + 0.22 * ring + 0.5 * back) * 0.8

def tap(): x = t(0.045); return (filt(noise(0.045), "bandpass", (2300, 7000)) * np.exp(-x * 330) + 0.12 * np.sin(2 * np.pi * 420 * x) * np.exp(-x * 150))

def whoosh(length, low=300, high=4200, peak=0.45):
    x = np.linspace(0, 1, int(length * SR)); sides = []
    for _ in range(2):
        n = noise(length)[: len(x)]; bands = [filt(n, "bandpass", (f * 0.7, f * 1.4)) for f in np.geomspace(low, high, 6)]
        where = np.clip(np.where(x < peak, x / peak, (1 - x) / (1 - peak)), 0, 1) * 5
        sides.append(sum(b * np.maximum(0, 1 - np.abs(where - i)) for i, b in enumerate(bands)))
    return np.stack(sides, 1) * (np.where(x < peak, x / peak, (1 - x) / (1 - peak)) ** 2)[:, None]

def boom():
    x = t(1.5); return np.sin(2 * np.pi * np.cumsum(38 + 60 * np.exp(-x * 9)) / SR) * np.exp(-x * 3.2) * np.minimum(1, (1.5 - x) / 0.2)

def shutter():
    x = t(0.2); a = filt(noise(0.2), "bandpass", (1800, 9000)); return a * (np.exp(-x * 130) + np.where(x > 0.075, 0.8 * np.exp(-np.maximum(0, x - 0.075) * 95), 0))

def riser(length):
    x = np.linspace(0, 1, int(length * SR)); n = np.stack([noise(length)[: len(x)] for _ in range(2)], 1)
    tone = np.sin(2 * np.pi * np.cumsum(220 * 2 ** (2 * x)) / SR) * 0.12
    return (filt(n, "high", 2500) * 0.5 + tone[:, None]) * (x**2.2)[:, None]

# --- The song: Fifteen Keys, from the website, grown up ---------------------
drums, low, keys, chords, air, fx = (zeros() for _ in range(6))
KICK, CLAP, HAT, OPEN, PRESS = kick(), clap(), hat(), hat(20), press()
ROOT = [45, 41, 48, 43]  # Am, F, C, G
CHORD = [[57, 60, 64, 67], [57, 60, 65, 69], [55, 60, 64, 67], [55, 59, 62, 67]]
LINE = [(0, 0), (3, 0), (6, 0), (8, 12), (11, 0), (13, 7), (14, 12)]  # step in a bar, interval
TUNE = [[(0, 76), (3, 79), (6, 81), (10, 79), (12, 76)], [(0, 77), (3, 76), (6, 72), (10, 69), (14, 72)], [(0, 76), (3, 79), (6, 84), (10, 83), (12, 79)], [(0, 74), (3, 79), (6, 83), (10, 81), (12, 79), (14, 74)]]
cache = {}
def once(make, *a):
    if (make, a) not in cache: cache[make, a] = make(*a)
    return cache[make, a]

kicks = []
def on(b, *spans): return any(a <= b < z for a, z in spans)
DRUMS, HATS, CLAPS = [(4, 24), (30, 52), (68, 76)], [(4, 24), (28, 52), (68, 76)], [(16, 24), (30, 48), (68, 76)]
BASS, STABS, LEAD = [(12, 24), (30, 52), (68, 76)], [(20, 24), (28, 48), (68, 76)], [(30, 40), (68, 76)]
for step in range(84 * 4):
    b, bar, s = step / 4, (step // 16) % 4, step % 16
    if s % 4 == 0 and on(b, *DRUMS): put(drums, KICK, b, 0.74); kicks.append(b)
    if s % 8 == 4 and on(b, *CLAPS): put(drums, CLAP, b, 0.92)
    if on(b, *HATS):
        if s % 4 == 2: put(drums, OPEN, b, 0.62, 0.12)
        elif s % 2 == 1 and b >= 16: put(drums, HAT, b, 0.28 + 0.12 * rng.random(), -0.25)
        elif b >= 8: put(drums, HAT, b, 0.34, -0.15)
    if on(b, *BASS):
        for at, up in LINE:
            if at == s: put(low, once(bass, ROOT[bar] + up - 12), b, 0.5)
    if on(b, *STABS) and s in (0, 6, 11): put(chords, once(stab, tuple(CHORD[bar])), b, 0.80 if s == 0 else 0.56)
    if on(b, *LEAD):
        for at, note in TUNE[bar]:
            # Each app in front plays the tune in its own voice.
            if at == s: put(keys, once(pluck, note, 0.7, 1.9 if 32 <= b < 36 else 0.6 if 36 <= b < 40 else 1.1), b, 0.34, 0.25 * (-1) ** at)

# --- What happens on screen -------------------------------------------------
for b in clock["presses"]: put(fx, PRESS, b, 1.5, early=0.004)
put(fx, boom(), 1, 0.75); kicks.append(1)
put(air, whoosh(1.0, 200, 2600, 0.4), 1.1, 0.5); put(air, whoosh(2.0, 180, 5200, 0.55), 1.9, 0.62)
for i, b in enumerate((2, 2.75, 3.5)): put(chords, stab(CHORD[0], 0.6, 420 + 500 * i), b, 0.45)
for b in (12, 16, 20, 28, 44, 48, 52): put(air, whoosh(0.85, 260, 3600, 0.35), b, 0.40)
def letters(count, start, each, gain=0.42):
    for i in range(count): put(fx, tap(), start + each * i, gain * (0.75 + 0.25 * rng.random()), 0.3 * np.sin(i))
letters(*((23, 12.5, 0.105) if locale == "en" else (10, 12.5, 0.24)))
letters(26, 20.6, 1.7 / 26, 0.26); letters(29, 33, 0.9 / 29, 0.26)
for b in (16.9, 17.6, 17.7, 18.7): put(fx, pluck(88, 0.12, 0.2), b, 0.12, 0.35)
def chime(b, notes, gain=0.3):
    for i, n in enumerate(notes): put(keys, pluck(n, 1.0, 0.7), b + 0.14 * i, gain, 0.2)
chime(18.9, (76, 81, 88)); chime(35.4, (79, 84)); chime(57.7, (76, 79, 84, 88), 0.34)
put(fx, shutter(), 22, 0.85)
for i, b in enumerate(clock["grid"]): put(keys, pluck([69, 72, 76, 79, 81, 84, 88][i], 0.8, 1.3), b, 0.5)
for i in range(24): put(drums, HAT, 48 + i / 6 if i < 12 else 50 + (i - 12) / 6, 0.3 + 0.012 * i, 0.4 * np.sin(i))
for i in range(15): put(keys, pluck(69 + [0, 3, 5, 7, 10][i % 5] + 12 * (i // 5), 0.4, 1), 50.6 + 0.07 * i, 0.16, -0.6 + 0.085 * i)
for b in clock["front"][3:]: put(chords, stab(CHORD[int(b) % 4], 0.4, 5200), b, 0.6)
# Making a key: the beat rests, and each choice is a note.
put(chords, pad([57, 60, 64, 71], 4 * BEAT + 0.4), 52, 0.8); put(chords, pad([53, 60, 64, 69], 4 * BEAT + 0.2), 56, 0.8)
letters(6 if locale == "en" else 2, 53, 1 / (6 if locale == "en" else 2), 0.4)
for step, n in (("name", 72), ("color", 76), ("pick", 79)): put(keys, pluck(n, 1.1, 0.9), clock["make"][step], 0.46)
for step in ("name", "color", "open", "pick"): put(fx, tap(), clock["make"][step], 0.6)
put(air, riser(2 * BEAT), 58, 0.75)
for i in range(16): put(drums, CLAP, 58 + i / 8, 0.08 + 0.022 * i)
for b in (58, 59): put(drums, KICK, b, 0.7)
# All fifteen keys at once: every sixteenth is a key with its own note.
put(fx, boom(), 68, 0.9); put(drums, OPEN, 68, 0.4)
SCALE = [69, 72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98, 100, 103]
for i, k in enumerate([7, 3, 11, 5, 9, 1, 13, 0, 8, 10, 4, 6, 12, 2, 5, 14]): put(keys, pluck(SCALE[k] - 12, 0.5, 1.5), 68 + i / 4, 0.36, (k % 5 - 2) * 0.35); put(fx, tap(), 68 + i / 4, 0.32)
for i in range(5): put(keys, pluck([72, 76, 79, 84, 88][i], 0.6, 1), 73 + i / 4, 0.36, -0.5 + 0.25 * i); put(fx, tap(), 73 + i / 4, 0.4)
# The end: the icon is dealt note by note, and the last chord stays open. The first press of a repeat answers it.
put(fx, boom(), 76, 0.55); put(keys, pluck(69, 1.4, 0.8), 76.7, 0.5)
for i in range(8): put(keys, pluck([64, 67, 69, 72, 74, 76, 79, 81][i], 1.2, 0.8), 77.6 + 0.1 * i, 0.27, -0.5 + 0.14 * i)
put(chords, pad([43, 55, 60, 62, 67], 5 * BEAT), 78.4, 0.9)
for b, n in ((78.4, 79), (79.2, 83), (80, 86)): put(keys, pluck(n, 1.8, 0.7), b, 0.4)

# --- Mix --------------------------------------------------------------------
time = np.arange(N + TAIL) / SR / BEAT
duck = np.ones(N + TAIL)
for b in kicks:
    i = int(b * BEAT * SR); x = np.arange(min(int(0.26 * SR), len(duck) - i)) / SR
    duck[i : i + len(x)] = np.minimum(duck[i : i + len(x)], 0.28 + 0.72 * np.minimum(1, x / 0.24) ** 1.4)
low *= duck[:, None]; chords *= (0.25 + 0.75 * duck)[:, None]; keys *= (0.5 + 0.5 * duck)[:, None]

def room(x, seconds, bright, gap=0.012):
    n = int(seconds * SR); shape = np.exp(-np.arange(n) / SR * 6.9 / seconds)
    wet = [filt(rng.normal(size=n) * shape, "low", bright) for _ in range(2)]
    wet = [np.concatenate([np.zeros(int(gap * SR)), w / np.sqrt((w**2).sum())]) for w in wet]
    return filt(np.stack([fftconvolve(x[:, i], wet[i])[: len(x)] for i in range(2)], 1), "high", 220)

echo = np.zeros_like(keys); d = int(0.75 * BEAT * SR)
for i in range(1, 5): echo[d * i :] += (keys[:, ::-1] if i % 2 else keys)[: -d * i] * 0.36**i
keys *= 1.2
music = drums + 0.82 * low + chords + keys + 0.55 * filt(echo, "low", 5200) + 0.30 * room(keys + 0.7 * chords, 1.7, 6500) + 0.10 * room(drums, 0.5, 7000)
everything = music + air + 0.10 * room(fx, 0.6, 7000)

# Lights off: the music goes behind a wall until they come back on.
dull = sosfiltfilt(butter(2, 420, "low", fs=SR, output="sos"), everything, axis=0) * 1.15
off = np.clip((time - 9) / 0.12, 0, 1) * (1 - np.clip((time - 10.5) / 0.12, 0, 1))
everything = everything * (1 - off)[:, None] + dull * off[:, None]
soft = np.where((time >= 30) & (time < 31), 0.8, 1.0)  # until Louder is pressed
everything *= np.convolve(soft, np.ones(480) / 480, "same")[:, None]
mix = everything + fx

# Undo: the music so far, played backwards on the same curve as the picture.
u = clock["undo"]; a, z, k = (int(u[n] * BEAT * SR) if n != "at" else 0 for n in ("from", "to", "at"))
where = np.interp(np.linspace(0, 1, z - a), np.linspace(0, 1, len(clock["map"])), clock["map"]) * BEAT * SR
back = sosfilt(butter(2, 7000, "low", fs=SR, output="sos"), sosfiltfilt(butter(4, 4200, "low", fs=SR, output="sos"), mix, axis=0), axis=0)
rewound = np.stack([np.interp(where, np.arange(len(back)), back[:, i]) for i in range(2)], 1)
fade = np.minimum(1, np.minimum(np.arange(z - a), np.arange(z - a)[::-1]) / 500)
stop = int(u["at"] * BEAT * SR); x = np.linspace(0, 1, a - stop)
slow = np.cumsum((1 - x) ** 1.5) + stop  # the tape brakes first
mix[stop:a] = np.stack([np.interp(slow, np.arange(len(everything)), everything[:, i]) for i in range(2)], 1) * (1 - x**4)[:, None] + fx[stop:a]
mix[a:z] = rewound * 0.95 * fade[:, None]
mix[z : int(28 * BEAT * SR) - 250] = 0

# Mute: nothing at all but the key itself.
quiet = [int(b * BEAT * SR) for b in (60, 68)]
mix[quiet[0] - 192 : quiet[1] - 192] = fx[quiet[0] - 192 : quiet[1] - 192] * np.where(np.arange(quiet[1] - quiet[0]) < 0.25 * SR, 1, 0)[:, None]

mix = filt(mix[:N], "high", 28)
mix += 0.55 * filt(mix, "high", 2600, 1) + 0.18 * filt(mix, "bandpass", (500, 3000), 1)  # air, and body for small speakers
mix[-int(0.9 * SR):] *= np.linspace(1, 0, int(0.9 * SR))[:, None] ** 1.5
meter = pyloudnorm.Meter(SR)
def limit(x, ceiling=10 ** (-1.2 / 20)):
    """Looks 3 ms ahead on a four times finer signal, so no peak between samples slips through."""
    level = np.abs(resample_poly(x, 4, 1, axis=0)).max(1).reshape(-1, 4).max(1)
    need = np.minimum(1, ceiling / np.maximum(level, 1e-9)); n = 288
    held = np.lib.stride_tricks.sliding_window_view(np.pad(need, (n // 2, n // 2 - 1), constant_values=1), n).min(1)
    gain = np.convolve(np.pad(held, (n // 4, n // 4), mode="edge"), np.hanning(n // 2 + 1) / np.hanning(n // 2 + 1).sum(), "valid")[: len(x)]
    return x * np.minimum(gain, need)[:, None]
for _ in range(4): mix = limit(np.tanh(mix * 0.9) / 0.9 if _ == 0 else mix * 10 ** ((-14 - meter.integrated_loudness(mix)) / 20))
peak = 20 * np.log10(np.abs(resample_poly(mix, 4, 1, axis=0)).max())
print(f"{locale}: {len(mix) / SR:.3f} s, {meter.integrated_loudness(mix):.1f} LUFS, {peak:.1f} dBTP, silence {np.abs(mix[int(62 * BEAT * SR):int(67.9 * BEAT * SR)]).max():.6f}")
wavfile.write(out, SR, (np.clip(mix, -1, 1) * (2**31 - 1)).astype(np.int32))
