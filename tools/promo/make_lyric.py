# -*- coding: utf-8 -*-
"""生成 AMLL 可解析的逐字 TTML 歌词（原创文本，避免版权问题）。"""
import io
import os

LINES = [
    (42.0, "夜色把城市折成一张纸"),
    (46.4, "我在这边写下你的名字"),
    (50.6, "风从江面借来一点光"),
    (54.0, "照亮回家的方向"),
    (57.2, "如果星光也能被收藏"),
    (61.4, "我愿换一场不散的晚上"),
    (65.6, "船靠岸的时候别急着道别"),
    (69.4, "让我把这句唱完"),
    (73.6, "潮汐退去留下沙滩的纹"),
    (77.8, "像你轻轻说过的话"),
]

# 每行内单字时长（毫秒）——按字数微调，让节奏自然
CHAR_MS = 230
LINE_GAP_MS = 120


def ms_to_stamp(ms):
    total = int(round(ms))
    h = total // 3600000
    m = (total % 3600000) // 60000
    s = (total % 60000) // 1000
    ms_part = total % 1000
    return "%02d:%02d:%02d.%03d" % (h, m, s, ms_part)


def build():
    out = io.StringIO()
    out.write('<?xml version="1.0" encoding="utf-8"?>\n')
    out.write('<tt xmlns="http://www.w3.org/ns/ttml" '
              'xmlns:ttm="http://www.w3.org/ns/ttml#metadata" '
              'xmlns:itunes="http://music.apple.com/lyric-ttml-internal" '
              'itunes:timing="Word">')
    out.write('<body><div>\n')
    for idx, (start_s, text) in enumerate(LINES):
        chars = list(text)
        cursor = start_s * 1000.0
        spans = []
        for ch in chars:
            begin = cursor
            end = cursor + CHAR_MS
            spans.append('<span begin="%s" end="%s">%s</span>' % (
                ms_to_stamp(begin), ms_to_stamp(end), ch))
            cursor = end
        line_end = cursor + LINE_GAP_MS
        out.write('<p itunes:key="L%d" begin="%s" end="%s">%s</p>\n' % (
            idx + 1, ms_to_stamp(start_s * 1000.0), ms_to_stamp(line_end), "".join(spans)))
    out.write('</div></body></tt>\n')
    return out.getvalue()


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    path = os.path.join(here, "assets", "lyric.ttml")
    with open(path, "w", encoding="utf-8") as f:
        f.write(build())
    print("written", path, os.path.getsize(path), "bytes")
