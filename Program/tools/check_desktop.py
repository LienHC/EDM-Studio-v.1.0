"""Open the real window on Windows or macOS and use it: python tools/check_desktop.py [folder for screenshots]

Only the synthetic examples and a new empty data folder are used, so the Database of the user is never touched.
It takes about a minute. Leave the keyboard and mouse alone, because it types into the window.
"""
from pathlib import Path
from shutil import which
import struct
import subprocess
import sys
from tempfile import mkdtemp
from threading import Event, Thread
import time
import traceback
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app
import data_folder

MAC = sys.platform == "darwin"
ROOT = Path(mkdtemp(prefix="edm-studio-check-")).resolve()
SHOTS = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else None
app.ROOT = ROOT
app.LOT_DB = app.LotDatabase(ROOT / data_folder.NAME)
app.PROFILES = app.LOT_DB.folder / data_folder.SETTINGS / "settings.json"
app.OLD_FLOW_FOLDER = app.LOT_DB.folder / data_folder.RECORDS / "Old_TNO_Flows"
app.flow_folder().mkdir(parents=True)
WINDOWS, ANSWERS, FAILED = [], {}, []
FLOW = """TNO,Item Name,Voltage
105,Open,0
106,Short,0
701,Input Leak,1
702,ISB VDDC,0.9
704,FCNTD demo,0.9
705,VMIN demo,
"""
(app.flow_folder() / "Ver.EA.csv").write_text(FLOW, encoding="utf-8")


class CheckAPI(app.DesktopAPI):
    """The page answers over the same bridge the program uses."""
    def __init__(self):
        super().__init__()
        WINDOWS.append(self)

    def request(self, action, data=None):
        if action == "check-answer":
            ANSWERS[data["id"]][1].append(data)
            ANSWERS[data["id"]][0].set()
            return {}
        return super().request(action, data)


app.DesktopAPI = CheckAPI


def page(code, seconds=30):
    """Run JavaScript in the window and return its value. The answer comes over the bridge, so that is checked too."""
    number = len(ANSWERS)
    done, answer = ANSWERS[number] = (Event(), [])
    WINDOWS[0]._window.run_js(
        f"(async()=>{{let value,error;try{{value=await(async()=>{{{code}}})();}}catch(e){{error=String(e);}}"
        f"await window.pywebview.api.request('check-answer',{{id:{number},value:value??null,error:error??null}});}})();0")
    if not done.wait(seconds):
        raise TimeoutError("The page did not answer.")
    if answer[0]["error"]:
        raise RuntimeError(answer[0]["error"])
    return answer[0]["value"]


def until(code, seconds=30):
    end = time.monotonic() + seconds
    while not (value := page("return " + code)):
        if time.monotonic() > end:
            raise TimeoutError(code)
        time.sleep(.2)
    return value


def check(name, good, detail=""):
    print(("ok    " if good else "FAIL  ") + name + (f"  {detail}" if detail else ""), flush=True)
    if not good:
        FAILED.append(name)


def shot(name):
    if SHOTS and which("screencapture"):
        SHOTS.mkdir(parents=True, exist_ok=True)
        subprocess.run(["screencapture", "-x", "-t", "jpg", str(SHOTS / f"{name}.jpg")], check=False)


def colors(path):
    """How many different lines of pixels a PNG has. An empty drawing has one."""
    data, at, packed = path.read_bytes(), 8, b""
    width, height, depth, kind = struct.unpack(">IIBB", data[16:26])
    while at < len(data):
        size, name = struct.unpack(">I4s", data[at:at + 8])
        if name == b"IDAT":
            packed += data[at + 8:at + 8 + size]
        at += size + 12
    raw, line = zlib.decompress(packed), 1 + width * {2: 3, 6: 4, 0: 1, 4: 2}[kind] * depth // 8
    return width, height, len({raw[i * line:(i + 1) * line] for i in range(height)})


