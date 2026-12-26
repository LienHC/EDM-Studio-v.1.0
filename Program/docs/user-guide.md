# EDM Studio 使用手冊

## 啟動

在 Windows 解壓縮下載檔，雙擊 **EDM Studio.cmd** 即可開啟桌面視窗。啟動時會最大化，版面以 1920×1080 及 Windows 125% 縮放為目標。免安裝版（Portable）已包含 Python 與套件，只需要 Microsoft Edge WebView2 Runtime。安裝版另外需要 Python 3.11 以上（加入 PATH），初次啟動若缺少套件，啟動程式會在專案內建立 Python 環境並安裝依賴。啟動成功後命令視窗會自動關閉。若初次安裝有錯誤，視窗會保留錯誤訊息。

也可執行 `python -m pip install -r requirements.txt` 後執行 `python app.py` 開啟同一個桌面視窗。所有操作均在本機處理，無需開啟瀏覽器、輸入 IP 或使用連接埠。

### macOS

1. 安裝 Python 3.11 以上（macOS 內附的版本較舊），解壓縮下載檔。
2. 雙擊 **EDM Studio.command**。第一次啟動會用 pip 安裝套件，只裝在這個資料夾內。視窗出現後可關閉終端機。
3. 若 macOS 顯示無法驗證開發者，到 **系統設定 → 隱私權與安全性**，在下方按 **強制打開**，只需要一次。

不需要 WebView2，畫面使用 macOS 內建的 WebKit。快捷鍵以 **⌘** 代替 Ctrl。資料格式與 Windows 相同，**Database** 可以在兩種系統之間搬移。免安裝版（Portable）只適用於 Windows。

## 資料夾與更新版本

```
EDM Studio.cmd        開啟程式（Windows）
EDM Studio.command    開啟程式（macOS）
Program               程式，不需要更改
Database              全部資料
  lot.sqlite3         Lot 資料庫，含原始 ASC
  TNO_Flows           Test Flow
  Settings            畫面設定、分批表、分區、Fail Tree 規則、手動更改的類型
  Output              圖片、表格與報告，依 Lot 分類
  Records             拒收的 ASC、用過的 Flow
  Cache               計算暫存，可刪除，之後會重新計算
```

更新版本：

1. 關閉所有 EDM Studio 視窗，解壓縮新版。
2. 將舊版的 **Database** 剪下，貼到新版的 **EDM Studio.cmd** 旁。設定與輸出都在裡面，不需要另外複製。
3. 雙擊新版的 **EDM Studio.cmd**。

請在開啟新版之前貼上。若新版已經匯入過 Lot，先把新版的 **Database** 移到別處，否則 Windows 會詢問是否取代同名檔案。

若舊版資料夾內是 **Lot_Data** 而不是 **Database**，把 **Lot_Data**、**Chart_Output** 與 **settings.local.json** 一起貼到新版的 **EDM Studio.cmd** 旁，第一次啟動會自動整理成 **Database**。只搬移檔案，不覆蓋也不刪除；檔案正在使用時會提示關閉後再啟動。

## 量測範例驗收

1. 在另一份解壓的 Studio 驗收，避免影響正式的 Flow。在 Database/TNO_Flows 建立 Ver.EA.csv，第一列欄名為 `Type,Test Number,Fail Cat,Test Name,VDD/VDDC/VDDIT`，第二列填 `ISB Judge,702,,ISB VDDC,0.9/0.9/0.9`。
2. 在 Raw Data 選 Database only → Save to library，匯入 examples/measurement 內的 Integrated_01.asc 和 Integrated_02.asc。選取 FAX000 和兩片 wafer。
3. 選 Pin voltage (mV) → Open → Pin01，應有 24 筆，第一片第一顆為 −408 mV。切換 Pin45 可比較不同腳位。
4. 選 All groups，再切換 CURRENT → ISB Judge，只會看到示範 TNO 702。在 Box plot 把滑鼠移到片上，可比較兩片的平均與極值。切回 All groups 可分別檢視 FBC、VMIN。

範例為合成資料，僅供驗收。ISB Judge 是測項篩選，未設定產品判退門檻。Power Pin 項目只有在符合 45 個欄位時才會按此腳位表解析，正式使用前請核對測試機腳位表。

## 畫面外觀

- 右上角的太陽／月亮按鈕切換亮色與黑色模式，下次開啟會記住。匯出的圖片與 Excel 固定為亮色。
- 各頁的 Lot 選單可以調整上下順序：按住 Lot 名稱拖曳，或點選名稱後按 ↑ ↓。各頁共用同一順序，按 **Reset order** 恢復。這只影響選單，圖表仍依原本的順序。
- **Guide**：左側最下方的功能解說頁，依頁面分區，可搜尋。有中文和英文兩個版本，用右上角的 **English / 中文** 切換，選擇會保存；沒有選過時跟隨 Windows 的語言。兩個版本都可以用中文或英文搜尋，例如輸入「問號」「離群」「拆批」。各頁右上角的 **?** 會直接打開該頁的說明。圖表與功能的解說都集中在這裡，頁面上只留狀態與短圖例。
- 視窗下方出現進度條時，代表電腦正在計算，不是數據有問題。知道晶圓片數時會依完成片數增加，否則只會移動；超過 3 秒會顯示已經過的時間。
- **Setting → Animations and glass effect** 可以開關所有動畫和玻璃模糊效果，選擇會保存。沒有選過時，跟隨 Windows 的動畫設定。開啟時，圖表短暫淡入，大型表格只在前幾列播放進場動畫。覺得畫面卡頓時可以關閉。

## 導覽與原始資料查核

- 側欄的 **Wafer Analysis** 含 Database、Yield Table、Maps、Similar Wafers、WAT Analysis、Fail Tree、Report，**Vmin & Fail Bits** 含 Vmin info.、FBM info.、Correlation，在標題列切換分頁。選取的 Lot 與晶圓會帶到這兩組的其他頁面，可在 Setting 的 **Same choice on all pages** 關閉。
- 點左上角按鈕收折或展開側欄。切換頁面時，各頁保留原本的結果與捲動位置；匯入新資料或 Flow 有變更時才重新載入。側欄入口為 **Raw Data**、**Database**、**Yield Table**、**Maps**、**Vmin info.**、**FBM info.**、**Split Analysis**、**Analysis**、**Setting** 與 **Guide**。Extra BLK Analysis 與 Batch export 已自 Claude version 移除，待日後重建，舊輸出檔仍可從 **Saved outputs** 開啟。
- 一般顯示、報表和輸出檔名只取 Lot 前六碼。子批仍保留於原始 ASC 及內部索引，同名來源以來源編號區別。
- **Database → Raw Data sources → Raw audit** 在 Raw_ASC 匯出 Excel。依原順序保留可辨識的量測、DUT／DC／CATLST、256 BLK 向量與地址事件（含重複和未定義的 Field 0）。統計索引不重複計數。工作表只在有相應資料時建立，文字預覽每列最多 32,767 字元。需要完整原文時用 **Export original**，會先驗證分段、大小及 SHA-256。
- Database 匯入途中因格式或同站內容衝突而拒收的完整快照放在 Database/Records/Review，依 SHA-256 命名，不列入資料庫統計。原始檔及拒收快照可能含子批資訊，請留在本機。分析或量測報表的有效設定連同來源編號保存在 Database/Flow_History，不變更資料庫結構。

## TNO 設定分類

1. ZIP 不附 Test Flow。在 Excel 建立分頁 **Ver.EA**，首列欄名依序為 Type、Test Number、Fail Cat、Test Name、VDD/VDDC/VDDIT、Reject。
2. 填入自己的測項，並維持測試順序。F 欄 **Reject**：Fail 後終止該 Die 選 **Yes**，繼續選 **No**，尚待確認請留白。G 欄 **Test Cat.** 可填 **-**、**Power pin**、**Fail Bit Count**、**Vmin** 或 **Current**，選單只列出 Current 與 Fail Bit Count。沒有 G 欄的版本，會套用其他版本中 TNO 與名稱都相同的測項分類；仍找不到時依 ASC 的讀值判斷。填入其他文字時，該檔不會載入，Setting 會說明是哪個 TNO。
3. 將檔案存成 `Database/TNO_Flows/General TNO Ver.EA.xlsx`（可在 **Setting → Open Flow folder** 開啟資料夾），回到 Studio 後會自動重新讀取。
4. 到 **Setting** 確認該檔的 Status 為 Loaded。空白的 Reject 代表未設定。填妥的公司資料請留在本機。

本版僅記錄 Reject，沒有改動 Yield、Pass Cat 或測試機執行邏輯。原五欄 Test Flow 仍可匯入。

Flow 檔案放在 `Database/TNO_Flows`，每個版本一個檔案，例如 `General TNO Ver.FA.xlsx` 或 `Ver.FA.csv`。Studio 只讀取，不會修改你編輯過的檔案；在 Excel 存檔後回到 Studio 視窗就會重新讀取。Excel 的 Reject 使用 F 欄。**Setting** 頁列出每個檔案的版本、TNO 數與讀取狀態，讀不到時會說明原因。舊版的 `TNO_Flows` 與設定檔內的 Flow，會在 `Database/TNO_Flows` 還沒有自己的 Flow 時於啟動時複製進來，原檔移到 `Database/Records/Old_TNO_Flows`。

版本以檔名為準，支援兩個英文字母的版本碼。活頁簿內有版本分頁時，分頁名稱須與檔名相同（例如 Ver.FA），其他分頁會略過；只有一個未命名版本的分頁時直接採用。沒有對應的 Flow 檔時，測項以 TNO 顯示。

