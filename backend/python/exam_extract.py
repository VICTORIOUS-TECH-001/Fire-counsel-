#!/usr/bin/env python3
"""Extract faithful text from an uploaded exam source file (PDF or image).

Pipeline (best engine available on the server, in order):
  1. PyMuPDF (``pymupdf``) reads the embedded text layer of a digital PDF
     page-by-page -- exact text, no AI cost.
  2. Pages whose text layer is empty (scans/photos) are rendered to images
     with PyMuPDF and read with Tesseract OCR (``pytesseract``) when the
     ``tesseract`` binary is installed.
  3. Image uploads (JPG/PNG/WebP) go straight through Pillow + Tesseract.

The Node service (backend/src/services/exams/sourceExtract.js) owns the
fallbacks when this script (or its OCR binary) is unavailable: pdf.js text,
the configured vision model, then OCR.space.

Protocol: the file bytes arrive on stdin; one JSON object is written to
stdout: {"ok": true, "method": "pymupdf", "pageCount": N,
          "pages": [{"page": 1, "text": "..."}], "warnings": [...]}
Exit code 2 = the file could not be read at all (Node then tries its own
pipeline). Exit code 3 = readable file, but a scanned page/image needs OCR
and Tesseract is not installed (Node falls back to a vision model).
"""

import io
import json
import sys

MIN_PAGE_CHARS = 25  # mirrors MIN_PAGE_CHARS in services/documents/extract.js
OCR_DPI = 300


def _clean(text):
    return "\n".join(line.rstrip() for line in (text or "").splitlines()).strip()


def _ocr_image(pil_image):
    """Tesseract OCR one PIL image. Returns text, or None if unavailable."""
    try:
        import pytesseract
    except Exception:
        return None
    try:
        return pytesseract.image_to_string(pil_image)
    except Exception:
        return None


def extract_pdf(data):
    try:
        import pymupdf
    except Exception:
        try:
            import fitz as pymupdf  # older name for the same library
        except Exception:
            return None, "pymupdf is not installed", 2

    warnings = []
    pages = []
    needs_ocr = 0
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception:
        return None, "This PDF is damaged or not a real PDF.", 2
    if doc.needs_pass:
        doc.close()
        return None, "This PDF is password-protected. Remove the password (print it to a new PDF) and upload again.", 2

    for number, page in enumerate(doc, start=1):
        text = _clean(page.get_text("text"))
        if len(text.replace(" ", "").replace("\n", "")) >= MIN_PAGE_CHARS:
            pages.append({"page": number, "text": text})
            continue
        # Scanned/blank-text page: render and OCR when Tesseract exists.
        ocr_text = None
        try:
            from PIL import Image

            zoom = OCR_DPI / 72.0
            pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom))
            image = Image.open(io.BytesIO(pix.tobytes("png")))
            ocr_text = _ocr_image(image)
        except Exception:
            ocr_text = None
        if ocr_text and _clean(ocr_text):
            pages.append({"page": number, "text": _clean(ocr_text)})
            warnings.append(f"Page {number} was scanned; its text was read with OCR. Please compare it with the original.")
        else:
            needs_ocr += 1
            pages.append({"page": number, "text": text})
            warnings.append(f"Page {number} has no readable text layer and OCR is unavailable on this server; the Node vision fallback will read it.")
    page_count = doc.page_count
    doc.close()

    readable = any(p["text"].strip() for p in pages)
    if not readable and needs_ocr == page_count:
        return None, "No readable text was found and OCR is not available on this server.", 3
    return {"pages": pages, "pageCount": page_count, "warnings": warnings}, None, (3 if needs_ocr and not readable else 0)


def extract_image(data, mime_type):
    try:
        from PIL import Image
    except Exception:
        return None, "Pillow is not installed.", 2
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
    except Exception:
        return None, "This image could not be opened. Try a clearer JPG or PNG.", 2
    text = _ocr_image(image)
    if text is None:
        return None, "OCR (Tesseract) is not installed on this server for image uploads.", 3
    text = _clean(text)
    if not text:
        return None, "No readable text was found in this image. Make sure the photo is clear and the right way up.", 2
    return {"pages": [{"page": 1, "text": text}], "pageCount": 1, "warnings": ["Read with Tesseract OCR. Please compare it with the original."]}, None, 0


def main():
    mime_type = sys.argv[1] if len(sys.argv) > 1 else ""
    data = sys.stdin.buffer.read()
    if not data:
        print(json.dumps({"ok": False, "error": "Empty upload."}))
        return 2
    if mime_type == "application/pdf" or data[:4] == b"%PDF":
        result, error, code = extract_pdf(data)
        method = "pymupdf"
    else:
        result, error, code = extract_image(data, mime_type)
        method = "pymupdf_tesseract" if code == 0 else "tesseract"
    if error:
        print(json.dumps({"ok": False, "error": error, "code": code}))
        return code
    print(json.dumps({
        "ok": True,
        "method": method,
        "pageCount": result["pageCount"],
        "pages": result["pages"],
        "warnings": result["warnings"],
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
