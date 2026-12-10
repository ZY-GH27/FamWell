"""OCR adapters return text only as transient per-page layout tokens."""
from dataclasses import dataclass
from functools import lru_cache
from io import BytesIO
from threading import Lock
from typing import Protocol
import base64
import math
import os

from PIL import Image


@dataclass(frozen=True)
class Token:
    text: str
    bbox: tuple[float, float, float, float] | None
    confidence: float | None


class OcrProvider(Protocol):
    def recognize(self, image: Image.Image) -> list[Token]: ...


def token(text, polygon, confidence, size):
    bbox = None
    if polygon is not None:
        try:
            xs, ys = zip(*polygon)
            x1, y1, x2, y2 = min(xs)/size[0], min(ys)/size[1], max(xs)/size[0], max(ys)/size[1]
            if all(map(math.isfinite, (x1,y1,x2,y2))) and x2 > x1 and y2 > y1:
                bbox = tuple(float(min(1, max(0, v))) for v in (x1, y1, x2, y2))
        except (ValueError, TypeError):
            pass
    if not isinstance(confidence, (int, float)) or isinstance(confidence, bool) or not 0 <= confidence <= 1:
        confidence = None
    return Token(text.strip(), bbox, confidence)


class HuaweiOcr:
    def __init__(self):
        self.url = os.environ["HUAWEI_OCR_URL"]
        if not self.url.startswith("https://"):
            raise ValueError("Huawei OCR requires HTTPS")
        self.project = os.environ["HUAWEI_OCR_PROJECT_ID"]
        self.ak = os.environ["HUAWEI_OCR_AK"]
        self.sk = os.environ["HUAWEI_OCR_SK"]

    def recognize(self, image):
        from huaweicloudsdkcore.auth.credentials import BasicCredentials
        from huaweicloudsdkocr.v1 import GeneralTextRequestBody, OcrClient, RecognizeGeneralTextRequest

        buffer = BytesIO()
        image.save(buffer, "JPEG", quality=92)
        client = (OcrClient.new_builder().with_credentials(BasicCredentials(self.ak, self.sk, self.project))
                  .with_endpoint(self.url).build())
        response = client.recognize_general_text(RecognizeGeneralTextRequest(body=GeneralTextRequestBody(
            image=base64.b64encode(buffer.getvalue()).decode("ascii"), detect_direction=False,
        )))
        return [token(row.words, row.location, getattr(row, "confidence", None), image.size)
                for row in response.result.words_block_list]


class PaddleOcr:
    def __init__(self):
        from paddleocr import PaddleOCR

        self.ocr = PaddleOCR(
            device="cpu", enable_mkldnn=False, text_detection_model_name="PP-OCRv5_mobile_det",
            text_recognition_model_name="PP-OCRv5_mobile_rec",
            text_detection_model_dir=os.getenv("PADDLE_OCR_DET_DIR") or None,
            text_recognition_model_dir=os.getenv("PADDLE_OCR_REC_DIR") or None,
            use_doc_orientation_classify=False, use_doc_unwarping=False,
            use_textline_orientation=False,
        )
        self.lock = Lock()

    def recognize(self, image):
        import numpy as np

        with self.lock:
            result = next(iter(self.ocr.predict(np.asarray(image)[:, :, ::-1].copy())))
            return [token(str(text), polygon, float(score), image.size) for text, score, polygon in zip(
                result["rec_texts"], result["rec_scores"], result["rec_polys"], strict=True,
            )]


@lru_cache(maxsize=1)
def provider(name):
    if name == "huawei_ocr":
        return HuaweiOcr()
    if name == "paddle_ocr":
        return PaddleOcr()
    raise ValueError("OCR disabled")
