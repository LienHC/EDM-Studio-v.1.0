"""Smooth text in the desktop window."""


def use_sharp_scaling():
    """Draw at the scale of each monitor. Otherwise Windows stretches the window like a picture."""
    from ctypes import c_void_p, windll  # Only on Windows, so the other parts also load elsewhere.

    try:
        windll.user32.SetProcessDpiAwarenessContext.argtypes = [c_void_p]
        windll.user32.SetProcessDpiAwarenessContext(-4)  # Per monitor, version 2
    except AttributeError:
        pass  # Before Windows 10 1703. The window then follows the main monitor.
