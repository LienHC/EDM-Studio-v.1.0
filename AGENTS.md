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

## 8. 修正紀錄

### 2026-12-26｜圖表互動與動畫效能

以 i5-12400、8 GB RAM、無獨立顯示卡為目標。此次只調整前端顯示時的工作量，保留計算、判定、圖表資料與匯出邏輯。

| 檔案 | 修改與原因 |
| --- | --- |
| `Program/web/app.js` | 並排圖例先批次量測再套用欄寬，SVG 內部更新時跳過圖例重排，減少重複版面計算。 |
| `Program/web/lot.js` | 游標停留在同一系列時略過重複掃描。換圖時清除舊高亮，讓同編號的新曲線能重新選取。 |
| `Program/web/theme.js` | 晶圓圖卡增減時才重查位置。圖表改用短淡入，晶圓圖取消逐幀圓形裁切。每個表格區段最多取前 12 列、每批最多 24 列做動畫，所有資料列照常顯示。略過水平方向在視窗外的 Vmin 欄位動畫。 |
| `Program/web/theme.css` | 換頁動畫由 500 ms 縮至 220 ms，背景漸層直接切換，減少全視窗重繪。 |
| `Program/web/guide.js`、`Program/web/guide-zh.js`、`Program/docs/user-guide.md` | 同步說明動畫開關與大型表格進場效果。 |
| `Program/tests/test_chart_interactions.py` | 新增合成元素測試，檢查系列高亮、換圖、圖例欄寬及 SVG 更新。 |
| `AGENTS.md` | 集中記錄本次修改、驗證結果與限制。 |

**驗證結果**

- `Program` 下執行 `python tools/run_tests.py`，37 個測試檔、271 項測試通過。新增測試模擬同一系列連續 1,000 次指向，只掃描系列一次。
- `node --check` 檢查 `app.js`、`lot.js`、`theme.js` 均通過。
- 用 `tools/preview.py` 的暫存資料夾和合成 FAX000 檢查 Maps。亮色與黑色模式皆可並排顯示兩片晶圓，中位數均為 1.6 與 2.6 µA。

**未完成項目**
尚未在指定硬體的 WebView2 實測大型合成資料的幀率、操作延遲與記憶體峰值，也未逐圖比對所有匯出檔。

### 2026-12-26｜Lot 展開、Maps 刷新與 WAT 雙卡排版

| 檔案 | 修改與原因 |
| --- | --- |
| `Program/web/lot.js` | Lot 展開與收合只插入或移除變動列，保留其他按鈕。Database 快取命中時略過一次選片區重建。Maps 只讀取缺少的主批號明細，另保留最多四筆已關閉的主批號，重新載入目錄時清除快取。單改選片時沿用測項選單。 |
| `Program/web/lot.js` | Maps 同一批最多同時讀兩片，重用相同的進行中請求，按原選片順序組合結果，捨棄過期回應。等待時保留圖區高度，命中快取且無分區請求時略過載入提示，避免畫面跳動。 |
| `Program/web/theme.js` | 選片區取消整張卡片的高度動畫，新增的 Lot 列短暫淡入，避免下方圖表逐幀重排。 |
| `Program/web/index.html`、`Program/web/theme.css` | 保留兩張獨立卡片。工作區可用寬度達 1120 px 時，左側是 WAT and Mode，右側是 WAT Sites 或 WAT Points。較窄時上下排列，Site 操作按鈕可換行。 |
| `Program/tests/test_chart_interactions.py` | 新增模擬非同步讀取，檢查重複請求、回傳順序、快取、缺測、過期回應與失敗後重試。 |
| `Program/web/guide.js`、`Program/web/guide-zh.js`、`Program/docs/user-guide.md`、`Program/docs/rules.md`、`AGENTS.md` | 同步操作說明、已確認的雙卡布局及修正紀錄。 |

**驗證結果**

- `python tools/run_tests.py` 共 37 個檔案、272 項測試通過。`lot.js` 與 `theme.js` 通過 Node 語法檢查。
- 使用暫存預覽與合成 FAX000。Database 收合顯示 1/2，展開後 Maps 正確帶入選片，快速切換後顯示最後選定的兩片。
- WAT 亮色與黑色預覽中，1680、1366 px 寬時左右並排，1100 px 時上下排列。1440 px 展開 Cell model 後兩卡均無水平溢出。

**未完成項目**

未在指定的 i5-12400、8 GB RAM、內顯環境以大量合成 Lot 實測延遲。未逐張比對匯出檔。本次未修改 Python 計算、判定規則或匯出程式。