- **General TNO** 支援舊版 TNO、Item Name、Voltage，也支援 Type、Test Number、Fail Cat、Test Name、VDD/VDDC/VDDIT 的 Test Flow。三路電壓依序拆欄，保留負值、零與空白。最簡單的 CSV 欄名為 `TNO,Item Name,Voltage`。首列為欄名，TNO 不可重複，電壓單位為 V，可留白。
- **Database** 會依各 Lot 的測試版本自動套用對應的 Flow，顯示名稱、順序與設定電壓，不需另外選擇。不同測試版本分開顯示。不在 Flow 內的已歸檔 TNO 排在最後並標示 Not in Flow。所選的片有多個 Stage 時才會出現 **Stage** 選單。一般清單不改動量測值、報表 Test Flow 或 Extra BLK 的 Vmin 規則。
- **CURRENT** 在 Database 或 Maps 選擇 Index → Current，Item 依 ISB_VDD、ISB_VDDC、ISB_VDDIT 列出。Open、Short 與 Leak 屬於 Power pin，不列在選單中。Judge 僅顯示版本符合、Type 標為 ISB Judge、名稱預判電流且 ASC 確認 CURRENT 的項目，逐一選擇 TNO 檢視，未設定合格門檻。
- 圖表按 ASC 的 CURRENT、FBC、VMIN 分開。輸出不符的 Judge 項目列入 Check item。

## Wafer Measurement 與 Test Flow

在 **Raw Data** 選 **Select files** 或 **Select folder**，輸出選 **Measurement Excel**。**Generate reports** 會依 Lot 前六碼和 ASC 的測試版本分開產生 Excel，並歸檔原始 ASC。選 **Database only** 可只匯入資料庫。

1. 先把各測試版本的 Test Flow 放入 `Database/TNO_Flows`，**Raw Data** 第 1 步會列出已讀取的版本。
2. **Generate reports** 使用各份 ASC 的 Program 版本對應的 Flow。同一批匯入 Ver.EA 和 Ver.EB 時，各自產生工作簿。沒有對應 Flow 的版本會先歸檔，並在 **Import results** 提示加入 Flow 後重跑。
3. 報表自動寫入 Database／Output／Lot 前六碼／Wafer_Measurement，可從 **Import results** 或 **Saved outputs** 開啟。單片報表以 FAX000#01 WT1 Ver.EA 格式顯示 Lot 前六碼、片號、WT 和版本。可勾選 **Include box plots**。Studio 用 Python 直接產生 .xlsx，執行時無需 Excel 或 VBA。

範例 ASC 均為合成資料。

## Vmin

1. 從側邊欄選 **Vmin info.**，開啟時不預選任何 Lot 或片號，選定同一 Flow／WT，勾選一批或多批 Lot 與 Wafer。
2. 把 Monitor 拖入 **Selected Monitors**，或直接點選。每個 Monitor 使用自己的電壓階，各產生一張 Vmin Map，Retention 採獨立色階。Function 測項不納入計算。
3. 設定 **Vmin(FBC1) = n bit**。n 是一顆 Chip 最多允許的 Fail Bit 數。程式由高電壓往下累計不重複的 Fail Address，一個 bit 只要 Fail 過，更低的電壓一律視為 Fail（補齊 shmoo hole）。1 bit 以上逐個電壓看累計 Fail 數：第一個剛好等於 n 的電壓就是 Vmin；沒有剛好等於 n、直接超過 n 時，取往左（高電壓）一階。0 bit 為第一個 Fail 的前一個測試電壓。例：1.20 V 與 0.72 V 都是同 1 個 Fail，0.68 V 共 2 個，則 1 bit 為 1.20 V，2 bit 為 0.68 V。圖解見 [n bit Vmin 判斷方式](vmin-left.png)。又例：0.90 V 沒有 Fail，0.81 V 新增 3 個，0.765 V 新增 1 個，0.72 V 新增 6 個，則 0～2 bit 為 0.90 V，3 bit 為 0.81 V，4～9 bit 為 0.765 V，10 bit 為 0.72 V。
4. 淺藍色表示整段掃描沒有 Fail Bit。`≤0.56` 表示測到最低電壓仍不足 n 個 Fail Bit，Vmin 可能就是 0.56 V 或更低。`—` 表示缺資料，或在最高電壓就已超過 n 個。每個 TNO 最多輸出 1,000 筆 Address，程式以 FBC 補足數量，仍無法確定在哪一階超過 n 個時顯示 `?`。
5. 點任一 Chip，Wafer Map 下方的 **Chip Vmin Check** 會同步列出 FBC1 = 0 bit、worst bit（1 bit）到 10 bit 的 Vmin（n 大於 10 時列到 n bit），以及各 Address 在每個電壓階 Pass（P）或 Fail（F），深紅色為首次 Fail，之後一律顯示 F。★ 是 Vmin 的電壓（匯出的圖片與 Excel 也有）。表頭附 TNO、該 TNO 的 Fail Bit 數（**Fail Bit :**，即 ASC 的 FCNTD）與累計不重複 Fail 數（**Total :**，`≥` 表示 Address 沒有全部輸出），預設只載入前 10 個 Address（n 大於 10 時為前 n 個），勾選 **Show all addresses** 才載入其餘 Address，最多 1,000 筆；換一顆 Chip 會回到前 10 個。點 Chip 會跳到這張表，按 **Back to Wafer Map／Back to Box Plot** 回到原本點選的位置，**BLK Vmin Map** 與 **Chip Vmin Check** 按鈕可在兩區之間跳轉。同時可查看 **16 × 16 BLK Vmin Map**。BLK 從左上角開始逐欄由上往下排，使用相同規則，只依該 BLK 已記錄的 Fail Address 判定。因 1,000 筆輸出上限而無法判定時，該 BLK 顯示灰色 `＊`，Map 下方附註明；`—` 只表示最高測試電壓就超過 n 個（例如 >1.20 V）或缺資料。點任一 BLK 會在下方列出該 BLK 已記錄的 Fail Address、各電壓階的 Fail 狀況，以及 FBC 與已記錄筆數。FBC 能證明該 BLK 不足 n 個時，顯示 `≤最低測試電壓`。判斷順序與實例見 [BLK Vmin 判斷邏輯圖](blk-vmin-logic.png)。
6. **Vmin Box Plot** 位於 Wafer Map 上方，每片 Wafer 一個 box，每顆 Chip 一個點。同時選多個 Monitor 時可按 **Side by side**（合成一張圖，同一片 Wafer 的各 Monitor 並排）或 **Separate**（每個 Monitor 一張圖）切換；並排時 box 下方預設以 A、B、C 對應圖例，點圖例上的字母可改成自己的名稱（最多 24 字，Enter 儲存、Esc 取消，清空恢復字母），名稱跟著該 Monitor 保留，Excel 圖表使用相同名稱；勾選 **Monitor names** 改為直接顯示 Monitor 名稱；各 Monitor 仍各自計算 Vmin。中位數最低與最高的片以藍色（較好）和紅色（較差）標示，中位數相同時比平均值，多個 Monitor 時各自標示。按 **Lower is better ⇄** 可交換好壞。**Median labels** 可開關中位數數字。縱軸範圍依該 Monitor 的 sweep 電壓決定，每個測試電壓階等距排列，不按電壓差比例，因此 box 與鬚線的長度代表跨了幾階。Box 為 Q1 到 Q3 與中位數（四分位數採線性內插，與 Excel QUARTILE.INC 相同），鬚線到 1.5 × IQR 內最遠的 Chip，超出者以紅點標示。沒有確定電壓的 Chip 不列入 box，改畫在軸外的 `Can't Judge` 與 `≤最低電壓` 區；整段 sweep 都沒有 Fail 的 Chip 不畫在圖上，顆數可將滑鼠移到該片查看。點選任一點可開啟該顆的 **Chip Vmin Check**。**Export Excel** 匯出可在 Excel 編輯的圖表，每個 Monitor 有一張圖與一張 Chip 資料表，選多個 Monitor 時另附 **Comparison** 合併比較圖，修改資料表後圖表會重新計算，檔案存入各 Lot 的 LOT_Charts。
7. **By Wafer** 與 **By Chip** 直方圖位於頁面最上方，在 Monitor 選單與 Box Plot 之間。**By Wafer** 圖以 Chip 數為單位，可選單片或合併統計。**By Chip** 圖以該顆的 BLK 數為單位。兩類圖都只計入有確定 Vmin 的資料。
   - Box Plot 工具列的 **ECDF** 可切換為累積圖：每個 Lot（多選 Monitor 時每個 Lot 與 Monitor）一條曲線，縱軸為 Vmin 在該電壓以下（含）的 Chip 百分比。整段沒有 Fail 與 `≤最低電壓` 的 Chip 從最低電壓階起計入；最高電壓仍超過 n bit 的 Chip 計入總數但沒有 Vmin，因此曲線可能到不了 100%；缺資料或無法判定的 Chip 不計入，顆數列在圖例的 left out。
   - 拖曳 **Reach** 滑塊或輸入 1～100%，圖上會畫出該百分比的水平線，並在 X 軸標出各曲線首次達到的電壓階，圖例同步列出，到不了時顯示 not reached。設定會保留。
   - 圖表標題、寬度把手與 **Width** 的用法和 Database 相同。**Export Excel** 輸出各電壓階的百分比與 Reach 電壓表。
   - **Sigma** 分頁是 bit 等級的統計：把每片（**By wafer**）或每個 Lot（**By Lot**）所有 Chip 在各電壓的累計不重複 Fail Bit 加總，除以測試的總 bit 數得到 bit fail rate，再換算成單邊常態的 σ。線越高越好。此圖直接使用 Fail Bit 數，與 **Vmin(FBC1)** 無關。程式內 **Guide** 的 Sigma 說明附有鐘形曲線互動圖，點擊可放大，調整平均、標準差與測試電壓，查看 σ 與 Fail Bit 數的變化。橫軸依電壓比例排列，Bitcell 接近常態分布時會大致成直線，彎折或變平可能是 defect。
   - **Chip size** 為每顆 Chip 的測試 bit 數，預設 64 Mbit（256 BLK × 1024 WL × 16 BL × 16 IO = 67,108,864 bit）。**Target** 設定目標 σ（預設 5.5），表格最右欄列出各線達到目標的電壓，由相鄰兩個測試電壓直線內插；`≤` 表示較高的電壓沒有 Fail Bit，只能算出上限，`—` 表示 bit 數不足，看不到這麼高的 σ。空心點表示該電壓沒有 Fail Bit，實際 σ 高於該點。
   - 勾選 **Exclude outlier chips** 會排除離群 Chip：在任一電壓的 Fail Bit 數超過同片的 Q3 + 3 × IQR，而且至少 100 個。預設不排除，表格仍列出顆數。點圖上的點或表格的 σ 會列出該電壓有 Fail Bit 的 Chip，由多到少排列，按 **Open chip** 開啟該顆的 **Chip Vmin Check**。**Max value** 限制橫軸最高電壓，結果仍使用全部電壓。缺少任一電壓資料的 Chip 不計入。
   - **Correlation** 分頁（與側欄的 Correlation 頁不同）比較同一顆 Chip 在兩個 Monitor 的 Vmin，需先選至少兩個 Monitor，預設 X 為 R-Low pBL、Y 為 W-Low pBL，可用 **X**、**Y** 更換。**By chip** 每個 Lot 一張圖，以 Lot 名稱為標題（可改），軸與圓點比例相同；副標題列出兩個 Monitor 的 Vmin 中位數，以及 Vmin 在最高電壓階（含）以上的 Chip 比例，**Worst** 標出中位數最高的 Lot（相同時比平均電壓階，仍相同則不標示）。圓點大小為 Chip 數，顏色表示哪個 Monitor 的 Vmin 較高；**By wafer** 每片一個點，位置為兩個中位數。**r** 為排名相關係數（Spearman）：小於 0 像讀寫取捨，大於 0 為兩邊一起變差。晶圓內與晶圓間分開計算，機率只提供晶圓間的。Vmin 依頁面上方的 **Vmin(FBC1)** 與所選 Failure Type。無 Fail 與 `≤最低電壓` 算最低的位置，最高電壓就超過 n bit 算最高的位置；任一邊缺資料或無法判定的 Chip 不計入，顆數列在圖右上方的 left out。**Export Excel** 輸出相關係數、各電壓階的 Chip 數、每片中位數與每顆 Chip。
   - **0–n bit** 分頁預設為 0–10 bit，拖曳 **0 to … bit** 滑塊（每格 5，最大 100）或直接輸入數字可調整範圍，設定會保留，與頁面上方的 **Vmin(FBC1)** 無關。n 在 20 以內逐一列出，21～100 每 5 bit 一欄並加上 n，超過 100 取 21 個等距 bit 數，Level 也以這些 bit 數平均。此分頁比較各片（**By wafer**）或各 Lot／子批（**By Lot**）在整個區間的表現，每個 Monitor 分開一張圖。每條線是達到 **Reach** 百分比（預設 90%）的 Chip Vmin 所在的電壓（圖解見 [Reach 說明](vmin-reach.png)），重疊的線會稍微錯開。滑鼠移到表格的一列或圖上的線，會凸顯該條線。
   - **Level** 是每顆 Chip 在此區間的平均電壓階（最低電壓為第 1 階，沒有 Fail 或 `≤最低電壓` 為 0，最高電壓仍 Fail 為最高階再加 1），再取中位數，越低越好；**≈ V** 為對應的電壓。**Gap** 是 0 bit 與 n bit 相差的階數，越大代表越受少數弱 bit 影響。
   - **Compare with** 選擇對照的片或 Lot。**Pairs** 是兩兩比較時較高（↑）或較低（↓）的比例。同時符合比例 ≥ 67%、Mann-Whitney 機率 < 1%、曲線至少差一個電壓階，**Result** 才顯示 **Higher Vmin**（紅）或 **Lower Vmin**（藍）。By Lot 以片為比較單位，兩邊各需至少 5 片。滑鼠停在 Result 可看機率。
   - 選兩個以上 Monitor 時，按 **Side by side** 可把各 Pattern 整合在同一張圖、同一張表比較，**Separate** 則每個 Pattern 一張圖。整合時 **Compare with** 選擇當作對照的 Pattern，每顆 Chip 和自己在對照 Pattern 的 Level 相減：**Δ Level** 為差值的中位數（正值代表 Vmin 較高），**Higher／Same／Lower** 是較高、相同、較低的 Chip 比例（By Lot 以每片的中位數差計算，需至少 7 片）。較高或較低的比例 ≥ 67%（相同的算一半）、符號檢定機率 < 1%、曲線至少差一個電壓階，才顯示 **Higher Vmin** 或 **Lower Vmin**。各 Pattern 的 Vmin 仍各自計算；測試電壓不同時，只在共同的電壓階上比較，共同電壓少於兩階則維持分開。任一 Pattern 無法判定的 Chip 不計入。Excel 另附 **Same chip** 工作表，列出同一顆 Chip 在各 Pattern 的 Level 與差值。
   - 點表格的欄位標題可排序：先由低到高，再由高到低，第三次回到頁面順序，點 **Wafer** 也會還原。表格上方的 **▲ Higher Vmin**、**▼ Lower Vmin** 與 **No clear difference** 顯示各類的數量，按下後只列出該類與對照，再按一次顯示全部。排序與篩選只影響表格與匯出的圖片，不影響兩張圖與 Excel；整合多個 Pattern 時不提供。
   - 圖上以箭頭標籤標出 Level 最低（藍，**Best**）與最高（紅，**Worst**）的一片（By Lot 時為 Lot，需至少 3 個 Lot），中位數相同時比平均值，多個 Pattern 時各自標示，表格的 Level 同步上色。標籤不顯示 Level 數值。**Best / worst labels** 可開關。
   - 表格上方的 **Level – Pairs**（多個 Pattern 整合時為 **Level – Lower**）可展開或收折 Level 到 Result 之間的欄位，預設收折，設定會保留。有些列在每個 bit 數都高於最高測試電壓（例如 `>1.20`）時，會多出 **Hide … rows all >1.20 V**，一鍵從表格與兩張圖隱藏這些列，再按一次顯示。重開程式會恢復顯示，**Export Excel** 一律包含全部的列與欄位。
   - 表格下方的 **Vmin level of every chip** 是每顆 Chip 的分布圖：每片（By Lot 時每個 Lot）一欄，每顆 Chip 一個點，高度為該 Chip 的 Level，並疊上 box，紅點為離群的 Chip。圖與 Database 的 Box plot 相同，Level 最低的一片為藍色、最高的為紅色，高度可拖曳下緣調整。用來查看被中位數與 Reach 蓋掉的少數 Chip，不影響 Result。點選任一點可開啟該顆的 **Chip Vmin Check**。
   - 列出的 bit 數中有任何一個無法判定的 Chip 不計入。**Export Excel** 附比較表與每顆 Chip 在各 bit 數的 Vmin，電壓底色與 Result 的紅藍字和畫面相同；圖片包含曲線、比較表與 Chip 分布圖。
