"""Pictures for the emulator run. make DIR: a made-up card and a face. check FILE: the card as the server got it must have a
black box over the first digits, with the rest of the card still readable."""
import sys

from PIL import Image, ImageDraw

what, where = sys.argv[1:]
if what == "make":
    card = Image.new("RGB", (1600, 1000), "#f7f3e8")
    d = ImageDraw.Draw(card)
    d.rectangle((0, 0, 1600, 140), fill="#e98a3c")
    for i, text in enumerate(["SAMPLE CARD, NOT A REAL ID", "", "0000 1111 2222"]):
        d.text((60, 40 + i * 350), text, fill="white" if i == 0 else "black", font_size=(80, 60, 190)[i])
    card.save(f"{where}/card.jpg")
else:
    im = Image.open(where).convert("RGB")
    w, h = im.size
    share = lambda box: sum(1 for p in im.crop(box).getdata() if max(p) < 30) / ((box[2] - box[0]) * (box[3] - box[1]))  # noqa: E731
    hidden, rest = share((int(w * .08), int(h * .78), int(w * .55), int(h * .9))), share((0, 0, w, int(h * .6)))
    print(f"{w}x{h}: covered {hidden:.0%}, rest {rest:.0%} black")
    sys.exit(not (hidden > .98 and rest < .05 and w > 700))
