
"""Desktop window and local data operations for EDM Studio."""
from __future__ import annotations

from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from threading import Lock, Thread
import json
import similar_wafers
import text_display
import yield_table
import lot_splits
import split_compare
import split_model
import split_overview
import split_readings
import split_table
import wafer_zones
import chart_tables
import data_folder
import correlation_workspace
import fail_logic
import fail_chain
import fail_tree
import vmin_excel
import fbm_workspace
import margin_workspace
import vmin_workspace
import wafer_report
import wat_data
import hashlib
import os
import sqlite3
import re
import subprocess
import base64
import binascii
from tempfile import NamedTemporaryFile, TemporaryDirectory
from xml.etree import ElementTree
from zipfile import BadZipFile
import sys

from engine import identity
from workbook_settings import DEFAULT_VERSION, flow_workbook, version_name, workbook_versions
from exports import output_path
from raw_audit import write_raw_audit
from measurement import PIN_NAMES, GeneralTNO, MeasurementConfig, run_measurement
from lot_database import LotDatabase, lot_key
from week_one import parse_plan, raw_files, weekly_report

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent  # Holds only the start file, Program and Database.
MEASUREMENT_DEMO = HERE / "examples" / "measurement"
LOT_DB = LotDatabase(ROOT / data_folder.NAME)
SETTINGS = HERE / "defaults.json"
PROFILES = LOT_DB.folder / data_folder.SETTINGS / "settings.json"
OLD_FLOW_FOLDER = LOT_DB.folder / data_folder.RECORDS / "Old_TNO_Flows"  # From a version that kept them beside the program.
LOCK = Lock()
STATE = {"working": False, "message": "", "error": "", "output": [], "warnings": []}


# Ver.EA Flows that came with earlier versions. They stay in use and are never replaced by the short example.
OLD_EA_TEMPLATES = {"2617b137c08c8f63a6a01d7b573dc0349c78846ae928371f7deb82577e75bdfb",
                    "9b591d6cc1ec1a4ca99181493f6b129ea6a043218086b35db886f62719f66343"}


def flow_folder():
    """Flows are kept in Database, so they move along to a new Studio version."""
    return LOT_DB.folder / "TNO_Flows"


def flow_file_version(path):
    """The version named by a Flow file, or None for any other file."""
    if path.suffix.lower() not in (".xlsx", ".xlsm", ".csv") or path.name.startswith(("~$", "._")) or not path.is_file():
        return None
    match = re.fullmatch(r"(?:General[ _-]+TNO[ _-]+)?(Ver\.\s*[A-Za-z]{2})", path.stem, re.I)
    return version_name(match[1]) if match else None


def write_file(target, payload):
    draft = target.with_suffix(".tmp")
    try:
        draft.write_bytes(payload)
        draft.replace(target)
    finally:
        draft.unlink(missing_ok=True)


def prepare_flow_folder():
    """Add the short example when there is no Ver.EA Flow. A folder without own Flows first takes over those of an earlier Studio version."""
    folder = flow_folder()
    folder.mkdir(parents=True, exist_ok=True)
    template = (MEASUREMENT_DEMO / "General_TNO_Ver.EA.xlsx").read_bytes()
    bundled = {hashlib.sha256(template).hexdigest(), *OLD_EA_TEMPLATES}

    def own_flows(place):
        files = sorted(place.iterdir(), key=lambda item: item.name.casefold()) if place.is_dir() else []
        return [path for path in files if flow_file_version(path)
                and hashlib.sha256(path.read_bytes()).hexdigest() not in bundled]

    target = folder / f"General TNO {DEFAULT_VERSION}.xlsx"
    if not own_flows(folder):
        # Flows saved on the former settings page took precedence over the files.
        for version, config in saved_flows().items():
            write_file(folder / f"General TNO {version}.xlsx", flow_workbook(version, config))
        taken = set(saved_flows())
        for path in own_flows(OLD_FLOW_FOLDER):
            if flow_file_version(path) not in taken:
                write_file(folder / path.name, path.read_bytes())
    if not any(flow_file_version(path) == DEFAULT_VERSION for path in folder.iterdir()):
        write_file(target, template)


def saved_flows():
    """Flows an earlier Studio version saved in the local settings file."""
    local = json.loads(PROFILES.read_text(encoding="utf-8")) if PROFILES.exists() else {}
    flows = {DEFAULT_VERSION: local.get("general") or {}, **local.get("tno_versions", {}).get("general", {})}
    return {version: config for version, config in flows.items() if config.get("rows")}


def open_file(path):
    """Open a file or folder with its own program. On Linux, for example in a cloud session, nothing opens."""
    if sys.platform == "win32":
        os.startfile(path)
    elif sys.platform == "darwin":
        subprocess.run(["open", str(path)], check=True)


def show_message(text, error=False):
    """A message outside the page, for the time before the window opens."""
    if sys.platform == "win32":
        from ctypes import windll

        windll.user32.MessageBoxW(0, text, "EDM Studio", 0x10 if error else 0x40)
    elif sys.platform == "darwin":
        # The text is passed as an argument, so nothing in it is read as a script.
        subprocess.run(["osascript", "-e", "on run argv", "-e", 'display dialog (item 1 of argv) with title "EDM Studio" '
                        f'buttons {{"OK"}} default button 1 with icon {"stop" if error else "note"}', "-e", "end run", text], check=False)
    else:
        print(text, file=sys.stderr)


