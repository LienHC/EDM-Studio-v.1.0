"""Read versioned Test Flow workbooks."""

import re
from contextlib import contextmanager
from io import BytesIO
from tempfile import SpooledTemporaryFile
from zipfile import ZipFile
from shutil import copyfileobj
from excel_book import fit_sheet
from measurement import GeneralTNO


DEFAULT_VERSION = "Ver.EA"


def version_name(name):
    match = re.fullmatch(r"(?:Ver\.\s*)?([A-Za-z]{2})", name.strip(), re.I)
    return f"Ver.{match[1].upper()}" if match else None


@contextmanager
def flow_book(path, *, read_only=True):
    """Discard unsupported font-family metadata only in a temporary read copy."""
    from openpyxl import load_workbook
    with SpooledTemporaryFile(max_size=8*1024*1024) as tmp:
        source = path
        with ZipFile(path) as original:
            if "xl/styles.xml" in original.namelist():
                style = original.read("xl/styles.xml")
                cleaned = re.sub(rb'<family\s+val="(\d+)"\s*/>',
                                 lambda m: b"" if int(m[1]) > 14 else m[0], style)
                if cleaned != style:
                    with ZipFile(tmp, "w") as copy:
                        for member in original.infolist():
                            if member.filename == "xl/styles.xml":
                                copy.writestr(member.filename, cleaned)
                            else:
                                with original.open(member) as src, copy.open(member.filename, "w") as out:
                                    copyfileobj(src, out)
                    tmp.seek(0)
                    source = tmp
        book = load_workbook(source, read_only=read_only, data_only=True)
        try:
            yield book
        finally:
            book.close()


def workbook_versions(path, *, expected_version=None):
    """Read named versions together. A single unnamed worksheet represents Ver.EA."""
    with flow_book(path, read_only=False) as book:
        sheets = [(version_name(ws.title), ws) for ws in book.worksheets if version_name(ws.title)]
        if sheets and expected_version:
            sheets = [(version, ws) for version, ws in sheets if version == expected_version]
            if not sheets:
                raise ValueError(f"Workbook does not contain a {expected_version} worksheet. Rename the sheet to {expected_version}.")
        if not sheets:
            if "Config" not in book.sheetnames and len(book.worksheets) != 1:
                raise ValueError("Name each TNO worksheet Ver.EA, Ver.EB, etc., or use Config.")
            sheets = [(expected_version or DEFAULT_VERSION, book["Config"] if "Config" in book.sheetnames else book.worksheets[0])]
        result = {}
        for version, sheet in sheets:
            if version in result:
                raise ValueError(f"Multiple worksheets resolve to {version}.")
            try:
                # Only merged Type cells inherit a category. A blank Type is unassigned.
                if str(sheet["A1"].value).strip().lower() == "type":
                    for area in list(sheet.merged_cells.ranges):
                        if area.min_col == area.max_col == 1:
                            category = sheet.cell(area.min_row, 1).value
                            sheet.unmerge_cells(str(area))
                            for pos in range(area.min_row + 1, area.max_row + 1):
                                sheet.cell(pos, 1).value = category
                config = GeneralTNO.from_table(sheet.values).json()
                result[version] = config
            except (ValueError, IndexError) as exc:
                raise ValueError(f"{version}: {exc or 'Empty TNO worksheet.'}") from exc
        return result


def flow_workbook(version, config):
    """Write a Flow in the layout that workbook_versions reads."""
    from openpyxl import Workbook

    def rails(row):
        values = [row.get(key) for key in ("vdd", "vddc", "vddit")]
        return None if values == [None] * 3 else "/".join("" if v is None else str(v) for v in values)

    book = Workbook()
    sheet = book.active
    sheet.title = version
    if any("vdd" in row for row in config["rows"]):
        sorted_tests = any("test_cat" in row for row in config["rows"])
        sheet.append(["Type", "Test Number", "Fail Cat", "Test Name", "VDD/VDDC/VDDIT", "Reject"] + ["Test Cat."] * sorted_tests)
        for row in config["rows"]:
            if row.get("afm_reset"):
                sheet.append([None, None, None, "AFM Reset"])
            sheet.append([row.get("type") or None, row["tno"], row.get("fail_cat"), row["name"], rails(row), row.get("reject")]
                         + [row.get("test_cat")] * sorted_tests)
    else:
        sheet.append(["TNO", "Item Name", "Voltage"])
        for row in config["rows"]:
            sheet.append([row["tno"], row["name"], row.get("voltage")])
    # A name that starts with = is text, not a formula.
    for line in sheet.iter_rows(min_row=2):
        for cell in line:
            if cell.data_type == "f":
                cell.data_type = "s"
    fit_sheet(sheet)
    stream = BytesIO()
    book.save(stream)
    return stream.getvalue()
