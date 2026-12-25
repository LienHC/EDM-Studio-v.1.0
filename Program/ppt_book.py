"""PowerPoint files without a further package: real titles, tables, and charts that open their numbers in Excel.

A Deck holds slides of 13.33 x 7.5 inches. All places and sizes are inches, font sizes are points.
"""
from html import escape
from io import BytesIO
import struct
from zipfile import ZIP_DEFLATED, ZipFile
import zlib

import xlsxwriter
from xlsxwriter.utility import xl_col_to_name

WIDE, TALL = 13.333, 7.5
FONT, CHINESE = "Calibri", "Microsoft JhengHei"
INK, MUTED, HEAD, LINE, BAND = "1D2333", "5B6272", "34364D", "D5D9E2", "F4F6FA"
NS = ('xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
      'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"')
XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
KIND = "application/vnd.openxmlformats-officedocument."
TREE = ('<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/>'
        '<a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>')
TITLE = (.5, .3, 12.33, .8)


def emu(inches):
    return round(inches * 914400)


def text_of(value):
    """Characters XML cannot hold are left out."""
    return escape("".join(char for char in str(value) if char >= " " or char in "\t"), quote=True)


def hex_of(color):
    return color.lstrip("#").upper()


def solid(color):
    return f'<a:solidFill><a:srgbClr val="{hex_of(color)}"/></a:solidFill>' if color else "<a:noFill/>"


def frame(x, y, w, h, tag="a", more=""):
    return f'<{tag}:xfrm{more}><a:off x="{emu(x)}" y="{emu(y)}"/><a:ext cx="{emu(w)}" cy="{emu(h)}"/></{tag}:xfrm>'


def run(text, size=14, bold=False, color=INK):
    return (f'<a:r><a:rPr lang="en-US" altLang="zh-TW" sz="{round(size * 100)}" b="{int(bold)}" dirty="0">{solid(color)}<a:latin typeface="{FONT}"/>'
            f'<a:ea typeface="{CHINESE}"/></a:rPr><a:t>{text_of(text)}</a:t></a:r>')


def paragraphs(text, size=14, bold=False, color=INK, align="l", gap=0, bullet=False):
    """text: a string, or a list of lines. A line is a string or a list of runs (text, {size, bold, color})."""
    lines, result = [text] if isinstance(text, (str, int, float)) else text, []
    base = {"size": size, "bold": bold, "color": color}
    for number, line in enumerate(lines):
        runs = [(line, {})] if isinstance(line, (str, int, float)) else line
        mark = ('<a:buFont typeface="Arial"/><a:buChar char="&#8226;"/>' if bullet else "<a:buNone/>")
        place = f' marL="{emu(.2)}" indent="{-emu(.2)}"' if bullet else ""
        space = f'<a:spcBef><a:spcPts val="{round(gap * 100)}"/></a:spcBef>' if gap and number else ""
        result.append(f'<a:p><a:pPr algn="{align}"{place}>{space}{mark}</a:pPr>' + "".join(run(part, **{**base, **look}) for part, look in runs)
                      + f'<a:endParaRPr lang="en-US" sz="{round(size * 100)}"/></a:p>')  # Without it an empty cell is as tall as 18 points.
    return "".join(result)


def png(rows):
    """rows of (red, green, blue) bytes, or None where the picture is clear."""
    raw = b"".join(b"\0" + b"".join(bytes((*cell, 255)) if cell else b"\0\0\0\0" for cell in row) for row in rows)
    part = lambda name, data: struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", len(rows[0]), len(rows), 8, 6, 0, 0, 0)) + part(b"IDAT", zlib.compress(raw)) + part(b"IEND", b"")


