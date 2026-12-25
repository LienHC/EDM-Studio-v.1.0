"""Package the committed runtime files for Windows and macOS, without documents and tests."""
from pathlib import Path
import re
import subprocess


def main():
    root = Path(__file__).resolve().parent.parent
    version = (root / "VERSION").read_text(encoding="utf-8").strip()
    if not re.fullmatch(r"[0-9]+\.[0-9]+(?:\.[0-9]+)?", version):
        raise SystemExit("VERSION must use X.Y or X.Y.Z.")
    name = f"EDM Studio v{version}"
    folder = root.parent / "Download"
    folder.mkdir(exist_ok=True)
    destination = folder / f"EDM-Studio-v{version}.zip"
    if destination.exists():
        raise SystemExit(f"{destination.name} exists. Raise VERSION, a published ZIP is never replaced.")
    draft = destination.with_suffix(".zip.tmp")
    # Only what the program needs to run, with its built-in examples and the user guide.
    # The picture manual is a separate file of the Release.
    # The top folder shows the start file and Program. Database is made at the first start.
    files = (
        "requirements.txt", "VERSION", "defaults.json", "docs/user-guide.md",
        "app.py", "chart_tables.py", "data_folder.py", "correlation_workspace.py", "split_model.py", "split_overview.py", "split_readings.py", "engine.py", "fail_logic.py", "fail_chain.py", "fail_tree.py", "ppt_book.py", "wafer_report.py", "excel_book.py", "exports.py", "fbm_workspace.py", "fbm_changes.py", "lot_database.py", "lot_splits.py", "measurement.py", "measurement_report.py",
        "raw_audit.py", "similar_wafers.py", "split_compare.py", "split_table.py", "text_display.py", "vmin_excel.py", "vmin_workspace.py", "wafer_zones.py", "week_one.py",
        "workbook_settings.py", "yield_table.py",
        "web/index.html", "web/style.css", "web/yield.css", "web/vmin.css", "web/split.css", "web/tree.css", "web/theme.css", "web/theme.json", "web/theme.js", "web/guide-zh.js", "web/guide.js", "web/studio.ico",
        "web/app.js", "web/lot.js", "web/yield.js", "web/vmin.js", "web/fbm.js", "web/correlation.js", "web/split.js", "web/chain.js", "web/tree.js", "web/report.js", "web/recipe-tree.js", "web/analysis.js",
        "examples/measurement/General_TNO_Ver.EA.xlsx",
        "examples/measurement/Integrated_01.asc", "examples/measurement/Integrated_02.asc",
        "examples/measurement/01.asc", "examples/measurement/01_step30.asc",
        "examples/measurement/25.asc", "examples/measurement/lotB.asc",
        "examples/week1/wafer_plan.csv", "examples/week1/Function.csv",
        "examples/week1/FAX000/W01_WT1.asc", "examples/week1/FAX000/W01_WT2.asc", "examples/week1/FAX000/W03_WT1.asc",
    )
    try:
        subprocess.run(
            ["git", "archive", "--format=zip", f"--prefix={name}/", f"--output={draft}", "HEAD", "--", "EDM Studio.cmd", "EDM Studio.command", *("Program/" + file for file in files)],
            cwd=root.parent, check=True,
        )
        draft.replace(destination)
    finally:
        draft.unlink(missing_ok=True)
    print(destination)


if __name__ == "__main__":
    main()
