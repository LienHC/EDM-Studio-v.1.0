"""Editable Excel box plots of the Vmin page: one chart sheet per Monitor, and one that compares them per wafer."""
from io import BytesIO
import re

from xlsxwriter.utility import xl_col_to_name, xl_range_abs, xl_rowcol_to_cell

from excel_book import Book
from lot_database import lot_key

# Office chart colors: Q1 to median, then median to Q3.
# Blue and red are reserved for the better and the worse median.
COLORS = (("#B7DDD8", "#2F9C90"), ("#DBDBDB", "#A5A5A5"), ("#FFE699", "#FFC000"),
          ("#D9C7E8", "#8E63B0"), ("#C5E0B4", "#70AD47"), ("#E2CDB5", "#A9743A"))
MARKS = {"better": ("#7FB0F5", "#1565D8"), "worse": ("#F29A9A", "#D32F2F")}
CANNOT_JUDGE = "Can't Judge"
FIRST = 26  # First table row, below the chart.


def lot_name(source):
    """The typed ID of a sub-lot, or the Lot ID."""
    return source.get("label") or lot_key(source["lot"])


def short(monitor):
    return monitor.removesuffix(" Monitor")


def lowest_text(maps):
    """Monitors can end at different voltages, so a shared chart has no single lowest voltage."""
    lowest = {min(item["voltages"]) for item in maps}
    return f"≤{lowest.pop():.2f}" if len(lowest) == 1 else "≤Lowest"


def axis_positions(voltages):
    """Space tested steps evenly, whatever the voltage difference."""
    return [2.0 + index for index in range(len(voltages))]


def quantile(values, part):
    at = (len(values) - 1) * part
    low = int(at)
    return values[low] + (values[min(low + 1, len(values) - 1)] - values[low]) * (at - low)


def summary(values):
    """Box values with the QUARTILE.INC method and 1.5 x IQR fences."""
    values = sorted(values)
    q1, median, q3 = (quantile(values, part) for part in (.25, .5, .75))
    reach = 1.5 * (q3 - q1) + 1e-9
    inside = [value for value in values if q1 - reach <= value <= q3 + reach]
    return {"low": inside[0], "q1": q1, "median": median, "q3": q3, "high": inside[-1]}


def median_marks(sets, higher):
    """Mark the lowest and the highest median of the value lists as better or worse.

    The mean decides between equal medians. Nothing is marked when all are equal.
    """
    scores = [(round(quantile(sorted(values), .5), 9), round(sum(values) / len(values), 9)) if values else None for values in sets]
    known = [score for score in scores if score]
    if len({median for median, _ in known}) < 2:
        return [None] * len(sets)
    low, high = ("worse", "better") if higher else ("better", "worse")
    return [None if score is None else low if score == min(known) else high if score == max(known) else None for score in scores]


def workbook(maps, sources, bits, lots, higher=False, labels=False, titles=None, names=None, only=""):
    limit = f"{bits} bit{' ·' + only if only else ''}"  # only: the chosen failure types.
    titles = titles or {}  # Titles typed on the page, by Monitor names joined with a slash.
    typed = names or {}  # Names typed for the Monitors of the comparison.
    stream = BytesIO()
    book = Book(stream, {"in_memory": True})
    formats = {
        "title": book.add_format({"bold": True, "font_size": 14}),
        "head": book.add_format({"bold": True, "bg_color": "#D9E1F2", "border": 1, "align": "center"}),
        "text": book.add_format({"border": 1, "align": "center"}),
        "volt": book.add_format({"border": 1, "align": "center", "num_format": "0.00#"}),
        **{mark: book.add_format({"border": 1, "align": "center", "num_format": "0.00#", "bold": True,
                                  "font_color": "#FFFFFF", "bg_color": colors[1]}) for mark, colors in MARKS.items()},
        "help": book.add_format({"font_color": "#7F7F7F"}),
    }
    used = {lot_name(sources[item["source"]]) for item in maps}
    order = {lot: number for number, lot in enumerate(lot for lot in lots if lot in used)}
    names, monitors = set(), list(dict.fromkeys(item["monitor"] for item in maps))
    if len(monitors) > 1:
        # The Monitors of a wafer stand side by side, as on the page.
        names.add("comparison")
        chosen = sorted(maps, key=lambda item: order.get(lot_name(sources[item["source"]]), len(order)))
        chart_sheet, data_sheet = book.add_worksheet("Comparison"), book.add_worksheet("Comparison Data")
        write_data(data_sheet, chosen, sources, formats, monitors)
        write_chart(book, chart_sheet, data_sheet.get_name(), chosen, sources, limit, order,
                    " / ".join(map(short, monitors)), formats, higher, labels, monitors, titles.get("/".join(monitors)), typed)
    for monitor in monitors:
        chosen = sorted((item for item in maps if item["monitor"] == monitor),
                        key=lambda item: order.get(lot_name(sources[item["source"]]), len(order)))
        # Excel limits sheet names to 31 characters, without []:*?/\\ and without repeats.
        name = base = re.sub(r"[\[\]:*?/\\]", "_", short(monitor)).strip("' ")[:22] or "Monitor"
        number = 2
        while name.casefold() in names:
            name, number = f"{base[:19]}_{number}", number + 1
        names.add(name.casefold())
        chart_sheet, data_sheet = book.add_worksheet(name), book.add_worksheet(name + " Data")
        write_data(data_sheet, chosen, sources, formats)
        write_chart(book, chart_sheet, data_sheet.get_name(), chosen, sources, limit, order, name, formats, higher, labels, title=titles.get(monitor))
    book.close()
    return stream.getvalue()


