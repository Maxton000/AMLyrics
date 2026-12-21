# -*- coding: utf-8 -*-
"""为宣传片合成一条 71 秒的氛围配乐（完全原创、无版权风险）。

思路：暖色大调铺底 pad + 稀疏钟琴琶音 + 轻低音，走一遍 8 小节和弦循环，
按分镜段落做层次增减，末尾收尾淡出。混响用合成脉冲响应做 FFT 卷积。
"""
import os
import wave

import numpy as np

SR = 48000
DUR = 71.0
N = int(SR * DUR)
BAR = 60.0 / 72.0 * 4  # 72 BPM，4/4 → 一小节 3.333s

# 和弦（MIDI 音高）
CHORDS = {
    "Dmaj9": [50, 57, 61, 64, 66],
    "Bm11": [47, 54, 57, 61, 64],
    "Gmaj9": [43, 50, 54, 57, 59],
    "A69": [45, 52, 54, 59, 61],
}
ROOTS = {"Dmaj9": 38, "Bm11": 35, "Gmaj9": 31, "A69": 33}
PROGRESSION = ["Dmaj9", "Bm11", "Gmaj9", "A69", "Dmaj9", "Bm11", "Gmaj9", "A69"]


def note_hz(midi):
    return 440.0 * (2.0 ** ((midi - 69) / 12.0))


def env_adsr(n, attack, release, sr=SR):
    """梯形包络（含淡入淡出），长度 n 个采样。"""
    e = np.ones(n, dtype=np.float32)
    a = min(n, max(1, int(attack * sr)))
    r = min(n, max(1, int(release * sr)))
    e[:a] = np.linspace(0.0, 1.0, a, dtype=np.float32) ** 1.5
    e[-r:] = np.linspace(1.0, 0.0, r, dtype=np.float32) ** 1.2
    return e


def place(buf, start_s, seg):
    """把片段叠加到总线上，自动处理越界与负起点（和弦交叠会从头开始）。"""
    i = int(start_s * SR)
    if i < 0:
        seg = seg[-i:]
        i = 0
    if i >= len(buf) or len(seg) == 0:
        return
    n = min(len(seg), len(buf) - i)
    buf[i:i + n] += seg[:n]


def pad_layer():
    """pad：每个和弦一小节，前后各留 1.1s 交叠，形成连绵不断的铺底。"""
    out = np.zeros((2, N), dtype=np.float32)
    t_index = 0
    bar_i = 0
    while t_index * BAR < DUR:
        name = PROGRESSION[bar_i % len(PROGRESSION)]
        start = t_index * BAR - 0.9
        seg_len = int((BAR + 1.8) * SR)
        tt = np.arange(seg_len, dtype=np.float32) / SR
        env = env_adsr(seg_len, 1.5, 2.0)

        for k, midi in enumerate(CHORDS[name]):
            f = note_hz(midi)
            # 每个音两层微失谐 + 少量泛音，左偏/右偏形成宽度
            for pan, det in ((0.0, 0.9993), (1.0, 1.0009)):
                w = (0.52 * np.sin(2 * np.pi * f * det * tt)
                     + 0.20 * np.sin(2 * np.pi * 2 * f * det * tt + 0.7)
                     + 0.07 * np.sin(2 * np.pi * 3 * f * det * tt + 1.9))
                gain = 0.055 if k < 2 else 0.038
                if k >= 3:
                    gain *= 0.85
                place(out[int(pan)], start, (w * env * gain).astype(np.float32))
        t_index += 1
        bar_i += 1
    return out