### 2026-12-26｜大量合成 Lot 的 Windows WebView2 實測

本次只更新 `AGENTS.md`，記錄前述介面最佳化的效能。臨時測試程式與合成資料均在隔離目錄執行，未使用工作中的資料庫。未修改產品程式、計算或匯出。

**測試條件**

- Windows 10（19045），Ryzen 5 3600、約 32 GiB RAM、GeForce RTX 2080，WebView2 159，頁面 1920 × 1017、縮放 100%，亮色，開啟動畫及玻璃效果。這是本機比較，不能直接推估 i5-12400、8 GB、內顯的絕對速度。
- 前版 A 使用 `310f732` 的 `app.js`、`lot.js`、`theme.js` 與原換頁、背景動畫，保留工作區原有的 `data-still` 表格排除條件。後版 B 使用本次最佳化後的工作區前端。其餘頁面、WAT 布局、Python、SQLite 與橋接方式相同。以暫存頁面組裝對照組，不切換工作區版本。
- 每輪啟動新的 EDM Studio 程序，使用同一份合成 SQLite 的獨立副本。以 FAX000 為起點產生 100 個主批號，每批 25 片、每片 4 個電流測項、每項 10 × 10 顆 die，共 2,500 片、10,000 筆測項索引、1,000,000 筆讀值。直接建立資料表內容，排除 ASC 匯入時間。
- Database 先全選 100 批，再測收合後全部展開，以及其他 99 批維持展開時重開第一批。Maps 先全選 100 批，再測清空後重選。晶圓圖測試保留 5 批，按既有順序選前 25 片，顯示數值。清空晶圓快取不會清除 Windows 檔案快取。
- 從程式觸發按鈕或選片更新起算，等候目標列數或圖表結果就緒，再等兩次 `requestAnimationFrame`，作為「畫面更新」的近似值。另等候有限動畫結束及下一幀，記為「動畫完成」。兩者都從操作起點計時，不能相加。這不是實體滑鼠到螢幕發光的硬體量測。

**延遲與記憶體結果**

排除試跑後，依 B、A、A、B、A、B 順序各跑三輪。表內為各版全部正式樣本的中位數，箭頭表示 A → B，百分比以未四捨五入的畫面更新時間計算，負數代表縮短。記憶體欄是每次操作期間取樣峰值的中位數，包含先前操作留下的快取，並非該次新增用量。

| 操作 | 每版次數 | 畫面更新 ms | 變化 | 動畫完成 ms | 私有提交量 MiB | 工作集 MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Database 首次全選 100 批 | 3 | 239.6 → 275.2 | +14.9% | 1145.7 → 441.4 | 728.5 → 621.3 | 641.8 → 586.8 |
| Database 收合後展開全部 100 批 | 15 | 97.3 → 113.2 | +16.3% | 1031.6 → 432.1 | 860.5 → 756.2 | 792.0 → 679.2 |
| Database 只重新展開 1 批 | 15 | 112.9 → 22.4 | −80.2% | 629.4 → 163.1 | 812.0 → 812.8 | 781.7 → 748.0 |
| Maps 首次全選 100 批，尚未選片 | 3 | 303.4 → 335.1 | +10.4% | 1215.4 → 502.6 | 967.8 → 869.1 | 878.1 → 812.6 |
| Maps 清空再選回 100 批 | 9 | 236.1 → 170.6 | −27.7% | 710.5 → 407.7 | 999.7 → 858.1 | 918.9 → 807.8 |
| Maps 清空快取後刷新 25 片 | 12 | 338.6 → 301.4 | −11.0% | 376.9 → 345.1 | 955.3 → 806.3 | 883.0 → 760.4 |
| Maps 25 片交替切換兩個測項 | 18 | 320.9 → 290.9 | −9.4% | 360.9 → 332.3 | 986.6 → 818.7 | 933.4 → 775.7 |
| Maps 取消再加回第 25 片，計加回時間 | 15 | 236.3 → 237.4 | +0.5% | 448.0 → 447.0 | 943.7 → 787.8 | 926.5 → 777.6 |

每隔約 26 ms（取樣間隔中位數）以 Windows 程序計數器合計 Python 主程序及其 WebView2 子程序。私有提交量是 Private Bytes，工作集是當時駐留實體記憶體的頁面總量，跨程序相加可能重複計入共享頁。兩欄不可相加，亦未計入獨立顯示卡的專用顯存。短於取樣間隔的尖峰可能遺漏。

