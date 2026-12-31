"""PyMuPDF examiner source extractor: digital PDFs give exact text.

Skipped (not failed) when PyMuPDF is not installed on the machine, matching
the Node service behaviour of falling back to other engines.
"""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "backend" / "python" / "exam_extract.py"

try:
    import pymupdf
except Exception:  # pragma: no cover - environment dependent
    pymupdf = None


def run_extractor(data, mime="application/pdf"):
    return subprocess.run(
        [sys.executable, str(SCRIPT), mime],
        input=data,
        capture_output=True,
        timeout=120,
    )


@unittest.skipUnless(pymupdf is not None, "PyMuPDF is not installed")
class ExamExtractTest(unittest.TestCase):
    def test_digital_pdf_text_is_extracted_exactly(self):
        doc = pymupdf.open()
        page = doc.new_page()
        page.insert_text(
            (72, 100),
            "Past Question: Discuss locus standi under the Nigerian Constitution.",
            fontsize=12,
        )
        with tempfile.NamedTemporaryFile(suffix=".pdf") as handle:
            doc.save(handle.name)
            doc.close()
            data = Path(handle.name).read_bytes()
        proc = run_extractor(data)
        self.assertEqual(proc.returncode, 0, proc.stdout.decode(errors="replace"))
        payload = json.loads(proc.stdout)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["method"], "pymupdf")
        self.assertEqual(payload["pageCount"], 1)
        self.assertIn("locus standi", payload["pages"][0]["text"])

    def test_blank_pdf_reports_ocr_or_empty_instead_of_crashing(self):
        doc = pymupdf.open()
        doc.new_page()
        with tempfile.NamedTemporaryFile(suffix=".pdf") as handle:
            doc.save(handle.name)
            doc.close()
            data = Path(handle.name).read_bytes()
        proc = run_extractor(data)
        payload = json.loads(proc.stdout)
        # With Tesseract: ok with an (empty) OCR page. Without: exit 3 asking
        # the Node vision fallback. Either is a defined protocol outcome.
        self.assertIn(proc.returncode, (0, 3))
        if proc.returncode == 3:
            self.assertFalse(payload["ok"])
            self.assertIn("error", payload)


if __name__ == "__main__":
    unittest.main()