def arp_layer(level_map):
    """钟琴式琶音：八分音符网格，音色为快速衰减的正弦 + 一点二次谐波。"""
    out = np.zeros((2, N), dtype=np.float32)
    step = BAR / 8.0
    pattern = [0, 2, 1, 3, 2, 4, 1, 3]
    n_steps = int(DUR / step)
    for s in range(n_steps):
        ts = s * step
        lvl = level_map(ts)
        if lvl <= 0.001:
            continue
        bar_i = int(ts // BAR)
        name = PROGRESSION[bar_i % len(PROGRESSION)]
        tones = CHORDS[name]
        idx = pattern[s % len(pattern)] % len(tones)
        midi = tones[idx] + 12
        f = note_hz(midi)
        seg_len = int(1.15 * SR)
        tt = np.arange(seg_len, dtype=np.float32) / SR
        env = np.exp(-tt / 0.36).astype(np.float32)
        w = (np.sin(2 * np.pi * f * tt) + 0.28 * np.sin(2 * np.pi * 2 * f * tt)) * env
        # 呼吸感：每 4 步加重一次
        accent = 1.0 if s % 4 == 0 else 0.62
        seg = w * (0.052 * accent * lvl)
        pan = 0.5 + 0.32 * np.sin(s * 0.8)
        place(out[0], ts, seg * (1.0 - pan))
        place(out[1], ts, seg * pan)
    return out


def bass_layer(level_map):
    out = np.zeros((2, N), dtype=np.float32)
    bar_i = 0
    while bar_i * BAR < DUR:
        ts = bar_i * BAR
        lvl = level_map(ts)
        name = PROGRESSION[bar_i % len(PROGRESSION)]
        f = note_hz(ROOTS[name])
        seg_len = int((BAR + 0.5) * SR)
        tt = np.arange(seg_len, dtype=np.float32) / SR
        env = env_adsr(seg_len, 0.35, 0.9)
        w = (np.sin(2 * np.pi * f * tt) + 0.12 * np.sin(2 * np.pi * 2 * f * tt)) * env
        seg = (w * 0.085 * lvl).astype(np.float32)
        place(out[0], ts, seg)
        place(out[1], ts, seg)
        bar_i += 1
    return out


def air_layer():
    """极轻的高频空气声：低通白噪 + 缓慢起伏，让画面不「干」。"""
    rng = np.random.default_rng(7)
    noise = rng.normal(0, 1, N).astype(np.float32)
    # 一阶低通（用 FFT 卷积等价实现，避免 340 万次 Python 循环）
    alpha = 0.14
    kernel_len = 2400
    k = np.arange(kernel_len, dtype=np.float32)
    ir = (alpha * (1.0 - alpha) ** k).astype(np.float32)
    size = 1 << (N + kernel_len - 1).bit_length()
    lp = np.fft.irfft(np.fft.rfft(noise, size) * np.fft.rfft(ir, size), size)[:N].astype(np.float32)
    lfo = (0.5 + 0.5 * np.sin(2 * np.pi * 0.035 * np.arange(N) / SR)).astype(np.float32)
    return np.stack([lp * lfo * 0.012, np.roll(lp, 977) * lfo * 0.012])


def reverb(x, wet=0.32):
    """合成脉冲响应（指数衰减噪声）做卷积混响。"""
    rng = np.random.default_rng(11)
    ir_len = int(2.0 * SR)
    tt = np.arange(ir_len, dtype=np.float32) / SR
    decay = np.exp(-tt / 0.55).astype(np.float32)
    out = np.zeros_like(x)
    for ch in range(2):
        ir = (rng.normal(0, 1, ir_len).astype(np.float32) * decay)
        ir[:int(0.012 * SR)] *= np.linspace(0, 1, int(0.012 * SR), dtype=np.float32)
        ir /= np.sqrt(np.sum(ir ** 2))
        n = len(x[ch]) + ir_len
        size = 1 << (n - 1).bit_length()
        X = np.fft.rfft(x[ch], size)
        H = np.fft.rfft(ir, size)
        out[ch] = np.fft.irfft(X * H, size)[:len(x[ch])].astype(np.float32)
    return x * (1.0 - wet) + out * wet * 2.6


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    t = np.arange(N, dtype=np.float32) / SR

    # 分层进入：0-12 极简，12 后加琶音，35 后加低音，53 后琶音更密，62.5 收束
    def ramp(a, b, lo=0.0, hi=1.0):
        return lo + (hi - lo) * np.clip((t - a) / max(1e-6, (b - a)), 0, 1)

    arp_level = np.clip(
        np.minimum(ramp(11.5, 14.0, 0.0, 0.75), ramp(60.5, 62.5, 1.0, 0.0)), 0, 1)
    arp_level = np.where((t > 52.5) & (t < 61.0), np.minimum(arp_level * 1.35, 1.0), arp_level)
    bass_level = np.clip(np.minimum(ramp(33.0, 36.0, 0.0, 1.0), ramp(61.0, 63.5, 1.0, 0.15)), 0, 1)

    arp_map = lambda ts: float(np.interp(ts, t, arp_level))
    bass_map = lambda ts: float(np.interp(ts, t, bass_level))

    mix = pad_layer()
    mix += arp_layer(arp_map)
    mix += bass_layer(bass_map)
    mix += air_layer()
    mix = reverb(mix, wet=0.30)

    # 整体段落音量：开场留白、中段推进、结尾回落
    sec = np.interp(t, [0, 1.0, 6.0, 12.0, 35.0, 52.5, 62.5, 68.0, 71.0],
                       [0.0, 0.55, 0.68, 0.86, 0.94, 1.0, 0.92, 0.72, 0.0]).astype(np.float32)
    mix *= sec

    # 软限幅 + 归一化
    mix = np.tanh(mix * 1.25) / 1.25
    mix *= 0.92 / max(1e-6, np.max(np.abs(mix)))

    # 立体声宽度略收，避免相位问题
    side = (mix[0] - mix[1]) * 0.5
    mid = (mix[0] + mix[1]) * 0.5
    out = np.stack([mid + side * 0.85, mid - side * 0.85])

    pcm = np.clip(out.T, -1.0, 1.0)
    pcm16 = (pcm * 32767).astype(np.int16)

    path = os.path.join(here, "out", "bgm.wav")
    with wave.open(path, "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes(pcm16.tobytes())

    peak = float(np.max(np.abs(pcm)))
    rms = float(np.sqrt(np.mean(pcm ** 2)))
    print("written %s  peak=%.3f  rms=%.3f (%.1f dBFS)" % (
        path, peak, rms, 20 * np.log10(rms + 1e-9)))


if __name__ == "__main__":
    main()