| 全程指標（MiB） | A 三輪 | B 三輪 | 峰值中位數 A → B |
| --- | --- | --- | --- |
| 私有提交量峰值 | 1398.4、1011.7、1009.5 | 873.9、869.1、873.4 | 1011.7 → 873.4（−13.7%） |
| 工作集峰值 | 1319.7、923.4、945.7 | 818.0、816.2、824.4 | 945.7 → 818.0（−13.5%） |

各輪先扣除開啟 Database 待機時的基準，再取中位數，私有提交量峰值增幅由 481.4 降至 363.5 MiB，工作集峰值增幅由 458.6 降至 335.0 MiB。A 第一輪峰值偏高，已保留在統計中。

**核對與後續項目**

- 六輪均正常結束。各輪對應刷新皆有 25 張圖、2,500 顆 die，測項及各片中位數加總一致。只核對這些指標，未逐點或逐檔比較匯出。
- 單批重開改善最明顯。全部展開時，動畫雖提早結束，畫面更新卻慢了 15.9 ms。首次全選每版只有三次，仍需針對大量按鈕的建立與排版進一步量測。
- Maps 重選 100 批時，目錄請求由每次 1 次降至 0 次。25 片切換兩個測項需 50 筆資料，超過此情境下的 30 筆快取，兩版每次仍呼叫 25 次 `wafer-map`。加回第 25 片時兩版都沒有讀取請求，仍需約 237 ms，後續可檢查前端重繪成本。
- 尚未在指定的 8 GB 內顯主機驗證。這次測試僅涵蓋大量選片表單及同時顯示 25 片的情境，未同時繪製 2,500 張圖。

### 2026-12-26｜Wafer zones 開關延遲

- `Program/web/lot.js` 保留開關和 Maps 原始 SVG，僅增減分區色條、邊界與中位數，避免切換時重新建立每顆 die。同步更新點選晶粒與匯出所用的分區標籤，清除先前的游標標示。略過隱藏頁的模擬晶圓繪製，讀取途中切換以最新狀態為準。
- `Program/web/theme.js`、`Program/web/theme.css` 取消分區卡片的逐幀高度變化，開關動畫縮至 140 ms。保留 Setting 的動畫開關。
- `Program/tests/test_chart_interactions.py` 新增分區切換測試，涵蓋圖層清除、中位數、缺值和匯出標籤。`Program/web/guide.js`、`Program/web/guide-zh.js`、`Program/docs/user-guide.md` 同步操作說明。本節記錄於 `AGENTS.md`。

沿用上節的合成資料與 WebView2 主機。對照組為上節最佳化後的版本，兩版各啟動三輪，每輪在 Maps 選 5 批、顯示 25 片共 2,500 顆 die，開關環形分區 7 次。從觸發開關到分區摘要和模擬晶圓狀態更新後再等兩次動畫幀，以下為各版中位數。

| 操作 | 每版樣本 | 畫面更新 ms（前 → 後） | 縮短 | 動畫完成 ms（前 → 後） |
| --- | ---: | ---: | ---: | ---: |
| 首次開啟 | 3 | 454.6 → 194.8 | 57.1% | 854.4 → 239.8 |
| 後續開啟 | 18 | 344.55 → 95.65 | 72.2% | 462.1 → 157.65 |
| 關閉 | 21 | 244.7 → 32.2 | 86.8% | 446.1 → 179.1 |

六輪均完成。環形、象限、自訂、關閉與快速連點後，比對各圖 SVG、分區摘要與逐顆分區名稱的 CRC32，前後一致。亮色及黑色預覽確認開關焦點與讀值。37 個測試檔共 273 項通過，兩份修改的 JS 主程式語法與 `git diff --check` 通過。

本次未更動分區判定、Python 計算與匯出程式。尚未量測 Vmin info. 的開關速度或指定 8 GB 內顯主機，亦未逐檔比對輸出的 Excel 和圖片。

### 2026-12-26｜晶圓圖每列五張與 Zoom

- `Program/web/lot.js`、`Program/web/theme.css` 新增共用 Zoom 滑桿。Maps、Similar Wafers、Yield Table、Vmin info.、FBM info.、Correlation 和 WAT Analysis 的晶圓圖預設每列最多 5 張，向右逐格放大至每列 1 張。可用寬度不足時自動減欄。各頁在本次執行期間保留選擇。滑動只更新 CSS 欄數，保留既有圖形、讀值與順序。
- `Program/web/vmin.js`、`Program/web/fbm.js`、`Program/web/correlation.js` 讓晶粒跟隨卡片寬度縮放。Similar Wafers 的 Vmin 圖也使用同一滑桿。
- `Program/web/app.js`、`Program/web/yield.js` 在讀取畫面尺寸供圖片匯出時暫時套用原有排列，讀取後立即恢復畫面欄數。Excel 排列、計算與判定規則不變。
- `Program/tests/test_chart_interactions.py` 測試五段縮放、窄視窗、各頁選擇、重建圖表和匯出失敗時還原欄數。`Program/web/guide.js`、`Program/web/guide-zh.js`、`Program/docs/user-guide.md`、`Program/docs/rules.md` 與本節同步記錄操作及規則。

