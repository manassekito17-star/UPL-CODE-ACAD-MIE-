"""Vérifie les fichiers produits par les parcours (TEST 4 et 5) : format,
dimensions, transparence, résolution, présence de l'image importée et du
rectangle noir. Usage : python3 e2e/verifier-exports.py <dossier de sortie>"""
import sys
from pathlib import Path

from PIL import Image

EXPECTED = {
    'parcours.png': ('PNG', (960, 540), True),
    'parcours.jpg': ('JPEG', (1280, 720), False),
    'parcours.webp': ('WEBP', (640, 360), True),
    'mobile.png': ('PNG', (1080, 608), True),
    'mobile.jpg': ('JPEG', (720, 405), False),
    'mobile.webp': ('WEBP', (480, 270), True),
}

ok = True
for folder in sys.argv[1:]:
    for name, (fmt, size, alpha) in EXPECTED.items():
        path = Path(folder) / name
        if not path.exists():
            continue
        im = Image.open(path)
        px = list(im.convert('RGBA').getdata())
        n = len(px)
        transparent = sum(1 for p in px if p[3] == 0) / n
        image = sum(1 for p in px if p[3] > 200 and 100 <= p[2] <= 140 and p[0] > 30 and p[1] > 30) / n
        black = sum(1 for p in px if p[3] > 200 and max(p[:3]) < 20) / n
        good = im.format == fmt and im.size == size and (transparent > 0.5) == alpha and image > 0.01 and black > 0.01
        ok &= good
        print(f"{'OK ' if good else 'KO '} {path} {im.format} {im.size} ppp={im.info.get('dpi')} transparent={transparent:.0%} image={image:.1%} noir={black:.1%}")
sys.exit(0 if ok else 1)
