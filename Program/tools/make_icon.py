"""Draw web/studio.ico and the logo in web/index.html: a glass wafer with one lit die. Needs Playwright with Edge, and Pillow."""
from io import BytesIO
from math import copysign, cos, pi, sin
from pathlib import Path
import re

from PIL import Image
from playwright.sync_api import sync_playwright

SIZES = (16, 20, 24, 32, 40, 48, 64, 128, 256)


def tile(radius):
    """A square with continuous corners (superellipse) around the middle of a 256 px drawing."""
    points = []
    for step in range(200):
        x, y = cos(2 * pi * step / 200), sin(2 * pi * step / 200)
        points.append(f"{128 + radius * copysign(abs(x) ** .4, x):.1f} {128 + radius * copysign(abs(y) ** .4, y):.1f}")
    return "M" + "L".join(points) + "Z"


def drawing(size):
    # Small icons have fewer, larger dies and no fine edges.
    grid, pitch, die, wafer = (3, 53, 43, 108) if size <= 24 else (5, 36, 29, 106) if size <= 48 else (5, 31, 25, 92)
    lit = (0, 2) if grid == 3 else (1, 3)
    middle = (grid - 1) / 2
    dies = []
    for row in range(grid):
        for column in range(grid):
            if grid > 3 and abs(row - middle) == abs(column - middle) == middle:
                continue
            fill = 'fill="url(#logo-lit)"' if (row, column) == lit else f'fill="#fff" fill-opacity="{.97 - .45 * (row + column) / (2 * grid - 2):.2f}"'
            dies.append(f'<rect x="{128 + (column - middle) * pitch - die / 2:g}" y="{128 + (row - middle) * pitch - die / 2:g}" '
                        f'width="{die}" height="{die}" rx="{die * .3:g}" {fill} style="--n:{row + column}"/>')
    lift = ' filter="url(#logo-lift)"' if size > 48 else ''
    ground = tile(126 if size <= 48 else 124)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 256 256" aria-hidden="true"><defs>'
            '<linearGradient id="logo-ground" x1=".2" y1="0" x2=".8" y2="1"><stop stop-color="#6fd6ff"/><stop offset=".52" stop-color="#2f7bff"/><stop offset="1" stop-color="#4a35e0"/></linearGradient>'
            '<radialGradient id="logo-light" cx=".3" cy=".05" r=".8"><stop stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>'
            '<linearGradient id="logo-glass" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".38"/><stop offset="1" stop-color="#fff" stop-opacity=".12"/></linearGradient>'
            '<linearGradient id="logo-edge" x1=".15" y1="0" x2=".85" y2="1"><stop stop-color="#fff" stop-opacity=".95"/><stop offset=".4" stop-color="#fff" stop-opacity=".18"/>'
            '<stop offset=".62" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity=".7"/></linearGradient>'
            '<linearGradient id="logo-lit" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffd36a"/><stop offset="1" stop-color="#ff9a2e"/></linearGradient>'
            '<filter id="logo-lift" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="7" stdDeviation="9" flood-color="#0a1560" flood-opacity=".34"/></filter></defs>'
            f'<path d="{ground}" fill="url(#logo-ground)"/><path d="{ground}" fill="url(#logo-light)"/>'
            + (f'<path d="{tile(122.6)}" fill="none" stroke="url(#logo-edge)" stroke-width="2.6"/>' if size > 48 else '')
            + f'<circle cx="128" cy="128" r="{wafer}" fill="url(#logo-glass)"{lift}/>'
            f'<circle cx="128" cy="128" r="{wafer - 2}" fill="none" stroke="url(#logo-edge)" stroke-width="{3.4 if size > 48 else 6}"/>'
            f'<g>{"".join(dies)}</g></svg>')


def main():
    images = []
    with sync_playwright() as play:
        browser = play.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width": 256, "height": 256})
        for size in SIZES:
            page.set_content(f"<style>body{{margin:0}}svg{{display:block}}</style>{drawing(size)}")
            png = page.locator("svg").screenshot(omit_background=True)
            images.append(Image.open(BytesIO(png)).convert("RGBA"))
        browser.close()
    web = Path(__file__).resolve().parent.parent / "web"
    page = web / "index.html"
    text = page.read_text(encoding="utf-8")
    logo = drawing(36).replace('xmlns="http://www.w3.org/2000/svg" ', "")
    page.write_text(re.sub(r'(aria-label="EDM Studio">\s*)<svg.*?</svg>', lambda found: found[1] + logo, text, count=1, flags=re.S), encoding="utf-8", newline="\n")
    target = web / "studio.ico"
    images[-1].save(target, format="ICO", sizes=[(n, n) for n in SIZES], append_images=images[:-1], bitmap_format="bmp")
    print(target, target.stat().st_size)


if __name__ == "__main__":
    main()