**驗證**　暫存預覽使用 FAX000 的 25 片合成資料。1440 px 寬時逐一確認 5、4、3、2、1 欄，單張 SVG 寬約 230、291、393、597、1207 px。960 px 寬時自動降至最多 3 欄。已檢查亮色、黑色及鍵盤操作。WebView2 使用 10 片合成資料，確認 Maps 滑動期間未重建底圖，切換測項後保留 3 欄，5 欄與 1 欄時送往存檔的 SVG、PNG 和 Excel 資料完全相同。

完整測試共 37 個檔案、274 項通過。已修改的 JavaScript 均通過 Node 語法檢查，`git diff --check` 通過。

**尚未驗證**　未逐頁比對其餘頁面的實際匯出檔，也未在指定的 8 GB 內顯主機量測縮放效能。

### 2026-12-26｜Database 跳至 Wafer Maps

- `Program/web/index.html`、`Program/web/lot.js` 在 Database 測項旁新增 **Wafer Maps →**，直接帶入圖表的來源編號、版本、Stage、Index、TNO、類別及電流單位。使用 `navigate('maps',{own:true})`，避免一般跨頁選片覆蓋指定的晶圓。只接受單一版本、Stage 的 Current 或整顆晶片 FBC。測項無法對應時顯示提示。
- 資料點明細的 **Show die →** 只開該筆來源晶圓並標示 X、Y。原有 **← Maps** 保留。`Program/web/guide.js`、`Program/web/guide-zh.js`、`Program/docs/user-guide.md` 已同步說明。
- `Program/tests/test_chart_interactions.py` 新增來源、測項、單位與不支援組合的測試。完整測試 37 個檔案、275 項通過。暫存預覽確認亮色與黑色兩片跳轉。WebView2 合成資料驗證兩批四片、TNO 702、WT1、nA，以及從 Maps 進 Database 後定位回單片 X=2、Y=3。
- 未改動計算、判定或匯出。整顆晶片 FBC 以自動測試檢查適用條件，尚未在桌面視窗實測該類別的跳轉。

### 2026-12-26｜載入中切換頁面會清除選片

- 原因：Maps 與 Database 讀取 Lot 期間，晶圓清單暫時為空，離開頁面時 `linkedChoice` 將 0 片當成新的選擇帶到其他頁面。
- `Program/web/lot.js`：讀取期間改由已讀取的 Lot 與先前帶入的晶圓查出選片（`reading`）。使用者在讀取期間增減的 Lot 與晶圓仍視為新的選擇。`lotState.readingLots` 標示 Database 讀取中，Maps 沿用 `dbMap.readingLots`。
- `Program/tests/test_chart_interactions.py` 新增測試，涵蓋兩頁讀取中離開、返回、讀取中更改選片與清空。`Program/CHANGELOG.md` 補上本節以上各項修正。

### 2026-12-26｜移除示範 Flow 與示範 WAT

- 使用者要求：示範檔的測項與 Site 位置不是實際資料，容易誤解。移除 `examples/measurement` 內三個 `General_TNO` 檔與 `Integrated_TNO.csv`、`examples/wat/WAT_6T_Example.csv`，以及 WAT Analysis 的 **Load example**。不要再加回。合成 ASC 與 Measurement demo 保留。
- `Program/app.py`：先前每次讀 Flow 都要讀示範檔，缺檔就報錯。現在新資料夾沒有 Flow，也不再自動放入示範。`EXAMPLE_FLOW` 記住舊版示範檔的雜湊值，舊 `Database` 內的示範檔仍可讀取，使用者自己的 Flow 優先。找不到檔案時只顯示檔名，不顯示本機路徑。
- 測試與 `tools/check_desktop.py` 改用程式內的小型合成 Flow。

### 2026-12-26｜Maps 自動減欄的錯誤通知

- 自動檢查的 Window 在 Maps 頁失敗，訊息為 `ResizeObserver loop completed with undelivered notifications`。原因是 `mapZoom` 在量測寬度的當下改變欄數，連帶改變高度。`Program/web/lot.js` 改在下一個畫面更新欄數，已在 1024 px 寬重現並確認消失。
