"""Portable, local ASC archive and indexed Lot measurement distributions."""
from bisect import bisect_right
from collections import Counter, OrderedDict, defaultdict
from contextlib import closing, contextmanager
from itertools import accumulate, groupby
from pathlib import Path
from statistics import NormalDist
from struct import Struct
from tempfile import NamedTemporaryFile, TemporaryDirectory
from threading import Lock
import gzip
import lzma
import hashlib
import json
import math
import os
import re
import sqlite3
import zlib

import lot_splits
import wafer_zones
import data_folder
from engine import BLKS, identity, lot_key, read_asc
from measurement import PIN_NAMES, OVER_RANGE, Source, read_source


SCHEMA_VERSION = 5
APP_ID = 0x5352414D
CHUNK_SIZE = 1024 * 1024
VECTOR = Struct(f"<{BLKS}Q")
BLK_COUNT = Struct("<Q")
POINT_LIMIT = 1024  # Larger wafer groups are drawn without one dot per chip.
SWEEP_POINTS = 12000  # As lotDotLimit in lot.js.
OUTPUTS = {
    "measurement": "Wafer_Measurement", "full": "Full_Analysis", "address": "Fail_Address",
    "fbc": "Fail_BLK", "cat": "Cat_Map", "ppt": "Wafer_Maps_PPT", "batch": "Batch_Export",
    "monitor": "WR_Correlation", "pattern": "Pattern_Details", "chart": "Charts",
    "lot-chart": "LOT_Charts", "original": "Raw_ASC",
}
UNITS = {"PIN": "mV", "CURRENT": "µA", "FBC": "bits / die", "VMIN": "V", "FBC by BLK": "bits / BLK"}
SOURCE_SCHEMA = """CREATE TABLE sources (
    id INTEGER PRIMARY KEY, sha256 TEXT NOT NULL UNIQUE, filename TEXT NOT NULL,
    lot TEXT NOT NULL, wafer INTEGER NOT NULL, step INTEGER NOT NULL, wt INTEGER,
    version TEXT NOT NULL, size INTEGER NOT NULL,
    UNIQUE (lot, wafer, step, version)
)"""
SCHEMA = """
CREATE TABLE originals (
    source INTEGER REFERENCES sources, part INTEGER, data BLOB NOT NULL,
    PRIMARY KEY (source, part)
) WITHOUT ROWID;
CREATE TABLE readings (
    source INTEGER REFERENCES sources, tno INTEGER, kind TEXT, x INTEGER, y INTEGER,
    line INTEGER NOT NULL, value, PRIMARY KEY (source, tno, kind, x, y)
) WITHOUT ROWID;
CREATE TABLE vectors (
    source INTEGER REFERENCES sources, tno INTEGER, x INTEGER, y INTEGER,
    line INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (source, tno, x, y)
) WITHOUT ROWID;
CREATE TABLE series (
    source INTEGER REFERENCES sources, tno INTEGER, kind TEXT,
    PRIMARY KEY (source, tno, kind)
) WITHOUT ROWID;
"""


REPORT_SCHEMA = """CREATE TABLE reports (
    id INTEGER PRIMARY KEY, lot_key TEXT NOT NULL, kind TEXT NOT NULL, path TEXT NOT NULL UNIQUE,
    wafers TEXT NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, version TEXT
)"""


def lot_component(lot):
    leaf = re.sub(r"[^A-Z0-9_.-]", "_", lot_key(lot)).strip(".") or "_LOT"
    if re.fullmatch(r"CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]", leaf.split(".")[0]):
        leaf = "_" + leaf
    return leaf


def folder_name(text):
    """Turn a category or item name into one safe Windows folder name."""
    leaf = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", " ".join(str(text).split()))[:60].strip(". ") or "Other"
    if re.fullmatch(r"(?i)CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]", leaf.split(".")[0]):
        leaf = "_" + leaf
    return leaf


