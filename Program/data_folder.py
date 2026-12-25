"""The Database folder holds everything that belongs to the user, so a new Studio version needs only this folder.

Database/lot.sqlite3   Lots, wafers and the original ASC files
Database/TNO_Flows     Test Flows
Database/Settings      choices of the pages, split tables, zones, rules and changes by hand
Database/Output        charts, tables and reports, by Lot
Database/Records       refused ASC files and the Flows that were used
Database/Cache         can be deleted at any time

Earlier versions kept the same files in Lot_Data, Chart_Output and beside the program. arrange() moves them here.
It only moves and never replaces or deletes a file, and it can run again after it was stopped.
"""
from contextlib import closing
import os
from pathlib import Path
import sqlite3

NAME = "Database"
SETTINGS, OUTPUT, RECORDS, CACHE = "Settings", "Output", "Records", "Cache"
OLD_DATA, OLD_CHARTS, OLD_SETTINGS, OLD_FLOWS = "Lot_Data", "Chart_Output", "settings.local.json", "TNO_Flows"
LOT_OUTPUTS = {"Wafer_Measurement", "Full_Analysis", "Fail_Address", "Fail_BLK", "Cat_Map", "Wafer_Maps_PPT", "Batch_Export",
               "WR_Correlation", "Pattern_Details", "Charts", "LOT_Charts", "Raw_ASC"}


def has_lots(folder):
    """Whether a data folder holds imported Lots. A database that cannot be read counts, so it is never set aside."""
    path = folder / "lot.sqlite3"
    if not path.is_file() or not path.stat().st_size:
        return False
    try:
        with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=5)) as db:
            return db.execute("SELECT 1 FROM sources LIMIT 1").fetchone() is not None
    except sqlite3.Error:
        return True


def free_name(path):
    number, first = 0, path
    while path.exists():
        number += 1
        path = first.with_name(f"{first.stem}_{number:03}{first.suffix}")
    return path


def move(source, target, moved, left):
    """Move a file or folder. Folders are joined, and a file whose name is taken gets a number."""
    if source.is_dir() and target.is_dir():
        for child in list(source.iterdir()):
            move(child, target / child.name, moved, left)
        try:
            source.rmdir()
        except OSError:
            pass  # A file inside is open. The next start tries again.
        return
    target = free_name(target)
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        source.rename(target)
    except OSError:
        if source.is_dir():  # One open file blocks the whole folder, so the others move on their own.
            target.mkdir(parents=True, exist_ok=True)
            move(source, target, moved, left)
        else:
            left.append(source)
        return
    moved[source] = target


def take_over(root, folder):
    """Make Lot_Data the Database. Returns what to tell the user when both hold Lots."""
    old = root / OLD_DATA
    if not old.is_dir():
        return ""
    if has_lots(folder):
        return (f"{OLD_DATA} was left as it is, because {NAME} already holds Lots. To use the Lots of {OLD_DATA}, "
                f"close EDM Studio, move {NAME} to another place and start again.")
    spare = None
    try:
        if folder.exists():  # Only what the first start of a new version made.
            spare = free_name(root / (NAME + "_before"))
            folder.rename(spare)
        old.rename(folder)
    except OSError as exc:
        if spare and spare.exists() and not folder.exists():
            spare.rename(folder)
        raise OSError(f"{OLD_DATA} could not be renamed to {NAME}. Close every EDM Studio window and every file of this folder, "
                      "then start again. Nothing was changed.") from exc
    return ""


def update_paths(folder, moved):
    """The Lot database lists the saved files with their places."""
    path = folder / "lot.sqlite3"
    if not path.is_file():
        return
    with closing(sqlite3.connect(path, timeout=15)) as db, db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='reports'").fetchone():
            return
        for number, text in db.execute("SELECT id,path FROM reports WHERE path NOT LIKE ?", (OUTPUT + "/%",)).fetchall():
            old = Path(os.path.abspath(folder / text))
            new = next((moved[place] / old.relative_to(place) for place in (old, *old.parents) if place in moved), None)
            if new is None:  # Moved at an earlier start that was stopped.
                new = folder / OUTPUT / text.removeprefix(f"../{OLD_CHARTS}/")
                if not new.is_file():
                    continue
            db.execute("UPDATE OR IGNORE reports SET path=? WHERE id=?", (Path(os.path.relpath(new, folder)).as_posix(), number))


def arrange(root):
    """Bring the files of an earlier version into Database. Returns a text for the user, or nothing."""
    root = Path(os.path.abspath(root))
    folder, moved, left = root / NAME, {}, []
    text = take_over(root, folder)
    folder.mkdir(exist_ok=True)
    for spare in root.glob(NAME + "_before*"):
        move(spare, folder / RECORDS / spare.name, moved, left)
    for item in list(folder.iterdir()):
        name = item.name
        if item.is_file():
            place = SETTINGS if item.suffix.lower() == ".json" else CACHE if name.startswith("vmin_cache.sqlite3") else None
        elif name in ("Review", "Flow_History"):
            place = RECORDS
        elif name in ("Weekly", "Address_Dedup") or any((item / kind).is_dir() for kind in LOT_OUTPUTS):
            place = OUTPUT
        else:
            place = None
        if place:
            move(item, folder / place / name, moved, left)
    if not text:  # The files beside a Lot_Data that stays belong to it.
        for name, target in ((OLD_CHARTS, folder / OUTPUT), (OLD_SETTINGS, folder / SETTINGS / "settings.json"),
                             (OLD_FLOWS, folder / RECORDS / "Old_TNO_Flows")):
            if (root / name).exists():
                move(root / name, target, moved, left)
    update_paths(folder, moved)
    if left:
        text = "\n\n".join(filter(None, (text, "These files are open and stay in their old place. Close them and start EDM Studio again:\n"
                                         + "\n".join(str(path.relative_to(root)) for path in left[:8]))))
    return text
