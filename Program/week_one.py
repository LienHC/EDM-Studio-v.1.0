"""EDM Studio · intake reconciliation and Function reporting."""
from collections import defaultdict
import csv
from datetime import date
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from engine import lot_key, marker_cats
from excel_book import Book
from exports import output_path
from lot_database import label_source_wts
from measurement import LotData, Source, function_stages, read_function_evidence
from measurement_report import style_book, table, write_gonogo


def parse_plan(path):
    """Explicit six-character Lot + flow version. Never infer a full lot from max WNO."""
    expected = {}
    with Path(path).open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if reader.fieldnames != ["Lot", "Version", "Wafers"]:
            raise ValueError("Expected CSV headers Lot,Version,Wafers.")
        for i, row in enumerate(reader, 2):
            lot = (row["Lot"] or "").strip().upper()
            version = (row["Version"] or "").strip().upper().removeprefix("VER.")
            key = lot, version
            if (None in row or not re.fullmatch(r"[A-Z0-9]{6}", lot) or not re.fullmatch(r"[A-Z]{2}", version)
                    or key in expected):
                raise ValueError(f"Plan row {i}: use one row per six-character Lot and version.")
            ids = set()
            for part in re.split(r"[,;\s]+", (row["Wafers"] or "").strip()):
                match = re.fullmatch(r"#?(\d{1,2})(?:-#?(\d{1,2}))?", part)
                if not match or not 1 <= int(match[1]) <= int(match[2] or match[1]) <= 25:
                    raise ValueError(f"Plan row {i}: use wafer IDs 01 to 25, e.g. 01-05 08.")
                ids.update(range(int(match[1]), int(match[2] or match[1])+1))
            expected[key] = ids
    if not expected:
        raise ValueError("The wafer plan has no lots.")
    return expected


def raw_files(folder):
    root = Path(folder)
    files = sorted(p for p in root.rglob("*") if p.suffix.lower() == ".asc" and p.is_file()
                   and not p.name.startswith("._")  # What macOS writes beside each file on other drives.
                   and not p.is_symlink() and not any(s.lower() in ("lot_data", "review", "raw_asc")
                                                      for s in p.relative_to(root).parts[:-1]))
    if not files:
        raise ValueError("No .asc files found in this folder or its subfolders.")
    return [str(p) for p in files]


def wafer_list(values):
    return " ".join(f"{v:02}" for v in sorted(values))


def intake(db, keys, expected):
    groups = {key: [] for key in keys | expected.keys()}
    with db.connection(write=bool(expected)) as sql:
        if expected:
            sql.execute("CREATE TABLE IF NOT EXISTS wafer_plan(lot TEXT,version TEXT,wafers TEXT,"
                        "PRIMARY KEY(lot,version)) WITHOUT ROWID")
            sql.executemany("INSERT OR REPLACE INTO wafer_plan VALUES(?,?,?)",
                            [(k,v,wafer_list(ids)) for (k,v),ids in expected.items()])
        plans = {}
        if sql.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='wafer_plan'").fetchone():
            for lot, version, wafers in sql.execute("SELECT lot,version,wafers FROM wafer_plan"):
                plans[lot,version] = set(map(int, wafers.split()))
        for (prefix, version), group in groups.items():
            group.extend(dict(r) for r in sql.execute(
                "SELECT id, lot, version, wafer, step, wt FROM sources "
                "WHERE substr(upper(lot),1,6)=? AND version=? ORDER BY wafer, lot, step", (prefix, version)))
            label_source_wts(group)
    return groups, plans