8. Vmin Map 可按住標題拖曳調整順序，或在標題右側的 ⠿ 上按左右方向鍵；**Reset order** 還原。在 Map 上按右鍵選 **Pin to top** 可釘選到最上方，依釘選先後由左往右排，標題出現 📌；再按右鍵選 **Unpin** 或點 📌 取消，Map 回到原本的位置。釘選的 Map 之間仍可拖曳換順序，**Reset order** 會一併取消釘選。Maps、Yield Table 與 Analysis 的 Map 操作相同，各頁分開記錄，保留到關閉 Studio 為止。Map 的 Excel 依畫面順序輸出，Box Plot 維持 Lot 與片號順序。

### 只看部分 Failure Type

預設計入全部 Fail Bit。將 **Available Failure Types** 的類別點選或拖曳到 **Selected Failure Types**，就只用這些類別的 Fail Bit 計算 Vmin。Map、Box plot、ECDF、0–n bit、Sigma、Chip Vmin Check、BLK Vmin Map、Find similar 與匯出都套用同一選擇。清空即恢復全部。

- 同一顆 Bit 在較低電壓可能長成 BL 或 Huge-Bits，因此每個 BLK 以位址完整的最低電壓分類一次，並套用到所有電壓。
- 只看部分類別時，淺藍色表示沒有所選類別的 Fail Bit，不代表 Chip 沒有 Fail。
- Fail Bit > Recorded 時，未列出的 Bit 無法分類，較多 Chip 會顯示 ?。

### Correlation 的 Hard Fail Stop Sign

- **Hard Fail Stop Sign** 設定 Hard Fail 到哪一個測項為止，預設為 TNO 502。到這個測項為止任一項 Fail 的 BLK 都會排除，Scan 從下一個測項開始。**None** 表示不排除 Hard Fail。
- 選擇會保留，Report 的 Function 與 Monitor 關聯也使用同一個設定。**Default** 還原預設值。其他頁面的 Hard Fail（C9）不受影響。

## Fail Address 去重比對

`address_dedup.py` 用同一份 Database 產生兩個完整版本：`baseline.sqlite3` 依 TNO 逐筆保存 Address，`candidate.sqlite3` 在同一 Run／Chip／AFM Reset 區間內每個 Address 只存一次，並記錄輸出過的 TNO。原資料庫只供讀取，Studio 目前不使用候選版。

```powershell
python address_dedup.py --database ..\Database\lot.sqlite3 --flow "..\Database\TNO_Flows\General TNO Ver.EA.xlsx"
```

結果存於 `Database/Output/Address_Dedup`。`comparison.xlsx` 列出每個 TNO 的 Address 清單是否一致、與 FBC／FBC by BLK 的核對結果及兩版檔案大小。Flow 需保留 **AFM Reset** 列才能劃分區間，沒有該列時會標示 boundaries unverified。未列在 Flow 的 TNO 不合併。Address 對應多個 TNO 只表示曾在這些 TNO 輸出，不代表每個 TNO 都有新增 Fail。

## Yield Table

