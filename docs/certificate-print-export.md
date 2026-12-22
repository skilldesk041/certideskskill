# Certificate print export

Certificates and marksheets can also export a genuine Photoshop PSD at 300 DPI on Node.js 22 or later. The exporter rasterizes the same finished PDF, including the chosen bleed and crop marks, into flattened RGB artwork. Bulk and multipage jobs produce one PSD per page in a ZIP. PSD jobs are limited to 12 pages and 4 MiB per response. The CorelDRAW-compatible vector PDF can be imported into a licensed desktop CorelDRAW installation and saved as CDR.

Institute Admins can choose **Print export** in the certificate registry or select several certificates and export them together. The registry also offers the standard PDF for everyday use. Professional export requires an A4 landscape template and accepts up to 50 certificates per job.

**CorelDRAW-compatible vector PDF** creates a PDF with vector artwork and Chromium’s subsetted fonts. Open or import it in CorelDRAW, choose the text import mode for the job, and use Save As to create a native CDR file. Font availability affects text editability in CorelDRAW. Typographic fidelity can be prioritized by importing text as curves. There is no native CDR writer in the CertiDesk runtime.

## Print server configuration

The professional exporter uses the same HTML artwork as Certificate Studio. Chromium generates the source PDF and CertiDesk sets an exact 297 × 210 mm trim box. Bleed extends the page background and any artwork positioned beyond the trim. Set safe margins to receive warnings about content near the trim. Raster images are checked at their placed size and rejected below 300 DPI. Built-in SVG decoration and verification QR codes are rendered as vectors.

| Environment variable           | Value                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `CERTIFICATE_PDFTOCAIRO_PATH`  | Absolute path to Poppler’s `pdftocairo` executable for SVG and EPS. Linux also checks `/usr/bin/pdftocairo`.       |
| `CERTIFICATE_GHOSTSCRIPT_PATH` | Absolute path to Ghostscript’s console executable for CMYK PDF.                                                    |
| `CERTIFICATE_CMYK_ICC_PATH`    | Absolute path to the printer-supplied CMYK output ICC profile.                                                     |
| `CHROMIUM_EXECUTABLE_PATH`     | Optional absolute path to Chromium. The standard Chromium discovery and packaged Linux browser are also supported. |

Install the converters and the ICC profile on the print server before offering those settings. PDF exports can use source RGB or the configured CMYK profile. SVG and EPS use source RGB. Poppler may outline glyphs, and EPS may rasterize transparency. Proof the converted file with the intended printer, especially when the design uses fonts or transparency heavily. A bulk SVG or EPS export is a ZIP with one file per certificate. A bulk PDF is a single multipage document.

## Certificate versions

Publishing makes a version available to activate. Activation sets the single global version used by the next successful issue transaction. A new certificate stores the issued template and resolved print data. Templates issued before version pinning had no saved version. Their legacy download path uses the previously effective template captured when the global selection is first written. Existing certificate snapshots continue to render from their original saved data.

Run the Chromium visual and PDF regression checks by setting `CERTIFICATE_VISUAL_CHROMIUM` to a local browser executable and running the certificate press tests with Vitest.
