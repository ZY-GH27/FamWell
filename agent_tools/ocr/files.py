"""Bounded file validation and one coordinate system for OCR and preview."""
from contextlib import closing, contextmanager
from io import BytesIO
from threading import Lock
import logging

from PIL import Image, ImageOps
from pypdf import PdfReader
from pypdf.generic import ArrayObject, DictionaryObject, IndirectObject, NameObject
import pypdfium2 as pdfium

MAX_FILE = 20 * 1024**2
MAX_PAGES = 30
MAX_SOURCE_PIXELS = 24_000_000
MAX_PREVIEW_EDGE = 2048
PDF_LOCK = Lock()  # PDFium is not thread-safe.
# The parser may include untrusted PDF tokens in warning messages.
logging.getLogger("pypdf").disabled = True
for logger_name in ("pypdf._reader", "pypdf.generic._data_structures", "pypdf._utils"):
    logging.getLogger(logger_name).disabled = True
FORBIDDEN = {"/JavaScript", "/JS", "/EmbeddedFile", "/EmbeddedFiles", "/Filespec", "/EF", "/AF",
             "/OpenAction", "/AA", "/Launch", "/RichMedia", "/XFA", "/AcroForm", "/FileAttachment"}


class FileRejected(ValueError):
    def __init__(self, code):
        self.code = code
        super().__init__(code)


def identify(raw):
    if len(raw) > MAX_FILE:
        raise FileRejected(80002)
    for magic, kind in [(b"%PDF-", "pdf"), (b"\x89PNG\r\n\x1a\n", "png"), (b"\xff\xd8\xff", "jpeg")]:
        if raw.startswith(magic):
            return kind
    raise FileRejected(80001)


def scan_pdf(raw):
    reader = PdfReader(BytesIO(raw), strict=True)
    if reader.is_encrypted:
        raise ValueError("encrypted")
    # Check reachable and indexed objects, including object streams and unattached files.
    refs = [(obj, gen) for gen, group in reader.xref.items() if gen != 65535 for obj in group if obj]
    refs.extend((obj, 0) for obj in reader.xref_objStm)
    stack = [reader.trailer, *(IndirectObject(obj, gen, reader) for obj, gen in refs)]
    visited = set()
    nodes = 0
    while stack:
        nodes += 1
        if nodes > 100_000:
            raise ValueError("too many objects")
        item = stack.pop()
        if isinstance(item, IndirectObject):
            key = item.idnum, item.generation
            if key not in visited:
                visited.add(key)
                resolved = item.get_object()
                if resolved is None:
                    raise ValueError("unresolved object")
                stack.append(resolved)
        elif isinstance(item, DictionaryObject):
            if FORBIDDEN.intersection(item.keys()):
                raise ValueError("active PDF")
            stack.extend(item.values())
        elif isinstance(item, ArrayObject):
            stack.extend(item)
        elif isinstance(item, NameObject) and item in FORBIDDEN:
            raise ValueError("active PDF")
    count = len(reader.pages)
    if not 1 <= count <= MAX_PAGES:
        raise ValueError("page count")
    return count


def inspect(raw):
    kind = identify(raw)
    try:
        if kind == "pdf":
            page_count = scan_pdf(raw)
            with PDF_LOCK, pdfium.PdfDocument(raw) as document:
                if len(document) != page_count:
                    raise ValueError("parser disagreement")
            return kind, page_count
        with Image.open(BytesIO(raw), formats=[kind.upper()]) as img:
            if img.width * img.height > MAX_SOURCE_PIXELS or getattr(img, "n_frames", 1) != 1:
                raise ValueError("image dimensions or frames")
            img.verify()
        with Image.open(BytesIO(raw), formats=[kind.upper()]) as img:
            img.load()
        return kind, 1
    except Exception:
        raise FileRejected(80003) from None


@contextmanager
def page_images(raw, kind, indexes):
    def pdf_pages(document):
        for index in indexes:
            with closing(document[index]) as page:
                width, height = page.get_size()
                if min(width, height) <= 0 or min(width, height) / max(width, height) < 0.005:
                    raise FileRejected(80003)
                scale = min(2.5, MAX_PREVIEW_EDGE / max(width, height))
                with closing(page.render(scale=scale, rev_byteorder=True)) as bitmap:
                    yield bitmap.to_pil().convert("RGB")

    if kind == "pdf":
        with PDF_LOCK, pdfium.PdfDocument(raw) as document:
            pages = pdf_pages(document)
            try:
                yield pages
            finally:
                pages.close()
    else:
        with Image.open(BytesIO(raw), formats=[kind.upper()]) as original:
            image = ImageOps.exif_transpose(original).convert("RGB")
            image.thumbnail((MAX_PREVIEW_EDGE, MAX_PREVIEW_EDGE))
            image.info.clear()
            yield iter([image])


def png(image):
    output = BytesIO()
    image.save(output, "PNG")
    return output.getvalue()