def on_main(work):
    """AppKit may only be used on the main thread."""
    from PyObjCTools import AppHelper
    done, result = Event(), []

    def run():
        try:
            result.append(work())
        finally:
            done.set()
    AppHelper.callAfter(run)
    if not done.wait(20) or not result:
        raise RuntimeError("The window did not respond.")
    return result[0]


def press(key, code):
    """Command and a key, as the keyboard sends it."""
    import AppKit

    def send():
        window = WINDOWS[0]._window.native
        AppKit.NSApp.activateIgnoringOtherApps_(True)
        window.makeKeyAndOrderFront_(None)
        for kind in (AppKit.NSEventTypeKeyDown, AppKit.NSEventTypeKeyUp):
            AppKit.NSApp.sendEvent_(AppKit.NSEvent.keyEventWithType_location_modifierFlags_timestamp_windowNumber_context_characters_charactersIgnoringModifiers_isARepeat_keyCode_(
                kind, (0, 0), AppKit.NSEventModifierFlagCommand, AppKit.NSProcessInfo.processInfo().systemUptime(), window.windowNumber(), None, key, key, False, code))
        return True
    on_main(send)
    time.sleep(.5)


def check_mac():
    import AppKit
    check("The menu bar has the name of the program",
          on_main(lambda: str(AppKit.NSBundle.mainBundle().infoDictionary()["CFBundleName"])) == "EDM Studio")
    window, screen = on_main(lambda: (WINDOWS[0]._window.native.frame(), AppKit.NSScreen.mainScreen().visibleFrame()))
    check("The window fits the screen", window.origin.y >= screen.origin.y - 1 and window.size.height <= screen.size.height + 1
          and window.origin.x >= screen.origin.x - 1 and window.size.width <= screen.size.width + 1, f"{window} in {screen}")

    # The file window: it opens, takes ASC only and can be cancelled.
    seen = []

    def cancel():
        for _ in range(50):
            time.sleep(.2)
            panel = on_main(lambda: AppKit.NSApp.modalWindow() or False)
            if panel:
                seen.append(on_main(lambda: [str(kind).lower() for kind in panel.allowedFileTypes() or ()]))
                on_main(lambda: panel.cancel_(None) or True)
                return
    waiting = Thread(target=cancel, daemon=True)
    waiting.start()
    value = page("return (await window.pywebview.api.request('pick',{kind:'asc'}))")
    waiting.join(5)
    check("Select files opens and can be cancelled", seen == [["asc"]] and value.get("paths") == [], f"{seen} {value}")

    # Copy, paste and undo with the Command key, in the Split Table.
    page("await navigate('split');$('split-new-lot').value='FAX001';$('split-new').requestSubmit()")
    time.sleep(.5)
    page("$('split-add-layer').click()")
    time.sleep(.5)
    page("""const cell=document.querySelector('#page-split td[data-column]'),box=cell.getBoundingClientRect();
        for(const [type,buttons] of [['pointerdown',1],['pointerup',0]])cell.dispatchEvent(new PointerEvent(type,{bubbles:true,clientX:box.left+9,clientY:box.top+9,buttons}))""")
    time.sleep(.3)
    field = "document.querySelector('.split-input')"
    if page(f"return !!{field}"):
        page("globalThis.keysSeen=[];for(const type of ['keydown','copy','paste'])addEventListener(type,e=>keysSeen.push(type+(e.key??'')),true);"
             f"{field}.focus({{preventScroll:true}})")
        for _ in range(5):  # The first key can be lost while the window comes to the front.
            press("c", 8)
            if page("return keysSeen.includes('keydownc')"):
                break
        for key, code in (("v", 9), ("z", 6)):
            press(key, code)
        seen = page("return keysSeen")
        check("Command + Z, C and V reach the page", {"keydownz", "copy", "paste"} <= set(seen), str(seen))
    else:
        check("The Split Table has its field", False)

    import os
    groups = subprocess.run(["ps", "-axo", "pid=,comm="], capture_output=True, text=True).stdout.splitlines()
    numbers = [line.split()[0] for line in groups if "com.apple.WebKit" in line] + [str(os.getpid())]
    lines = subprocess.run(["lsof", "-nP", "-a", "-i", "-p", ",".join(numbers)], capture_output=True, text=True).stdout.splitlines()[1:]
    check("No network connection", not lines, "\n".join(lines))