從側邊欄進入 **Yield Table** 並選擇 Flow 版本與 WT。同一版本及 WT 自動採用 TNO=0 不重複座標最多的已匯入晶圓作為共同基準。切換 Lots、片號或 BL 時，分母固定。

- 開啟時不預選任何 Lot 或片號。勾選多批 Lots，每批可獨立選片。表格依片號排列，每片比例最高的 Fail Cat 以紅字標示，同分時一併標示，點選列可跳到該片 Cat Map。點總表的欄位代號（C10～C2、BL=1 時含 C3、C4，以及 **Fail %**、**Yield**）可排序：第一下由大到小，第二下由小到大，第三下恢復片號順序；匯出的 Excel 總表依畫面順序，下方 Map 不受影響。片數較多時按 **Expand all** 展開整張表，不必在表內捲動，捲動頁面時表頭固定在上方；**Collapse** 收合。**First Fail Summary** 的兩張表也有相同按鈕，兩處分開記錄，重開後保留。
- Cat Map 預設一列最多五片，將 **Zoom** 向右拖可放大。按住標題可拖曳排序，**Reset order** 還原順序，指向晶粒時只在該片下方顯示 X／Y 與 Cat。**Export all SVG／PNG／Excel** 會依畫面順序輸出目前 BL 的所有 Map，並附 Cat 圖例與顆數。每片標示 Yield、Hard Fail（C9）與 Soft Fail（C5～C8、C18、C19）的顆數，BL=1 另列 Repair（C3、C4）。其他 Fail Cat 不計入這兩項，總數見 Excel 的 Summary。
- **BL=1** 取 TNO=1000 CATLST 第一個為 1 的 Cat。**BL=0** 對每顆 TNO=0 受測晶粒，依同版 Flow 的列順序取第一個有 Fail Cat 且 FBC > 0 的測項的 Cat，包含 C9 之前的測項（例如 SWT 的 C14）。Pass Cat 跳過，Reject 欄位不參與判定。找不到正值時，C3／C4 或缺 CATLST 顯示 Missing，其餘沿用原 Cat。
- Yield 為 C1～C4 之和除以固定分母。虛線空格為未測，灰色橫線為已測但缺分類，兩者都不計 Fail。僅有缺分類時顯示 Missing。未測時各比例合計可小於 100%。超出參考範圍的座標會警示並排除，沒有有效測試座標的片顯示橫線。
- 點選表頭第三列的測項名稱（例如 **O/S**、**0.90 V**）可直接修改。Enter 儲存，Shift + Enter 換行，Esc 取消，清空後儲存會恢復預設名稱。名稱依 Flow 版本分開保存在 `Database/Settings/settings.json`，BL=1 與 BL=0 共用，不影響 Cat 編號與計算。

**First Fail Summary** 合併同名 Pattern，電壓表與柱狀圖統計 VDDC（Voltage）。在 Cat Map 指向 BL=1 與 BL=0 Cat 不同且有首個 Fail TNO 的晶粒，可查看 Fail Item、Voltage 與 FBC。BL=0 Yield Summary 省略 Repair 欄。

### 尋找類似 Fail 的 wafer（Find similar fails）

1. 在 **Yield Table** 選好 wafer，按 Map 上方的 **Find similar fails** 展開。
2. 從清單選一片 wafer，或按住 Map 標題拖進來。
3. 在 Map 上拖曳框選或逐顆點選 Fail 區域。對已選的 Die 再框一次可取消，**Clear area** 全部清除。
4. 用 **Fail** 選擇要比對的 Cat：全部 Fail、Hard Fail（C9）、Soft Fail（C5～C8、C18、C19）或單一 Cat。

程式會比較 Database 中同一 Flow 版本與 WT 的每一片 wafer，計算區域內與區域外的 Fail 比例，依兩者差距由大到小排列。區域內比例較高，且偶然發生的機率低於 1%（Fisher 單尾檢定）才列為類似。整片都 Fail 的 wafer 差距小，不會列入。比對的片數很多時，仍可能有少數因巧合列入，請看 Map 確認。

- 分母只計有分類的 Die。區域內或區域外有分類的 Die 不到一半時顯示 Too few dies，不列為類似。
- 點選清單中的 wafer 會在旁邊顯示它的 Map，**＋ Add** 可加入目前選取的 wafer。**Show all wafers** 列出全部片數。
- 目前為 BL=1 或 BL=0 時，分別以該模式的 Cat 比對。**Export Excel** 輸出清單與區域座標。
- 結果只代表 Fail 位置相似，不代表原因相同。

## WAT Analysis

位於 **Wafer Analysis → WAT Analysis**，在 Fail Tree 左方。寬螢幕以兩張卡片左右並排，左側是 WAT and Mode，右側是 WAT Sites 或 WAT Points。空間不足時改為上下排列。

- 用 Device team 的 WAT（PU、PG、PD 的 Vt、Idsat、Ioff，左右已合併）計算每個 site 的 Read SNM 與 Write trip，再與良率或 Monitor 的 n bit Vmin 做關聯。
- **Import WAT** 接受 Excel、CSV。欄位為 Lot、Wafer、Site，以及例如 `PU Vt (mV)`、`PU Idsat (uA)`、`PU Ioff (pA)`；也可用 Device 欄逐列記錄。Ion 視為 Idsat，須在 |Vgs| = |Vds| 下量測；電壓在 **Cell model** 的 **Ion at Vg = Vd** 設定，預設 0.9 V，檔案有 VDD 欄時以檔案為準。未寫單位時 Vt 為 V、Idsat 為 µA，Ioff 不採用。
- **By site**（預設）：site 使用固定位置的預設 Map，適用於所有 Lot。可在晶圓圖上點選或框選 chip 修改，每次修改都會立即儲存，匯入 WAT 前也能先設定；也可套用內建的 5、9、13 點配置。在 **Positions of** 選擇 Lot 或晶圓，可另設自己的 Map。**Remove Site** 移除選取的 site，**Clear** 只清除 chip，**Reset map** 全部重置。**Mapping**：依檔案的 X、Y 對應 chip。
- 報表：WAT Summary（Mean、σ、Cpk、Ppk、LSL／Target／USL）、各片趨勢、散佈圖與 R²、Vmin ECDF／Sigma、晶圓圖、關聯表、分區表與蝴蝶圖，都可匯出圖片，表格可匯出 Excel。
- 結果代表各 site 的典型 cell，不含 mismatch，適合排序與關聯分析，不可用於 sign-off。

## Fail Tree

從 fail Cat 追到可能原因的分枝樹，位於 **Wafer Analysis → Fail Tree**。在 Yield Table（BL=1）點擊失效率，也會直接打開該 Cat 的分支。

1. **Fails**：每顆失效 chip 依序經過 Hard／Soft／DC、Cat、Fail 電壓、同電壓的 Monitor、Failure type、可能原因。點卡片後，下方列出原因排名、Failure type 排名、同電壓的 Monitor 測項、各 recipe 的差異、疊圖與 chip 清單。
2. **Data Chain**：把每顆失效 chip 的 judge 測項、Scan／March 與 Monitor 的電壓掃描、0 bit Vmin、Failure type、Fail Address 與可能原因串成一列。上方顯示資料串在哪一步中斷，下方每片晶圓一列。點 chip 的 **Show** 可看它在每個掃描、每個電壓是否為同一批位址。另有 judge 對照各掃描的統計、Monitor 預測的 Cat，以及 BLK／WL／BL／IO 的位址分布。
3. **Yield Loss**：依 Fail Cat、Failure type、可能原因或 Lot 排出良率損失。每顆失效 chip 只算一次，各列加總等於總損失。輸入 **% recovered** 可估計改善後的良率。這是上限，因為救回的 chip 仍可能在後面的測項失效。
4. **Test Flow**：只依 Flow 建立的基礎分支，不需要選片。選片後，每個 Monitor 顯示重現的 chip 數，並接上這些 chip 的 Failure type 與 0 bit Vmin。
5. **Logic**：從路徑推到原因的規則，可修改、新增，並標記 Suggested、Confirmed 或 Ruled out。存於 `Database/Settings/fail_logic.json`，備份 Database 時一併保留。

判定方式：

- 同電壓的 Monitor 列出 judge 測項至少一半的 Fail Address，才算重現這個失效。W-Low pBL 重現為 Write side，R-Low pBL 重現為 Read side。
- 原始資料沒有 judge 測項時，改用 Monitor 有失效的最高 judge 電壓，並標明 From the Monitors。
- judge 電壓只有零星 Bit，但到更低電壓屬於同一條 BL 或 WL 時，以 BL／WL Scattered 代表這顆 chip，並標示 **Grows at lower voltage**。
- Data Chain 的「重現」指某個掃描由高電壓累計到該電壓時，列出 judge 測項至少一半的 Fail Address。位址有缺漏而無法證明時顯示 Can't tell，不視為 Pass。
- 製程比較沿用 Split Analysis 的 recipe 與 Impact Ranking 的計算，需先建立分批表。所選分支與子分支共用一次 Holm 校正。
- 內建原因是一般 SRAM 知識的建議，需以失效分析確認。

**Export Excel** 含資料串（開啟過 Data Chain 或 Test Flow 後）、路徑、chip、Monitor、Failure type、製程比較、Test Flow 分支與規則。

## Report

位於 **Wafer Analysis → Report**，把所選 Lot 或晶圓的結果整合成一份 PowerPoint。

1. 選擇 Flow / Stage、Lot 與晶圓。選片與其他頁面共用。
2. 輸入 **Title**（可留空），並開關要包含的部分：Yield and loss、Wafer maps、Fail Tree、Data chain and sweep check、Function and Monitor correlation、Vmin、Split table and recipe effects、Table of all wafers。
3. 按 **Create PowerPoint**。檔案存到各 Lot 的 `Database/Output/<Lot>/Report/PowerPoint`，畫面列出摘要頁的重點。

