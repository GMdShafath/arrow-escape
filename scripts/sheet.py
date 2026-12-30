"""Tiles screenshots into one image for quick visual review: python scripts/sheet.py out.png a.png b.png ..."""
import sys
from PIL import Image, ImageDraw

out, files = sys.argv[1], sys.argv[2:]
cols, w, h = 4, 390, 844
rows = (len(files) + cols - 1) // cols
sheet = Image.new('RGB', (cols * (w + 12), rows * (h + 28)), (255, 255, 255))
draw = ImageDraw.Draw(sheet)
for i, f in enumerate(files):
    im = Image.open(f).convert('RGB')
    im.thumbnail((w, h))
    x, y = (i % cols) * (w + 12), (i // cols) * (h + 28)
    draw.text((x + 4, y + 8), f, fill=(0, 0, 0))
    sheet.paste(im, (x, y + 26))
sheet.save(out)