def weekly_report(db, entries, profiles, expected, progress, warnings):
    keys = {(lot_key(entry["lot"]), entry["version"]) for entry in entries}
    if not keys and not expected:
        raise ValueError("No valid raw data or wafer plan. Check import diagnostics.")
    groups, plans = intake(db, keys, expected)
    folder = db.charts / "Weekly"
    folder.mkdir(parents=True, exist_ok=True)
    target = output_path(folder, "SRAM_Function_" + date.today().strftime("%Y%m%d"), "xlsx")
    coverage = []
    stages = {v:function_stages(p["rows"]) for v,p in profiles.items()}
    with TemporaryDirectory(dir=folder) as tmp:
        draft = Path(tmp)/"report.xlsx"
        with Book(draft, {"constant_memory":True, "tmpdir":tmp,
                          "strings_to_formulas":False, "strings_to_urls":False}) as book:
            styles = style_book(book)
            cover = table(book, "Lot Coverage", ("Lot","Version","Expected","Received","Missing","Unexpected",
                          "Received WNO","Files","Coverage","Function flow","Repeated WNO across sublots"),
                          styles)
            wafers = table(book, "Wafer List", ("Lot","Version","Wafer","STEP","WT","Source ID","Plan",
                            "Function TNOs found","Configured","Report status"),
                            styles)
            for i, (key, group) in enumerate(sorted(groups.items()),1):
                lot, version = key
                seen = defaultdict(set)
                for row in group:
                    seen[row["wafer"]].add(row["lot"])
                got = set(seen)
                plan = plans.get(key)
                overlap = {n for n, lots in seen.items() if len(lots)>1}
                status = "No plan" if plan is None else "Check list" if got != plan or overlap else "Matched"
                flow = stages.get(key, stages.get(version))
                coverage.append(dict(lot=lot, version=version, expected=None if plan is None else len(plan),
                                     received=len(got), files=len(group), status=status,
                                     missing=wafer_list(plan-got) if plan is not None else "",
                                     unexpected=wafer_list(got-plan) if plan is not None else "",
                                     overlap=wafer_list(overlap)))
                if not flow and group:
                    warnings.append(f"{lot} · {version}: archived only. No matching Function flow.")
                cover.write_row(i,0,[lot, "Ver."+version if version!="Unknown" else version,
                    None if plan is None else len(plan), len(got),
                    None if plan is None else wafer_list(plan-got), None if plan is None else wafer_list(got-plan),
                    wafer_list(got), len(group),status, f"{len(flow)} TNOs" if flow else "Unavailable",wafer_list(overlap)])
            cover.autofilter(0,0,len(groups),10)
            def runs():
                n = 0
                total = sum(map(len,groups.values()))
                raw = Path(tmp)/"source.asc"
                with db.connection() as sql:
                    for key, group in sorted(groups.items()):
                        lot, version = key
                        flow = stages.get(key, stages.get(version))
                        plan = plans.get(key)
                        for row in group:
                            n += 1
                            number, wno = row["id"], row["wafer"]
                            progress(f"EDM Studio · {n}/{total} · {lot}#{wno:02} · {version}")
                            ref = ["Ver."+version if version!="Unknown" else version, row["step"], number]
                            wt = row["wt"]
                            state, found = "No matching flow", None
                            if flow:
                                db.export_original(number, raw)
                                src = Source(raw, lot=row["lot"], wafer=wno, wt=wt)
                                data = LotData([(number,src)], sql)
                                for tno,x,y,value in sql.execute("SELECT tno,x,y,value FROM readings "
                                        "WHERE source=? AND kind='FBC'", (number,)):
                                    if tno in flow:
                                        data.values[wt,tno,"FBC"][wno,x,y] = value
                                        src.found.add(tno)
                                read_function_evidence(src, flow, marker_cats(profiles[key if key in profiles else version]["rows"]), progress)
                                found = len(src.found)
                                state = "Measured" if found else "No Function records"
                                if src.function_issues:
                                    state = "Review: " + " / ".join(src.function_issues)
                                    warnings.append(f"Source #{number} · {state}")
                                yield number, src, data, flow, ref
                            wafers.write_row(n,0,[lot,ref[0],wno,row["step"], f"WT{wt}" if wt else "Unknown",number,
                                "No plan" if plan is None else "Expected" if wno in plan else "Unexpected",
                                found,len(flow) if flow else None,state])
                if n:
                    wafers.autofilter(0,0,n,9)
            write_gonogo(book, "", None, {}, styles, weekly_runs=runs())
            notes = table(book, "Guide", ("EDM Studio","Function reporting rules"),styles)
            for i, pair in enumerate([
                ("Scope","All archived wafers in each included Lot and version. A new STEP does not add a wafer."),
                ("Coverage","Matched means the wafer list matches the plan. It does not guarantee all test items ran."),
                ("Item yield","Pass / evaluated dies per measured item. Missing results and conflicts are not passes."),
                ("Trace","Use source ID, WT, wafer, X, Y and TNO to trace each failure to its archived raw data."),
                ("Pass Cat","Checkpoints excluded. Only observed failure records identify a failed function."),
                ("Fail categories","Use Function (Soft Fail) or Function (Hard Fail) in Type. Retention is separate. Unique dies count overlaps once per run."),
                ("FBC","Total failed bits per die and TNO (FCNTD in the ASC). Never add address and block counts to FBC."),
                ("Address limit","Above 1,000 bits check FBC by BLK. Missing BLK evidence means incomplete localization."),
                ("No data","Zero evaluated and blank yield mean no usable observations. Verify the raw data and flow.")],1):
                notes.write_row(i,0,pair)
        draft.replace(target)
    return target, coverage
