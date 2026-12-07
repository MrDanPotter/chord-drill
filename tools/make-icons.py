# Draws Chord Drill's icon, pixel by pixel, into .scratch/: a few piano keys with a chord lit, the root orange and
# another note green, as the app shows them. The emulator's icon command then converts it into src/appmeta/ in
# the formats the BUSY Bar and the catalog take: an 8x8 color front icon and an 11x11 gray back icon. (Left to make
# the back icon from the front one, the converter turned the black keys brightest.)
#
# Run from the project folder:
#   py -3 tools/make-icons.py
#   <busy-emulator> icon --from .scratch/icon-front.png --back .scratch/icon-back.png --force
from pathlib import Path

from PIL import Image

OUT = Path(__file__).resolve().parent.parent / ".scratch"
OUT.mkdir(exist_ok=True)

K, W, O, G = (0, 0, 0), (235, 235, 235), (255, 138, 0), (34, 194, 78)

# 8x8, color: four white keys, C D E F, two pixels wide, with the black keys of C# and D# over the tops of C
# and D. C is lit orange (the root) and E green, a slice of C major as the app shows it.
FRONT = [
    "OKWKGGWW",
    "OKWKGGWW",
    "OKWKGGWW",
    "OKWKGGWW",
    "OKWKGGWW",
    "OOWWGGWW",
    "OOWWGGWW",
    "OOWWGGWW",
]

# 11x11, gray, for the back display: three white keys three pixels wide with dark gaps between them, and two black
# keys over the gaps. The root key is brightest, the other lit key mid gray, the unlit one dim. Drawn on black,
# because the converter makes the gray icon from the picture's brightness.
R, L, U = (255, 255, 255), (170, 170, 170), (80, 80, 80)
BACK = [
    "KKKKKKKKKKK",
    "RRKKKUKKKLL",
    "RRKKKUKKKLL",
    "RRKKKUKKKLL",
    "RRKKKUKKKLL",
    "RRKKKUKKKLL",
    "RRRKUUUKLLL",
    "RRRKUUUKLLL",
    "RRRKUUUKLLL",
    "RRRKUUUKLLL",
    "KKKKKKKKKKK",
]

COLORS = {"K": K, "W": W, "O": O, "G": G, "R": R, "L": L, "U": U}


def draw(rows, name):
    img = Image.new("RGB", (len(rows[0]), len(rows)))
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            img.putpixel((x, y), COLORS[ch])
    img.save(OUT / name)
    img.resize((img.width * 16, img.height * 16), Image.NEAREST).save(OUT / name.replace(".png", "@16x.png"))


draw(FRONT, "icon-front.png")
draw(BACK, "icon-back.png")
print(f"wrote icon-front.png and icon-back.png to {OUT}")
