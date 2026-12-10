"""Parse only recognized tabular indicator rows. Do not infer unreadable cells."""
from datetime import date
import re

from agent_tools.report_rules import aliases, lookup, normalize, numeric, quality
from agent_tools.ocr.files import inspect, page_images

DATE = re.compile(r"(?:报告日期|体检日期|Report\s*Date|Date)\s*[:：]?\s*(20\d{2})\s*[-./年]\s*(\d{1,2})\s*[-./月]\s*(\d{1,2})", re.I)
NUMBER_CELL = re.compile(r"^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*([↑↓]?)$")


def lines(tokens):
    """Group OCR words by vertical overlap within a page, splitting wide gutters."""
    located = sorted((t for t in tokens if t.bbox), key=lambda t: (t.bbox[1] + t.bbox[3])/2)
    rows = []
    for item in located:
        center = (item.bbox[1] + item.bbox[3])/2
        if not rows or abs(center - rows[-1][0]) > (item.bbox[3] - item.bbox[1])*0.65:
            rows.append((center, [item]))
        else:
            rows[-1][1].append(item)
    for _, row in rows:
        cells = []
        for item in sorted(row, key=lambda t: t.bbox[0]):
            if cells and item.bbox[0] - cells[-1].bbox[2] > 0.085:
                yield cells
                cells = []
            cells.append(item)
        if cells:
            yield cells
    yield from ([t] for t in tokens if not t.bbox)


def match_row(text):
    text = normalize(text).replace("｜", "|").replace("│", "|")
    patterns = sorted(aliases(), key=len, reverse=True)
    for alias in patterns:
        if not text.casefold().startswith(alias):
            continue
        rest = text[len(alias):]
        if rest and rest[0] not in " |:\t" and not rest[0].isdigit():
            continue
        parts = ([p.strip() for p in rest.lstrip(" :").split("|")[1:]] if rest.lstrip().startswith("|")
                 else re.split(r"\s+", rest.strip(), maxsplit=2))
        if not parts or not any(parts):
            continue
        raw_name = text[:len(alias)]
        return raw_name, parts
    # A delimited row with a structured numeric cell may be an unrecognized indicator.
    parts = [p.strip() for p in text.split("|")]
    if len(parts) == 4 and parts[0] and len(parts[0]) <= 100 and NUMBER_CELL.fullmatch(parts[1]):
        return parts[0], parts[1:]
    return None


def parse(pages):
    dates, items = set(), []
    for page, tokens in enumerate(pages, 1):
        for row in lines(tokens):
            text = ' '.join(t.text for t in row)
            date_match = DATE.search(normalize(text))
            if date_match:
                try:
                    dates.add(date(*map(int, date_match.groups())).isoformat())
                except ValueError:
                    pass
            matched = match_row(text)
            if not matched:
                continue
            raw_name, parts = matched
            match = NUMBER_CELL.fullmatch(parts[0])
            value = numeric(match[1]) if match else None
            unit = (parts[1][:32] or None) if len(parts) > 1 else None
            reference = (parts[2][:100] or None) if len(parts) > 2 else None
            _, definition = lookup(raw_name)
            name = definition["name"] if definition else raw_name
            confidence = min(t.confidence for t in row) if all(t.confidence is not None for t in row) else None
            boxes = [t.bbox for t in row]
            bbox = ([min(b[0] for b in boxes), min(b[1] for b in boxes),
                     max(b[2] for b in boxes), max(b[3] for b in boxes)] if all(boxes) else None)
            flag, reasons = quality(name, value, unit, reference, confidence)
            items.append(dict(name=name, raw_name=raw_name, value=value, unit=unit, reference_range=reference,
                              flag=flag, page=page, bbox=bbox, confidence=confidence,
                              needs_review=bool(reasons), review_reasons=reasons))
    report_date = next(iter(dates)) if len(dates) == 1 else None
    if len(items) > 200:
        raise ValueError("too many OCR rows")
    return {"report_date": report_date, "report_items": [{**item, "report_date": report_date} for item in items]}


def recognize_report(raw, provider):
    kind, count = inspect(raw)
    with page_images(raw, kind, range(count)) as images:
        return parse(provider.recognize(image) for image in images)
