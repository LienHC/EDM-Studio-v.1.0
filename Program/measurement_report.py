"""Write the native Wafer Measurement XLSX report."""
from collections import Counter, defaultdict
from io import BytesIO
from xlsxwriter.utility import xl_rowcol_to_cell

from engine import PASS_CAT, lot_key as display_lot
from excel_book import Book
from vmin_excel import summary
from measurement import KINDS, OVER_RANGE, report_title, function_stages, fail_class


ROW_LIMIT = 1_048_576
COL_LIMIT = 16_384
BAND_COLORS = ("#DCEFED", "#B8DDD6", "#9CCBC1", "#FFF2CC",
               "#FFD98A", "#F9BA72", "#F39B78", "#F47D76")


def display(kind, value):
    if value == OVER_RANGE:
        return "-"
    if kind == "VMIN":
        if value == 99.99:
            return "Pass"
        if value == -99.99:
            return "-"
    return value


def title(ws, row, last_col, text, style):
    # Not merged, so a long title runs over the cells on its right.
    ws.write_spill(row, 0, text, style)
    for col in range(1, last_col + 1):
        ws.write_blank(row, col, None, style)
    ws.set_row(row, 21)


def link(ws, row, col, target, label, target_row=0):
    ws.write_url(row, col, f"internal:'{target}'!A{target_row + 1}", string=label)


def table(book, name, headers, styles):
    ws = book.add_worksheet(name)
    ws.hide_gridlines(2)
    ws.freeze_panes(1, 0)
    ws.write_row(0, 0, headers, styles["head"])
    return ws


def style_book(book):
    return {
        "head": book.add_format({"bold": True, "bg_color": "#18334B", "font_color": "#FFFFFF",
                                 "align": "center", "valign": "vcenter"}),
        "title": book.add_format({"bold": True, "bg_color": "#18334B", "font_color": "#FFFFFF", "valign": "vcenter"}),
        "section": book.add_format({"bold": True, "bg_color": "#DDEBF7", "font_color": "#18334B"}),
        "cell": book.add_format({"align": "center", "valign": "vcenter"}),
        "grid": book.add_format({"align": "center", "border": 1, "border_color": "#B7C4CE"}),
        "pass": book.add_format({"align": "center", "bg_color": "#DCEFED"}),
        "overrange": book.add_format({"align": "center", "border": 1, "border_color": "#B7C4CE",
                                      "bg_color": "#C62828", "font_color": "#FFFFFF"}),
        "raw": book.add_format({"font_size": 9}),
        "bands": [book.add_format({"bg_color": color}) for color in BAND_COLORS],
    }


def ordered_wafers(lot, config):
    available = {source.wafer for _, source in lot.sources}
    return [w for w in dict.fromkeys((*config.wafer_order, *sorted(available))) if w in available]


def wafer_details(book, prefix, lot, series, wafers, config, styles, version):
    for wafer in wafers:
        sources = [src for _, src in lot.sources if src.wafer == wafer]
        wts = sorted({src.wt for src in sources})
        wafer_series = [key for key in series if key[0] in wts]
        leading = 2 + len(wts)
        cols = leading + len(wafer_series)
        if cols > COL_LIMIT:
            raise ValueError("Too many measurement columns for an Excel wafer detail sheet.")
        ws = book.add_worksheet(f"{prefix}#{wafer:02}")
        ws.hide_gridlines(2)
        ws.freeze_panes(2, leading)
        name = report_title(sources[0].lot, [wafer], wts, version)
        title(ws, 0, cols - 1, name, styles["section"])
        ws.write_row(1, 0, ["X", "Y", *(f"CAT WT{wt}" for wt in wts)], styles["head"])
        for col, (wt, tno, kind) in enumerate(wafer_series, leading):
            ws.write(1, col, f"{tno} {kind} (mV)" if kind.startswith("PIN ") else tno, styles["head"])
            comment = " | ".join(filter(None, (f"WT{wt}", kind, config.unit(tno, kind), config.items[tno][1])))
            ws.write_comment(1, col, comment)
        for row, (x, y) in enumerate(sorted(lot.shape[wafer]), 2):
            if row >= ROW_LIMIT:
                raise ValueError("A wafer detail sheet exceeds Excel's row limit.")
            ws.write_row(row, 0, [x, y, *(lot.categories.get((wafer, wt, x, y)) for wt in wts)], styles["cell"])
            for col, key in enumerate(wafer_series, leading):
                if (wafer, x, y) in lot.values[key]:
                    ws.write(row, col, display(key[2], lot.values[key][wafer, x, y]), styles["cell"])
        ws.autofilter(1, 0, 1 + len(lot.shape[wafer]), cols - 1)


