/**
 * Custom E2B template spec (PR #106) — PURE module, unit-tested.
 *
 * The default manifest template (`skye-data`) is auto-built from this
 * Dockerfile on first use (template.ts) using the EXISTING E2B_API_KEY.
 * No additional env var is required.
 *
 * Stack: PDF/DOCX/PPTX creation + scanned-PDF OCR + data handling, so the
 * agent never burns turns installing packages mid-task.
 *
 * Package names must exist on CURRENT Debian stable (trixie — what
 * python:3.11-slim tracks): the old transitional `libgdk-pixbuf2.0-0`
 * was dropped there and made apt exit 100 (PR #107).
 */

export const DATA_TEMPLATE_NAME = 'skye-data'

export const DATA_TEMPLATE_DOCKERFILE = `
FROM python:3.11-slim

# System layer: search, OCR, document conversion, PDF tools, fonts.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ripgrep \
    tesseract-ocr \
    tesseract-ocr-eng \
    ghostscript \
    qpdf \
    poppler-utils \
    pandoc \
    git \
    curl \
    ca-certificates \
    fonts-dejavu-core \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libgdk-pixbuf-2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Python layer: creation (reportlab/docx/pptx), reading (pdfplumber/pymupdf/
# pypdf), OCR glue (pytesseract/ocrmypdf), data (pandas/openpyxl/xlsxwriter/
# numpy/matplotlib), web-quality PDF (weasyprint), imaging (pillow).
RUN pip install --no-cache-dir \
    reportlab \
    python-docx \
    docx2txt \
    python-pptx \
    pdfplumber \
    pymupdf \
    pypdf \
    pytesseract \
    ocrmypdf \
    pandas \
    openpyxl \
    xlsxwriter \
    numpy \
    matplotlib \
    pillow \
    weasyprint

WORKDIR /home/user/skye
`.trim()

/** Package names the data stack must provide (test guard). */
export const DATA_TEMPLATE_REQUIRED_PACKAGES: readonly string[] = [
  'ripgrep',
  'tesseract-ocr',
  'ghostscript',
  'pandoc',
  'poppler-utils',
  'reportlab',
  'python-docx',
  'python-pptx',
  'pdfplumber',
  'pymupdf',
  'pytesseract',
  'ocrmypdf',
  'pandas',
  'openpyxl',
  'pillow',
  'weasyprint',
]
