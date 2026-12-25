"""Read-only, ordered audit of an archived ASC. Does not feed the yield index."""
import re
from engine import BLKS, identity, lot_key, read_asc, text_stream
from excel_book import Book
from measurement import Source, read_source

CHIP_FIELDS = re.compile(r"\b(DUT|X|Y|DC|CATLST|TNO)\s*[:=]\s*([^\s,;]+)", re.I)


def write_raw_audit(path, output, info, progress):
    meta = identity(path)
    with Book(output, {"constant_memory": True, "strings_to_formulas": False,
                           "strings_to_urls": False, "tmpdir": str(output.parent)}) as book:
        heading = book.add_format({"bold": True, "bg_color": "#164356", "font_color": "#FFFFFF"})

        def writer(name, columns):
            index, page = 0, None

            def append(row):
                nonlocal index, page
                number, offset = divmod(index, 1_048_575)
                if offset == 0:
                    page = book.add_worksheet(name + (f" {number+1}" if number else ""))
                    page.freeze_panes(1, 1)
                    page.write_row(0, 0, columns, heading)
                # Excel rounds numeric identifiers beyond 15 significant digits.
                page.write_row(offset+1, 0, [str(v) if isinstance(v, int) and abs(v) >= 10**15 else v for v in row])
                index += 1
            return append

        summary = writer("Summary", ("Field", "Value"))
        for key, value in (("Lot", lot_key(meta.lot)), ("Wafer", meta.wafer), ("STEP", meta.step),
                           ("Filename WT", info["wt"]), ("Version", meta.version), ("SHA-256", info["sha256"]),
                           ("Scope", "Source order, including repeats. Not a yield denominator.")):
            summary((key, value))
        chips = writer("Chip events", ("Line", "TNO", "DUT", "X", "Y", "DC", "CATLST"))
        with text_stream(path) as stream:
            for line_no, line in enumerate(stream, 1):
                fields = {m[1].upper(): m[2] for m in CHIP_FIELDS.finditer(line)}
                if fields.keys() & {"DC", "CATLST", "DUT"}:
                    chips((line_no, *(fields.get(k) for k in ("TNO", "DUT", "X", "Y", "DC", "CATLST"))))
        progress("Reading measurement history")
        reading = writer("Measurements", ("Line", "TNO", "X", "Y", "Kind", "Value", "Unit", "Source text"))
        def record(rows):
            for _, line, tno, x, y, kind, value, unit, text in rows:
                reading((line, tno, x, y, kind, value, unit, text.replace(meta.lot, lot_key(meta.lot))[:32767]))
        read_source(Source(path), 1, None, None, progress, "1/1", sink=record)
        vector = writer("BLK counts", ("Line", "TNO", "X", "Y", *(f"BLK{i}" for i in range(BLKS))))
        address = writer("Address events", ("Line", "Field 0", "TNO", "X", "Y", "BLK", "WL", "BL", "IO"))
        phase = read_asc(meta, report=progress,
                         fbc_sink=lambda xy, tno, line, counts: vector((line, tno, *xy, *counts)),
                         address_sink=lambda line, fields: address((line, *fields)))
        summary(("Invalid addresses", phase.invalid_addresses))
        summary(("Measurement text", "First 32,767 characters per row. Export original for complete bytes."))
        for issue in phase.issues:
            summary(("Diagnostic", issue))