- 內容依序為摘要、良率與損失、晶圓圖、Fail Tree 與 Hard／Soft Fail 原因、資料串與交叉分析、Function 對 Monitor 的關聯、Vmin、分批表、recipe 影響、下一步、資料與方法。
- 數字與各頁面相同。表格與圖表可在 PowerPoint 直接編輯。
- 資料串與交叉分析的數字與 **Fail Tree → Data Chain** 相同：各環節剩下的 chip 數、每片晶圓一列的資料串（每頁 9 片）、judge 測項與每個掃描的比對、重現最多失效的 Monitor 的電壓與 Cat 矩陣、Fail Address 分布。
- 沒有資料的部分會略過，原因寫在最後一頁。
- 可能原因是 Logic 的規則，未確認前標示 Suggested。
- 在 Split Analysis 排除或移除的晶圓，只從 recipe 影響中略過。recipe 對原因的影響只用有 Function 資料的晶圓。

## SQLite Maps & Log

收合 Lot 會保留已選晶圓。Maps 會重用已讀取的資料，快速切換時只顯示最後一次選擇的結果。

**Item** 依測項名稱把相同類別放在一起，列出 TNO、名稱、VDDC 電壓（V）與 Test Flow 群組，與 FBM info. 相同；電流分成 ISB_VDDIT、ISB_VDD 與 ISB_VDDC。選 **Current sweep** 可同時比較同一測項的各電壓，或同一電壓的各 pattern；圖表上方的 **Items** 可逐一關閉或開啟測項（O 全開、✕ 全關、Shift + 點擊只留一項），圖表、表格與匯出只包含開啟的測項；電流的三路電壓不同時，依 VDD / VDDC / VDDIT 順序全部顯示，缺值以「—」標記，沒有設定時省略電壓。**Sweep · AFM Reset before every step** 等群組為 Fail Bit Count 的 Sweep Group，用法與 Current sweep 相同，顯示同一 pattern 在各電壓的 FBC。游標停留在選單可查看完整測項和電壓。

Die 數值依視窗及字串長度調整字級和字寬。圖表加粗字體並加入外框。共用的 WT 和版本列在副標題。

**Show values** 預設開啟。每顆 Die 會直接顯示目前單位的量測值，缺值或狀態碼顯示「—」。同一畫面的 Map 使用相同的小數位數：計數顯示整數，其他顯示一位小數，數值很小時自動增加位數。Vmin Map 例外，依各電壓階原本的位數顯示，例如 0.90 與 0.765。Log 只改色階。晶圓圖預設每列最多 5 張。**Zoom** 滑桿向右依序放大至每列 4、3、2、1 張，向左可縮小，旁邊的數字顯示目前欄數。窄視窗會自動減少可用欄數。Maps、Similar Wafers、Yield Table、Vmin info.、FBM info.、Correlation 與 WAT Analysis 的多片晶圓圖各自保留本次使用的縮放選擇。縮放只改變畫面，匯出維持原本排列。PNG 和 SVG 會依當前選項匯出整片地圖。

在 **Maps** 選擇 Version、Index 與 Item，再用按鈕選 Lot 和 Wafer；開啟時不預選任何 Lot。有多個 Stage 時會多出 Stage 選單。Item 只列 Current 與 FBC 測項，依名稱分類，電流排在最前面。**Index** 預設兩類都列，也可只看 **Current** 或 **Fail Bit Count**，分類來自 Test Flow 的 Test Cat.。座標來自該次測試已索引的量測資料。圖上的灰色表示缺值或狀態碼，未出現在任何量測中的位置留白。

### 晶圓分區（Wafer zones）

在 **Maps** 或 **Vmin info.** 勾選 **Wafer zones**，兩頁共用同一組設定。開關每次啟動時為關閉，設定會保留。在 Maps 開關分區時，只更新分區色條、邊界和中位數，保留晶圓順序和各圖內的捲動位置。

- **Center / Middle ring / Edge**：依顆數由中心往外分成三區，預設各約三分之一，距離相同的 Die 不會被拆開。可拖曳 **Center %** 與 **Edge %** 滑塊自訂比例，其餘歸 Middle ring，至少保留 5%。
- **Cartesian quadrants (rotatable)**：以晶圓中心為原點，可選 **Q1–Q2**（兩半）、**Q1–Q3**（各 120°）或 **Q1–Q4**（四象限）。未旋轉時 Q1–Q4 依序為右上、左上、左下、右下。拖曳模擬 wafer 軸線頂端的圓形把手可旋轉，每 5° 一格；也可用 **Rotation** 滑塊調整順時針角度，或在把手上按方向鍵（加 Shift 為 1°）。**Reset** 轉回 0°。角度與區數會一起存入 Saved zones。
- **Custom (A, B, C…)**：在 **Simulated wafer**（模擬 wafer，使用所選 Lot 的 Die 排列，不含量測值）上自行定義區域。先定義 Area A，按住拖曳框選或逐顆點選；再按 **＋ Area B** 定義下一區，依此類推，最多六區。沒選到的 Die 自動成為最後一區（rest）。對同一區已選的 Die 再框或再點一次可取消；選進別區的 Die 會從原本的區移出。點區域名稱可回頭修改，**Undo** 回上一步，**Clear** 全部清除。定義好的區域以 X／Y 座標套用到所有片，稍停一下 Map 與圖表就會更新。
- 每區（含剩餘的 rest）可在旁邊輸入名稱，例如 Notch，圖例、表格與 Excel 會顯示為 `A: Notch`，箱型圖的橫軸仍用字母。
- **Saved zones** 可將目前的分區連同區域名稱存檔：輸入名稱後按 **Save**，之後從清單選取即可套用。同名會改為 **Replace saved**，**Delete** 需按兩次才會刪除。檔案為 `Database/wafer_zones.json`，更新 Studio 版本時隨 Database 一起複製即可沿用。
- **Center X／Center Y**：內中外模式的中心，拖曳滑塊調整，預設取該 Lot 晶粒座標的中間。顯示 Auto 代表使用預設值，**Auto** 按鈕可全部恢復。
- 拖動滑塊或旋轉把手時，模擬 wafer 會立即更新。**Maps** 與 **Vmin info.** 顯示八張 Map 以內時，Map 上的邊界線與中位數也同步更新；張數較多時在停手後更新。
- 同一 Lot 的各片使用相同分區，以該 Lot 所有出現過的 Die 計算。
- 在 **Maps** 與 **Vmin info.** 可按住任一片 Map 的標題，拖到上方的分區區塊，放在模擬 wafer 旁邊對照；Custom 模式下兩邊都能框選或點選區域，結果同步；也可在 Map 上按右鍵選 **Add to Wafer zones**（分區關閉時會自動打開），或從 **Compare with a wafer…** 選擇；按 ✕ 或右鍵的 **Remove from Wafer zones** 移除。下方的 Map 保留原位。

設定好後可按 **Hide wafer** 收起模擬 wafer，分區照常套用；按 **Show wafer** 展開。收折狀態會保留到下次開啟。

#### 尋找類似的 wafer（Analysis）

在 **Maps** 或 **Vmin info.** 選好對照的 wafer 並定義區域後，按 **Find similar wafers →**，**Similar Wafers** 頁會列出資料庫中同一區域有相同異常的所有 Wafer Map，不限目前選取的 Lot 與片號。

- 每片 wafer 都拿區域內的 Die 與自己區域外的 Die 相比，所以整片都偏高或偏低的 wafer 不會列入。
- **Separation** 為區域內讀值較高（或較低）的 Die 配對比例，50% 代表沒有差別。達 67% 且偶然發生的機率低於 1%（Mann-Whitney 檢定）才列為類似，依 Separation 由高到低排列，參考片排第一。**Difference** 為區域內外中位數的差距。
- 內中外與象限模式會自動選參考片差異最大的一區，自訂模式使用目前選取的區域。**Area** 與 **Readings in the area** 可改選區域與方向。
- 比對所有 WT 與 Flow 版本。其他版本以相同的測項名稱與電壓找到對應的 TNO。沒有該測項、沒有讀值或 Die 太少（區域內或區域外少於三顆或不到一半）的 wafer 列在 **not compared**，附上原因。
- Map 可拖曳排序，點數值跳到 Database。**Export all SVG／PNG／Excel** 輸出全部類似的 Map，Excel 另附所有比對結果，檔案存在參考片的 Lot 資料夾。單位沿用開始分析時的設定，Scale、Colors 與 Show values 跟隨 Maps。
- 結果只代表異常位置相似，不代表原因相同。

從 **Vmin info.** 開始時：

- 比對對照 Map 的 Monitor 與目前的 FBC1 bit 設定。其他 Flow 版本以相同的 Monitor 名稱比對，電壓階可以不同，因為每片只和自己區域外的 Die 相比。
- Vmin 以高低順序比較。無 Fail 與 `≤` 視為低於最低電壓階，最高電壓就 Fail 視為最高。`?` 與缺少資料的 Die 不列入比對。讀值相同的配對各算一半。
- 第一次比對要逐片讀取 Fail Address，頁面會顯示進度。結果存在 `Database/Cache/vmin_cache.sqlite3`，之後不必重讀，可隨時刪除，只會重新計算。
- 點 Die 會在 **Vmin info.** 開啟該顆的 Chip Vmin Check，按 **← Analysis** 返回。可輸出 SVG、PNG 與 Excel，Excel 附各片區域內外的 Vmin 中位數與各狀態顆數。

開啟分區時，模擬 wafer 會以顏色顯示目前的分區與各區顆數。Map 會以粗線畫出分區邊界並框住整片 wafer 外圈，模擬 wafer 相同。**Border** 設定線條顏色：**Auto color** 依畫面上所有 Map 的 chip 顏色選出最容易分辨的顏色，**Custom color** 可自行選色，重開後保留。每顆 Die 底部有該區顏色，下方列出各區中位數。**Vmin info.** 的分區作用於 Maps：中位數只計算有確切 Vmin 的 Chip，No fail、低於最低電壓與無法判定的顆數可將滑鼠移到該區查看；Box Plot 與 Histogram 不分區。Excel 表格會多出分區欄位與 Zones 分頁。