class LotDatabase:
    def __init__(self, folder):
        self.folder = Path(folder)
        self.path = self.folder / "lot.sqlite3"
        self.charts = self.folder / data_folder.OUTPUT
        self._counts = OrderedDict()
        self._counts_stamp = None
        self._layouts = {}
        self._counts_lock = Lock()

    @contextmanager
    def connection(self, *, write=False):
        if write:
            self.folder.mkdir(parents=True, exist_ok=True)
        uri = self.path.resolve().as_uri() + ("?mode=rwc" if write else "?mode=rw")
        with closing(sqlite3.connect(uri, uri=True, timeout=15)) as db:
            db.row_factory = sqlite3.Row
            rebuild = write and db.execute("PRAGMA user_version").fetchone()[0] in (1, 2)
            db.execute("PRAGMA foreign_keys=" + ("OFF" if rebuild else "ON"))
            if write:
                db.execute("BEGIN IMMEDIATE")
            version = db.execute("PRAGMA user_version").fetchone()[0]
            app_id = db.execute("PRAGMA application_id").fetchone()[0]
            fresh = write and not (version or app_id) and not db.execute("SELECT 1 FROM sqlite_master").fetchone()
            if not fresh and (app_id != APP_ID or version not in (1, 2, 3, 4, SCHEMA_VERSION)):
                raise ValueError(f"This Studio cannot open the Database format version {version}. "
                                 "Keep the original data folder and use a compatible Studio version.")
            if fresh:
                db.execute(SOURCE_SCHEMA)
                for sql in SCHEMA.strip().split(";"):
                    if sql.strip():
                        db.execute(sql)
                db.execute(REPORT_SCHEMA)
                db.execute(f"PRAGMA application_id={APP_ID}")
            elif write and version in (1, 2):
                db.execute(SOURCE_SCHEMA.replace("sources (", "sources_v3 (", 1))
                db.execute("INSERT INTO sources_v3 SELECT * FROM sources")
                db.execute("DROP TABLE sources")
                db.execute("ALTER TABLE sources_v3 RENAME TO sources")
                if version == 1:
                    db.execute(REPORT_SCHEMA)
                else:
                    db.execute("ALTER TABLE reports ADD COLUMN version TEXT")
            if write and version < SCHEMA_VERSION:
                db.execute("CREATE INDEX IF NOT EXISTS source_lot_prefix ON sources(substr(upper(lot),1,6))")
                db.execute("CREATE INDEX IF NOT EXISTS report_lot_prefix ON reports(lot_key)")
                db.execute(f"PRAGMA user_version={SCHEMA_VERSION}")
                db.commit()
                db.execute("PRAGMA foreign_keys=ON")
                db.execute("BEGIN IMMEDIATE")
            with db:
                yield db

    def import_file(self, filename, progress, *, profiles=None):
        path = Path(filename)
        if path.suffix.lower() != ".asc" or not path.is_file():
            raise ValueError("Select an existing ASC file.")
        self.folder.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=self.folder, prefix="studio-lot-") as stage:
            snapshot = Path(stage) / path.name
            digest = hashlib.sha256()
            size = 0
            progress("Reading ASC")
            with path.open("rb") as stream, snapshot.open("wb") as copy:
                starting = os.fstat(stream.fileno())
                while chunk := stream.read(CHUNK_SIZE):
                    digest.update(chunk)
                    copy.write(chunk)
                    size += len(chunk)
                    if size // CHUNK_SIZE % 32 == 0:
                        progress(f"Reading ASC · {size / 1024**2:.0f} MiB")
                finished = os.fstat(stream.fileno())
                if size != starting.st_size or (starting.st_size, starting.st_mtime_ns) != (finished.st_size, finished.st_mtime_ns):
                    raise ValueError("ASC changed while it was being read. Import it after the ASC is complete.")
            key = digest.hexdigest()
            try:
                return self._store_snapshot(snapshot, key, size, progress, profiles)
            except ValueError as exc:
                # Preserve rejected inputs outside the measurement index. Never
                # register an invalid or conflicting run as a successful import.
                review = self.folder / data_folder.RECORDS / "Review"
                review.mkdir(parents=True, exist_ok=True)
                target = review / (key + ".asc")
                if not target.exists():
                    snapshot.replace(target)
                raise ValueError(f"{exc} Check Database/Records/Review/{target.name}") from exc

    def _store_snapshot(self, snapshot, key, size, progress, profiles=None):
        meta = identity(snapshot)
        if not 1 <= meta.wafer <= 25:
            raise ValueError("ASC: WNO must be between 1 and 25.")
        with self.connection(write=True) as db:
            existing = db.execute("SELECT id,lot,version FROM sources WHERE sha256=?", (key,)).fetchone()
            if existing:
                return {"duplicate": True, "lot": existing["lot"], "id": existing["id"], "version": existing["version"], "message": "ASC is already in the Database."}
            same_stage = db.execute("SELECT id FROM sources WHERE lot=? AND wafer=? AND step=? AND version=?",
                                    (meta.lot, meta.wafer, meta.step, meta.version)).fetchone()
            if same_stage:
                raise ValueError(f"Lot {lot_key(meta.lot)} / wafer #{meta.wafer:02} / STEP {meta.step} already has "
                                 f"source #{same_stage['id']} for {meta.version}. Choose the existing source in the database.")
            file_id = db.execute(
                "INSERT INTO sources(sha256,filename,lot,wafer,step,wt,version,size) VALUES(?,?,?,?,?,?,?,?)",
                (key, snapshot.name, meta.lot, meta.wafer, meta.step, meta.source_wt, meta.version, size),
            ).lastrowid
            flow = (profiles or {}).get(meta.version, {}).get("rows", ())
            count = self._collect(db, snapshot, meta, file_id, progress, flow)
            progress(f"Archiving original ASC · {meta.label}")
            with snapshot.open("rb") as source:
                for index, chunk in enumerate(iter(lambda: source.read(CHUNK_SIZE), b"")):
                    db.execute("INSERT INTO originals VALUES (?,?,?)", (file_id, index, pack_original(chunk)))
        return {"duplicate": False, "lot": meta.lot, "id": file_id, "version": meta.version,
                "message": f"Saved {lot_key(meta.lot)}#{meta.wafer:02} · {count:,} measurement records or BLK vectors."}

    @staticmethod
    def _collect(db, snapshot, meta, file_id, progress, flow=()):
        source = Source(snapshot)
        series = set()

        def save_readings(rows):
            for _, line, tno, x, y, kind, value, _, _ in rows:
                if kind == "PIN":
                    value = pack_pins(value)
                key = file_id, tno, kind, x, y
                cursor = db.execute("INSERT INTO readings VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
                                    (*key, line, value))
                if not cursor.rowcount:
                    stored = db.execute("SELECT value FROM readings WHERE source=? AND tno=? AND kind=? AND x=? AND y=?",
                                        key).fetchone()[0]
                    if kind == "PIN":
                        stored, value = unpack_pins(stored), unpack_pins(value)
                    if stored != value:
                        raise ValueError(f"{meta.label}:{line}: conflicting {kind} at TNO {tno}, X{x}, Y{y}.")
                series.add((tno, kind))

        def save_vector(chip, tno, line, values):
            packed = pack_vector(VECTOR.pack(*values))
            cursor = db.execute("INSERT INTO vectors VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING",
                                (file_id, tno, *chip, line, packed))
            if not cursor.rowcount:
                stored = db.execute("SELECT data FROM vectors WHERE source=? AND tno=? AND x=? AND y=?",
                                    (file_id, tno, *chip)).fetchone()[0]
                if raw_vector(stored) != raw_vector(packed):
                    raise ValueError(f"{meta.label}:{line}: conflicting FBC by BLK for TNO {tno}, chip {chip}.")
            series.add((tno, "FBC by BLK"))

        progress(f"Indexing pin voltages, CURRENT, FBC and Vmin · {meta.label}")
        read_source(source, file_id, None, db, progress, "1/1", sink=save_readings, flow=flow)
        phase = read_asc(meta, addresses=False, report=progress, fbc_sink=save_vector)
        if phase.fbc_error:
            raise ValueError(f"{meta.label}: " + " ".join(phase.issues[:3]))
        db.executemany("INSERT INTO series VALUES (?,?,?)", ((file_id, tno, kind) for tno, kind in series))
        return sum(db.execute(f"SELECT count(*) FROM {table} WHERE source=?", (file_id,)).fetchone()[0]
                   for table in ("readings", "vectors"))

    def compact(self, progress):
        if not self.path.is_file():
            raise ValueError("Load Raw Data before compacting the database.")
        before = self.path.stat().st_size
        scanned = 0
        progress("Compressing stored BLK measurements")
        with self.connection(write=True) as db:
            after_key = None
            while True:
                where = "WHERE (source,tno,x,y) > (?, ?, ?, ?)" if after_key else ""
                rows = db.execute("SELECT source,tno,x,y,data FROM vectors " + where +
                                  " ORDER BY source,tno,x,y LIMIT 256", after_key or ()).fetchall()
                if not rows:
                    break
                updates = []
                for source, tno, x, y, data in rows:
                    packed = pack_vector(raw_vector(data))
                    if len(packed) < len(data):
                        updates.append((packed, source, tno, x, y))
                db.executemany("UPDATE vectors SET data=? WHERE source=? AND tno=? AND x=? AND y=?", updates)
                after_key = tuple(rows[-1])[:4]
                scanned += len(rows)
                if scanned % 8192 == 0:
                    progress(f"Compressing stored BLK measurements · {scanned:,} checked")
            progress("Compressing pin voltages and original raw data")
            after_key = None
            while True:
                where = " AND (source,tno,x,y) > (?,?,?,?)" if after_key else ""
                rows = db.execute("SELECT source,tno,x,y,value FROM readings WHERE kind='PIN' AND typeof(value)='text'"
                                  + where + " ORDER BY source,tno,x,y LIMIT 256", after_key or ()).fetchall()
                if not rows:
                    break
                db.executemany("UPDATE readings SET value=? WHERE source=? AND tno=? AND kind='PIN' AND x=? AND y=?",
                               ((pack_pins(r[4]), *r[:4]) for r in rows if r[4].startswith("[")))
                after_key = tuple(rows[-1])[:4]
            key = (0, -1)
            while row := db.execute("SELECT source,part,data FROM originals WHERE (source,part)>(?,?) "
                                    "ORDER BY source,part LIMIT 1", key).fetchone():
                source, part, stored = row
                key = source, part
                if stored.startswith(b"\x1f\x8b"):
                    original = unpack_original(stored)
                    packed = pack_original(original)
                    if len(packed) < len(stored) and unpack_original(packed) == original:
                        db.execute("UPDATE originals SET data=? WHERE source=? AND part=?", (packed, source, part))
        progress("Reclaiming unused SQLite pages")
        with self.connection() as db:
            db.execute("VACUUM")
        return before, self.path.stat().st_size

    def output_folder(self, lot, kind, *parts):
        """Charts go to Output/Lot/category/item, other files to Output/Lot/kind."""
        if kind == "lot-chart":
            return self.charts.joinpath(lot_component(lot), *map(folder_name, parts))
        return self.charts / lot_component(lot) / OUTPUTS[kind]

    def register_output(self, lot, kind, path, wafers, version=None):
        self.register_outputs([(lot, kind, path, wafers, version)])

    def register_outputs(self, outputs):
        records = []
        for lot, kind, path, wafers, version in outputs:
            path = Path(path).resolve()
            relative = path.relative_to(self.output_folder(lot, kind).resolve())
            if not relative.parts or not path.is_file():
                raise ValueError("The output file is unavailable.")
            stored = Path(os.path.relpath(path, self.folder.resolve())).as_posix()
            records.append((lot_key(lot), kind, stored, json.dumps(sorted(set(wafers))), version))
        with self.connection(write=True) as db:
            # A name is used again after its file was deleted in Explorer.
            db.executemany("INSERT OR REPLACE INTO reports(lot_key,kind,path,wafers,version) VALUES(?,?,?,?,?)", records)

    def output_file(self, file_id):
        with self.connection() as db:
            row = db.execute("SELECT path FROM reports WHERE id=?", (int(file_id),)).fetchone()
        if row is None:
            raise ValueError("Choose a saved output file.")
        path = (self.folder / row["path"]).resolve()
        if not path.is_relative_to(self.folder.resolve()) or not path.is_file():
            raise ValueError("This output is no longer at its saved location.")
        return path

    def catalog(self, lot=None, *, key=None, keys=None, details_only=False):
        result = {"folder": str(self.folder), "lots": [], "sources": [], "series": [], "outputs": [], "versions": []}
        if not self.path.is_file():
            return result
        with self.connection() as db:
            schema = db.execute("PRAGMA user_version").fetchone()[0]
            has_reports = schema >= 2
            version_col = "version" if schema >= 3 else "NULL AS version"
            if not details_only:
                lots = defaultdict(lambda: {"files": 0, "wafers": set(), "outputs": 0})
                for row in db.execute("SELECT lot, wafer, version, count(*) AS files FROM sources GROUP BY lot, wafer, version"):
                    detail = lots[lot_key(row["lot"]), row["version"]]
                    detail["files"] += row["files"]
                    detail["wafers"].add(row["wafer"])
                result["versions"] = [row[0] for row in db.execute("SELECT DISTINCT version FROM sources ORDER BY version")]
                if has_reports:
                    for row in db.execute(f"SELECT lot_key, wafers, {version_col} FROM reports"):
                        detail = lots[row["lot_key"], row["version"]]
                        detail["wafers"].update(json.loads(row["wafers"]))
                        detail["outputs"] += 1
                order = sorted(lots, key=lambda pair: (pair[0], pair[1] is None, pair[1] or ""))
                result["lots"] = [{"lot": prefix, "version": version, "files": lots[prefix, version]["files"],
                                   "wafers": len(lots[prefix, version]["wafers"]), "outputs": lots[prefix, version]["outputs"]}
                                  for prefix, version in order]
            requested = [key] if key is not None else keys
            if lot is not None or requested:
                requested = list(dict.fromkeys(lot_key(item) for item in (requested or [lot])))
                marks = ",".join("?" for _ in requested)
                where = f"substr(upper(lot),1,6) IN ({marks})" if lot is None else "lot=?"
                params = requested if lot is None else [lot]
                result["sources"] = [dict(row) for row in db.execute(
                    "SELECT id,filename,lot,wafer,step,wt,version,size FROM sources WHERE " + where + " ORDER BY wafer,lot,step",
                    params,
                )]
                result["series"] = [dict(row) for row in db.execute(
                    "SELECT series.source, tno, kind FROM series JOIN sources ON sources.id=series.source WHERE "
                    + where + " ORDER BY tno,kind", params,
                )]
                label_source_wts(result["sources"])
                if has_reports:
                    result["outputs"] = [
                        {**dict(row), "wafers": json.loads(row["wafers"]), "name": Path(row["path"]).name,
                         "function": OUTPUTS[row["kind"]]}
                        for row in db.execute(f"SELECT id,lot_key,kind,path,wafers,{version_col} FROM reports "
                                              f"WHERE lot_key IN ({marks}) ORDER BY id DESC", requested)
                    ]
        return result

    def original_source(self, file_id):
        with self.connection() as db:
            row = db.execute("SELECT lot,wafer,step,filename,version,wt,sha256 FROM sources WHERE id=?", (int(file_id),)).fetchone()
            if row is None:
                raise ValueError("Choose an imported ASC source.")
            return dict(row)

    def export_original(self, file_id, path):
        draft = None
        try:
            with self.connection() as db:
                source = db.execute("SELECT size,sha256 FROM sources WHERE id=?", (int(file_id),)).fetchone()
                if source is None:
                    raise ValueError("Choose an imported ASC source.")
                rows = db.execute("SELECT part,data FROM originals WHERE source=? ORDER BY part", (int(file_id),))
                digest = hashlib.sha256()
                with NamedTemporaryFile(dir=path.parent, prefix=".studio-asc-", delete=False) as stream:
                    draft = Path(stream.name)
                    for index, row in enumerate(rows):
                        if row["part"] != index:
                            raise ValueError("Missing archived ASC segment.")
                        chunk = unpack_original(row["data"])
                        digest.update(chunk)
                        stream.write(chunk)
                    if stream.tell() != source["size"] or digest.hexdigest() != source["sha256"]:
                        raise ValueError("Archived ASC size or SHA-256 mismatch. Export cancelled.")
                draft.replace(path)
        finally:
            if draft is not None:
                draft.unlink(missing_ok=True)

    def wafer_map(self, query):
        source, tno, kind = int(query["source"]), int(query["tno"]), query["kind"]
        if kind not in UNITS:
            raise ValueError("Unsupported map measurement.")
        blk = None
        if kind == "PIN":
            blk = PIN_NAMES.index(query["pin"])
        if kind == "FBC by BLK":
            blk = int(query["blk"])
            if not 0 <= blk < BLKS:
                raise ValueError("Choose a BLK between 0 and 255.")
        with self.connection() as db:
            coords = db.execute("SELECT x,y FROM readings WHERE source=? UNION "
                                "SELECT x,y FROM vectors WHERE source=?", (source, source))
            chips = {(x, y): [x, y, None, "Missing"] for x, y in coords}
            if kind == "FBC by BLK":
                rows = db.execute("SELECT x,y,data FROM vectors WHERE source=? AND tno=?", (source, tno))
            else:
                rows = db.execute("SELECT x,y,value FROM readings WHERE source=? AND tno=? AND kind=?",
                                  (source, tno, kind))
            counts = Counter()
            for x, y, raw in rows:
                values, reason = observations(raw, kind, blk)
                value = values[0] if values else None
                chips[x, y] = [x, y, value, reason]
                counts.update(values)
        return {"chips": list(chips.values()), "unit": UNITS[kind],
                "stats": describe(counts) if counts else None}

    def _stamp(self):
        stat = self.path.stat()
        return stat.st_ino, stat.st_size, stat.st_mtime_ns

    def _layout(self, lot):
        """Every die of a Lot. All its wafers share this layout, whatever is selected."""
        stamp = self._stamp()
        with self._counts_lock:
            chips = self._layouts.get((stamp, lot))
        if chips is None:
            chips = set()
            with self.connection() as db:
                sources = [row["id"] for row in db.execute("SELECT id,lot FROM sources") if lot_key(row["lot"]) == lot]
                for source in sources:
                    chips.update((x, y) for x, y in db.execute(
                        "SELECT x,y FROM readings WHERE source=? UNION SELECT x,y FROM vectors WHERE source=?",
                        (source, source)))
            with self._counts_lock:
                self._layouts = {key: value for key, value in self._layouts.items() if key[0] == stamp}
                self._layouts[stamp, lot] = chips
        return chips

    def lot_zones(self, lots, config):
        return {lot: wafer_zones.assign(self._layout(lot), config) for lot in lots}

    def simulated_wafer(self, query):
        """The dies of the chosen Lots, or of the first Lot, as one empty wafer for drawing zones."""
        lots = sorted({lot_key(lot) for lot in query.get("lots") or ()})
        if not lots and self.path.is_file():
            with self.connection() as db:
                lots = sorted({lot_key(row["lot"]) for row in db.execute("SELECT DISTINCT lot FROM sources")})[:1]
        chips = set().union(*map(self._layout, lots))
        config = wafer_zones.settings(query.get("zones"))
        zones = wafer_zones.assign(chips, config) if config else {}
        return {"lots": lots, "names": list(wafer_zones.names(config)),
                "dies": [[x, y, zones.get((x, y))] for x, y in sorted(chips)]}

    def zones(self, query):
        config = wafer_zones.settings(query.get("zones"))
        if config is None:
            return {"names": [], "lots": {}}
        zones = self.lot_zones({lot_key(lot) for lot in query["lots"]}, config)
        return {"names": list(wafer_zones.names(config)),
                "lots": {lot: [[x, y, zone] for (x, y), zone in sorted(chips.items())] for lot, chips in zones.items()}}

    def analyze(self, query):
        key, tno, kind = query.get("key"), int(query["tno"]), query["kind"]
        if kind not in UNITS:
            raise ValueError("Choose a supported measurement.")
        wafer, step, blk = (int(query[key]) if query.get(key) not in ("", None) else None
                            for key in ("wafer", "step", "blk"))
        if kind == "PIN":
            if query.get("pin") not in PIN_NAMES:
                raise ValueError("Select a pin.")
            blk = PIN_NAMES.index(query["pin"])
        if kind == "FBC by BLK" and blk is not None and not 0 <= blk < BLKS:
            raise ValueError("Choose a BLK between 0 and 255.")
        table, column = ("vectors", "data") if kind == "FBC by BLK" else ("readings", "value")
        conditions = ["d.tno=?"]
        params = [tno]
        if "sources" in query:
            if not isinstance(query["sources"], list):
                raise ValueError("Choose sources for the Lot comparison.")
            ids = sorted({int(value) for value in query["sources"]})
            if not ids:
                return distributions({}, {}, kind)
            if wafer is None and step is None and query.get("wafers") is None and not query.get("version"):
                config = wafer_zones.settings(query.get("zones"))
                return distributions(*self._source_groups(ids, tno, kind, blk, config), kind, wafer_zones.names(config), lot_splits.namer(self.folder))
            conditions.append("s.id IN (SELECT value FROM json_each(?))")
            params.append(json.dumps(ids))
        else:
            conditions.append("substr(upper(s.lot),1,6)=?" if key is not None else "s.lot=?")
            params.append(lot_key(key) if key is not None else query["lot"])
        if query.get("wafers") is not None:
            if not isinstance(query["wafers"], list) or not query["wafers"]:
                return distributions({}, {}, kind)
            wafers = sorted({int(number) for number in query["wafers"]})
            if not all(1 <= number <= 25 for number in wafers):
                raise ValueError("Choose wafer IDs between 01 and 25.")
            conditions.append("s.wafer IN (" + ",".join("?" for _ in wafers) + ")")
            params.extend(wafers)
        for field, value in (("wafer", wafer), ("step", step), ("version", query.get("version") or None)):
            if value is not None:
                conditions.append(f"s.{field}=?")
                params.append(value)
        if table == "readings":
            conditions.append("d.kind=?")
            params.append(kind)
        filters = " AND ".join(conditions)
        with self.connection() as db:
            rows = db.execute(f"SELECT s.lot,s.version,s.wafer,s.step,s.wt,d.{column} AS observation "
                              f"FROM sources s JOIN {table} d ON d.source=s.id WHERE {filters}", params)
            groups, excluded = build_groups(rows, kind, blk)
        return distributions(groups, excluded, kind)

    def locate(self, query):
        """Chips whose reading equals one value: [source, x, y, BLK] for the first ones and the total count.

        side "above" or "below" takes the readings over the value, or up to it. The places then end with their reading,
        and wafers holds the count of every source.
        """
        tno, kind, value = int(query["tno"]), query["kind"], query["value"]
        side = query.get("side")
        if side not in (None, "above", "below"):
            raise ValueError("Choose above or below.")
        limit = min(20000 if side else 500, max(1, int(query.get("limit", 8))))
        if kind not in UNITS:
            raise ValueError("Choose a supported measurement.")
        if not isinstance(value, (int, float)):
            raise ValueError("Choose a reading.")
        vectors = kind == "FBC by BLK"
        blk = PIN_NAMES.index(query["pin"]) if kind == "PIN" else None
        if vectors and query.get("blk") not in ("", None):
            blk = int(query["blk"])
            if not 0 <= blk < BLKS:
                raise ValueError("Choose a BLK between 0 and 255.")
        table, column = ("vectors", "data") if vectors else ("readings", "value")
        conditions, params = "", [json.dumps([int(number) for number in query["sources"]]), tno]
        if not vectors:
            conditions += " AND d.kind=?"
            params.append(kind)
            if kind != "PIN":
                conditions += " AND d.value" + {None: "=", "above": ">", "below": "<="}[side] + "?"
                params.append(value)
        total, places, wafers = 0, [], Counter()
        matches = {None: lambda found: found == value, "above": lambda found: found > value, "below": lambda found: found <= value}[side]
        config, zone, zones = wafer_zones.settings(query.get("zones")), query.get("zone"), {}
        with self.connection() as db:
            for source, lot, x, y, raw in db.execute(
                    f"SELECT d.source,s.lot,d.x,d.y,d.{column} FROM sources s JOIN {table} d ON d.source=s.id "
                    f"WHERE s.id IN (SELECT value FROM json_each(?)) AND d.tno=?{conditions} "
                    "ORDER BY s.lot,s.wafer,s.step,s.id,d.y,d.x", params):
                if config is not None and zone is not None:
                    lot = lot_key(lot)
                    if lot not in zones:
                        zones.update(self.lot_zones([lot], config))
                    if zones[lot][x, y] != int(zone):
                        continue
                values, _ = observations(raw, kind, blk)
                hits = [(i, found) for i, found in enumerate(values) if matches(found)]
                total += len(hits)
                wafers[source] += len(hits)
                if len(places) < limit:
                    places += [[source, x, y, (i if blk is None else blk) if vectors else None, *([found] if side else [])] for i, found in hits]
        return {"total": total, "places": places[:limit], **({"wafers": dict(wafers)} if side else {})}

    def sweep(self, query):
        """The readings of several tests, one box per test for every Lot (lot) and for every wafer run (wafer)."""
        kind, ids = query["kind"], sorted({int(value) for value in query["sources"]})
        tnos = list(dict.fromkeys(int(tno) for tno in query["tnos"]))
        if kind not in ("CURRENT", "FBC") or not 0 < len(tnos) <= 64:
            raise ValueError("Choose the tests of one sweep.")
        name, excluded, result = lot_splits.namer(self.folder), Counter(), {"lot": [], "wafer": []}
        for tno in tnos:
            groups, left_out = self._source_groups(ids, tno, kind, None)
            excluded.update(left_out)
            pooled = {"lot": defaultdict(Counter), "wafer": defaultdict(Counter)}
            for (lot, version, wafer, step, wt, _), counts in groups.items():
                if counts:
                    lot = name(lot, version, wafer)
                    pooled["lot"][lot, version, None, None, None].update(counts)
                    pooled["wafer"][lot, version, wafer, step, wt].update(counts)
            for by, sets in pooled.items():
                result[by] += [({"tno": tno, **dict(zip(("lot", "version", "wafer", "step", "wt"), key)), **describe(counts)}, counts)
                               for key, counts in sorted(sets.items(), key=lambda item: tuple(value or 0 if i > 1 else value for i, value in enumerate(item[0])))]
        # Without points the chart draws the outliers only, as it does for one test.
        few = sum(box["n"] for box, _ in result["lot"]) <= SWEEP_POINTS
        return {"unit": UNITS[kind], "kind": kind, "excluded": dict(excluded),
                **{by: [box | ({"points": sorted(counts.items())} if few else {}) for box, counts in boxes] for by, boxes in result.items()}}

    def _source_groups(self, ids, tno, kind, blk, config=None):
        stamp = self._stamp()
        groups = defaultdict(Counter)
        excluded = Counter()

        def add(entry):
            for key, counts in entry[0].items():
                groups[key].update(counts)
            excluded.update(entry[1])

        missing = []
        scope = (tno, kind, blk, config)
        with self._counts_lock:
            if self._counts_stamp != stamp:
                self._counts.clear()
                self._counts_stamp = stamp
            for number in ids:
                key = (number, scope)
                if key in self._counts:
                    add(self._counts[key])
                    self._counts.move_to_end(key)
                else:
                    missing.append(number)
        if missing:
            vectors = kind == "FBC by BLK"
            table, column = ("vectors", "data") if vectors else ("readings", "value")
            kind_filter = "" if vectors else " AND d.kind=?"
            params = [json.dumps(missing), tno] if vectors else [json.dumps(missing), tno, kind]
            loaded = {}
            zones = None
            if config is not None:
                with self.connection() as db:
                    lots = {lot_key(lot) for lot, in db.execute(
                        "SELECT lot FROM sources WHERE id IN (SELECT value FROM json_each(?))", (json.dumps(missing),))}
                zones = self.lot_zones(lots, config)
            with self.connection() as db:
                rows = db.execute(f"SELECT s.id,s.lot,s.version,s.wafer,s.step,s.wt,d.x,d.y,d.{column} AS observation "
                                  f"FROM sources s JOIN {table} d ON d.source=s.id "
                                  f"WHERE s.id IN (SELECT value FROM json_each(?)) AND d.tno=?{kind_filter} ORDER BY s.id",
                                  params)
                for number, readings in groupby(rows, lambda row: row["id"]):
                    loaded[number] = entry = build_groups(readings, kind, blk, zones)
                    add(entry)
            with self._counts_lock:
                if self._counts_stamp == stamp:
                    for number in missing:
                        entry = loaded.get(number, ({}, Counter()))
                        if sum(len(counts) for counts in entry[0].values()) <= 4096:
                            self._counts[number, scope] = entry
                            self._counts.move_to_end((number, scope))
                    while len(self._counts) > 96:
                        self._counts.popitem(last=False)
        return groups, excluded


