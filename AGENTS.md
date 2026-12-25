# EDM Studio · 代理 AI 工作說明

這份文件讓新的對話只憑專案連結就能理解、修改並發佈 EDM Studio。先讀完本頁；動到某個功能前，再讀 [Program/docs/rules.md](Program/docs/rules.md) 對應的一節。

## 1. 這是什麼

Windows 與 macOS 桌面工具，分析 SRAM 晶圓測試的 ASC 檔。Python 負責計算，介面是 `Program/web` 內的 HTML／JavaScript，由 pywebview 顯示（Windows 用 WebView2，macOS 用內建的 WebKit）。沒有伺服器，也沒有前端框架或建置步驟。

使用者是 SRAM 數據工程師，在限制網路的環境使用：可以用 pip，不一定能安裝其他軟體，資料必須保密。

- 用繁體中文回覆使用者。程式介面為英文，Guide 有英文與中文兩份。
- 版號接續 v1.0 → v1.1，都發佈在這個專案。直接提交到 `main`，不開 PR。

## 2. 不可違反的事

1. **保密**：不得提交或上傳 `Database`、`Lot_Data`、真實 ASC、實際 Test Flow、Lot 資料、公司名稱、個人姓名、電子郵件或本機路徑。範例一律用合成資料與主批號 `FAX000`。提交前檢查 `git status` 與差異。
2. **不對外連線**：程式執行時不得連網，不加 CDN、遙測、更新檢查或線上字型。`app.main` 內封鎖 WebView2 連線的參數要保留。
3. **不碰使用者的資料**：開發與測試不得讀寫使用者正在用的 `Database`。用 `tools/preview.py` 的空資料夾，或請使用者提供副本。
4. **升級相容**：新版必須能直接使用任何舊版的 `Database`。改格式時保留舊格式的讀取，並加測試。不得以內建範例覆蓋使用者的 Flow。
5. **判定規則**：Vmin、Cat、失效類型等規則由使用者確認，未經同意不得更改。數字不確定時顯示 `?`、`＊` 或 `—`，不得推測。
6. **README.md**：使用者會直接在 GitHub 上修改，推送前先 `git fetch` 並保留他的修改。說明書 PDF 的連結已由使用者移除，不得再加回。
7. 新增套件前先問使用者。目前只有 `requirements.txt` 的三個，且都能以 pip 安裝。

## 3. 開始工作

需要 Windows 或 macOS、Python 3.11 以上。下方為 Windows 的指令，macOS 見「在 macOS 開發」。`tests/test_guide.py` 另需 Node.js，沒有時會自動略過。

```powershell
git clone https://github.com/LienHC/EDM-Studio-v.1.0.git
cd EDM-Studio-v.1.0\Program
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python tools\run_tests.py      # 全部測試，約 30 秒
.venv\Scripts\python tools\preview.py        # 在瀏覽器開啟介面，使用新的空資料夾
```

提交前先設定不含個人信箱的身分（帳號的 GitHub noreply 信箱）：

```powershell
git config user.name "LienHC"
git config user.email "23435066+LienHC@users.noreply.github.com"
```

不開視窗也能操作所有功能，每個動作都是 `DesktopAPI().request(動作, 資料)`，動作清單在 `app.py` 的 `request`。指定暫存資料夾再呼叫，例如在 `Program` 內：

```python
from pathlib import Path
from tempfile import mkdtemp
import app
app.LOT_DB = app.LotDatabase(Path(mkdtemp()))
app.PROFILES = app.LOT_DB.folder / "Settings" / "settings.json"
files = app.DesktopAPI().request("measurement-demo", {"integrated": True})["paths"]     # 合成範例
for path in files:
    print(app.LOT_DB.import_file(path, print))
print(app.DesktopAPI().request("lot-catalog", {}))
```

`request` 失敗時回傳 `{"bridge_error": 說明}`，不會丟出例外。

### 在 macOS 開發