**Lots** 可點選或再點一次取消。**Wafers** 每批各一列，同樣可逐片點選、用左側圖標全選或清除。預設一列最多五張，只有一張也可以用 **Zoom** 放大。缺少測項的片會標示無資料。移到 Die 上可同步查看各片相同 X／Y 的數值。點選有數值的 Die 會跳到 **Database** 的 Box plot，自動選好相同的 Lot、片號與測項，標出該顆的點，並在圖表下方列出它的資料（該顆列在第一列並上色）；按 **← Maps** 返回。缺值或狀態碼的 Die 不會跳轉。拖動 Map 標題可調整排列順序（也可在把手上按左右鍵），**Reset order** 恢復原本順序。**Export all SVG**／**Export all PNG** 將畫面上所有 Map 依目前順序與欄數存成一張圖。

**Unit** 可切換 PIN／VMIN 的 V、mV、µV，或 CURRENT 的 A、mA、µA、nA。SQLite 與原始檔不會被換算覆寫。對應版本的 Flow 中只有 Open／Short 會顯示為腳位電壓，ISB 只讀電流。舊索引若無 CURRENT，請核對原始測試紀錄。

色階依所選晶圓的同一測項共同計算，可選 5、7、9 階。同一片內低於 Q1 − 1.5 × IQR 的 Die 為紫色，高於 Q3 + 1.5 × IQR 為紅色。色階端點只採用界內最小與最大實測值，界內數值相同時合併為一色。切換比較對象時，色階會重新計算。

SQLite 地圖與 Database 的 Box plot、Histogram、ECDF 可切換 **Linear / Log**。正值使用 Log10，色階或數值軸含零或負值時使用 SymLog，轉換為 sign(x) × log10(1 + |x|/k)，k 顯示於圖上。原始統計值、離群判定及直方圖分組維持不變。

## Database

在 Item 旁按 **Wafer Maps →**，可將圖表中的批次、晶圓、版本、Stage、測項與電流單位帶到 Maps，不受跨頁選片連動開關限制。請選單一 Stage 的 Current 或整顆晶片的 Fail Bit Count（Whole chip）。點擊圖上資料點後，可按明細列的 **Show die →**，只開啟該片並標示指定 X、Y。原有的 **← Maps** 仍可返回來源頁。

在 **Database** 的 **Box plot** 中，晶圓由左往右排列。片數多時可左右捲動，PNG 和 SVG 會匯出整張圖。

在 **Raw Data → Database only** 可選擇多份 ASC。Studio 把原始檔和可分析的數值儲存在 **Database/lot.sqlite3**。上方按鈕顯示 Lot 前六碼，資料庫有多種測試版本時加註版本，例如 FAX001 · Ver.EA，同一個 Lot 的不同版本各有一個按鈕。可選多個 Lot，並分別選取下方的 wafer。每片只顯示片號，例如 #01。Item、圖表、ASC 來源與報表會依選取範圍更新。既有未標記版本的報表可在 Version not recorded 按鈕查詢。 **Raw Data sources → Export original** 可以還原原始檔到該 Lot 的 Raw_ASC。

- **Current** 統一為 µA，**Vmin** 統一為 V。**Fail Bit Count**（FBC）讀自 ASC 的 FCNTD 欄位。選 Fail Bit Count 測項時，**Block** 可由 Whole chip 改為所有 BLK 或指定 BLK0～BLK255（FBC by BLK）。有效的零值會計入統計。Vmin 的 Pass 代碼、缺值和電流過量程另外計數。
- 所有圖表與 Excel 表格的標題都是測項、VDDC 電壓與單位，例如 ISB VDDIT 0.90V (µA)，副標題列出 TNO、片數、WT、版本及三路電壓。使用 Log 刻度或 Sigma range 時，匯出的圖片會一併註明。
- **Box plot** 依 wafer／STEP 顯示中位數、四分位數與 1.5 × IQR 的離群點。樣式與 Vmin Box Plot 相同，中位數最低與最高的片以藍色（較好）和紅色（較差）標示。預設數值低較好，按 **Lower is better ⇄** 可交換，每個測項分別記住。**Median labels** 可開關中位數數字，兩頁共用。每顆 Chip 一個點，紅點為離群值，滑鼠移到該片可看中位數、四分位數、平均值與最小／最大值，移到點上會列出讀值與對應的 Lot、片號、X／Y（FBC by BLK 另列 BLK），Sigma 圖的點也相同。同一讀值有多顆時提示最多列 8 顆；點選該點會在圖表下方列出 Lot、片號、WT、X／Y 與數值，最多 200 顆。所選讀值超過 12,000 筆，或單片超過 1,024 筆時只畫離群點。**Histogram** 顯示頻數，電流至少有 8 筆及 4 個不同值且標準差大於零時，會加上描述用的高斯擬合曲線。**ECDF** 顯示各數值以下的累積比例。**Gaussian** 與 **Sigma** 見下方「常態分布檢查」。Histogram、Gaussian、ECDF 與 Sigma 以圖例標示 Lot、測試版本與筆數。跨 Lot 比較使用相同 TNO 與量測類型。不同測試版本的 TNO 須在 Test Flow 有相同項目名稱，才會放在同一張比較圖。各組使用獨立顏色，Histogram 共用分箱，各 Lot 資料夾會保留一份匯出圖。箱型圖的 Wafer 標籤同時顯示 WT 和測試版本。ASC 未記錄版本時會顯示 Unknown version。
- 統計值（N、Min、Q1、Median、Q3、IQR、P95、Max、Mean、SD、離群數）不在頁面列出，**Export Excel** 的 Summary 工作表列出每片與全部合計。
- **ECDF** 的 **Reach** 可拖曳滑塊或輸入 0.1～100%，圖上畫出該累積百分比的水平線，並標出各 Lot 對應的 X 值（至少這個比例的讀值小於或等於它），圖例與 Excel 的 Reach 工作表同步列出。滑鼠移到圖上可即時讀取其他百分比，點一下即設為 Reach。設定會保留。此值取實際讀值，Box plot 的 P95 則為內插值，兩者可能略有不同。
- **Max value**可輸入讀值軸的最大數值，避免少數離群值壓縮圖形；留白為自動。每個測項分別記住，切換單位會自動換算。超出的讀值不畫出，Box plot 以紅色 ▲ 標示各片顆數，圖下方列出總數與最高值，統計仍使用全部讀值。資料很多而無法得知確切顆數時只標 ▲，不寫數字。Sweep 的 Box plot 也可設定，各組 sweep 分別記住；中位數超過上限時，連線在上緣截斷。
- 點圖表標題可直接修改文字，Enter 儲存、Esc 取消、**Reset title** 還原，匯出的圖片與 Excel 使用相同標題。Vmin Box Plot 也適用。修改的標題保留到關閉 Studio 為止。
- 五個頁面選取 Lot 與 wafer 的方式相同：點 Lot 展開該批，不預選片號，再逐片點選。Lots 列的 O／✕ 選取或清除全部 Lot，每個 Lot 列的 O／✕ 選取或清除該批的片號。未選取時 ✕ 亮起，全選時 O 亮起，只選部分時 O 改為外框與半滿的圓，移到上面會顯示已選數量。按住 Shift 點擊只保留該 Lot 或該片。右側顯示已選的批數與片數。各頁 25 片以內的片號都排在同一列，視窗較窄時省略 `#`。
- **拆分 Lot（子批）**：在任一頁的 Lot 列按分岔圖標（**Split or rename**），選一組後點選或拖曳片號，即可把片號分給該組；**+ Add group** 增加組別，最多 12 組。每組的 Lot ID 可自行輸入（1～24 字，可用中文，不可與其他 Lot 重複），只改名不拆分也可以，沒有片號的組別不會保存。儲存後每組在各頁都當成獨立的 Lot：各有一列、一個顏色，圖表統計、圖例與 Excel 分開計算。**Restore** 還原成一批。**Restore** 也會取消圖表標籤。只想改圖表上的名稱時，直接點 Database 圖上的 Lot 標籤（box plot 上方色條或圖例），輸入後按 Enter；只有 Database 的圖表與匯出圖改用這個標籤，Lot 選單、其他頁面與 Excel 仍顯示 Lot ID。Esc 取消，清空恢復。每個標籤只改自己：色條或圖例代表單片晶圓（By wafer）或 Lot 的某一站時，只改那一片或那一站，不影響同批其他標籤。**Ctrl + Z** 逐步回到上一個名稱（關閉程式後不保留步驟）。輸入框旁的重置圖示直接恢復原名。也可按該 Lot 列右側的重置圖示，把該 Lot 與其晶圓恢復成 Lot ID；Lots 列的重置圖示一次重置所有已選的 Lot。圖示只在有標籤時出現。
- 拆分只影響顯示與統計，資料庫的原始資料不變。設定存於 `Database/Settings/lot_splits.json`，更新 Studio 時隨 `Database` 一起帶走。輸出資料夾仍使用原本的 Lot 前六碼；Analysis 顯示原本的 Lot。
- **By Lot／By wafer**：Gaussian、ECDF 與 Sigma 可切換為每片晶圓一條曲線，預設 By Lot。Gaussian 在 By wafer 只畫曲線，不畫長條。滑鼠移到曲線或圖例名稱上會突顯該片。每片晶圓使用對比明顯的不同顏色，多個 Lot 時各用一段色系；Sigma 則維持每個 Lot 同一色系。三種圖都將中位數最好與最差的晶圓標為藍色與紅色粗線，其他晶圓不使用這兩種顏色，以 **Lower is better ⇄** 對調。圖例使用簡寫，例如 FAX000 #01 寫成 X000#01；簡寫後會重複的 Lot 保留較長的名稱。Excel 逐片列出並使用完整名稱。
- **Legend** 開關圖例，匯出的圖片一致，設定會保留。Box plot 的圖例是最好／最差標記，不受影響。
- **標記線**：按 **+ Mark line** 在指定讀值畫線，例如 ISB Current 區分 C1 與 C2 的界線。數值可輸入或拖曳，旁邊可寫註解（最多 60 字），點圖上的註解也能修改。每條線顯示高於、以及等於或低於它的顆數，**List chips** 列出 Lot、片號、X／Y 與讀值。每個測項最多 4 條，五種圖共用並自動保存。圖片匯出包含標記線，Excel 增加 Mark lines（每片顆數）與 Line 1～4（chip 清單）工作表。Sweep 也可使用，計數為所有開啟測項的讀值筆數，清單與 Excel 分別列出各測項。
- 同時看兩種圖：按住圖表上方的類型（例如 **Gaussian**）往下拖到左半或右半放開。拖動中間的分隔桿調整左右寬度，按兩下恢復各半，推到最邊緣或按 **✕** 關閉那一側。**Both charts** 列的 Scale、Unit、Max value 兩張圖共用。視窗太窄時改為上下排列。
- 所有圖都可拖曳圖表右側的把手縮短寬度，或在 **Width** 直接輸入 30～100%。各圖共用同一個寬度，重開後會保留，匯出的圖片相同。按兩下把手恢復 100%。Database 的圖還可以拖曳底部的把手，或在 **Height** 輸入 260～900 px 調整高度，按兩下把手或清空欄位恢復預設。片數太多放不下時可左右捲動。Vmin Box Plot 使用自己的 **Width** 滑塊調整每片寬度。
- 已存在的相同 ASC 會依 SHA-256 跳過。同一完整 Lot／wafer／STEP 可保存不同測試版本。同一版本的來源若有內容衝突，Studio 會保留先前匯入的檔案並提示。若 ASC 只有 Fail Address 等非數值分布資料，仍可保存及還原原檔。