def pack_original(chunk):
    legacy = gzip.compress(chunk, 6, mtime=0)
    if len(chunk) < 4096:
        return legacy
    return min(legacy, lzma.compress(chunk, preset=1), key=len)


def unpack_original(data):
    if data.startswith(b"\xfd7zXZ\x00"):
        return lzma.decompress(data)
    return gzip.decompress(data)


def pack_pins(value):
    packed = zlib.compress(value.encode("utf-8"))
    return packed if len(packed) < len(value) else value


def unpack_pins(value):
    return zlib.decompress(value).decode("utf-8") if isinstance(value, bytes) else value


def pack_address(blk, wl, bl, io):
    """read_asc guarantees BLK 0-255, WL 0-1023, BL 0-15 and IO 0-15."""
    return blk << 18 | wl << 8 | bl << 4 | io


def unpack_address(value):
    return value >> 18, value >> 8 & 1023, value >> 4 & 15, value & 15


def pack_vector(data):
    packed = zlib.compress(data, level=6)
    return packed if len(packed) < VECTOR.size else data


def raw_vector(data):
    return data if len(data) == VECTOR.size else zlib.decompress(data)


def label_source_wts(sources):
    """Fill in missing WT labels when archive STEP order is unambiguous."""
    groups = defaultdict(list)
    for row in sources:
        groups[row["lot"], row["wafer"], row["version"]].append(row)
    for group in groups.values():
        ordered = sorted(group, key=lambda row: row["step"])
        if len(ordered) <= 3 and all(row["wt"] in (None, i) for i, row in enumerate(ordered, 1)):
            for i, row in enumerate(ordered, 1):
                row["wt"] = i