def show_in_folder(path):
    """Open the folder of a saved file with the file selected. An open window of that folder is reused."""
    if sys.platform == "darwin":
        subprocess.run(["open", "-R", str(path)], check=False)
    if sys.platform != "win32":
        return
    import ctypes

    shell, ole = ctypes.WinDLL("shell32"), ctypes.WinDLL("ole32")
    shell.ILCreateFromPathW.argtypes = [ctypes.c_wchar_p]
    shell.ILCreateFromPathW.restype = ctypes.c_void_p
    shell.ILFree.argtypes = [ctypes.c_void_p]
    shell.ILFree.restype = None
    shell.SHOpenFolderAndSelectItems.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_void_p, ctypes.c_uint32]
    started = ole.CoInitialize(None) >= 0
    try:
        item = shell.ILCreateFromPathW(str(path))
        try:
            if not item or shell.SHOpenFolderAndSelectItems(item, 0, None, 0) < 0:
                open_file(Path(path).parent)
        finally:
            shell.ILFree(item)
    finally:
        if started:
            ole.CoUninitialize()


def general_flow_versions(settings):
    return {DEFAULT_VERSION: settings["general"], **settings.get("tno_versions", {}).get("general", {})}


@lru_cache(maxsize=32)
def read_flow_file(path, version, _size, _modified):
    if path.suffix.lower() == ".csv":
        return GeneralTNO.from_csv(path).json()
    return workbook_versions(path, expected_version=version)[version]


def read_template():
    path = MEASUREMENT_DEMO / "General_TNO_Ver.EA.xlsx"
    stat = path.stat()
    return read_flow_file(path, DEFAULT_VERSION, stat.st_size, stat.st_mtime_ns)


def read_flows():
    """The Flows in the folder by version, and what was read from each file."""
    versions, files = {}, []
    folder = flow_folder()
    if not folder.is_dir():
        return versions, files
    example = (MEASUREMENT_DEMO / "General_TNO_Ver.EA.xlsx").read_bytes()

    def is_example(path):
        try:
            return path.is_file() and path.stat().st_size == len(example) and path.read_bytes() == example
        except OSError:
            return False

    for path in sorted(folder.iterdir(), key=lambda item: (is_example(item), item.name.casefold())):
        if path.suffix.lower() not in (".xlsx", ".xlsm", ".csv") or path.name.startswith(("~$", "._")) or not path.is_file():
            continue
        version, error = flow_file_version(path), ""
        if version in versions and is_example(path):
            continue  # The user's own file is used.
        if version is None:
            error = "Name the file like General TNO Ver.FA.xlsx."
        elif version in versions:
            error = f"Another file already provides {version}."
        else:
            try:
                stat = path.stat()
                versions[version] = read_flow_file(path, version, stat.st_size, stat.st_mtime_ns)
            except (OSError, ValueError, BadZipFile, ElementTree.ParseError, KeyError) as exc:
                error = str(exc)
        files.append({"name": path.name, "version": version, "error": error})
    return versions, files


def get_settings():
    defaults = json.loads(SETTINGS.read_text(encoding="utf-8"))
    local = json.loads(PROFILES.read_text(encoding="utf-8")) if PROFILES.exists() else {}
    for unused in ("full", "batch", "general", "tno_versions"):  # Saved by earlier versions; kept in the file.
        local.pop(unused, None)
    defaults.update(local)
    folder, _ = read_flows()
    # The built-in list stands in while there is no readable Ver.EA file.
    defaults["general"] = folder.pop(DEFAULT_VERSION, None) or read_template()
    defaults["tno_versions"] = {"general": folder}
    return defaults


def save_yield_name(version, cat, name):
    """Keep one Yield Table item name per Flow version. A blank name restores the default."""
    if not isinstance(version, str) or type(cat) is not int or not 1 <= cat <= 60 or not isinstance(name, str):
        raise ValueError("Select a Yield Table item to rename.")
    name = "\n".join(filter(None, (" ".join(line.split()) for line in name.splitlines())))
    if len(name) > 60:
        raise ValueError("Item names support up to 60 characters.")
    current = json.loads(PROFILES.read_text(encoding="utf-8")) if PROFILES.exists() else {}
    names = current.setdefault("yield_names", {})
    items = names.setdefault(version, {})
    if name:
        items[str(cat)] = name
    else:
        items.pop(str(cat), None)
    if not items:
        del names[version]
    if not names:
        del current["yield_names"]
    write_profiles(current)
    return names


def box_options(data=None):
    """Box plot choices: items where a higher median is better (lower is better for all others), median labels, and one Vmin chart per Monitor."""
    data = data or {}
    current = json.loads(PROFILES.read_text(encoding="utf-8")) if PROFILES.exists() else {}
    items, labels = set(current.get("higher_is_better", ())), current.get("median_labels", True)
    split = current.get("split_monitors", False)
    if "item" in data:
        item, higher = data["item"], data.get("higher")
        if not isinstance(item, str) or not 1 <= len(item) <= 200 or type(higher) is not bool:
            raise ValueError("Select a chart item first.")
        (items.add if higher else items.discard)(item)
    if "labels" in data:
        labels = bool(data["labels"])
    if "split" in data:
        split = bool(data["split"])
    if data:
        # Only choices that differ from the defaults are written.
        for key, value, usual in (("higher_is_better", sorted(items), []), ("median_labels", labels, True),
                                  ("split_monitors", split, False)):
            current.pop(key, None)
            if value != usual:
                current[key] = value
        write_profiles(current)
    return {"higher": sorted(items), "labels": labels, "split": split}


# Stages after the first one of each group. ASC files hold no temperature, so it is chosen in Setting.
TEMPERATURE_STAGES = ("WT2", "WT3", "FT2", "FT3", "QT2", "QT3")