### 常態分布檢查

兩張圖共用 **Sigma range** 滑塊，可選 ±1σ～±6σ，每格 0.5σ，每個 Lot 一種顏色。

- **Gaussian**：直方圖加上相同平均值與標準差的常態曲線，實線為平均值，虛線為 ±nσ。下方表格列出各 Lot 在 ±nσ 內、低於及高於範圍的筆數與比例，**Normal %** 是理想常態分布應有的比例。標準差以全部讀值計算，包含離群值，因此離群值多時曲線會變寬。Log 刻度下，若 −nσ 小於或等於零則不畫該線。
- **Sigma**：常態機率圖。縱軸是累積比例換算成的 σ，以 (排名 − 0.5) ÷ 筆數計算，相同讀值取中間排名。虛線通過 Q1 與 Q3，點越貼近虛線越接近常態。縮小 Sigma range 時，超出範圍的點不畫，橫軸會重新貼合剩下的點。

量測報表存放於 **Database／Output／Lot 前六碼／功能資料夾**，例如 FAX001 的報表放在 Wafer_Measurement。圖片與圖表的 Excel 表格也在同一個 Lot 資料夾，依分類存放，見「圖表匯出」。報表索引使用相對路徑，把 Database 和 Database/Output 一起搬移後，仍能從 **Saved outputs** 開啟。舊版存在 Database 內 LOT_Charts 的圖片會留在原處，也能照常開啟。v1.8.10／v1.8.11 的既有資料庫可直接讀取，首次寫入時會更新資料庫索引。Test Flow 設定也會隨 Database 一起搬移。

新版無損壓縮資料庫中的 256-BLK 計數。既有資料庫可直接開啟。

圖表寬度、Sigma 範圍、Wafer zones、側欄收折與 Show values 等畫面設定存於 `Database/Settings/settings.json`，重開後保留，更新版本時隨 `Database` 一起帶走。

**Setting → Stage Temperature** 為 WT2、WT3、FT2、FT3、QT2、QT3 選擇高溫（**High**）或低溫（**Low**），再點一次取消。**Test data** 欄與資料庫比對，列出該站晶圓數；有資料但未設定溫度時以紅字提醒。溫度顯示於 Flow / Stage 選單、Wafer Map 與圖表標題下方的站別後面，不影響計算；報告（PowerPoint）與 Excel 的站別欄位不變。設定存於 `Database/Settings/settings.json`。

**Setting → Address Failure Type** 設定 WL（同一條 WL 上共幾顆 Fail Bit，跨 16 個 IO）、BL（同一個 IO 的同一條 BL 上共幾顆），不連續都算，以及 Huge-Bits（相連區域內幾顆 Fail Bit）的門檻，以及 IO 是否跨鄰近 IO 相連。**Whole line** 設定整條線至少多少比例 Fail 才算整條。留空時使用灰字的預設值 8、8、16、90 %。預設只是起始值，請依產品調整。

**FBM info.** 依位址將 Fail Bit 分類。在 **Item** 選擇測項，再選 Lot 和 Wafer。**Index** 預設為 **Address items**，只列出會記錄 Fail Bit 位址的測項（Monitor 掃描與指定的 TNO），依測項名稱分類；資料庫還沒有資料的列在最下方 **No data yet**，不能點選。改成 **All items** 會加上其他在 Raw Data 中有 FCNTD 的測項。Flow 使用不同 TNO 編號時，會列出所有測項。**Sweep** 群組由高電壓往下累計，包含各 Monitor 與同一 pattern 的其他測項，並依 AFM Reset 標示是否可能含其他 pattern 的 Fail；其他測項各自獨立，不累加。Test Flow 的 **AFM Reset** 列會清除 Fail address，下一個測項不繼承前面的位址；選單群組標示 **no AFM Reset, TNO … to …** 時，該段測項共用位址，後面的測項可能包含前面測項（含其他 pattern）的 Fail。表格列出各電壓每一類的筆數或 Fail Bit 數；**Ratio** 改為「有這一類的 Chip 數 ÷ **Chip count**」的百分比，同一顆 Chip 有多種類別時每類都算，因此各類相加可能超過 100 %，點電壓切換下方 Wafer Map。

| 類別 | 判斷方式 |
| --- | --- |
| Huge-Bits | 相連顆數達到門檻，而且是一整塊，不是細長的線。並排的 BL 或 WL 不論幾條，每條各算 1 筆 |
| BL | 同一個 IO 的同一條 BL 上，顆數達到門檻，不連續也算 |
| WL | 同一條 WL 上，跨所有 IO 的顆數達到門檻，不連續也算 |
| BL／WL Whole | 整條：該線 90 % 以上 Fail（BL 共 1,024 顆，WL 共 256 顆） |
| BL／WL Partial | 半條：過半的 Fail 集中在一段，該段填滿 80 % 以上，長度不一定是一半 |
| BL／WL Scattered | 零散：其餘達到門檻的線 |
| 4-Bits | 2 × 2 |
| 2-Bits (V)／(H) | 上下相鄰／左右相鄰的 2 顆 |
| Others | 其他相連形狀 |
| 1-Bit | 單獨 1 顆，斜角不算相連 |

- Wafer Map 預設為 **All types**：一顆 chip 有多種類型時同時顯示，每種一個字母並使用該類型的底色，最多三個。1 = 1-Bit、V／H = 2-Bits、4 = 4-Bits、G = Huge-Bits、B = BL、W = WL、X = Others，例如 `1V`、`1BW`、`1BX`。超過三種時保留較大的類型並加底線，游標移到 chip 上會列出全部。只有一種類型時沿用原本的代號（例如 BLw）。匯出 Excel 時文字相同，儲存格只能有一種底色，使用最主要的類型。
- **Failure Types** 以圖片說明每一類，BL、WL、Huge-Bits 的圖與數字隨 Setting 的門檻更新。判斷規則、判斷順序的流程圖與範圍示意圖在 **Guide → FBM info.**。右上角可收折，點圖片只看該類別的 Map，再點一次還原。
- Map 以 Huge-Bits、BL、WL、4-Bits、2-Bits、Others、1-Bit 的順序取最前面的一類代表 Chip。**Show** 可改看單一類別的數量。
- 點 Chip 列出每筆 Fail 的 BLK、WL、IO、BL 與佔整條線的比例。上方按鈕篩選類別，清單、圖與 Excel 只含篩選結果。左側清單先列 100 筆，按 **Show all** 顯示其餘的；點任一筆，右上方會顯示它的 Bit map 與在 **BLK Map** 上的位置。Bit map 可用 **+**、**−** 或 Ctrl＋滾輪在 6～256 bit 之間縮放，**Fit** 恢復。右下方 **Chip Map** 是全部 256 個 BLK，BLK 0 在左上角，由上往下排，每欄 16 個，和 Vmin info. 的 **BLK Vmin Map** 相同：圓圈越大失效越多，長條是 BL 或 WL。**BLK** 選單從 Fail bit 最多的 BLK 排起，選擇後（或直接點擊 BLK）只看該 BLK。
- 自動判斷的類型可以手動更改。在清單點選一筆失效（Ctrl 或 Shift＋點擊可多選），選擇類型後按 **Change**。同一個 BLK 的多筆可勾選 **As one failure** 合併成一筆。**Sort again without …** 排除目前的類型，用後面的規則重新自動判斷：Huge-Bits 變成 BL、WL 與較小的形狀，BL／WL 變成 2-Bits (V)、2-Bits (H)、1-Bit 或 Others（連續三顆以上），可逐階往下，也可再逐筆更改。**These fail bits** 套用到完全相同的 Bit，**All voltages** 也套用到其他電壓中至少一半 Bit 相同的失效。清單會保留原本的類型（was …），晶圓圖以右上角的深色標記表示，**Back to automatic** 可還原。
- 手動更改存於 `Database/Settings/failure_types.json`，備份 Database 時一併保留。Vmin info. 的類別篩選、Fail Tree、Data Chain、Recipe Tree 與 Report 會使用新的類型；Raw data、Cat 與 FBC 不變。匯出的 Excel 失效清單另有 **Automatic type** 欄。
- 較高電壓 Fail 過的 Bit，在更低電壓都算 Fail。＊ 表示 Fail Bit > Recorded，只分類有紀錄的位址。

