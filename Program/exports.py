"""File naming shared by the report writers."""
import re


def output_path(folder, stem, extension):
    stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", stem).strip(". ")
    candidate = folder / f"{stem}.{extension}"
    number = 1
    while candidate.exists():
        candidate = folder / f"{stem}_{number:03}.{extension}"
        number += 1
    return candidate
