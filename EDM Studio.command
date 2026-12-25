#!/bin/bash
# Start EDM Studio on macOS. EDM Studio.cmd is the start file for Windows.
cd "$(dirname "$0")/Program" 2>/dev/null || {
  echo "The Program folder is missing. Extract the whole ZIP file, then start EDM Studio from the extracted folder."
  exit 1
}
check="import openpyxl, xlsxwriter, webview, WebKit; from webview import FileDialog"
python=.venv/bin/python

if ! "$python" -c "$check" >/dev/null 2>&1; then
  # The first start: use Python 3.11 or newer and install the packages into Program/.venv only.
  # A window opened from Finder does not always know the folders of python.org and Homebrew.
  # The python3 of macOS itself is older and comes last.
  PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
  base=
  for name in python3.14 python3.13 python3.12 python3.11 /Library/Frameworks/Python.framework/Versions/Current/bin/python3 python3; do
    if "$name" -c "import sys; sys.exit(sys.version_info < (3, 11))" >/dev/null 2>&1; then
      base=$name
      break
    fi
  done
  if [ -z "$base" ]; then
    echo "Python 3.11 or newer is required. Install it, then start EDM Studio again."
    exit 1
  fi
  echo "First start: installing the packages with pip. This can take a few minutes."
  "$base" -m venv --clear .venv || { echo "Could not start EDM Studio. See the message above."; exit 1; }
  if ! "$python" -m pip install --disable-pip-version-check -r requirements.txt; then
    echo
    echo "The packages could not be installed. If this network uses its own package server, set it once and start again:"
    echo "  python3 -m pip config set global.index-url https://YOUR-PACKAGE-SERVER/simple"
    exit 1
  fi
fi

# The program goes on when this Terminal window is closed.
nohup "$python" app.py --desktop-launch >/dev/null 2>&1 </dev/null &
echo "EDM Studio is starting. This window can be closed."