class Slide:
    def __init__(self, deck, title, note=""):
        self.deck, self.title, self.shapes, self.links, self.count = deck, title, [], [], 1
        if note:
            self.text(note, TITLE[0], 1.14, 12.33, .3, size=13, color=MUTED, anchor="t")

    def number(self):
        self.count += 1
        return self.count

    def text(self, text, x, y, w, h, size=14, bold=False, color=INK, align="l", anchor="ctr", fill=None, line=None, round_by=0, gap=0,
             bullet=False, inset=0, name="Text"):
        number = self.number()
        shape = f'<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val {round(round_by * 100000)}"/></a:avLst></a:prstGeom>' if round_by else '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
        edge = f'<a:ln w="9525">{solid(line)}</a:ln>' if line else "<a:ln><a:noFill/></a:ln>"
        room = " ".join(f'{side}="{emu(inset)}"' for side in ("lIns", "rIns")) + f' tIns="{emu(inset / 2)}" bIns="{emu(inset / 2)}"'
        self.shapes.append(f'<p:sp><p:nvSpPr><p:cNvPr id="{number}" name="{name} {number}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>{frame(x, y, w, h)}{shape}{solid(fill)}{edge}</p:spPr>'
                           f'<p:txBody><a:bodyPr wrap="square" {room} anchor="{anchor}"><a:noAutofit/></a:bodyPr><a:lstStyle/>{paragraphs(text, size, bold, color, align, gap, bullet)}</p:txBody></p:sp>')

    def line(self, x1, y1, x2, y2, color=LINE, width=1):
        number, turned = self.number(), ' flipV="1"' if (y2 < y1) != (x2 < x1) else ""
        self.shapes.append(f'<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="{number}" name="Line {number}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>'
                           f'{frame(min(x1, x2), min(y1, y2), abs(x2 - x1), abs(y2 - y1), more=turned)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom>'
                           f'<a:ln w="{round(width * 12700)}">{solid(color)}</a:ln></p:spPr></p:cxnSp>')

    def image(self, data, x, y, w, h, about="Picture"):
        number, link = self.number(), self.deck.keep("image", data)
        self.links.append(("image", link))
        self.shapes.append(f'<p:pic><p:nvPicPr><p:cNvPr id="{number}" name="Picture {number}" descr="{text_of(about)}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId{len(self.links) + 1}"/>'
                           f'<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>{frame(x, y, w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>')

    def table(self, rows, x, y, widths, size=11, row=.3, heads=1, align=None, band=True):
        """row: the height of every row, or one per row. A cell is a value, or {v, fill, ink, bold, align, across}. Returns the bottom of the table."""
        number, body, tall = self.number(), [], row if isinstance(row, list) else [row] * len(rows)
        align = align or ["ctr"] * len(widths)
        border = "".join(f'<a:{side} w="6350">{solid(LINE)}</a:{side}>' for side in ("lnL", "lnR", "lnT", "lnB"))
        for at, cells in enumerate(rows):
            line, column = [], 0
            for cell in cells:
                own = cell if isinstance(cell, dict) else {"v": cell}
                head, span = at < heads, own.get("across", 1)
                fill = own.get("fill") or (HEAD if head else BAND if band and (at - heads) % 2 else "FFFFFF")
                ink = own.get("ink") or ("FFFFFF" if head else INK)
                wide = f' gridSpan="{span}"' if span > 1 else ""
                words = paragraphs(own["v"], own.get("size", size), own.get("bold", head), ink, "ctr" if head and "align" not in own else own.get("align", align[column]))
                line.append(f'<a:tc{wide}><a:txBody><a:bodyPr/><a:lstStyle/>{words}</a:txBody><a:tcPr marL="{emu(.06)}" marR="{emu(.06)}" marT="{emu(.02)}" marB="{emu(.02)}" anchor="ctr">{border}{solid(fill)}</a:tcPr></a:tc>')
                line += ['<a:tc hMerge="1"><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></a:txBody><a:tcPr/></a:tc>'] * (span - 1)
                column += span
            if column != len(widths):
                raise ValueError("A table row does not fill its columns.")
            body.append(f'<a:tr h="{emu(tall[at])}">{"".join(line)}</a:tr>')
        grid = "".join(f'<a:gridCol w="{emu(width)}"/>' for width in widths)
        self.shapes.append(f'<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="{number}" name="Table {number}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>'
                           f'{frame(x, y, sum(widths), sum(tall), "p")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>{grid}</a:tblGrid>{"".join(body)}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>')
        return y + sum(tall)

    def chart(self, names, series, x, y, w, h, across=False, stacked=False, number="0.0", labels=False, axis="", about="Chart", size=11, gap=45, most=None, every=1):
        """Bars. series: [(name, values, color or a color per bar)]. across: bars lie, with the first name on top. most: the end of the axis. every: 2 names every second bar."""
        place, link = self.number(), self.deck.keep("chart", chart_parts(names, series, across, stacked, number, labels, axis, size, gap, most, every))
        self.links.append(("chart", link))
        self.shapes.append(f'<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="{place}" name="Chart {place}" descr="{text_of(about)}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>{frame(x, y, w, h, "p")}'
                           f'<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId{len(self.links) + 1}"/></a:graphicData></a:graphic></p:graphicFrame>')

    def xml(self):
        title = (f'<p:sp><p:nvSpPr><p:cNvPr id="{self.number()}" name="Title"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/>'
                 f'<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" altLang="zh-TW" dirty="0"/><a:t>{text_of(self.title)}</a:t></a:r></a:p></p:txBody></p:sp>')
        page = (f'<p:sp><p:nvSpPr><p:cNvPr id="{self.number()}" name="Slide number"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="12"/></p:nvPr></p:nvSpPr><p:spPr/>'
                '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="en-US"/><a:t>1</a:t></a:fld></a:p></p:txBody></p:sp>')
        return f'{XML}<p:sld {NS}><p:cSld><p:spTree>{TREE}{title}{"".join(self.shapes)}{page}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'


