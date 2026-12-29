"""Generate small, synthetic reader fixtures inside the disposable book library."""
import struct
import zlib
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile


READER_BOOKS = {
    "reader-epub": {"path": "books/Heya Tests - Reader Chapters (2024).epub", "kind": "book"},
    "reader-pdf": {"path": "books/Heya Tests - Reader Pages (2024).pdf", "kind": "book"},
    "reader-comic": {"path": "books/Heya Tests - Reader Panels (2024).cbz", "kind": "book"},
}
EPUB_TYPE = "application/epub+zip"


def xhtml(title, body):
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
  <head><title>{title}</title></head>
  <body>{body}</body>
</html>"""


def write_epub(path):
    chapters = [(number, f"text/chapter{number:02d}.xhtml") for number in range(1, 4)]
    manifest = "\n".join(f'<item id="ch{n}" href="{href}" media-type="application/xhtml+xml"/>' for n, href in chapters)
    spine = "\n".join(f'<itemref idref="ch{n}"/>' for n, _ in chapters)
    links = "\n".join(f'<li><a href="{href}">Chapter {n}</a></li>' for n, href in chapters)
    nav = f'<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>{links}</ol></nav>'
    with ZipFile(path, "w", compression=ZIP_DEFLATED) as book:
        book.writestr("mimetype", EPUB_TYPE, compress_type=ZIP_STORED)
        book.writestr("META-INF/container.xml", """<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/package.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>""")
        book.writestr("OEBPS/package.opf", f"""<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:50b9dc04-5ec7-4bfc-8dc6-7f6bdc06404d</dc:identifier>
    <dc:title>Reader Chapters</dc:title>
    <dc:creator>Heya Tests</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2024-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    {manifest}
  </manifest>
  <spine>{spine}</spine>
</package>""")
        book.writestr("OEBPS/nav.xhtml", xhtml("Contents", nav))
        for number, href in chapters:
            title = f"Chapter {number}"
            body = f'<h1>{title}</h1><p>The survey begins at marker {number}.</p>'
            if number == 3:
                body += "\n".join(
                    f'<p id="marker-{i:02d}">Survey marker {i:02d}. The harbor log records the tide, the wind, '
                    f'and the distance between buoys. The crew checks the bearings before moving to the next marker.</p>'
                    for i in range(1, 61)
                )
            book.writestr(f"OEBPS/{href}", xhtml(title, body))


def write_pdf(path):
    pages = 5
    page_ids = range(4, 4 + 2 * pages, 2)
    kids = " ".join(f"{page} 0 R" for page in page_ids)
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>",
               f"<< /Type /Pages /Count {pages} /Kids [{kids}] >>".encode(),
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    for number, page in enumerate(page_ids, 1):
        objects.append(("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                        f"/Resources << /Font << /F1 3 0 R >> >> /Contents {page + 1} 0 R >>").encode())
        text = f"BT /F1 36 Tf 72 650 Td (Page {number} of {pages}) Tj ET\n".encode()
        objects.append(f"<< /Length {len(text)} >>\nstream\n".encode() + text + b"endstream")
    pdf = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for number, obj in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf += f"{number} 0 obj\n".encode() + obj + b"\nendobj\n"
    xref = len(pdf)
    size = len(objects) + 1
    pdf += f"xref\n0 {size}\n0000000000 65535 f \n".encode()
    pdf += "".join(f"{offset:010d} 00000 n \n" for offset in offsets).encode()
    pdf += f"trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    path.write_bytes(pdf)


def png(width, height, color):
    """One plain page."""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    rows = (b"\0" + bytes(color) * width) * height
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def write_comic(path):
    with ZipFile(path, "w", compression=ZIP_STORED) as book:
        for number in range(1, 9):
            book.writestr(f"{number:03d}.png", png(120, 180, (25 * number, 120, 255 - 25 * number)))


def seed_reader_books(library):
    write_comic(library / READER_BOOKS["reader-comic"]["path"])
    write_epub(library / READER_BOOKS["reader-epub"]["path"])
    write_pdf(library / READER_BOOKS["reader-pdf"]["path"])