```bash
git clone https://github.com/LienHC/EDM-Studio-v.1.0.git
cd EDM-Studio-v.1.0/Program
python3 -m venv .venv && .venv/bin/python -m pip install -r requirements.txt
.venv/bin/python tools/run_tests.py       # 全部測試
.venv/bin/python tools/preview.py         # 在瀏覽器預覽，使用新的空資料夾
.venv/bin/python tools/check_desktop.py   # 開啟真正的視窗檢查，期間不要操作鍵盤滑鼠
```

`python3` 必須是 3.11 以上，macOS 內附的版本較舊。提交前同樣先設定 noreply 信箱。打包用 `.venv/bin/python tools/package_release.py`，產生的 ZIP 兩種系統共用。免安裝版（`tools/build_portable.py`）只能在 Windows 建立。

### 在雲端（Linux）開發

雲端可以修改、測試、預覽、打包與推送，不能開啟 `EDM Studio.cmd` 與程式視窗，也不能用 Office 檢查匯出檔的外觀。

```bash
cd Program
python3 -m venv .venv && .venv/bin/python -m pip install -r requirements.txt
.venv/bin/python tools/run_tests.py
.venv/bin/python tools/preview.py    # http://127.0.0.1:8791，用 Chrome 截圖檢查
```

- 只用合成範例。雲端是外部主機，不得放入真實 ASC、`Database` 或實際 Flow，使用者提供時也先提醒。
- Windows 專用的功能（`ctypes.windll`、`os.startfile`）只能在函式內使用，並先判斷 `sys.platform`，不得在檔案開頭匯入。
- macOS 用 `EDM Studio.command` 啟動。pywebview 以 `eval` 建立畫面與 Python 的橋接，WebKit 會依頁面的安全規則擋下，因此 `app.main` 只在 Windows 以外允許 `eval`；`default-src 'none'` 禁止一切連線，不得放寬。程式本身不要使用 `eval`。
- 快捷鍵同時接受 Ctrl 與 Command。畫面上寫到 Ctrl 的文字要經過 `keyNames()`，在 Mac 上會顯示 ⌘。
- `tools/check_desktop.py` 開啟真正的視窗，以合成範例操作每一頁、匯出與快捷鍵。推送後 `.github/workflows/check.yml` 會在 macOS 與 Windows 主機執行它與全部測試，改動啟動、視窗或匯出時要確認結果。
- 發佈前請使用者在 Windows 完成第 7 節第 4 步。雲端無法推送標籤；Release 建不起來時，先推送 `Download` 內的 ZIP，再請使用者建立 Release。

## 4. 資料流程

```
ASC ─ engine.py、measurement.py 解析 ─ lot_database.py 存入 Database/lot.sqlite3（含原始檔）
Test Flow（Excel／CSV）─ workbook_settings.py ─ 決定測項名稱、順序、電壓、Cat、類型（Type）
        ↓
各頁的計算模組 ─ app.py（DesktopAPI.request）─ window.pywebview.api ─ web/*.js 畫面
        ↓
excel_book.py（Excel）、ppt_book.py（PowerPoint）─ Database/Output/<Lot>/<分類>/<項目>
```

| 頁面 | 計算 | 畫面 |
| --- | --- | --- |
| Raw Data | `measurement.py` `measurement_report.py` `week_one.py` `raw_audit.py` | `app.js` |
| Yield Table | `yield_table.py` | `yield.js` |
| Maps、Database | `lot_database.py` `wafer_zones.py` `lot_splits.py` `chart_tables.py` | `lot.js` |
| Similar Wafers | `similar_wafers.py` | `analysis.js` |
| WAT Analysis | `margin_workspace.py` `sram_margin.py` `wat_data.py` | `margin.js` |
| Fail Tree、Data Chain | `fail_tree.py` `fail_logic.py` `fail_chain.py` | `tree.js` `chain.js` |
| Report | `wafer_report.py` `ppt_book.py` | `report.js` |
| Vmin info. | `vmin_workspace.py` `vmin_excel.py` | `vmin.js` |
| FBM info. | `fbm_workspace.py` `fbm_changes.py` | `fbm.js` |
| Correlation | `correlation_workspace.py` | `correlation.js` |
| Split Analysis、Recipe Tree | `split_table.py` `split_model.py` `split_compare.py` `split_overview.py` `split_readings.py` | `split.js` `recipe-tree.js` |
| Setting、Guide | `workbook_settings.py` | `app.js` `guide.js` `guide-zh.js` |