def observations(value, kind, blk):
    if kind == "PIN":
        value = unpack_pins(value)
        if not value.startswith("["):
            return (), value
        value = json.loads(value)[blk]
    if kind == "FBC by BLK":
        data = raw_vector(value)
        return (VECTOR.unpack(data) if blk is None else BLK_COUNT.unpack_from(data, blk * BLK_COUNT.size)), None
    if value == OVER_RANGE:
        return (), "Overrange"
    if kind == "VMIN" and value == 99.99:
        return (), "Pass code"
    if not isinstance(value, (int, float)) or not math.isfinite(value) or kind == "VMIN" and value == -99.99:
        return (), "Unavailable"
    return (value,), None


def build_groups(rows, kind, blk, zones=None):
    groups = {}
    excluded = Counter()
    for row in rows:
        zone = None if zones is None else zones[lot_key(row["lot"])][row["x"], row["y"]]
        key = (row["lot"], row["version"], row["wafer"], row["step"], row["wt"], zone)
        group = groups.setdefault(key, Counter())
        values, reason = observations(row["observation"], kind, blk)
        if reason is not None:
            excluded[reason] += 1
        else:
            group.update(values)
    return groups, excluded


def describe(counts):
    values = sorted(counts)
    ordered = list(accumulate(counts[value] for value in values))
    n = ordered[-1]

    def percentile(p):
        pos = (n - 1) * p
        lo, hi = math.floor(pos), math.ceil(pos)
        a, b = values[bisect_right(ordered, lo)], values[bisect_right(ordered, hi)]
        return a + (b - a) * (pos - lo)

    low, high = values[0], values[-1]
    q1, median, q3, p95 = (percentile(p) for p in (0.25, 0.5, 0.75, 0.95))
    mean = math.fsum(value * (counts[value] / n) for value in values)
    # hypot-style scaling avoids squaring a large numeric ASC value.
    spread = max(abs(low - mean), abs(high - mean))
    sd = spread * math.sqrt(math.fsum(((value - mean) / spread) ** 2 * (counts[value] / (n - 1))
                                      for value in values)) if n > 1 and spread else 0
    iqr = q3 - q1
    lower, upper = q1 - 1.5 * iqr, q3 + 1.5 * iqr
    inside = [value for value in values if lower <= value <= upper]
    outliers = [(value, counts[value]) for value in values if value < lower or value > upper]
    return {"n": n, "min": low, "max": high, "q1": q1, "median": median, "q3": q3, "p95": p95,
            "mean": mean, "sd": sd, "low": inside[0], "high": inside[-1],
            "outliers": sum(count for _, count in outliers), "markers_reduced": len(outliers) > 100,
            "markers": outliers if len(outliers) <= 100 else outliers[:50] + outliers[-50:]}