def stage_temperatures(data=None):
    """High or low temperature of each test stage. A stage without a choice is not listed."""
    current = json.loads(PROFILES.read_text(encoding="utf-8")) if PROFILES.exists() else {}
    chosen = {stage: value for stage, value in current.get("stage_temperatures", {}).items()
              if stage in TEMPERATURE_STAGES and value in ("high", "low")}
    if data:
        stage, value = data.get("stage"), data.get("temperature")
        if stage not in TEMPERATURE_STAGES or value not in ("high", "low", None):
            raise ValueError("Select a stage, then High or Low.")
        chosen.pop(stage, None)
        if value:
            chosen[stage] = value
        current.pop("stage_temperatures", None)
        if chosen:
            current["stage_temperatures"] = chosen
        write_profiles(current)
    return chosen


def stage_wafers():
    """Wafers in the database per WT, and those of which only the STEP number is known."""
    wafers, unknown = defaultdict(set), defaultdict(set)
    for row in yield_table.catalog(LOT_DB)["sources"]:
        (wafers[f"WT{row['wt']}"] if row["wt"] else unknown[f"STEP {row['step']}"]).add((row["lot"], row["version"], row["wafer"]))
    return {"wafers": {stage: len(found) for stage, found in wafers.items()},
            "unknown": {step: len(found) for step, found in sorted(unknown.items())}}


def save_page_settings(values):
    """Keep widths, zones and other page choices. The desktop window has no browser storage."""
    if not isinstance(values, dict) or not all(re.fullmatch(r"studio\.\w{1,40}", key) and isinstance(value, str)
                                               and len(value) <= 100_000 for key, value in values.items()):
        raise ValueError("The page settings could not be saved.")
    current = json.loads(PROFILES.read_text(encoding="utf-8")) if PROFILES.exists() else {}
    current["page"] = {**current.get("page", {}), **values}
    write_profiles(current)
    return {}