`data_folder.py` 定義 `Database` 的結構並搬移舊版資料夾。外觀在 `theme.css`、`theme.json`、`theme.js`。`web` 的各檔由 `app.desktop_html` 合併成一頁。

## 5. 重要名詞

- **TNO**：測項編號。**Cat**：失效分類（C1～C4 為良品）。**FBC**：Fail Bit 數，即 ASC 的 FCNTD。**Monitor**：在多個電壓重複測試的測項，用來找 Vmin。
- **judge 測項**：Flow 順序中第一個有 Cat 且 FBC > 0 的測項，決定這顆 chip 的 Cat。
- **n bit Vmin**：由高電壓往下累計不重複的 Fail Address，第一個剛好等於 n 的電壓；直接超過 n 時取高一階。曾 Fail 的 bit 在更低電壓一律視為 Fail。0 bit 為第一個 Fail 的高一階。
- 每個 TNO 最多輸出 1,000 筆 Address，FBC 可能更大，因此部分結果無法判定。
- Lot 前六碼為主批號。介面與輸出只顯示主批號。

## 6. 修改功能

1. 讀 `rules.md` 對應的一節與現有程式，沿用既有函式。同一個數字只在一處計算，其他頁面引用。
2. 加上或更新測試，執行 `tools/run_tests.py`。更動失效判定時另外執行 `python tests/known_lot.py 12 1` 與 `python tests/known_chain.py 8 1`，用已知答案的模擬資料核對。
3. 有介面變更時，用 `tools/preview.py` 檢查亮色與黑色模式。
4. 同步更新 `web/guide.js` 與 `web/guide-zh.js`（位置與 `**按鈕名稱**` 必須一致）、`docs/user-guide.md`，以及使用者確認的新規則寫入 `rules.md`。
5. 新增 `.py` 或 `web` 檔案時，加入 `tools/package_release.py` 的清單，否則 ZIP 內會缺檔；新的 `web` 檔還要加入 `app.desktop_html`，並加入 `tests/test_english_interface.py` 的清單。
6. 主畫面只放 `EDM Studio.cmd`、`EDM Studio.command`、`Program` 與說明文件。新的設定檔放 `Database/Settings`，輸出經由 `LotDatabase.output_folder`。

## 7. 發佈新版（以 v1.1 為例）

1. 改 `Program/VERSION` 為 `1.1`，在 `Program/CHANGELOG.md` 最上方加一列，並把 `README.md` 的標題、兩個下載連結與檔案大小改為新版。
2. 執行全部測試，提交到 `main`。打包只取已提交的內容。
3. `python tools/package_release.py` 產生 `Download/EDM-Studio-v1.1.zip`。
4. 解壓到新資料夾，貼上舊版的 `Database` **副本**，雙擊 `EDM Studio.cmd`，確認能開啟且資料都在。檢查 ZIP 不含第 2 節列出的內容。
5. `git rm` 舊的 ZIP，加入新的 ZIP，提交並推送 `main`。
6. 建立 Release（在專案根目錄執行）：

```powershell
gh release create v1.1 "Download/EDM-Studio-v1.1.zip" "Program/docs/EDM-Studio-Manual-zh.pdf" --title "EDM Studio v1.1" --notes "本版更新內容"
```

7. 用未登入的瀏覽器開啟 README 的連結，確認能下載。已發佈的版本與 ZIP 不覆蓋、不刪除。

發佈會公開內容，執行第 5、6 步前先取得使用者同意，除非使用者已要求發佈。沒有 `gh` 或沒有推送權限時，把 ZIP 與步驟交給使用者。