## Split Analysis

**Split Analysis** 用拖曳的方式建立分批表，並比較各條件的 Vmin、ISB 與 Fail bit。上方 **Parts** 是元件區：每個 Layer 底下列出它自己的 Recipe，再下面是 Lots。下方是分批表：Lot 與 Wafer 在 X 軸，Key layer 在 Y 軸。同一個 Lot 內相鄰的 Wafer 使用同一個 Recipe 時，合併成一條色塊。

| 元件 | 拖曳 | 結果 |
|---|---|---|
| Recipe（元件區） | 拖到格子 | 放上一片；拖到已框選的範圍會一次填滿。先選好格子再點 Recipe 也可以。放到別的 Layer 時，那個 Layer 也會列出它 |
| Recipe 色塊 | 拖兩端 | 拉長或縮短，會蓋掉經過的 Recipe |
| Recipe 色塊 | 拖中間 | 移動，按住 Ctrl 為複製，可跨 Layer、跨 Lot。先再點一次選取單片，就只拖出那一片 |
| Layer | 從元件區拖入，或拖曳表格左側的 Layer | 加入一列或換順序，拖曳表格左側的 Layer 時按住 Ctrl 為複製整列 |
| Lot | 從元件區拖入，或拖曳 Lot 標題 | 加入表格或換順序，按住 Ctrl 拖曳標題到另一個 Lot 上為複製全部條件 |
| Wafer 編號 | 在同一個 Lot 內拖曳 | 換位置，各 Layer 的 Recipe 跟著走，色塊依新的相鄰關係自動合併或拆開。可先點第一片、按住 Shift 點最後一片，再一起拖 |
| Wafer 編號 | 按住 Ctrl 拖到另一片 | 把所有 Layer 的條件複製過去，可跨 Lot |

- **Group wafers**（選取某一層後出現在表格上方，或在 Layer 上按右鍵）把該層相同 Recipe 的 Wafer 排在一起。**Order by number** 恢復 #01～#25。順序只影響顯示、匯出表格的欄位與貼上的位置，每片 Wafer 的條件和比較結果不變。
- 元件區的 ▾ 收折單一 Layer，**Collapse all** 收折全部，**Hide** 收折 Lots。分批表的 **Collapse** 把每一列變矮，仍看得到 Layer 與色塊，也可以繼續拖曳。收折狀態會保留。
- 任何元件拖到 **Drop here to remove** 就會移除。Lot 只是移出表格，條件與測試資料都保留；仍有 Lot 在用的 Recipe 或 Layer（包括沒顯示在表中的 Lot）會先列出是哪些 Lot，按 **Remove everywhere** 才一併移除，**Undo** 可以復原。
- 在任何元件上按右鍵可改名、複製或移除。色塊的 **Rename here** 只改這一塊，**Rename in this layer, all Lots** 會改所有 Lot 在這一層的同名 Recipe，其他 Layer 的同名 Recipe 不受影響。複製後在目的地按右鍵選 **Paste**。Lot 改名只改 Split Analysis 內顯示的名稱（最多 24 字，清空即恢復），資料庫與匯出資料夾的 Lot ID 不變。
- 拖曳時停在表格邊緣會自動捲動，按 Esc 取消。點色塊選取整塊，再點一次只選該片，在空白處拖曳可框選多格。
- 也可以選取格子後直接輸入 Recipe 名稱，**Enter** 完成。支援 Ctrl+C／X／V（可與 Excel 互貼）、Delete、Ctrl+Z／Y。選取多種 Recipe 時，拖曳右下角的小方塊會依序重複。
- 還沒用在任何 Layer 的舊 Recipe 列在 **No layer yet**，拖到表格後就歸到該 Layer。
- 資料庫還沒有的 Lot 可在 **Other Lot ID** 輸入前六碼後按 **Add**。Wafer 編號呈淺灰色表示資料庫沒有該片的測試資料。
- 每次修改會自動存入 `Database/Settings/split_tables.json`，更新 Studio 時隨 `Database` 一起帶走。

**Compare Conditions** 右上角選指標，再選測項：**Vmin**（Chip 的平均電壓 step）、**ISB**（Chip 電流的中位數）、**Monitor fail bits** 與 **Function fail bits**（Fail bit 數超過輸入數字的 Chip 比例，已排除 DC fail）。四種指標都是越低越好。

- **Impact Ranking**：把所有 Key layer 一起放進線性模型，扣掉 Lot 差異與其他 Layer 的影響後，依影響大小排列每個 Recipe。長條是各 Layer 能解釋的差異比例，細線是 95 % 範圍，藍色較好、紅色較差、灰色不明顯。兩個 Recipe 一起使用的效果與相加不同時，列在 **Recipes that act together**，須視為一組判斷。輸入 **Difference that matters** 可看出這麼大的差異是否已排除，或大約還要幾片晶圓。**Cannot be separated** 表示兩個 Layer 永遠一起變，無法分開判斷。
- **Key Layers**：每個 Layer 一列，點一下展開或收起，可同時展開多個對照。**Expand all**／**Collapse all** 一次全部展開或收起。

展開的 Layer 直接比較該層不同 Recipe（條件），沒有扣掉其他 Layer 的影響：

- 以 Wafer 為單位，且只在同一個 Lot 內比較，再合併各 Lot。**Shift** 是相差幾個電壓 step、µA 或百分點，負值表示較好。
- **Result** 只有在偶然發生的機率低於 5 %（排列檢定，依條件數校正）時才判為有差異（例如 Lower Vmin、Higher ISB、More fail chips）。每邊少於約 4 片時顯示 Too few wafers。兩個條件不在同一個 Lot 時無法比較。
- **Also changes** 列出在這些 Wafer 上同時不同的其他 Key layer，差異可能來自它們。
- **Reference** 預設為名稱以 BSL、Base、POR、STD、Control 開頭的條件，否則為片數最多的條件。

更新 Studio 請見「資料夾與更新版本」。

### Recipe Tree

在 **Compare Conditions** 選 **Recipe Tree**，從 recipe 往下追：變差的讀值 → Fail Cat → Failure type → 可能原因。

- 讀值與影響量和 **All Readings** 相同，也用同一份讀值清單。讀值以下的數字是每片失效 chip 比例的變化（百分點），已固定 Lot 與其他 key layer。
- 紅色為明顯變差，藍色為明顯變好，灰色為不明顯，只能當線索。
- **Only what gets worse** 只顯示增加的分支，關閉後顯示全部。
- 點卡片後列出各 recipe 的平均、可能原因與失效 chip，並可跳到 Vmin info. 或 FBM info.。

## 圖表匯出

圖片與表格都存到 **Database/Output**，資料夾依 **Lot 前六碼／分類／Item Name** 自動建立：

```
Database/Output/FAX000/ISB/ISB VDDC/TNO112 Wafer Maps 5 wafers.png
Database/Output/FAX000/FBC/Scan0/TNO240 FBC tables.xlsx
Database/Output/FAX000/Vmin/Scan0/Vmin Box Plot FBC1 0bit.xlsx
Database/Output/FAX000/Yield/BL=1/Yield Table BL=1 5 wafers.xlsx
```

Item Name 取自 Flow，沒有名稱時使用 TNO 編號。一張圖包含多個 Lot 時，每個 Lot 的資料夾各存一份。同名檔案不會被覆蓋，會加上 _001。匯出後會自動開啟所在的資料夾。

各頁圖表都有 **Export Excel**，內容為圖表背後的資料：

| 頁面 | Excel 內容 |
| --- | --- |
| Database | 每片統計值、每顆讀值、Histogram、ECDF、Gaussian（±1σ～±6σ 內外筆數）、Sigma |
| Maps | 保留顏色與排列的 Map、每片摘要、每顆 Die 的 X／Y／數值 |
| Yield Table | Yield Table、Cat Map、First Fail 統計 |
| Vmin | Box Plot、ECDF、0–n bit 比較、Sigma（各電壓 σ、Fail Bit 與 bit fail rate、每顆 Chip）、Correlation（相關係數、各電壓階 Chip 數、每片中位數、每顆 Chip）、Wafer Map、兩張直方圖、Chip Vmin Check 與 BLK Vmin Map |

**Vmin info.** 的 Box Plot、ECDF、0–n bit、Sigma、Correlation、Wafer Map、兩張直方圖、Chip Vmin Check 與 BLK Vmin Map 也可用 **Export SVG**／**Export PNG** 輸出圖片。Wafer Map 依畫面順序合成一張；Box Plot、ECDF 與 Sigma 選 **Separate** 時各圖上下排成一張。

所有 Excel 輸出（含圖表）使用 Calibri，欄寬自動符合內容；超長文字最多約 100 個字元寬，Map 的各欄同寬。Database、Maps 和 Yield Table 的 Excel 儲存格顯示一位小數，點選儲存格可看到完整數值。

### 匯出後自動開啟資料夾

圖片或 Excel 儲存成功後，會自動開啟檔案所在的資料夾並選取該檔案。一次存到多個 Lot 時，只開啟第一個 Lot 的資料夾，其他 Lot 的資料夾裡也有同一份檔案。

### 圖片格式

圖表旁提供 **Export SVG**（可縮放向量原圖）及 **Export PNG**（白底高解析圖片）。支援 Database 的各圖與 Maps。三張 Vmin Map 可各別匯出並保留共同色階圖例。

匯出會保存整張圖的座標、電壓標籤、雙座標軸、顏色與適用的圖例，另附圖名及 Lot／測項範圍；不含按鈕與提示浮窗，不受目前捲動位置裁切。SVG 嵌入圖形樣式，Maps 的色階條位於標題列右側，數值標在兩色交界處，圖片較窄時移到標題下方。PNG 一般使用原圖尺寸的 3 倍；大圖自動降低倍率以限制為最多 3,200 萬像素、單邊 16,000 像素。單檔上限 32 MiB。檔案副檔名依所選格式統一。