def write_profiles(current):
    PROFILES.parent.mkdir(parents=True, exist_ok=True)
    tmp = PROFILES.with_suffix(".tmp")
    tmp.write_text(json.dumps(current, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(PROFILES)


def progress(message):
    with LOCK:
        STATE["message"] = message


def asc_labels(paths):
    labels = []
    for index, raw in enumerate(paths, 1):
        try:
            source = identity(Path(raw))
            wt = f" · WT{source.source_wt}" if source.source_wt else ""
            labels.append(f"{source.label}{wt} · STEP {source.step} · {source.version}")
        except (ValueError, OSError):
            labels.append(f"ASC #{index} · Check header")
    return labels


def flow_profiles(settings):
    return {name[4:]: profile for name, profile in
            general_flow_versions(settings).items()
            if profile["rows"]}


def archive_sources(paths, warnings, *, accepted=None):
    archived = []
    profiles = flow_profiles(get_settings())
    for path in paths:
        try:
            entry = LOT_DB.import_file(path, progress, profiles=profiles)
            if accepted is not None:
                accepted.setdefault(entry["id"], path)
            archived.append(entry)
        except (OSError, ValueError, sqlite3.Error) as exc:
            warnings.append(f"Raw Data · {exc.strerror if isinstance(exc, OSError) else exc}")
    return archived


def snapshot_flow(config, entries, kind, warnings):
    """Bind the effective ordered flow to source IDs without changing the stable DB schema."""
    if not entries:
        return
    record = {"studio": (HERE / "VERSION").read_text().strip(), "kind": kind,
              "source_ids": [row["id"] for row in entries], "config": config.json()}
    payload = json.dumps(record, ensure_ascii=False, indent=2).encode("utf-8")
    folder = LOT_DB.folder / data_folder.RECORDS / "Flow_History"
    target = folder / (hashlib.sha256(payload).hexdigest() + ".json")
    try:
        if not target.exists():
            folder.mkdir(parents=True, exist_ok=True)
            with TemporaryDirectory(dir=folder) as stage:
                draft = Path(stage) / "flow.json"
                draft.write_bytes(payload)
                draft.replace(target)
    except OSError as exc:
        warnings.append(f"Could not save flow snapshot: {exc.strerror}")


def measurement_paths(data):
    supplied = data.get("paths") or [data.get("path")]
    if not isinstance(supplied, list) or not all(isinstance(path, str) and path for path in supplied):
        raise ValueError("Select one or more raw data files.")
    return list(dict.fromkeys(Path(path).resolve() for path in supplied))


def function_outputs(data, output, warnings):
    expected = parse_plan(data["plan"]) if data.get("plan") else {}
    if "lot_scope" in data:
        archived = []
        with LOT_DB.connection() as db:
            for prefix, version in dict.fromkeys((lot_key(r["lot"]), r["version"]) for r in data["lot_scope"]):
                archived.extend({**dict(row), "duplicate": True} for row in db.execute(
                    "SELECT id,lot,version FROM sources WHERE substr(upper(lot),1,6)=? AND version=?",
                    (prefix, version)))
        if not archived:
            raise ValueError("No archived raw data for the selected lots.")
    elif "source_ids" in data:
        archived = [{**LOT_DB.original_source(i), "id": i, "duplicate": True}
                    for i in dict.fromkeys(data["source_ids"])]
    else:
        archived = archive_sources(measurement_paths(data), warnings)
    profiles = flow_profiles(get_settings())
    path, coverage = weekly_report(LOT_DB, archived, profiles, expected, progress, warnings)
    with LOCK:
        STATE["coverage"] = coverage
    output.append(str(path))
    duplicates = sum(bool(entry.get("duplicate")) for entry in archived)
    progress(f"EDM Studio · {len(archived)-duplicates} new files · {duplicates} already archived · "
             "Function report saved in Database / Output / Weekly.")
    return archived


def measurement_outputs(data, output, warnings):
    if data.get("weekly"):
        return function_outputs(data, output, warnings)
    settings = get_settings()
    flows = flow_profiles(settings)
    fallback = data if "rows" in data else settings["measurement"]
    groups = defaultdict(list)
    accepted = {}
    if "source_ids" in data:
        archived = []
        for number in dict.fromkeys(data["source_ids"]):
            info = LOT_DB.original_source(number)
            suffix = f"_WT{info['wt']}" if info["wt"] else ""
            path = Path(data["_stage"]) / f"raw_{int(number)}{suffix}.asc"
            LOT_DB.export_original(number, path)
            accepted[number] = path
            archived.append({"lot": info["lot"], "version": info["version"], "id": number})
    else:
        archived = archive_sources(measurement_paths(data), warnings, accepted=accepted)
    source_ids = {path: number for number, path in accepted.items()}
    for path in accepted.values():
        try:
            source = identity(path)
        except (OSError, ValueError):
            continue  # Already listed by the archive diagnostics.
        groups[lot_key(source.lot), source.version].append(source)
    for (key, version), sources in groups.items():
        if data.get("use_general"):
            profile = flows.get(version) if version != "Unknown" else None
            if version == "Unknown":
                warnings.append(f"{key} · Missing program version. Raw data retained, no report.")
                continue
        else:
            profile = fallback if version == "Unknown" else flows.get(version)
        if profile is None:
            warnings.append(f"{key} · Ver.{version} · Add a Test Flow file for this version (see Setting) before generating its measurement report.")
            continue
        config = MeasurementConfig.create(profile["rows"], profile.get("wafer_order", ()))
        folder = LOT_DB.output_folder(key, "measurement")
        folder.mkdir(parents=True, exist_ok=True)
        try:
            path, _ = run_measurement([str(source.path) for source in sources], folder, config, progress,
                                      include_plots=bool(data.get("include_plots")), version=version)
            snapshot_flow(config, [{"id": source_ids[s.path]} for s in sources], "measurement", warnings)
            LOT_DB.register_output(key, "measurement", path, (source.wafer for source in sources), version)
            output.append(str(path))
        except (OSError, ValueError, sqlite3.Error) as exc:
            warnings.append(f"{key} · {version} · {exc}")
    progress(f"Processed {len(archived)} raw data file(s) · Saved {len(output)} measurement report(s).")
    return archived


def run_job(action, data):
    warnings, output = [], []
    try:
        if action == "raw-audit":
            number = int(data["id"])
            info = LOT_DB.original_source(number)
            lot, wafer = info["lot"], info["wafer"]
            folder = LOT_DB.output_folder(lot, "original")
            folder.mkdir(parents=True, exist_ok=True)
            stem = f"{lot_key(lot)}#{wafer:02}_STEP{info['step']}_source{number}_audit"
            with TemporaryDirectory(dir=folder) as stage:
                raw = Path(stage) / "source.asc"
                LOT_DB.export_original(number, raw)
                draft = Path(stage) / "audit.xlsx"
                write_raw_audit(raw, draft, info, progress)
                path = output_path(folder, stem, "xlsx")
                draft.replace(path)
            LOT_DB.register_output(lot, "original", path, (wafer,), info["version"])
            output.append(str(path))
        elif action == "lot-compact":
            before, after = LOT_DB.compact(progress)
            progress(f"Database compacted · {before / 1024**2:,.1f} MiB → {after / 1024**2:,.1f} MiB.")
        elif action in ("lot-import", "measurement"):
            if action == "measurement":
                with TemporaryDirectory() as stage:
                    archived = measurement_outputs({**data, "_stage": stage}, output, warnings)
            else:
                archived = archive_sources(measurement_paths(data), warnings)
                progress(f"Processed {len(archived)} raw data file(s) in Database.")
            with LOCK:
                STATE["lot_import"] = archived[0] if archived else None
        with LOCK:
            if action == "measurement" and output:
                STATE["measurement_reports"] = output[:]
            STATE.update(working=False, message="Completed" if action == "raw-audit" else STATE["message"],
                         output=output, warnings=warnings, error="")
    except Exception as exc:
        with LOCK:
            if action == "measurement" and output:
                STATE["measurement_reports"] = output[:]
            STATE.update(working=False, error=str(exc), output=output, warnings=warnings, message="Stopped")
        if not isinstance(exc, (OSError, ValueError)):
            import traceback
            traceback.print_exc()




def chart_image_bytes(data):
    kind = data.get("format")
    content = data.get("content")
    if kind not in ("svg", "png") or not isinstance(content, str) or len(content) > 48 * 1024 * 1024:
        raise ValueError("Invalid chart image format or size.")
    if kind == "svg":
        payload = content.encode("utf-8")
        try:
            if "<!DOCTYPE" in content.upper() or "<!ENTITY" in content.upper():
                raise ValueError("Unsupported SVG document.")
            root = ElementTree.fromstring(payload)
            if root.tag != "{http://www.w3.org/2000/svg}svg":
                raise ValueError("Invalid SVG image.")
        except ElementTree.ParseError as exc:
            raise ValueError("Invalid SVG image.") from exc
    else:
        try:
            payload = base64.b64decode(content, validate=True)
        except (ValueError, binascii.Error) as exc:
            raise ValueError("Invalid PNG image.") from exc
        if not payload.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError("Invalid PNG image.")
    if len(payload) > 32 * 1024 * 1024:
        raise ValueError("Chart image exceeds 32 MiB.")
    return payload


class DesktopAPI:
    def __init__(self):
        self._window = None

    def request(self, action, data):
        """Dispatch operations from the desktop page over the native JS bridge."""
        try:
            if action == "status":
                with LOCK:
                    return dict(STATE)
            if action == "flow-folder":
                flow_folder().mkdir(parents=True, exist_ok=True)
                open_file(flow_folder())
                return {"opened": True}
            if action == "flows":
                with LOCK:
                    if data.get("start"):
                        try:
                            prepare_flow_folder()
                        except (OSError, ValueError):
                            pass  # A workbook is open in Excel or damaged. The list shows what could be read.
                    versions = general_flow_versions(get_settings())
                    return {"versions": versions, "files": read_flows()[1],
                            "sweeps": {name: fbm_workspace.fail_bit_sweeps(flow["rows"]) for name, flow in versions.items()},
                            "folder": str(flow_folder()), "temperatures": stage_temperatures()}
            if action == "save-chart":
                return self._save_chart(data)
            if action == "save-table":
                return self._save_for_lots(chart_tables.workbook(data["sheets"]), data, "xlsx")
            if action == "pick":
                return self._pick(data["kind"])
            if action == "vmin-export":
                return self._export_vmin(data)
            if action in ("vmin-catalog", "vmin-report", "vmin-chip", "vmin-prepare", "vmin-bits", "vmin-fails"):
                handler = {"vmin-catalog": vmin_workspace.catalog, "vmin-report": vmin_workspace.report,
                           "vmin-chip": vmin_workspace.chip, "vmin-prepare": vmin_workspace.prepare,
                           "vmin-bits": vmin_workspace.bit_ranks, "vmin-fails": vmin_workspace.fail_bits}[action]
                profiles = flow_profiles(get_settings())
                if action == "vmin-catalog":
                    return handler(LOT_DB, profiles)
                return handler(LOT_DB, data, profiles)
            if action == "fbm-catalog":
                return fbm_workspace.catalog(LOT_DB, flow_profiles(get_settings()))
            if action in ("fbm-report", "fbm-chip", "fbm-change"):
                handler = {"fbm-report": fbm_workspace.report, "fbm-chip": fbm_workspace.chip, "fbm-change": fbm_workspace.change}[action]
                return handler(LOT_DB, data, flow_profiles(get_settings()))
            if action == "correlation-catalog":
                return correlation_workspace.catalog(LOT_DB, flow_profiles(get_settings()))
            if action in ("correlation-report", "correlation-chip"):
                handler = correlation_workspace.report if action == "correlation-report" else correlation_workspace.chip
                return handler(LOT_DB, data, flow_profiles(get_settings()))
            if action == "wat-catalog":
                return margin_workspace.catalog(LOT_DB, flow_profiles(get_settings()))
            if action in ("wat-margins", "wat-report", "wat-cell"):
                handler = {"wat-margins": margin_workspace.margins, "wat-report": margin_workspace.report, "wat-cell": margin_workspace.cell}[action]
                return handler(LOT_DB, data, flow_profiles(get_settings()))
            if action == "wat-import":
                return wat_data.store(LOT_DB.folder, data["paths"])
            if action == "wat-demo":
                return {"paths": [str(HERE / "examples" / "wat" / "WAT_6T_Example.csv")]}
            if action == "wat-sites-save":
                wat_data.save_site_map(LOT_DB.folder, data["sites"], data.get("lot"), data.get("wafer"))
                return {"saved": True}
            if action == "wat-site-map":
                return margin_workspace.site_map(LOT_DB, data)
            if action == "wat-specs-save":
                return {"specs": wat_data.save_specs(LOT_DB.folder, data["specs"], {key for key, *_ in margin_workspace.METRICS})}
            if action == "fail-catalog":
                settings = get_settings()
                return fail_tree.catalog(LOT_DB, flow_profiles(settings), LOT_DB.folder) | {"names": settings.get("yield_names", {})}
            if action == "fail-report":
                return fail_tree.report(LOT_DB, data, flow_profiles(get_settings()))
            if action == "report-prepare":
                return wafer_report.prepare(LOT_DB, LOT_DB.folder, flow_profiles(get_settings()), data)
            if action == "report-create":
                settings = get_settings()
                payload, slides, findings = wafer_report.build(LOT_DB, LOT_DB.folder, flow_profiles(settings), data, settings.get("yield_names"))
                return self._save_for_lots(payload, data, "pptx") | {"slides": slides, "findings": findings}
            if action == "fail-chain":
                return fail_chain.report(LOT_DB, data, flow_profiles(get_settings()))
            if action == "fail-spread":
                return fail_chain.spread(data)
            if action == "fail-causes":
                return {"rules": fail_logic.causes(LOT_DB.folder, data["fails"])}
            if action == "fail-process":
                return fail_tree.process(LOT_DB.folder, data)
            if action == "fail-rule-save":
                return fail_tree.logic(fail_logic.save(LOT_DB.folder, data["rule"]))
            if action == "fail-rule-remove":
                return fail_tree.logic(fail_logic.remove(LOT_DB.folder, data["id"]))
            if action == "yield-catalog":
                with LOCK:
                    names = get_settings().get("yield_names", {})
                return {**yield_table.catalog(LOT_DB), "names": names}
            if action == "yield-rename":
                with LOCK:
                    return {"names": save_yield_name(data["version"], data["cat"], data["name"])}
            if action == "page-settings":
                with LOCK:
                    return save_page_settings(data)
            if action == "box-options":
                with LOCK:
                    return box_options(data)
            if action == "stage-temperatures":
                with LOCK:
                    chosen = stage_temperatures(data)
                return {"stages": TEMPERATURE_STAGES, "temperatures": chosen, **stage_wafers()}
            if action == "yield-table":
                return yield_table.report(LOT_DB, data, flow_profiles(get_settings()))
            if action == "yield-similar":
                return yield_table.similar(LOT_DB, data, flow_profiles(get_settings()))
            if action == "lot-catalog":
                return LOT_DB.catalog(data.get("lot"), key=data.get("key"), keys=data.get("keys"),
                                      details_only=bool(data.get("details_only")))
            if action == "wafer-map":
                return LOT_DB.wafer_map(data)
            if action == "similar-wafers":
                return similar_wafers.find(LOT_DB, data, flow_profiles(get_settings()))
            if action == "vmin-relation":
                return split_overview.chip_relation(data["wafers"])
            if action == "vmin-compare" and "pairs" in data:
                return {"results": [similar_wafers.paired(group) if group else None for group in data["pairs"]],
                        "separation": similar_wafers.SEPARATION, "chance": similar_wafers.CHANCE}
            if action == "vmin-compare":
                # Each group against the reference: share of pairs in which the group is higher, and the chance of it.
                return {"results": [similar_wafers.compare(group, data["reference"]) if group and data["reference"] else None
                                    for group in data["groups"]],
                        "separation": similar_wafers.SEPARATION, "chance": similar_wafers.CHANCE}
            if action == "simulated-wafer":
                return LOT_DB.simulated_wafer(data)
            if action == "lot-splits":
                return {"lots": lot_splits.load(LOT_DB.folder)}
            if action == "lot-split-save":
                lots = {(row["lot"], row["version"]) for row in LOT_DB.catalog()["lots"]}
                return {"lots": lot_splits.save(LOT_DB.folder, data["lot"], data["version"], data["parts"], lots)}
            if action == "split-tables":
                return {"mark": split_table.mark(LOT_DB.folder), "tables": split_table.load(LOT_DB.folder), "archive": split_table.archived(LOT_DB), **split_table.parts(LOT_DB.folder)}
            if action == "split-compare":
                return split_compare.report(LOT_DB.folder, data)
            if action == "split-impact":
                return split_model.report(LOT_DB.folder, data)
            if action == "split-overview":
                return split_overview.report(LOT_DB.folder, data)
            if action == "split-branches":
                return split_overview.branches(split_table.load(LOT_DB.folder), data)
            if action == "split-overview-defaults":
                return split_overview.defaults(LOT_DB, data, flow_profiles(get_settings()))
            if action in ("split-items", "split-readings"):
                handler = split_readings.items if action == "split-items" else split_readings.report
                return handler(LOT_DB, data, flow_profiles(get_settings()))
            if action in ("split-parts-save", "split-table-save"):
                try:
                    if action == "split-parts-save":
                        return split_table.save_parts(LOT_DB.folder, data, data.get("seen"))
                    return split_table.save(LOT_DB.folder, data["lot"], data["layers"], data.get("seen"))
                except split_table.Changed as exc:
                    return {"changed": str(exc)}
            if action == "zone-sets":
                return {"sets": wafer_zones.load_sets(LOT_DB.folder)}
            if action == "zone-set-save":
                return {"sets": wafer_zones.save_set(LOT_DB.folder, data["name"], data["zones"])}
            if action == "zone-set-delete":
                return {"sets": wafer_zones.delete_set(LOT_DB.folder, data["name"])}
            if action == "wafer-zones":
                return LOT_DB.zones(data)
            if action == "lot-distribution":
                return LOT_DB.analyze(data)
            if action == "lot-sweep":
                return LOT_DB.sweep(data)
            if action == "lot-readings":
                return LOT_DB.locate(data)
            if action == "lot-folder":
                LOT_DB.folder.mkdir(parents=True, exist_ok=True)
                open_file(LOT_DB.folder)
                return {"opened": True}
            if action == "chart-folder":
                LOT_DB.charts.mkdir(parents=True, exist_ok=True)
                open_file(LOT_DB.charts)
                return {"opened": True}
            if action == "lot-output-open":
                open_file(LOT_DB.output_file(data["id"]))
                return {"opened": True}
            if action == "lot-export-source":
                return self._export_asc(data["id"])
            if action == "measurement-open":
                path = Path(data["path"])
                with LOCK:
                    current = STATE.get("measurement_reports", [])
                if str(path) not in current or not path.is_file():
                    raise ValueError("Generate a measurement report first.")
                open_file(path)
                return {"opened": True}
            if action == "measurement-demo" and data.get("integrated"):
                paths = [str(MEASUREMENT_DEMO / f"Integrated_0{w}.asc") for w in (1,2)]
                return {"paths": paths, "labels": asc_labels(paths)}
            if action == "measurement-demo":
                paths = [str(MEASUREMENT_DEMO / name) for name in ("01.asc", "01_step30.asc", "25.asc", "lotB.asc")]
                return {"paths": paths, "labels": asc_labels(paths)}
            if action not in ("measurement", "lot-import", "lot-compact", "raw-audit"):
                raise ValueError("Unknown operation.")
            with LOCK:
                if STATE["working"]:
                    raise ValueError("The previous job is still running.")
                STATE.update(working=True, job=action, message="Preparing data", error="", output=[], warnings=[],
                             lot_import=None, coverage=[])
            Thread(target=run_job, args=(action, data), daemon=True).start()
            return {"started": True}
        except (OSError, ValueError, KeyError, TypeError, sqlite3.Error) as exc:
            return {"bridge_error": str(exc)}

    def _export_asc(self, file_id):
        source = LOT_DB.original_source(file_id)
        lot, wafer, step = (source[key] for key in ("lot", "wafer", "step"))
        folder = LOT_DB.output_folder(lot, "original")
        folder.mkdir(parents=True, exist_ok=True)
        stem = f"{lot_key(lot)}#{wafer:02}_STEP{step}_source{file_id}"
        if source["wt"]:
            stem += f"_WT{source['wt']}"
        path = output_path(folder, stem[:150], "asc")
        LOT_DB.export_original(file_id, path)
        LOT_DB.register_output(lot, "original", path, (wafer,), source["version"])
        return {"path": str(path), "cancelled": False}

    def _save_chart(self, data):
        return self._save_for_lots(chart_image_bytes(data), data, data["format"])

    def _save_for_lots(self, payload, data, format_name):
        stem = Path(str(data.get("filename") or "Chart").replace("/", "-") + ".x").stem[:80]
        scopes = data.get("lot_scopes")
        if scopes is None and data.get("lot_key"):
            scopes = [data]
        if not scopes:
            raise ValueError("Select wafers from the Database first.")
        targets = []
        library = LOT_DB.catalog(keys=[scope["lot_key"] for scope in scopes], details_only=True)
        available = defaultdict(set)
        for row in library["sources"]:
            available[lot_key(row["lot"]), row["version"]].add(row["wafer"])
        for scope in scopes:
            lot = lot_key(scope["lot_key"])
            version = scope["version"]
            wafers = set(map(int, scope["wafers"]))
            if not wafers or not wafers.issubset(available[lot, version]):
                raise ValueError("Select wafers from the Database first.")
            targets.append((lot, "lot-chart", wafers, version))
        parts = [data[key] for key in ("category", "item") if data.get(key)]
        return self._save_outputs(payload, stem, format_name, targets, parts)

    def _export_vmin(self, data):
        profiles = flow_profiles(get_settings())
        maps = vmin_workspace.report(LOT_DB, data, profiles)["maps"]
        chosen = {item["source"] for item in maps}
        sources = {row["id"]: row for row in vmin_workspace.catalog(LOT_DB, profiles)["sources"] if row["id"] in chosen}
        name = lot_splits.namer(LOT_DB.folder)
        labeled = {key: {**row, "label": name(row["lot"], row["version"], row["wafer"])} for key, row in sources.items()}
        only = " " + fbm_workspace.short_names(data["only"]["types"]) if data.get("only") else ""
        payload = vmin_excel.workbook(maps, labeled, int(data["bits"]), [str(lot) for lot in data["lots"]],
                                      higher=bool(data.get("higher")), labels=bool(data.get("labels")),
                                      titles=data.get("titles"), names=data.get("names"), only=only)
        wafers = defaultdict(set)
        for row in sources.values():
            wafers[lot_key(row["lot"]), row["version"]].add(row["wafer"])
        monitors = list(dict.fromkeys(item["monitor"] for item in maps))
        item = monitors[0].removesuffix(" Monitor") if len(monitors) == 1 else "Multiple Monitors"
        targets = [(lot, "lot-chart", numbers, version) for (lot, version), numbers in wafers.items()]
        return self._save_outputs(payload, f"Vmin Box Plot FBC1 {int(data['bits'])}bit{only}", "xlsx", targets, ("Vmin", item))

    def _save_outputs(self, payload, stem, format_name, targets, parts=()):
        """Save one file into the output folder of every Lot it covers, or none on an error."""
        written = []
        try:
            for lot, kind, wafers, version in targets:
                folder = LOT_DB.output_folder(lot, kind, *parts)
                folder.mkdir(parents=True, exist_ok=True)
                draft = None
                try:
                    with NamedTemporaryFile(dir=folder, prefix=".sram-chart-", delete=False) as stream:
                        draft = Path(stream.name)
                        stream.write(payload)
                    with LOCK:
                        path = output_path(folder, stem, format_name)
                        draft.replace(path)
                    written.append((lot, kind, path, wafers, version))
                finally:
                    if draft is not None:
                        draft.unlink(missing_ok=True)
            LOT_DB.register_outputs(written)
        except Exception:
            for _, _, path, _, _ in written:
                path.unlink(missing_ok=True)
            raise
        paths = [str(row[2]) for row in written]
        if self._window:  # Only the desktop window opens folders. Several Lots open the first one.
            try:
                show_in_folder(paths[0])
            except (OSError, AttributeError):
                pass  # The file is saved, and the page shows its path.
        return {"path": paths[0], "paths": paths, "cancelled": False}

    def _pick(self, kind):
        from webview import FileDialog

        if kind == "raw-folder":
            folder = self._window.create_file_dialog(FileDialog.FOLDER)
            paths = raw_files(folder[0]) if folder else []
            return {"paths": paths, "labels": asc_labels(paths)}
        if kind == "plan":
            files = self._window.create_file_dialog(FileDialog.OPEN, file_types=("Wafer plan (*.csv)",))
            return {"plan": files[0], "lots": len(parse_plan(files[0]))} if files else {}
        if kind == "wat":
            files = self._window.create_file_dialog(FileDialog.OPEN, allow_multiple=True, file_types=("WAT (*.xlsx;*.xlsm;*.csv)",))
            return {"paths": list(files or ())}
        if kind in ("asc", "lot-asc"):
            paths = self._window.create_file_dialog(FileDialog.OPEN, allow_multiple=True,
                                                    file_types=("Raw Data (*.asc)",))
        else:
            raise ValueError("Unsupported file picker type.")
        paths = list(paths or ())
        labels = asc_labels(paths) if kind in ("asc", "lot-asc") else []
        return {"paths": paths, "labels": labels}


def themed_style(style, assets):
    """Lays the look over the style sheets. An unlayered rule of theme.css wins over every layered one."""
    palette = json.loads((assets / "theme.json").read_text(encoding="utf-8"))
    colors = palette["sheets"]
    light, dark = {"--fill-white": "#fff"}, {"--fill-white": "#17171b"}

    def declaration(found):
        name, value = found[1], found[2]
        fill = name.startswith("background")

        def color(match):
            old = match[0].lower()
            if fill and old in ("#fff", "#ffffff", "white"):
                return "var(--fill-white)"
            if old not in colors:
                return match[0]
            new, ink, ground = colors[old]
            variable = ("--fill-" if fill else "--ink-") + new[1:]
            light[variable], dark[variable] = new, ground if fill else ink
            return f"var({variable})"

        return name + ":" + re.sub(r"#(?:[0-9a-fA-F]{6}|[fF]{3})(?![0-9a-zA-Z])|\bwhite\b", color, value)

    style = re.sub(r"([\w-]+)\s*:([^;{}]*)(?=[;}])", declaration, style)
    theme = (assets / "theme.css").read_text(encoding="utf-8")
    for mark, values in (("/* light colors */", light), ("/* dark colors */", dark)):
        theme = theme.replace(mark, "".join(f"{key}:{value};" for key, value in values.items()))
    # Charts and maps write their neutral colors as attributes, which any rule replaces. Colors that carry data are not listed.
    drawn = [".dark svg :is(rect,circle):is([fill='#fff'],[fill='#ffffff'],[fill=white]){fill:var(--fill-white)}"
             ".dark svg circle[stroke='#fff']{stroke:var(--fill-white)}"]
    for old, (ink, ground) in palette["drawn"].items():
        drawn.append(f".dark svg [stroke='{old}']{{stroke:{ink}}}.dark svg text[fill='{old}']{{fill:{ink}}}")
        if ground != old:
            drawn.append(f".dark svg rect[fill='{old}']{{fill:{ground}}}")
    return "@layer drawn, base;\n@layer drawn {\n" + "\n".join(drawn) + "\n}\n@layer base {\n" + style + "\n}\n" + theme


def desktop_html():
    assets = HERE / "web"
    page = (assets / "index.html").read_text(encoding="utf-8")
    style = "\n".join((assets / name).read_text(encoding="utf-8") for name in ("style.css", "yield.css", "vmin.css", "split.css", "tree.css"))
    style = themed_style(style, assets)
    try:
        saved = json.loads(PROFILES.read_text(encoding="utf-8")).get("page", {})
    except (OSError, ValueError):
        saved = {}
    # Zone names are free text, so "<" must not end the script.
    script = "const savedPage = " + json.dumps(saved).replace("<", "\\u003c") + ";\n"
    script += "const pinNames = " + json.dumps(PIN_NAMES) + ";\n" + "\n".join((assets / name).read_text(encoding="utf-8") for name in ("app.js", "lot.js", "yield.js", "vmin.js", "guide-zh.js", "fbm.js", "correlation.js", "margin.js", "chain.js", "tree.js", "report.js", "recipe-tree.js", "split.js", "analysis.js", "guide.js", "theme.js"))
    page = page.replace("{{VERSION}}", (HERE / "VERSION").read_text(encoding="utf8").strip())
    return page.replace("<!-- APP_STYLE -->", f"<style>{style}</style>").replace(
        "<!-- APP_SCRIPT -->", f"<script>{script}</script>")


def main():
    import webview

    if sys.platform == "win32":
        from ctypes import windll

        # Without its own ID, Windows groups the window with Python and shows the Python icon.
        windll.shell32.SetCurrentProcessExplicitAppUserModelID("SRAMWaferStudio.Claude")
        text_display.use_sharp_scaling()
    elif sys.platform == "darwin":
        from Foundation import NSBundle

        # The menu bar would show the name of Python.
        bundle = NSBundle.mainBundle()
        (bundle.localizedInfoDictionary() or bundle.infoDictionary())["CFBundleName"] = "EDM Studio"
    note = data_folder.arrange(ROOT)  # Before anything is read or written.
    if note:
        show_message(note)
    api = DesktopAPI()
    # The page is local. Everything WebView2 itself would send, such as its update check, goes to a closed port and stays here.
    # WebKit on macOS does not read this. There the policy of the page (default-src 'none') refuses every connection.
    os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = (
        '--proxy-server="http://127.0.0.1:9" --proxy-bypass-list="<-loopback>" --host-resolver-rules="MAP * ~NOTFOUND" '
        "--disable-background-networking --disable-component-update --disable-domain-reliability --disable-sync --no-pings")
    page = desktop_html()
    if sys.platform != "win32":
        # pywebview builds its bridge with eval(), which WebKit refuses under the policy of the page. Connections stay refused.
        page = page.replace("script-src 'unsafe-inline'", "script-src 'unsafe-inline' 'unsafe-eval'", 1)
    api._window = webview.create_window("EDM Studio", html=page, js_api=api,
                                        width=1440, height=900, min_size=(760, 600), maximized=True)
    webview.start(gui="edgechromium" if sys.platform == "win32" else None, http_server=False, icon=str(HERE / "web" / "studio.ico"))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        if "--desktop-launch" not in sys.argv and sys.stderr is not None:
            raise
        hint = " Check that Microsoft Edge WebView2 Runtime is installed." if sys.platform == "win32" else ""
        show_message(f"{error}" if isinstance(error, OSError) and data_folder.OLD_DATA in str(error) else
                     f"Unable to start EDM Studio.{hint}\n\n{error}", error=True)
        raise SystemExit(1)