def histogram(counts, stats, kind, common=None):
    low, high, n = stats["min"], stats["max"], stats["n"]
    if common is not None and common["exact"]:
        return {"bins": [{**bin_, "count": counts[bin_["x"]]} for bin_ in common["bins"]], "exact": True}
    if common is None and (low == high or kind != "CURRENT" and len(counts) <= 24):
        return {"bins": [{"x": value, "count": count} for value, count in sorted(counts.items())], "exact": True}
    if common is not None:
        edges = [bin_["left"] for bin_ in common["bins"]] + [common["bins"][-1]["right"]]
        low, high = edges[0], edges[-1]
    else:
        width = 2 * (stats["q3"] - stats["q1"]) / n ** (1 / 3)
        ideal = (high - low) / width if width else math.sqrt(n)
        size = max(5, min(40, math.ceil(min(40, ideal))))
        edges = [low + (high - low) * i / size for i in range(size)] + [high]
    size = len(edges) - 1
    frequencies = [0] * size
    for value, count in counts.items():
        frequencies[min(size - 1, bisect_right(edges, value) - 1)] += count
    bins = [{"left": edges[i], "right": edges[i + 1], "count": count} for i, count in enumerate(frequencies)]
    curve = []
    if kind == "CURRENT" and n >= 8 and len(counts) >= 4 and stats["sd"] > 0:
        width = (high - low) / size
        for i in range(121):
            x = low + (high - low) * i / 120
            z = (x - stats["mean"]) / stats["sd"]
            expected = math.exp(-0.5 * (z * z)) / math.sqrt(2 * math.pi) * (width / stats["sd"]) * n
            curve.append((x, expected))
    return {"bins": bins, "exact": False, "curve": curve}


