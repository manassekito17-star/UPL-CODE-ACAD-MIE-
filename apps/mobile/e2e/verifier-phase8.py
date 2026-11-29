"""Vérifie les fichiers du parcours de la phase 8 (PDF, ZIP de PNG, PNG de la sélection).
Usage : python3 e2e/verifier-phase8.py <dossier de sortie>"""
import io, subprocess, sys, zipfile
from pathlib import Path
from PIL import Image
from pypdf import PdfReader

out = Path(sys.argv[1])
ok = True
def report(good, msg):
    global ok
    ok = ok and good
    print(('OK  ' if good else 'ÉCHEC ') + msg)

pdf = out / 'Export8.pdf'
reader = PdfReader(str(pdf))
page = reader.pages[0]
box = [float(v) for v in page.mediabox]
info = subprocess.run(['pdfinfo', str(pdf)], capture_output=True, text=True).stdout
report(len(reader.pages) == 1 and box[2] > 0 and 'Pages:' in info, f'PDF : {len(reader.pages)} page, {box[2]:.0f} × {box[3]:.0f} pt ; pdfinfo lisible')
images = list(page.images)
report(len(images) == 1 and images[0].image.size == (600, 400), f'PDF : image {images[0].image.size if images else None}')

for name, expected in (('Export8 - tranches.zip', 2), ('Export8 - calques.zip', 1)):
    with zipfile.ZipFile(out / name) as z:
        names = z.namelist()
        sizes = [Image.open(io.BytesIO(z.read(n))).size for n in names]
        report(len(names) == expected and all(n.endswith('.png') for n in names), f'{name} : {names} {sizes}')

sel = Image.open(out / 'Export8 - selection.png')
report(sel.mode == 'RGBA' and sel.size[0] > 50, f'Sélection : {sel.size} {sel.mode}')
sys.exit(0 if ok else 1)