def chart_parts(names, series, across, stacked, number, labels, axis, size, gap, most, every=1):
    """The chart and the workbook behind it."""
    stream = BytesIO()
    book = xlsxwriter.Workbook(stream, {"in_memory": True})
    sheet, end = book.add_worksheet("Data"), len(names) + 1
    look = book.add_format({"font_name": FONT})
    for at, name in enumerate(names, 1):
        sheet.write_string(at, 0, str(name), look)
    font = lambda color=INK, bold=0: (f'<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="{round(size * 100)}" b="{bold}">{solid(color)}<a:latin typeface="{FONT}"/><a:ea typeface="{CHINESE}"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>')
    places, found = "".join(f'<c:pt idx="{at}"><c:v>{text_of(name)}</c:v></c:pt>' for at, name in enumerate(names)), []
    for order, (name, values, colors) in enumerate(series):
        column, letter = order + 1, xl_col_to_name(order + 1)
        sheet.write_string(0, column, str(name), look)
        for at, value in enumerate(values, 1):
            if value is not None:
                sheet.write_number(at, column, value, look)
        one = colors if isinstance(colors, str) else colors[0]
        each = "" if isinstance(colors, str) else "".join(f'<c:dPt><c:idx val="{at}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/><c:spPr>{solid(color)}</c:spPr></c:dPt>' for at, color in enumerate(colors))
        shown = (f'<c:dLbls><c:numFmt formatCode="{number}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>{font()}<c:dLblPos val="outEnd"/><c:showLegendKey val="0"/><c:showVal val="1"/>'
                 '<c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>') if labels and not stacked else ""
        points = "".join(f'<c:pt idx="{at}"><c:v>{value!r}</c:v></c:pt>' for at, value in enumerate(values) if value is not None)
        found.append(f'<c:ser><c:idx val="{order}"/><c:order val="{order}"/><c:tx><c:strRef><c:f>Data!${letter}$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>{text_of(name)}</c:v></c:pt></c:strCache></c:strRef></c:tx>'
                     f'<c:spPr>{solid(one)}</c:spPr><c:invertIfNegative val="0"/>{each}{shown}<c:cat><c:strRef><c:f>Data!$A$2:$A${end}</c:f><c:strCache><c:ptCount val="{len(names)}"/>{places}</c:strCache></c:strRef></c:cat>'
                     f'<c:val><c:numRef><c:f>Data!${letter}$2:${letter}${end}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="{len(names)}"/>{points}</c:numCache></c:numRef></c:val></c:ser>')
    book.close()
    label = (f'<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="{round(size * 100)}" b="0"/></a:pPr>{run(axis, size, color=MUTED)}</a:p></c:rich></c:tx><c:overlay val="0"/></c:title>') if axis else ""
    high = f'<c:max val="{most}"/>' if most else ""
    peak = max((value for _, values, _ in series for value in values if value is not None), default=0)
    whole = '<c:majorUnit val="1"/>' if number == "0" and peak <= 6 else ""  # Counts have no half steps.
    over = '<c:overlap val="100"/>' if stacked else ""
    legend = f'<c:legend><c:legendPos val="t"/><c:overlay val="0"/>{font()}</c:legend>' if len(series) > 1 else ""
    text = (f'{XML}<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f'<c:roundedCorners val="0"/><c:chart><c:autoTitleDeleted val="1"/><c:plotArea><c:layout/><c:barChart><c:barDir val="{"bar" if across else "col"}"/><c:grouping val="{"stacked" if stacked else "clustered"}"/><c:varyColors val="0"/>'
            f'{"".join(found)}<c:gapWidth val="{gap}"/>{over}<c:axId val="11"/><c:axId val="12"/></c:barChart>'
            f'<c:catAx><c:axId val="11"/><c:scaling><c:orientation val="{"maxMin" if across else "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="{"l" if across else "b"}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>'
            f'<c:spPr><a:ln w="9525">{solid("9AA3B2")}</a:ln></c:spPr>{font()}<c:crossAx val="12"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="60"/>{f'<c:tickLblSkip val="{every}"/>' if every > 1 else ""}<c:noMultiLvlLbl val="1"/></c:catAx>'
            f'<c:valAx><c:axId val="12"/><c:scaling><c:orientation val="minMax"/>{high}<c:min val="0"/></c:scaling><c:delete val="0"/><c:axPos val="{"b" if across else "l"}"/><c:majorGridlines><c:spPr><a:ln w="6350">{solid("E3E7EE")}</a:ln></c:spPr></c:majorGridlines>{label}<c:numFmt formatCode="General" sourceLinked="0"/>'
            f'<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>{font(MUTED)}<c:crossAx val="11"/><c:crosses val="{"max" if across else "autoZero"}"/><c:crossBetween val="between"/>{whole}</c:valAx>'
            f'<c:spPr><a:noFill/></c:spPr></c:plotArea>{legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>')
    return text, stream.getvalue()


