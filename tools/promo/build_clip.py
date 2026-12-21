# -*- coding: utf-8 -*-
"""把录制的 JPEG 帧序列按真实时间戳重采样成恒定 30fps 的 mp4 片段。

录制时截帧节奏并不完全均匀（约 31-32fps），若直接按文件顺序当 30fps 播放，
时长会被轻微压缩，导致画面与后期字幕/节奏对不上。这里按时间轴取最近帧，
输出严格 CFR 的视频，后期合成时可以用 video.currentTime 精确定位。
"""
import json
import os
import shutil
import subprocess
import sys

FPS = 30


def build(clip_dir, out_name=None):
    meta_path = os.path.join(clip_dir, "meta.json")
    with open(meta_path, "r", encoding="utf-8") as f:
        meta = json.load(f)
    frames = meta["frames"]
    if not frames:
        raise SystemExit("no frames in " + clip_dir)

    span = frames[-1]["t"] / 1000.0
    total = max(1, int(round(span * FPS)))

    seq_dir = os.path.join(clip_dir, "seq")
    shutil.rmtree(seq_dir, ignore_errors=True)
    os.makedirs(seq_dir)

    # 时间戳单调，用游标推进即可 O(n)
    cursor = 0
    for i in range(total):
        target = i * 1000.0 / FPS
        while cursor + 1 < len(frames) and abs(frames[cursor + 1]["t"] - target) <= abs(frames[cursor]["t"] - target):
            cursor += 1
        src = os.path.join(clip_dir, "frames", "f%05d.jpg" % frames[cursor]["i"])
        dst = os.path.join(seq_dir, "s%05d.jpg" % (i + 1))
        shutil.copyfile(src, dst)

    out = os.path.join(clip_dir, out_name or "clip.mp4")
    cmd = [
        "ffmpeg", "-y", "-v", "error",
        "-framerate", str(FPS),
        "-i", os.path.join(seq_dir, "s%05d.jpg"),
        "-c:v", "libx264", "-preset", "slow", "-crf", "15",
        "-pix_fmt", "yuv420p", "-g", "15",
        "-movflags", "+faststart",
        out,
    ]
    subprocess.run(cmd, check=True)
    print("%s: %d frames -> %d frames @%dfps, %.2fs" % (
        os.path.basename(clip_dir), len(frames), total, FPS, total / FPS))
    return out, total / FPS


if __name__ == "__main__":
    root = os.path.dirname(os.path.abspath(__file__))
    names = sys.argv[1:] or ["lyrics", "player", "settings", "mini"]
    for name in names:
        d = os.path.join(root, "out", name)
        if os.path.isdir(d) and os.path.exists(os.path.join(d, "meta.json")):
            build(d)
        else:
            print("skip (not recorded):", name)