def cumulative_distribution(counts, n):
    cumulative = 0
    points = []
    ordered = sorted(counts.items())
    # Retained points use their exact cumulative probability.
    stride = max(1, math.ceil(len(ordered) / 1400))
    for index, (value, count) in enumerate(ordered):
        cumulative += count
        if index % stride == 0 or index == len(ordered) - 1:
            points.append((value, cumulative / n))
    return {"ecdf": points, "ecdf_reduced": stride > 1, **sigma_distribution(ordered, n)}


def beyond_sigma(counts, stats):
    """Readings below and above mean ± 1σ to ± 6σ in steps of 0.5: [sigma, below, above]."""
    rows = []
    for half in range(2, 13):
        reach = half / 2 * stats["sd"]
        low, high = stats["mean"] - reach, stats["mean"] + reach
        # Equal readings have no spread, and rounding of their mean must not count them as outside.
        rows.append([half / 2, sum(count for value, count in counts.items() if reach and value < low),
                     sum(count for value, count in counts.items() if reach and value > high)])
    return rows


def sigma_distribution(ordered, n):
    """Sigma of each value on a normal probability plot: the middle rank of its readings, (rank - 0.5) / n."""
    normal, points, below = NormalDist(), [], 0
    for value, count in ordered:
        points.append((value, normal.inv_cdf((below + count / 2) / n), count))
        below += count
    # Close neighbors are thinned in the crowded middle. The spread tails keep every value.
    gap = (points[-1][1] - points[0][1]) / 1200 if len(points) > 1400 else 0
    kept = points[:1]
    for point in points[1:]:
        if point[1] - kept[-1][1] >= gap or point is points[-1]:
            kept.append(point)
    return {"sigma": kept, "sigma_reduced": len(kept) < len(points)}