def use():
    if not WINDOWS[0]._window.events.loaded.wait(60):
        raise TimeoutError("The page did not load.")
    until("typeof s==='object'&&s.page==='import'")
    page("globalThis.pageErrors=[];addEventListener('error',e=>pageErrors.push(e.message));addEventListener('unhandledrejection',e=>pageErrors.push(String(e.reason)))")
    print(page("return navigator.userAgent"), page("return innerWidth+' x '+innerHeight+' at '+devicePixelRatio"))
    if sys.platform == "linux":  # WebKitGTK stands in for macOS, with the same engine.
        page("document.documentElement.classList.add('mac')")
    page("setRail(false)")  # A small screen starts with the narrow sidebar, which has no names.
    time.sleep(.8)
    cut = page("return [...document.querySelectorAll('.sidebar .nav b')].filter(n=>n.scrollWidth>n.clientWidth).map(n=>n.textContent)")
    check("The sidebar shows its names", not cut, ", ".join(cut))
    page("$('measurement-demo').click()")
    until("s.files.length>1")
    page("$('run-lot-archive').click()")
    until("s.page==='lot'&&!s.busy", 60)
    until("lotState.selectedSources?.length>0")  # The wafers load after the page opens. Leaving earlier selects none.
    check("The examples are imported", len(app.LOT_DB.catalog()["lots"]) > 0)
    for name in page("return Object.keys(labels)"):
        page(f"await navigate('{name}')")
        time.sleep(.8)
        page(f"const all=document.querySelector('#page-{name} [aria-label^=\"Select all\"]');if(all)all.click()")
        time.sleep(1.2)
        # Leaving while the wafers load would hand on Lots without wafers.
        until("!(dbMap.lotKeys.size&&!dbMap.sources.length)&&$('lot-wafer-cards').getAttribute('aria-busy')!=='true'")
        wrong = page(f"return pageErrors.splice(0).concat([...document.querySelectorAll('.failure')].filter(n=>n.offsetParent).map(n=>n.textContent))")
        shown = page(f"return $('page-{name}').innerText.trim().length")
        check(f"Page {name}", not wrong and shown > 40, f"{shown} letters {wrong or ''}")
        shot(name)
    page("await navigate('maps')")
    until("[...document.querySelectorAll('#page-maps button')].some(b=>b.textContent==='Export all Excel')")
    before = set(app.LOT_DB.charts.rglob("*.*"))
    for kind in ("PNG", "SVG", "Excel"):
        page(f"[...document.querySelectorAll('#page-maps button')].find(b=>b.textContent==='Export all {kind}').click()")
        ending, end, made = {"PNG": ".png", "SVG": ".svg", "Excel": ".xlsx"}[kind], time.monotonic() + 30, []
        while not made and time.monotonic() < end:
            time.sleep(.3)
            made = [path for path in app.LOT_DB.charts.rglob("*" + ending) if path not in before]
        size = colors(made[0]) if made and kind == "PNG" else ""
        check(f"Export {kind}", bool(made) and (not size or size[2] > 50), f"{size} {len(made)} file")
        if size and SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            (SHOTS / "export.png").write_bytes(made[0].read_bytes())
    time.sleep(1)
    if MAC:
        check_mac()
    page("document.querySelector('.top [title=\"Dark mode\"]').click()")
    time.sleep(1)
    check("Dark mode", page("return document.documentElement.classList.contains('dark')"))
    shot("dark")


def drive():
    try:
        while not WINDOWS or not WINDOWS[0]._window:
            time.sleep(.1)
        use()
    except Exception:
        FAILED.append("stopped")
        traceback.print_exc()
        shot("stopped")
    finally:
        WINDOWS[0]._window.destroy()


Thread(target=drive, daemon=True).start()
app.main()
print(f"FAILED: {', '.join(FAILED)}" if FAILED else "OK")
sys.exit(bool(FAILED))