def numeric_values(values, kind):
    return [number for value in values if isinstance(number := display(kind, value), (int, float))]


def write_map(book, name, wafer_order, values, shape, kind, styles, lot_id, wt, version):
    wafers = [wafer for wafer in wafer_order if any(chip[0] == wafer for chip in values)]
    all_coords = set().union(*(shape[w] for w in wafers))
    min_x, max_x = min(x for x, _ in all_coords), max(x for x, _ in all_coords)
    min_y, max_y = min(y for _, y in all_coords), max(y for _, y in all_coords)
    width, height = max_x - min_x + 1, max_y - min_y + 1
    tiles = min(5, len(wafers))
    if (width + 2) * tiles > COL_LIMIT or (height + 4) * ((len(wafers) + 4) // 5) + 2 > ROW_LIMIT:
        raise ValueError(f"Wafer coordinates are too far apart for map {name}.")
    ws = book.add_worksheet(name)
    ws.hide_gridlines(2)
    ws.freeze_panes(1, 0)
    numbers = numeric_values(values.values(), kind)
    minimum, maximum = (min(numbers), max(numbers)) if numbers else (0, 0)
    title(ws, 0, max(4, min(tiles * (width + 2) - 2, 12)), report_title(lot_id, wafers, [wt], version), styles["title"])
    for tile in range(tiles):
        start = tile * (width + 2)
        ws.same_width(start + 1, start + width)
        ws.set_column(start + width + 1, start + width + 1, 2)
    by_wafer_y = {}
    for wafer in wafers:
        by_y = defaultdict(list)
        for x, y in shape[wafer]:
            by_y[y].append(x)
        by_wafer_y[wafer] = by_y
    for pos in range(0, len(wafers), 5):
        group = wafers[pos:pos + 5]
        base = 2 + (pos // 5) * (height + 4)
        for tile, wafer in enumerate(group):
            col = tile * (width + 2)
            ws.merge_range(base, col, base, col + width, f"#{wafer:02}", styles["section"])
        for tile in range(len(group)):
            ws.write_row(base + 1, tile * (width + 2) + 1, range(min_x, max_x + 1), styles["cell"])
        for offset, y in enumerate(range(min_y, max_y + 1)):
            row = base + 2 + offset
            for tile, wafer in enumerate(group):
                col = tile * (width + 2)
                ws.write(row, col, y, styles["cell"])
                for x in by_wafer_y[wafer].get(y, ()):
                    raw = values.get((wafer, x, y))
                    style = styles["overrange"] if raw == OVER_RANGE else styles["grid"]
                    ws.write(row, col + 1 + x - min_x, display(kind, raw), style)
        if numbers:
            for tile in range(len(group)):
                col = tile * (width + 2) + 1
                box = (base + 2, col, base + height + 1, col + width - 1)
                for band, fmt in enumerate(styles["bands"] if maximum != minimum else styles["bands"][:1]):
                    cutoff = minimum + (maximum - minimum) * (band + 1) / len(BAND_COLORS)
                    cell = xl_rowcol_to_cell(box[0], box[1])
                    ws.conditional_format(*box, {"type": "formula",
                                                 "criteria": f"=AND(ISNUMBER({cell}),{cell}<={cutoff:.15g})",
                                                 "format": fmt, "stop_if_true": True})
        for tile in range(len(group)):
            col = tile * (width + 2) + 1
            box = (base + 2, col, base + height + 1, col + width - 1)
            if kind == "VMIN":
                ws.conditional_format(*box, {"type": "cell", "criteria": "==", "value": '"Pass"',
                                              "format": styles["pass"]})


PLOT_ROWS = 19
PLOT_COLUMNS, PLOT_WIDTH = 8, 740  # The chart covers these columns. Its table stands right of them.
PLOT_OUTLIERS = 40  # Distinct outliers drawn per wafer, farthest first.


def insert_plot(book, ws, row, label, kind, unit, values, wafers, styles):
    """Add an editable box plot with its values on the right. Return the rows it takes."""
    boxes = []
    for wafer in wafers:
        numbers = numeric_values((v for chip, v in values.items() if chip[0] == wafer), kind)
        if numbers:
            box = summary(numbers)
            outside = {v for v in numbers if not box["low"] <= v <= box["high"]}
            drawn = sorted(outside, key=lambda v: abs(v - box["median"]), reverse=True)[:PLOT_OUTLIERS]
            boxes.append((wafer, numbers, box, sum(v in outside for v in numbers), sorted(drawn)))
    if not boxes:
        return 0
    left, keys = PLOT_COLUMNS, ("q1", "low", "median", "high", "q3")
    ranks = max(len(drawn) for *_, drawn in boxes)
    ws.write_row(row, left, ["Wafer", "Dies", "Q1", "Low whisker", "Median", "High whisker", "Q3", "Outliers",
                             *(f"Outlier {i + 1}" for i in range(ranks))], styles["head"])
    for line, (wafer, numbers, box, count, drawn) in enumerate(boxes, row + 1):
        ws.write_row(line, left, [f"#{wafer:02}", len(numbers), *(box[key] for key in keys), count, *drawn], styles["cell"])

    def cells(column):
        return [ws.get_name(), row + 1, left + column, row + len(boxes), left + column]

    # The bars between the first and the last series are the boxes. The lines between the
    # lowest and the highest series are the whiskers. This also works for negative voltages.
    chart = book.add_chart({"type": "line"})
    none = {"none": True}
    dash = {"type": "long_dash", "size": max(5, min(16, 180 // len(boxes))),
            "fill": {"color": "#18334B"}, "border": {"color": "#18334B"}}
    for column, key in enumerate(keys, 2):
        chart.add_series({"name": key, "categories": cells(0), "values": cells(column), "line": none,
                          "marker": dash if key == "median" else {"type": "none"}})
    fill = {"fill": {"color": "#B8DDD6"}, "border": {"color": "#18334B"}}
    chart.set_up_down_bars({"up": fill, "down": fill})
    chart.set_high_low_lines({"line": {"color": "#18334B"}})
    if ranks:
        dots = book.add_chart({"type": "line"})
        for rank in range(ranks):
            dots.add_series({"name": f"Outlier {rank + 1}", "categories": cells(0), "values": cells(8 + rank), "line": none,
                             "marker": {"type": "circle", "size": 5, "fill": none, "border": {"color": "#18334B"}}})
        chart.combine(dots)
    units = {"CURRENT": f"Current ({unit})", "FBC": "Fail Bit Count", "VMIN": "Vmin (V)"}
    chart.set_title({"name": " ".join(label.split()), "name_font": {"size": 12, "bold": False}, "overlay": False})
    chart.set_x_axis({"label_position": "low", "num_font": {"size": 10}})
    chart.set_y_axis({"name": units.get(kind, "Pin voltage (mV)"), "name_font": {"bold": False}, "num_font": {"size": 10},
                      "major_gridlines": {"visible": True, "line": {"color": "#E2E8EC"}}})
    chart.set_legend(none)
    chart.set_size({"width": PLOT_WIDTH, "height": 330})
    ws.insert_chart(row, 0, chart, {"description": label})
    return max(PLOT_ROWS, len(boxes) + 2)


def write_list(book, name, keys, lot, order, config, styles, include_plots, version):
    ws = book.add_worksheet(name)
    ws.hide_gridlines(2)
    if include_plots:
        ws.keep_room(0, PLOT_COLUMNS - 1, PLOT_WIDTH + 12)
    rows = {}
    row = 0
    for wt, tno, kind in keys:
        values = lot.values[wt, tno, kind]
        wafers = [w for w in order if any(chip[0] == w for chip in values)]
        coords = sorted({(x, y) for _, x, y in values})
        scope = report_title(lot.sources[0][1].lot, wafers, [wt], version)
        label = " | ".join(filter(None, (scope, f"TNO {tno}", kind,
                                         config.unit(tno, kind), config.items[tno][1])))
        if row + len(coords) + (max(PLOT_ROWS, len(wafers) + 2) if include_plots else 0) + 3 >= ROW_LIMIT:
            raise ValueError(f"Measurement list {name} exceeds Excel's row limit.")
        rows[wt, tno, kind] = row
        title(ws, row, len(wafers) + 1, label, styles["section"])
        ws.write_row(row + 1, 0, ["X", "Y", *(f"#{w:02}" for w in wafers)], styles["head"])
        row += 2
        for x, y in coords:
            ws.write_row(row, 0, [x, y, *(display(kind, values.get((w, x, y))) for w in wafers)], styles["cell"])
            row += 1
        if include_plots:
            row += insert_plot(book, ws, row + 1, label, kind, config.unit(tno, kind), values, wafers, styles)
        row += 1
    return rows


def write_provenance(book, prefix, lot, series, config, styles):
    info = table(book, prefix + "Import Info", ("LOT", "Wafer", "STEP", "WT", "Raw Data"),
                 styles)
    index = table(book, prefix + "Import Index", ("WT", "TNO", "Type", "Unit", "Item Name", "Measurements"),
                  styles)
    warnings = table(book, prefix + "Import Warnings", ("Raw Data", "WT", "TNO", "Warning"),
                     styles)
    skipped = 0
    for row, (_, src) in enumerate(lot.sources, 1):
        info.write_row(row, 0, [src.lot_key, src.wafer, src.step, f"WT{src.wt}", src.display_name])
        for issue in src.function_issues:
            skipped += 1
            warnings.write_row(skipped, 0, [src.display_name, f"WT{src.wt}", None, issue])
        for tno, issue in src.pin_errors:
            skipped += 1
            if skipped >= ROW_LIMIT:
                raise ValueError("Too many pin warnings for Excel.")
            warnings.write_row(skipped, 0, [src.display_name, f"WT{src.wt}", tno, issue])
        for tno in config.items:
            if tno not in src.found:
                skipped += 1
                if skipped >= ROW_LIMIT:
                    raise ValueError("Too many missing-TNO warnings for Excel.")
                warnings.write_row(skipped, 0, [src.display_name, f"WT{src.wt}", tno, "No matching measurement record"])
    for row, (wt, tno, kind) in enumerate(series, 1):
        index.write_row(row, 0, [f"WT{wt}", tno, kind, config.unit(tno, kind), config.items[tno][1],
                                 len(lot.values[wt, tno, kind])])
    write_records(book, prefix, lot, styles)
    return skipped


def split_raw(raw):
    # Excel counts UTF-16 code units when reading cell text.
    while raw:
        chunk = raw[:32767]
        excess = len(chunk.encode("utf-16-le")) // 2 - 32767
        if excess > 0:
            chunk = chunk[:-excess]
        yield chunk
        raw = raw[len(chunk):]


def write_records(book, prefix, lot, styles):
    headers = ("Raw Data", "Line", "WT", "Wafer", "TNO", "X", "Y", "Type", "Value", "Unit", "Raw Line")
    name = prefix + "Records"
    ws = table(book, name, headers, styles)
    continuation = None
    extra_count = 0
    for index, (src, source_line, tno, x, y, kind, value, unit, raw) in enumerate(lot.entries()):
        page, row = divmod(index, ROW_LIMIT - 1)
        if not row and page:
            name = f"{prefix}Records {page + 1}"
            ws = table(book, name, headers, styles)
        ws.write_row(row + 1, 0, [src.display_name, source_line, f"WT{src.wt}", src.wafer,
                                  tno, x, y, kind, display(kind, value), unit])
        chunks = iter(split_raw(raw.replace(src.lot, src.lot_key)))
        ws.write(row + 1, 10, next(chunks, ""), styles["raw"])
        for part, chunk in enumerate(chunks, 2):
            extra_page, extra_row = divmod(extra_count, ROW_LIMIT - 1)
            if continuation is None or not extra_row:
                suffix = f" {extra_page + 1}" if extra_page else ""
                continuation = table(book, prefix + "Raw Continuation" + suffix,
                                     ("Records", "Row", "Part", "Raw Line"), styles)
            continuation.write_row(extra_row + 1, 0, [name, row + 2, part, chunk])
            extra_count += 1


def write_gonogo(book, prefix, lot, stages, styles, *, weekly_runs=None):
    # Weekly reports stream one source at a time, keeping sublots and WT runs separate.
    weekly = weekly_runs is not None
    trace = ("Version", "STEP", "Source ID") if weekly else ()
    family_sheets = {}
    family_rows = Counter()
    if weekly:
        for family in ("Scan", "March", "Retention"):
            family_sheets[family] = table(book, family,
                ("Lot", "Wafer", "WT", "TNO", "Item", "Cat", "Class", "VDD", "VDDC", "VDDIT",
                 "Evaluated", "Pass", "Fail", "Item yield", "Review", "FBC N", "Max FBC",
                 "FBC > 1000", "Missing BLK evidence", *trace), styles)
    summary = table(book, prefix + "Yield Summary",
                    ("Lot", "Wafer", "WT", "TNO", "Function", "Item", "VDD", "VDDC", "VDDIT", "Cat",
                     "Class", "Evaluated", "Pass", "Fail", "Item yield", "Review", "First observed fail", *trace),
                    styles)
    details = table(book, prefix + "Func Fail",
                    ("Lot", "Wafer", "WT", "X", "Y", "TNO", "Item", "Cat", "Class", "VDD", "VDDC", "VDDIT",
                     "FBC", "Address records", "Address limit", "BLKs with fails", "First observed fail", "Evidence", "FBC by BLK (block=count)", *trace),
                    styles)
    counts = table(book, prefix + "GoNoGo Dies",
                   ("Lot", "Wafer", "WT", "Unique failing dies", "Soft Fail", "Hard Fail",
                    "Soft and Hard", "Retention", "Review", "Unclassified", "Failing dies by category", *trace),
                   styles)
    percent = book.add_format({"num_format":"0.00%"})
    sr = dr = 0
    runs = weekly_runs if weekly else ((idx, src, lot, stages, []) for idx, src in lot.sources)
    for run, (file_id, src, lot, stages, ref) in enumerate(runs, 1):
        scope = [src.lot_key, src.wafer, f"WT{src.wt}" if src.wt else "Unknown"]
        by_cat, by_class = defaultdict(set), defaultdict(set)
        failed, review = set(), set()
        evidence = defaultdict(set)
        for tno, x, y in src.addresses.keys() | src.blocks.keys():
            evidence[tno].add((x, y))
        for tno, (family, cat, item) in stages.items():
            metric = lot.values.get((src.wt, tno, "FBC"), {})
            coords = evidence[tno] | {(x,y) for wafer,x,y in metric if wafer == src.wafer}
            rails = [item.get(k) for k in ("vdd", "vddc", "vddit")]
            cls = fail_class(item)
            passes = fails = checks = first = 0
            totals = []
            overflow = missing_blk = 0
            for xy in sorted(coords):
                total = metric.get((src.wafer, *xy))
                number = total if isinstance(total, int) else None
                addresses = src.addresses.get((tno, *xy), 0)
                blocks = src.blocks.get((tno, *xy))
                positive = bool(addresses or blocks)
                if number is not None:
                    totals.append(number)
                if number is not None and number > 1000:
                    overflow += 1
                    if not blocks:
                        missing_blk += 1
                if number == 0 and not positive:
                    passes += 1
                    continue
                conflict = (number == 0 and positive) or addresses > 1000
                if not positive and number is None:
                    continue
                is_first = not conflict and xy not in failed
                if conflict:
                    checks += 1
                    review.add(xy)
                else:
                    fails += 1
                    first += int(is_first)
                    failed.add(xy)
                    by_class[cls].add(xy)
                    by_cat[cat].add(xy)
                dr += 1
                if dr >= ROW_LIMIT:
                    raise ValueError("Func Fail exceeds Excel's row limit. Select fewer wafers.")
                evidence_label = ("Review conflict" if conflict else
                                  "Incomplete: BLK required" if number is not None and number > 1000 and not blocks else
                                  "Address + BLK" if addresses and blocks else "Address" if addresses else
                                  "BLK only" if blocks else "FBC only")
                details.write_row(dr, 0, [*scope, *xy, tno, item["name"], f"C{cat}", "Review" if conflict else cls,
                                          *rails, number, addresses, "Reached" if addresses >= 1000 else "",
                                          None if blocks is None else ", ".join(map(str, blocks)),
                                          "Yes" if is_first else "", evidence_label,
                                          ", ".join(f"{b}={v}" for b,v in blocks.items()) if blocks else None, *ref])
            sr += 1
            if sr >= ROW_LIMIT:
                raise ValueError("Yield Summary exceeds the Excel row limit. Select fewer Lots.")
            tested = passes + fails
            if weekly:
                sheet = family_sheets[family]
                family_rows[family] += 1
                n = family_rows[family]
                sheet.write_row(n, 0, [*scope, tno, item["name"], f"C{cat}", cls, *rails, tested, passes, fails,
                                       None, checks, len(totals), max(totals, default=None), overflow, missing_blk, *ref])
                if tested:
                    sheet.write_number(n, 13, passes/tested, percent)
            summary.write_row(sr, 0, [*scope, tno, family, item["name"], *rails, f"C{cat}", cls,
                                      tested, passes, fails, None, checks, first, *ref])
            if tested:
                summary.write_number(sr, 14, passes / tested, percent)
        soft, hard = by_class["Soft Fail"], by_class["Hard Fail"]
        counts.write_row(run, 0, [*scope, len(failed), len(soft), len(hard), len(soft & hard),
                                  len(by_class["Retention"]), len(review),
                                  len(by_class["Unclassified"]),
                                  ", ".join(f"C{c}={len(by_cat[c])}" for c in sorted(by_cat)), *ref])
    for family, n in family_rows.items():
        family_sheets[family].autofilter(0, 0, n, 21)
    if sr:
        summary.autofilter(0, 0, sr, 16 + len(trace))
    if dr:
        details.autofilter(0, 0, dr, 18 + len(trace))


def write_report(path, lots, config, progress, include_plots, *, version=None):
    with Book(path, {"constant_memory": True, "tmpdir": str(path.parent),
                         "strings_to_formulas": False, "strings_to_urls": False}) as book:
        styles = style_book(book)
        index = table(book, "Index", ("LOT", "WT", "TNO", "Type", "Unit", "Item Name", "Map", "List"),
                      styles)
        if config.flow:
            flow = table(book, "Test Flow", ("Version", "Type", "TNO", "Item Name", "Fail Cat",
                         "VDD (V)", "VDDC (V)", "VDDIT (V)", "Voltage (V)", "Observed outputs", "Sources", "Total"),
                         styles)
            observed = defaultdict(set)
            sources = defaultdict(set)
            for lot in lots.values():
                for file_id, src in lot.sources:
                    for evidence, label in ((src.addresses, "Fail Address"), (src.blocks, "FBC by BLK")):
                        for tno, _, _ in evidence:
                            observed[tno].add(label)
                            sources[tno].add(file_id)
                    for tno, kind in lot.records.execute("SELECT DISTINCT tno,kind FROM records WHERE file=? AND (kind!='PIN' OR value LIKE '[%')", (file_id,)):
                        observed[tno].add({"PIN":"Pin voltage"}.get(kind, kind))
                        sources[tno].add(file_id)
            total = sum(len(lot.sources) for lot in lots.values())
            for i, item in enumerate(config.flow, 1):
                tno = item["tno"]
                if PASS_CAT.search(item["name"]):
                    flow.write_row(i, 0, ["Ver." + version if version and version != "Unknown" else "Unknown",
                                         item.get("type"), tno, item["name"], None, None, None, None, None,
                                         f"Reference only · Cat {item.get('fail_cat') or '-'}"])
                    continue
                flow.write_row(i, 0, ["Ver." + version if version and version != "Unknown" else "Unknown",
                               *(item.get(k) for k in ("type","tno","name","fail_cat","vdd","vddc","vddit","voltage")),
                               ", ".join(sorted(observed[tno])) or "No measurement", len(sources[tno]), total])
            flow.autofilter(0, 0, len(config.flow), 11)
        index_row, wafer_count, skipped = 1, 0, 0
        sequence = {tno: pos for pos, tno in enumerate(config.items)}
        for pos, (lot_id, lot) in enumerate(lots.items(), 1):
            lot_key = display_lot(lot_id)
            progress(f"Building report · Lot {pos}/{len(lots)}: {lot_key}")
            lot.collect()
            wafers = ordered_wafers(lot, config)
            wafer_count += len(wafers)
            prefix = f"L{pos:02}_" if len(lots) > 1 else ""
            series = sorted(lot.values, key=lambda key: (key[0], sequence[key[1]], KINDS.index(key[2])))
            if index_row + len(series) + len(wafers) + 1 >= ROW_LIMIT:
                raise ValueError("The measurement index exceeds Excel's row limit.")
            if stages := function_stages(config.flow):
                write_gonogo(book, prefix, lot, stages, styles)
            wafer_details(book, prefix, lot, series, wafers, config, styles, version)
            index.write(index_row, 0, lot_key)
            link(index, index_row, 7, prefix + "Import Info", "Import Info")
            index_row += 1
            for wafer in wafers:
                link(index, index_row, 7, f"{prefix}#{wafer:02}", f"Wafer #{wafer:02}")
                index_row += 1
            keys_by_tno = defaultdict(list)
            names = Counter((wt, tno) for wt, tno, _ in series)
            maps = {}
            for key in series:
                wt, tno, kind = key
                keys_by_tno[tno].append(key)
                base = f"{prefix}T{tno} WT{wt}"
                maps[key] = base + (f" {kind}" if names[wt, tno] > 1 else "")
                write_map(book, maps[key], wafers, lot.values[key], lot.shape, kind, styles, lot_id, wt, version)
            lists = {}
            for tno in config.items:
                if keys := keys_by_tno.get(tno):
                    name = f"{prefix}List T{tno}"
                    for key, row in write_list(book, name, keys, lot, wafers, config, styles, include_plots, version).items():
                        lists[key] = name, row
            for key in series:
                wt, tno, kind = key
                index.write_row(index_row, 0, [lot_key, f"WT{wt}", tno, kind, config.unit(tno, kind),
                                                config.items[tno][1]])
                link(index, index_row, 6, maps[key], "Map")
                link(index, index_row, 7, lists[key][0], "List", lists[key][1])
                index_row += 1
            skipped += write_provenance(book, prefix, lot, series, config, styles)
            lot.values.clear()
            lot.coords.clear()
            lot.shape.clear()
            lot.categories.clear()
        return wafer_count, skipped
