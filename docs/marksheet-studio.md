# Marksheet Studio

Use **Super Admin → Marksheet Template Studio** to preview demo records, edit a design, publish a version, and activate it for future issues. Activating a published version does not change previously pinned versions. The first template change or issuance captures the previously effective template for legacy records whose versions were never stored.

The editor keeps the academic table in document flow so rows can continue onto another sheet. Custom image, text, and shape layers are positioned on the first sheet. Drag a layer to move it, or drag its lower-right handle to resize it. Enable the grid to snap to 2 mm increments.

Institute Admins can download single and bulk PDFs from the marksheet register. **Print Export** adds safe margins, bleed space, crop marks, and a 300 DPI raster check. **CorelDRAW-compatible vector PDF** is a PDF for import into CorelDRAW, where it can be saved as CDR. The server has no native CDR writer. When Poppler is configured, SVG and EPS can also be exported from the same rendered PDF. Multipage vector exports contain one file per page in a ZIP. The marksheet exporter uses source RGB.

The [print server configuration](certificate-print-export.md) documents the Chromium and Poppler executable settings.
