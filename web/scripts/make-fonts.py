#!/usr/bin/env python3
"""Pretendard 가변 글꼴을 첫 화면용과 나머지로 나눈다(생성물: public/fonts/*.woff2, app/design/fonts.css).

    python3 -m venv V && V/bin/pip install fonttools==4.69.1 brotli==1.2.1
    V/bin/python web/scripts/make-fonts.py PretendardVariable.woff2

원본은 https://github.com/orioncactus/pretendard 1.3.9의 PretendardVariable.woff2다.
한 파일 2MB를 첫 화면마다 받지 않도록, 완성형(KS X 1001) 한글 2,350자·라틴·기호만 먼저 받고
드문 글자는 실제로 나올 때 브라우저가 unicode-range로 골라 받는다. 글리프 모양과 전체 지원 글자는 원본과 같다.
OFL의 예약 글꼴 이름(Pretendard)은 수정본에 쓸 수 없어 파일 안의 이름을 Grove Sans로 바꾼다. 저작권·라이선스 표기는 유지한다.
"""
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

WEB = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HANGUL = range(0xAC00, 0xD7A4)
# 첫 파일에 넣는 한글 외 글자: 라틴·문장 부호·화살표·도형·기호와 한글 자모.
COMMON = [(0x20, 0xFF), (0x2000, 0x27FF), (0x3000, 0x3011), (0x3131, 0x318E), (0xFF00, 0xFF5E)]


def ksx1001():
    found = set()
    for lead in range(0xB0, 0xC9):
        for trail in range(0xA1, 0xFF):
            found.add(ord(bytes([lead, trail]).decode("euc-kr")))
    return found


def ranges(codes):
    runs = []
    for code in sorted(codes):
        if runs and code == runs[-1][1] + 1:
            runs[-1][1] = code
        else:
            runs.append([code, code])
    return ", ".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in runs)


def write(source, codes, name):
    options = subset.Options(flavor="woff2", layout_features=["*"])
    font = subset.load_font(source, options)
    sub = subset.Subsetter(options)
    sub.populate(unicodes=codes)
    sub.subset(font)
    for record in font["name"].names:
        if record.nameID not in (0, 7, 9, 13):
            text = str(record).replace("PretendardVariable", "GroveSans").replace("Pretendard Variable", "Grove Sans").replace("Pretendard", "Grove Sans")
            record.string = text
    subset.save_font(font, os.path.join(WEB, "public", "fonts", name), options)
    print(name, len(codes), f"{os.path.getsize(os.path.join(WEB, 'public', 'fonts', name)) // 1024}KB")


def main(source):
    covered = set(TTFont(source).getBestCmap())
    common = covered & (ksx1001() | {code for a, b in COMMON for code in range(a, b + 1)})
    hangul = (covered & set(HANGUL)) - common
    other = covered - common - hangul
    # 뒤에 선언한 글꼴이 겹치는 범위에서 우선한다. 드문 한글은 전체 범위로 적어 CSS를 줄인다.
    faces = [("grove-sans-hangul.woff2", hangul, "U+AC00-D7A3"), ("grove-sans-other.woff2", other, ranges(other)),
             ("grove-sans.woff2", common, ranges(common - set(HANGUL)) + ", " + ranges(common & set(HANGUL)))]
    css = "/* 생성 파일: scripts/make-fonts.py. 직접 고치지 않는다. */\n"
    for name, codes, covers in faces:
        write(source, codes, name)
        css += ('@font-face {\n    font-family: "Pretendard";\n' f'    src: url("/fonts/{name}") format("woff2");\n'
                "    font-weight: 100 900;\n    font-style: normal;\n    font-display: swap;\n" f"    unicode-range: {covers};\n}}\n")
    with open(os.path.join(WEB, "app", "design", "fonts.css"), "w", encoding="utf-8") as stream:
        stream.write(css)


if __name__ == "__main__":
    main(sys.argv[1])