class Deck:
    def __init__(self, title, footer=""):
        self.title, self.footer, self.slides, self.files = title, footer, [], {"image": [], "chart": []}

    def slide(self, title, note=""):
        self.slides.append(Slide(self, title, note))
        return self.slides[-1]

    def keep(self, kind, data):
        self.files[kind].append(data)
        return len(self.files[kind])

    def data(self):
        stream = BytesIO()
        with ZipFile(stream, "w", ZIP_DEFLATED) as pack:
            for name, content in self.parts():
                pack.writestr(name, content)
        return stream.getvalue()

    def parts(self):
        links = lambda rows: XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + "".join(
            f'<Relationship Id="rId{at}" Type="{kind if kind.startswith("http") else REL + kind}" Target="{target}"/>' for at, (kind, target) in enumerate(rows, 1)) + "</Relationships>"
        count, charts = len(self.slides), len(self.files["chart"])
        own = [("/ppt/presentation.xml", "presentationml.presentation.main"), ("/ppt/slideMasters/slideMaster1.xml", "presentationml.slideMaster"),
               ("/ppt/slideLayouts/slideLayout1.xml", "presentationml.slideLayout"), ("/ppt/theme/theme1.xml", "theme"), ("/docProps/app.xml", "extended-properties"),
               *((f"/ppt/slides/slide{at}.xml", "presentationml.slide") for at in range(1, count + 1)), *((f"/ppt/charts/chart{at}.xml", "drawingml.chart") for at in range(1, charts + 1))]
        yield "[Content_Types].xml", (XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                                      f'<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="xlsx" ContentType="{KIND}spreadsheetml.sheet"/>'
                                      + "".join(f'<Override PartName="{name}" ContentType="{KIND}{kind}+xml"/>' for name, kind in own)
                                      + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>')
        yield "_rels/.rels", links([("officeDocument", "ppt/presentation.xml"), ("http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"), ("extended-properties", "docProps/app.xml")])
        yield "docProps/core.xml", (XML + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">'
                                    f'<dc:title>{text_of(self.title)}</dc:title><dc:creator>EDM Studio</dc:creator></cp:coreProperties>')
        yield "docProps/app.xml", XML + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>EDM Studio</Application></Properties>'
        yield "ppt/presentation.xml", (f'{XML}<p:presentation {NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'
                                       + "".join(f'<p:sldId id="{255 + at}" r:id="rId{at + 2}"/>' for at in range(1, count + 1))
                                       + f'</p:sldIdLst><p:sldSz cx="{emu(WIDE)}" cy="{emu(TALL)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>')
        yield "ppt/_rels/presentation.xml.rels", links([("slideMaster", "slideMasters/slideMaster1.xml"), ("theme", "theme/theme1.xml"), *(("slide", f"slides/slide{at}.xml") for at in range(1, count + 1))])
        yield from self.look(links)
        for at, slide in enumerate(self.slides, 1):
            yield f"ppt/slides/slide{at}.xml", slide.xml()
            yield f"ppt/slides/_rels/slide{at}.xml.rels", links([("slideLayout", "../slideLayouts/slideLayout1.xml"),
                                                               *((kind, f"../media/image{own}.png" if kind == "image" else f"../charts/chart{own}.xml") for kind, own in slide.links)])
        for at, data in enumerate(self.files["image"], 1):
            yield f"ppt/media/image{at}.png", data
        for at, (text, book) in enumerate(self.files["chart"], 1):
            yield f"ppt/charts/chart{at}.xml", text
            yield f"ppt/charts/_rels/chart{at}.xml.rels", links([("package", f"../embeddings/book{at}.xlsx")])
            yield f"ppt/embeddings/book{at}.xlsx", book

    def look(self, links):
        colors = {"dk1": INK, "lt1": "FFFFFF", "dk2": HEAD, "lt2": BAND, "accent1": "4C6FE0", "accent2": "D98A00", "accent3": "CF3B50", "accent4": "7A63AD", "accent5": "3FA48A", "accent6": "8791A5", "hlink": "2F56C9", "folHlink": "7A63AD"}
        fonts = "".join(f'<a:{kind}Font><a:latin typeface="{FONT}"/><a:ea typeface="{CHINESE}"/><a:cs typeface=""/></a:{kind}Font>' for kind in ("major", "minor"))
        fill, edge, none = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', '<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>', "<a:effectStyle><a:effectLst/></a:effectStyle>"
        yield "ppt/theme/theme1.xml", (f'{XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="EDM Studio"><a:themeElements><a:clrScheme name="EDM Studio">'
                                       + "".join(f'<a:{name}><a:srgbClr val="{color}"/></a:{name}>' for name, color in colors.items())
                                       + f'</a:clrScheme><a:fontScheme name="EDM Studio">{fonts}</a:fontScheme><a:fmtScheme name="EDM Studio"><a:fillStyleLst>{fill * 3}</a:fillStyleLst><a:lnStyleLst>{edge * 3}</a:lnStyleLst>'
                                       f'<a:effectStyleLst>{none * 3}</a:effectStyleLst><a:bgFillStyleLst>{fill * 3}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>')
        holder = lambda number, name, kind, place, body: (f'<p:sp><p:nvSpPr><p:cNvPr id="{number}" name="{name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph {kind}/></p:nvPr></p:nvSpPr><p:spPr>{frame(*place)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>{body}</p:sp>')
        title = holder(2, "Title", 'type="title"', TITLE, '<p:txBody><a:bodyPr lIns="0" rIns="0" tIns="0" bIns="0" anchor="ctr"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Title</a:t></a:r></a:p></p:txBody>')
        page = holder(3, "Slide number", 'type="sldNum" sz="quarter" idx="12"', (11.83, 7.08, 1, .28),
                      f'<p:txBody><a:bodyPr lIns="0" rIns="0" tIns="0" bIns="0" anchor="ctr"/><a:lstStyle><a:lvl1pPr algn="r"><a:defRPr sz="1000">{solid(MUTED)}</a:defRPr></a:lvl1pPr></a:lstStyle>'
                      '<a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="en-US"/><a:t>1</a:t></a:fld></a:p></p:txBody>')
        foot = (f'<p:sp><p:nvSpPr><p:cNvPr id="4" name="Footer"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr>{frame(.5, 7.08, 10.5, .28)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
                f'<p:txBody><a:bodyPr lIns="0" rIns="0" tIns="0" bIns="0" anchor="ctr"/><a:lstStyle/>{paragraphs(self.footer, 10, color=MUTED)}</p:txBody></p:sp>')
        style = lambda size, bold: f'<a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="92000"/></a:lnSpc><a:buNone/><a:defRPr sz="{size}" b="{bold}">{solid(INK)}<a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/></a:defRPr></a:lvl1pPr>'
        yield "ppt/slideMasters/slideMaster1.xml", (f'{XML}<p:sldMaster {NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>{TREE}{title}{page}</p:spTree></p:cSld>'
                                                    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
                                                    f'<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>{style(2400, 1)}</p:titleStyle><p:bodyStyle>{style(1400, 0)}</p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>')
        yield "ppt/slideMasters/_rels/slideMaster1.xml.rels", links([("slideLayout", "../slideLayouts/slideLayout1.xml"), ("theme", "../theme/theme1.xml")])
        yield "ppt/slideLayouts/slideLayout1.xml", f'{XML}<p:sldLayout {NS} type="titleOnly" preserve="1"><p:cSld name="Title only"><p:spTree>{TREE}{title}{foot}{page}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'
        yield "ppt/slideLayouts/_rels/slideLayout1.xml.rels", links([("slideMaster", "../slideMasters/slideMaster1.xml")])
