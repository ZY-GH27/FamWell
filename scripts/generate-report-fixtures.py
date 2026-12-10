"""Regenerate the three entirely synthetic Stage 03 test reports."""
from io import BytesIO
import json
from pathlib import Path
from random import Random

from PIL import Image, ImageDraw, ImageFilter, ImageFont
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parents[1] / 'test_data/reports'
ROWS = {
    'single_column.png': ('2024-11-20', [[('ALT', 55, 'U/L', '7-40'), ('FPG', 5.3, 'mmol/L', '3.9-6.1')]]),
    'two_column.pdf': ('2025-11-20', [[('ALT', 60, 'U/L', '7-40'), ('HDL-C', 1.5, 'mmol/L', '1.0-2.0'),
                                       ('CREA', 80, 'umol/L', '45-100'), ('UA', 320, 'umol/L', '150-420')],
                                      [('WBC', 6.5, '10^9/L', '4.0-10.0'), ('HGB', 130, 'g/L', '110-155'),
                                       ('TG', 1.8, 'mmol/L', '0.4-1.7'), ('LDL-C', 3.1, 'mmol/L', '0.0-3.4')]]),
    'phone_photo.jpg': ('2026-11-20', [[('ALT', 65, 'U/L', '7-40'), ('HbA1c', 5.4, '%', '4.0-6.0'),
                                      ('FPG', 6.2, 'mmol/L', '3.9-6.1')]]),
}


def page(date, rows, two=False, page_no=1):
    width, height = (1750, 950) if two else (1040, 810)
    image = Image.new('RGB', (width, height), '#fafafa')
    draw = ImageDraw.Draw(image)
    heading = ImageFont.load_default(size=55)
    font = ImageFont.load_default(size=40)
    draw.text((65, 50), 'SYNTHETIC CHECKUP REPORT', font=heading, fill='#181818')
    draw.text((65, 146), f'Report Date: {date}', font=font, fill='#222222')
    draw.line((65, 236, width-65, 236), fill='#888888', width=3)
    for index, cells in enumerate(rows):
        col = index % 2 if two else 0
        y = 310 + (index // 2 if two else index) * 110
        x = 65 + 855 * col
        name, value, unit, reference = cells
        draw.text((x, y), f'{name} | {value} | {unit} | {reference}', font=font, fill='#151515')
        draw.line((x, y+65, x+715, y+65), fill='#c4c4c4', width=2)
    draw.text((65, height-95), f'Synthetic fixture - page {page_no}', font=font, fill='#454545')
    return image


def main():
    OUT.mkdir(exist_ok=True, parents=True)
    expected = {}
    for filename, (date, pages) in ROWS.items():
        path = OUT / filename
        images = [page(date, rows, filename.endswith('.pdf'), index) for index, rows in enumerate(pages, 1)]
        if filename.endswith('.pdf'):
            pdf = canvas.Canvas(str(path), pagesize=(875, 475), invariant=True)
            for image in images:
                pdf.drawImage(ImageReader(image), 0, 0, width=875, height=475)
                pdf.showPage()
            pdf.save()
        elif filename.endswith('.jpg'):
            image = images[0].rotate(-4, resample=Image.Resampling.BICUBIC, expand=True, fillcolor='#c5c0b8')
            image = image.filter(ImageFilter.GaussianBlur(1.2))
            image.save(path, quality=68)
        else:
            images[0].save(path)
        expected[filename] = dict(report_date=date, page_count=len(pages), report_items=[
            dict(raw_name=name, value=value, unit=unit, reference_range=reference, page=index)
            for index, rows in enumerate(pages, 1) for name, value, unit, reference in rows
        ])
    (OUT / 'expected.json').write_text(json.dumps(expected, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