def write_data(sheet, maps, sources, formats, monitors=None):
    low_text = lowest_text(maps)
    sheet.write_row(0, 0, ["", "Lot"], formats["head"])
    sheet.write_row(1, 0, ["X", "Y"], formats["head"])
    points = sorted({(cell[1], cell[0]) for item in maps for cell in item["cells"]})
    row_of = {point: row for row, point in enumerate(points, 2)}
    for (y, x), row in row_of.items():
        sheet.write_row(row, 0, [x, y], formats["text"])
    for column, item in enumerate(maps, 2):
        source = sources[item["source"]]
        lot, wafer = lot_name(source), f"#{source['wafer']:02}"
        sheet.write_string(0, column, f"{lot} {wafer}" if monitors else lot, formats["head"])
        sheet.write(1, column, short(item["monitor"]) if monitors else wafer, formats["head"])
        for x, y, kind, value, *_ in item["cells"]:
            text = {"below": low_text, "no-fail": "No Fail"}.get(kind, CANNOT_JUDGE)
            row = row_of[y, x]
            if kind == "vmin":
                sheet.write_number(row, column, value, formats["volt"])
            else:
                sheet.write_string(row, column, text, formats["text"])
    sheet.freeze_panes(2, 2)


def write_chart(book, sheet, data_name, maps, sources, limit, order, name, formats, higher, labels, monitors=None, title=None, typed=None):
    typed = {name: text for name, text in (typed or {}).items() if name in (monitors or ())}
    voltages = sorted({value for item in maps for value in item["voltages"]})
    positions = axis_positions(voltages)
    top = positions[-1] + (1.9 if labels else 1.2)  # Labels need room above the highest step.
    low_text = lowest_text(maps)
    steps = len(voltages)
    quoted = "'" + sheet.get_name().replace("'", "''") + "'!"
    data_quoted = "'" + data_name.replace("'", "''") + "'!"
    heads = [*(("Wafer", "Monitor") if monitors else ("Lot", "Wafer")), "n", "Min whisker", "Q1", "Median", "Q3", "Max whisker", low_text, "No Fail", CANNOT_JUDGE]
    helper = 13  # Chart position columns start here.
    helpers = ["Base", "Q1 to median", "Median to Q3", "Whisker -", "Whisker +", low_text, CANNOT_JUDGE, "Median"]
    outlier, grid = helper + len(helpers), helper + len(helpers) + steps
    axis_column = grid + steps + 1
    sheet.write_spill(0, 0, f"{title or 'Vmin Box Plot - ' + name} - Vmin(FBC1) = {limit}", formats["title"])
    sheet.write_spill(FIRST - 3, 0, "Light: Q1 to median. Dark: median to Q3. Quartiles use the QUARTILE (inclusive) method on the Data sheet. Whiskers reach the farthest chip within 1.5 x IQR. "
                "Voltage steps are evenly spaced on the chart axis, not to scale." + "".join(f" {text} = {short(name)}." for name, text in typed.items()), formats["help"])
    marks = [None] * len(maps)
    for monitor in monitors or [None]:
        own = [index for index, item in enumerate(maps) if monitor in (None, item["monitor"])]
        found = median_marks([[cell[3] for cell in maps[index]["cells"] if cell[2] == "vmin"] for index in own], higher)
        for index, mark in zip(own, found):
            marks[index] = mark
    if any(marks):
        sheet.write_spill(FIRST - 2, 0, "Blue: better ({} median). Red: worse ({} median){}. The mean decides between equal medians. Colors are set at export."
                    .format(*(("highest", "lowest") if higher else ("lowest", "highest")), " of each Monitor" if monitors else ""), formats["help"])
    sheet.write_row(FIRST - 1, 0, heads, formats["head"])
    sheet.write_spill(FIRST - 2, helper, "Chart positions (calculated)", formats["help"])
    sheet.write_row(FIRST - 1, helper, helpers + [f"Outlier {v:.3g}" for v in voltages] + [f"{v:.2f}" if round(v, 2) == v else f"{v:g}" for v in voltages], formats["head"])
    sheet.write_row(FIRST - 1, axis_column, ["Voltage", "Position"], formats["head"])
    for row, pair in enumerate(zip(voltages, positions), FIRST):
        sheet.write_row(row, axis_column, pair, formats["volt"])
    volts, places = (xl_range_abs(FIRST, axis_column + i, FIRST + steps - 1, axis_column + i) for i in (0, 1))
    step_cells = [xl_rowcol_to_cell(FIRST + i, axis_column, True, True) for i in range(steps)]
    place_cells = [xl_rowcol_to_cell(FIRST + i, axis_column + 1, True, True) for i in range(steps)]

    def place(value):
        i = max(0, min(steps - 2, max((i for i, v in enumerate(voltages) if v <= value + 1e-9), default=0)))
        if steps == 1:
            return positions[0]
        return positions[i] + (value - voltages[i]) / (voltages[i + 1] - voltages[i]) * (positions[i + 1] - positions[i])

    def place_formula(cell):
        if steps == 1:
            return place_cells[0]
        at = f"MIN(MATCH({cell}+0.000000001,{volts},1),{steps - 1})"
        return (f"(INDEX({places},{at})+({cell}-INDEX({volts},{at}))/(INDEX({volts},{at}+1)-INDEX({volts},{at}))"
                f"*(INDEX({places},{at}+1)-INDEX({places},{at})))")

    # The empty first category leaves room for the voltage labels inside the chart.
    sheet.write_row(FIRST, 0, [" ", " "])
    for i in range(steps):
        sheet.write_formula(FIRST, grid + i, "=" + place_cells[i], None, positions[i])
    colors, previous = [None], None
    for index, item in enumerate(maps):
        row, column = FIRST + 1 + index, xl_col_to_name(index + 2)
        source = sources[item["source"]]
        lot = lot_name(source)
        tone = monitors.index(item["monitor"]) if monitors else order.get(lot, 0)
        colors.append(MARKS[marks[index]] if marks[index] else COLORS[tone % len(COLORS)])
        values = [cell[3] for cell in item["cells"] if cell[2] == "vmin"]
        last = 2 + len({(cell[0], cell[1]) for entry in maps for cell in entry["cells"]})
        area = f"{data_quoted}${column}$3:${column}${last}"
        # Only the first row names the lot or the wafer, so Excel groups the axis by it.
        wafer = f"#{source['wafer']:02}"
        group, detail = (f"{lot} {wafer}", typed.get(item["monitor"], short(item["monitor"]))) if monitors else (lot, wafer)
        key = item["source"] if monitors else lot
        if key != previous:
            sheet.write_string(row, 0, group, formats["text"])
        else:
            sheet.write_blank(row, 0, None, formats["text"])
        previous = key
        sheet.write_string(row, 1, detail, formats["text"])
        sheet.write_formula(row, 2, f"=COUNT({area})", formats["text"], len(values))
        kinds = [cell[2] for cell in item["cells"]]
        below, no_fail = kinds.count("below"), kinds.count("no-fail")
        unknown = len(kinds) - len(values) - below - no_fail
        for offset, (text, count) in enumerate(((low_text, below), ("No Fail", no_fail), (CANNOT_JUDGE, unknown)), 8):
            # "=" makes COUNTIF compare the whole text.
            sheet.write_formula(row, offset, f'=COUNTIF({area},"={text}")', formats["text"], count)
        cells = {key: xl_rowcol_to_cell(row, i, True, True) for i, key in enumerate(("low", "q1", "median", "q3", "high"), 3)}
        if values:
            box = summary(values)
            reach = f"1.5*({cells['q3']}-{cells['q1']})+0.000000001"
            for i, (key, part) in enumerate((("q1", 1), ("median", 2), ("q3", 3)), 4):
                sheet.write_formula(row, i, f"=QUARTILE({area},{part})", formats[marks[index] if key == "median" and marks[index] else "volt"], box[key])
            sheet.write_array_formula(row, 3, row, 3, f"{{=MIN(IF(ISNUMBER({area}),IF({area}>={cells['q1']}-({reach}),{area})))}}", formats["volt"], box["low"])
            sheet.write_array_formula(row, 7, row, 7, f"{{=MAX(IF(ISNUMBER({area}),IF({area}<={cells['q3']}+({reach}),{area})))}}", formats["volt"], box["high"])
            at = {key: place(value) for key, value in box.items()}
            base, lower, upper = (xl_rowcol_to_cell(row, helper + i, True, True) for i in range(3))
            for i, (formula, value) in enumerate((
                (place_formula(cells["q1"]), at["q1"]),
                (f"{place_formula(cells['median'])}-{base}", at["median"] - at["q1"]),
                (f"{place_formula(cells['q3'])}-{base}-{lower}", at["q3"] - at["median"]),
                (f"{base}-{place_formula(cells['low'])}", at["q1"] - at["low"]),
                (f"{place_formula(cells['high'])}-{base}-{lower}-{upper}", at["high"] - at["q3"]),
            )):
                sheet.write_formula(row, helper + i, "=" + formula, formats["volt"], value)
            sheet.write_formula(row, helper + 7, f"={base}+{lower}", formats["volt"], at["median"])
            fence = 1.5 * (box["q3"] - box["q1"]) + 1e-9
            for i, voltage in enumerate(voltages):
                hit = voltage in values and not box["q1"] - fence <= voltage <= box["q3"] + fence
                sheet.write_formula(row, outlier + i,
                    f"=IF(AND(COUNTIF({area},{step_cells[i]})>0,OR({step_cells[i]}<{cells['q1']}-({reach}),{step_cells[i]}>{cells['q3']}+({reach}))),{place_cells[i]},NA())",
                    formats["volt"], positions[i] if hit else "#N/A")
        for i, (column_index, level, count) in enumerate(((8, 1, below), (10, top, unknown)), 5):
            cell = xl_rowcol_to_cell(row, column_index, True, True)
            sheet.write_formula(row, helper + i, f"=IF({cell}>0,{level},NA())", formats["volt"], level if count else "#N/A")
        for i in range(steps):
            sheet.write_formula(row, grid + i, "=" + place_cells[i], None, positions[i])

    final = FIRST + len(maps)
    categories = f"={quoted}{xl_range_abs(FIRST, 0, final, 1)}"

    def cells_of(column):
        return f"={quoted}{xl_range_abs(FIRST, column, final, column)}"

    # Series on the second axis are drawn in front, so grid lines stay behind the boxes.
    chart = book.add_chart({"type": "column", "subtype": "stacked"})
    line = book.add_chart({"type": "line"})
    whisker = {"color": "#595959", "width": 1}
    chart.add_series({"name": "Base", "categories": categories, "values": cells_of(helper), "gap": 45, "overlap": 100, "y2_axis": True,
                      "fill": {"none": True}, "border": {"none": True},
                      "y_error_bars": {"type": "custom", "direction": "minus", "line": whisker,
                                       "plus_values": cells_of(helper + 3), "minus_values": cells_of(helper + 3)}})
    for offset in (1, 2):
        series = {"name": helpers[offset], "categories": categories, "values": cells_of(helper + offset), "y2_axis": True, "gap": 45,
                  "border": {"color": "#404040", "width": 1},
                  "points": [color and {"fill": {"color": color[offset - 1]}, "border": {"color": "#404040", "width": 1}} for color in colors]}
        if offset == 2:
            series["y_error_bars"] = {"type": "custom", "direction": "plus", "line": whisker,
                                      "plus_values": cells_of(helper + 4), "minus_values": cells_of(helper + 4)}
        chart.add_series(series)

    def label_first(text):
        return {"value": True, "position": "left", "font": {"color": "#404040", "size": 9},
                "custom": [{"value": text}] + [{"delete": True}] * len(maps)}

    for i in range(steps):
        line.add_series({"name": f"{voltages[i]:g} V", "categories": categories, "values": cells_of(grid + i),
                         "line": {"color": "#A6A6A6", "width": .5, "transparency": 60}, "marker": {"type": "none"},
                         "data_labels": label_first(f"={quoted}{xl_rowcol_to_cell(FIRST - 1, grid + i, True, True)}")})
        line.add_series({"name": f"Outlier {voltages[i]:g} V", "categories": categories, "values": cells_of(outlier + i),
                         "line": {"none": True},
                         "marker": {"type": "circle", "size": 5, "fill": {"color": "#C00000"}, "border": {"color": "#C00000"}}})
    for i, (column, level, text) in enumerate(((8, 1, low_text), (10, top, CANNOT_JUDGE))):
        sheet.write_number(FIRST, helper + 5 + i, level)
        counts = [{"value": f"={quoted}{xl_rowcol_to_cell(FIRST + 1 + j, column, True, True)}"} for j in range(len(maps))]
        line.add_series({"name": text, "categories": categories, "values": cells_of(helper + 5 + i),
                         "line": {"none": True}, "marker": {"type": "none"},
                         "data_labels": {"value": True, "position": "center", "font": {"color": "#404040", "size": 9, "bold": True},
                                         "custom": [{"delete": True}, *counts]}})
        line.add_series({"name": text + " label", "categories": categories, "values": cells_of(helper + 5 + i),
                         "line": {"none": True}, "marker": {"type": "none"},
                         "data_labels": label_first(f"={quoted}{xl_rowcol_to_cell(FIRST - 1, column, True, True)}")})
    # The dash keeps a wafer visible when its whole box is one voltage.
    tones = [MARKS[mark][1] if mark else "#404040" for mark in marks]
    medians = {"name": "Median", "categories": categories, "values": cells_of(helper + 7), "line": {"none": True},
               "marker": {"type": "long_dash", "size": 9, "fill": {"color": "#404040"}, "border": {"color": "#404040"}},
               "points": [None, *({"fill": {"color": tone}, "border": {"color": tone}} for tone in tones)]}
    if labels:
        shown = [{"value": f"={quoted}{xl_rowcol_to_cell(FIRST + 1 + j, 5, True, True)}"}
                 if any(cell[2] == "vmin" for cell in item["cells"]) else {"delete": True} for j, item in enumerate(maps)]
        medians["data_labels"] = {"value": True, "position": "above", "fill": {"color": "#FFFFFF", "transparency": 20},
                                  "font": {"color": "#10293F", "size": 9, "bold": True}, "custom": [{"delete": True}, *shown]}
    line.add_series(medians)
    line.combine(chart)
    line.set_title({"name": f"{(title or '').lstrip('=') or 'Vmin Box Plot - ' + name} (FBC1 = {limit})", "overlay": False,
                     "name_font": {"size": 14, "bold": False, "color": "#595959"}})
    line.set_legend({"none": True})
    line.set_x_axis({"num_font": {"size": 9, "color": "#404040"}, "line": {"color": "#BFBFBF"},
                      "major_tick_mark": "none", "interval_unit": 1})
    chart.set_y2_axis({"min": .4, "max": top + .6, "visible": False, "major_gridlines": {"visible": False}})
    line.set_y_axis({"min": .4, "max": top + .6, "visible": False, "major_gridlines": {"visible": False},
                      "name": "Vmin (V)", "name_layout": {"x": .012, "y": .42}, "name_font": {"size": 10, "bold": False, "color": "#595959"}})
    line.set_chartarea({"border": {"color": "#D9D9D9"}})
    width = max(760, min(2100, 150 + 27 * (len(maps) + 1)))
    height = round(max(340, min(480, (top + .2) * 31))) + (80 if monitors else 0)
    line.set_size({"width": width, "height": height})
    # The Monitor names stand upright above the wafers, so they need a taller axis.
    line.set_plotarea({"layout": {"x": 80 / width, "y": .1, "width": 1 - 100 / width, "height": .9 - 125 / height if monitors else .78}})
    sheet.insert_chart(1, 0, line, {"object_position": 2})
    sheet.group(helper, axis_column + 1)
    sheet.hide_gridlines(2)
