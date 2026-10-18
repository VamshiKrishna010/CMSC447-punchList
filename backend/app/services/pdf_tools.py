"""Drawing PDF inspection: validity, page count, and an optional page-1 thumbnail."""

import io
import logging

from pypdf import PdfReader
from pypdf.errors import PdfReadError

logger = logging.getLogger("punchlist.pdf")


def page_count(data: bytes) -> int | None:
    """Return the page count, or None when the bytes are not a readable PDF."""
    if not data.startswith(b"%PDF-"):
        return None
    try:
        reader = PdfReader(io.BytesIO(data), strict=False)
        if reader.is_encrypted:
            reader.decrypt("")
        count = len(reader.pages)
        return count if count >= 1 else None
    except (PdfReadError, ValueError, KeyError, TypeError, OSError) as error:
        logger.info("Rejected PDF: %s", error)
        return None


def thumbnail_png(data: bytes, width: int = 640) -> bytes | None:
    """Render page 1 to PNG with PDFium (pypdfium2, BSD/Apache licensed). Best-effort."""
    try:
        import pypdfium2 as pdfium
    except ImportError:
        return None
    try:
        document = pdfium.PdfDocument(data)
        try:
            page = document[0]
            scale = width / max(page.get_width(), 1)
            image = page.render(scale=scale).to_pil()
            output = io.BytesIO()
            image.save(output, "PNG", optimize=True)
            return output.getvalue()
        finally:
            document.close()
    except Exception as error:  # noqa: BLE001 - thumbnails are best-effort
        logger.warning("Thumbnail failed: %s", error)
        return None