def distributions(groups, excluded, kind, zones=(), name=lambda lot, version, wafer: lot_key(lot)):
    """name gives the Lot ID of a wafer, which decides the wafers pooled together."""
    pooled = Counter()
    by_lot = defaultdict(Counter)
    boxes, wafers = [], []
    identities = {(name(lot, version, wafer), version) for (lot, version, wafer, *_), counts in groups.items() if counts}
    compare = len(identities) > 1 or bool(zones)
    def wafer_order(entry):
        lot, version, wafer, step, _, zone = entry[0]
        return wafer, name(lot, version, wafer), version, step, lot, zone or 0

    for (lot, version, wafer, step, wt, zone), counts in sorted(groups.items(), key=wafer_order):
        if counts:
            key = name(lot, version, wafer)
            pooled.update(counts)
            if compare:
                # Zones pool the same area of every selected wafer.
                by_lot[(None, None, zone) if zones else (key, version, None)].update(counts)
            boxes.append({"lot": key, "source_lot": lot, "version": version,
                          "wafer": wafer, "step": step, "wt": wt, **describe(counts)})
            if zones:
                boxes[-1]["zone"] = zone
            if sum(counts.values()) <= POINT_LIMIT:
                boxes[-1]["points"] = sorted(counts.items())
            if not zones:  # The curves of every wafer, in the order of the groups.
                own = boxes[-1]
                wafers.append({**{key: own[key] for key in ("lot", "version", "wafer", "n", "q1", "q3", "mean", "sd")},
                               "beyond": beyond_sigma(counts, own), **cumulative_distribution(counts, own["n"])})
    result = {"unit": UNITS[kind], "kind": kind, "excluded": dict(excluded), "groups": boxes}
    if zones:
        result["zones"] = list(zones)
    if not pooled:
        return result
    if not zones:
        result["wafers"] = wafers
    stats = describe(pooled)
    bins = histogram(pooled, stats, kind)
    batches = []
    for (lot, version, zone), counts in sorted(by_lot.items(), key=lambda entry: entry[0][2] or 0):
        batch_stats = describe(counts)
        batches.append({"lot": lot, "version": version, "n": batch_stats["n"],
                        **{key: batch_stats[key] for key in ("q1", "q3", "mean", "sd")},
                        **({"zone": zone, **{key: batch_stats[key] for key in ("min", "max", "median", "outliers")}} if zones else {}),
                        "beyond": beyond_sigma(counts, batch_stats),
                        "histogram": histogram(counts, batch_stats, kind, common=bins),
                        **cumulative_distribution(counts, batch_stats["n"])})
    return {**result, "stats": stats, "histogram": bins, "batches": batches, "beyond": beyond_sigma(pooled, stats),
            **cumulative_distribution(pooled, stats["n"])}
