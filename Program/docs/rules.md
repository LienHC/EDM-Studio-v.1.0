# EDM Studio 規則

修改任何計算、介面或輸出前先讀對應的一節。標明「使用者確認」或「使用者要求」的規則，未經使用者同意不得更改；標明「使用者未指定」的值是開發時訂的，可以討論調整。檔名未註明位置時，都在 `Program` 內。

## SRAM Vmin 判定原則（上下文壓縮與交接時保留）

每次恢復工作、修改或驗收 Vmin 時先核對本節。

- 一般降壓掃描中，n bit Vmin 的 n 是允許的最大 Fail Bit Count。FBC ≤ n 仍為 Pass。首次 FBC > n 時，取緊鄰前一個已確認 Pass 的電壓 Step。若缺少前一個有效 Pass，不推算電壓。
- 必測範例：0.92 V 時 FBC = 0，0.90 V 時首次 FBC = 1，則 **0 bit Vmin = 0.92 V**。若再降到 0.88 V 時 FBC = 3，則 1 bit 與 2 bit Vmin 均為 0.90 V。

## Vmin 頁面判定原則（2026-12-23 使用者確認，2026-12-24 四次修正 n bit 定義，以下列規則為準，優先於上節）

上節只適用於 Extra BLK Analysis。Extra BLK Analysis 與 Batch export 已移除，待日後重建。Vmin 頁面（`vmin_workspace.py`）使用以下規則：

- 只使用 Flow A 欄（Type）為 Monitor 的測項。Function 為 Go/No-Go，不納入 Vmin。
- 每個 Monitor 各自計算、各一張 Map，不合併，也不取共同電壓階。
- n 是一顆 Chip 最多允許的 Fail Bit 數。由高電壓往下累計不重複的 Fail Address，逐個電壓（column）看 F 的數目：第一個剛好等於 n 的電壓就是 n bit Vmin；沒有剛好等於 n、直接超過 n 時，取超過的那個電壓往左（高電壓）一階。與上一個 Fail 相隔幾階無關（2026-12-24 使用者確認）。0 bit 取第一個 Fail 的左邊一階。最高電壓就超過 n 個時顯示 —。同一電壓可能一次新增多個 Address，須整批累計。
- 曾經 Fail 的 Address 在更低電壓轉為 Pass（shmoo hole）時一律補為 Fail，計入累計數量，Chip Vmin Check 也顯示 F。Address 清單依首次 Fail 電壓由高到低排列。
- 必測範例：0.90 V 沒有 Fail，0.81 V 新增 3 個，0.765 V 新增 1 個，0.72 V 新增 6 個，則 0～2 bit = 0.90 V，3 bit = 0.81 V，4～9 bit = 0.765 V，10 bit = 0.72 V。另一例：1.20 V 與 0.72 V 累計都是 1 個，0.68 V 起都是 2 個，則 0 bit = —，1 bit = 1.20 V，2 bit = 0.68 V，3 bit = ≤最低測試電壓。又一例：累計 1.035 V 起 1 個，0.765 V 起 2 個，0.72 V 起 6 個，則 1 bit = 1.035 V，2～5 bit = 0.765 V，6 bit = 0.72 V。
- 測到最低電壓仍不足 n 個時顯示 ≤最低測試電壓（2026-12-24 由 < 改為 ≤，因為再往下一階就超過 n 個時，最低測試電壓本身就是 Vmin）。最高電壓就超過 n 個時顯示 —。全部無 Fail 為淺藍色。
- Monitor 每個 TNO 最多輸出 1,000 筆 Address。以 FBC 補足數量，無法確定在哪一階超過或達到時顯示 ?。
- BLK Vmin 使用相同規則，但只以該 BLK 已記錄的 Fail Address 決定電壓。因輸出上限而無法由已記錄的 Address 判定時，顯示灰色 ＊ 並在 Map 下方註明（2026-12-24 由 — 改為 ＊，避免與 >最高電壓的 — 混淆），不得顯示為無 Fail。FBC 能證明該 BLK 不足 n 個時，即使一筆都沒記錄到，也顯示 ≤最低測試電壓。邏輯圖見 blk-vmin-logic.png。
- 所有 Excel 輸出（含圖表）使用 Calibri，欄寬自動符合內容，一律經由 `excel_book.py`（2026-12-24）。
- 0–n bit 的 Excel 套用畫面表格的顏色（2026-12-26 使用者要求），兩邊都由 `vmin.js` 的 `rankLook` 決定。表格的排序與篩選不影響 Excel，Excel 一律依頁面順序列出全部的列。
- Guide 的 Sigma 互動圖（2026-12-26 使用者要求，`guide.js` 的 `bellPicture`）只用示範數值，不讀取使用者資料，並註明不是晶圓資料。點擊後放大、背景淡出，專注在圖上。
- Vmin info. 的 Correlation 分頁（2026-12-26 使用者選擇並命名，原 Read vs Write；與 Correlation 頁不同，計算在 `split_overview.chip_relation`）以同一顆 chip 比較兩個 Monitor 的 Vmin，只看讀寫，不含 ISB 等其他項目。相關係數為 Spearman，晶圓內與晶圓間（同一 Lot 內各片中位數）分開計算，不可混用。電壓階、≤ 與 > 的位置和 0–n bit 相同，—（最高電壓就超過 n 個）算最高的位置；缺資料與 ? 不列入並標示顆數。≤ 或 > 只知道界限，無法比較高低時列為 Same step or not known。chip 之間不獨立，因此不提供晶圓內的機率。每片至少 20 顆才列出該片的 r，是開發時訂的值。By chip 每個 Lot 一張圖並以 Lot 名稱為標題（同日使用者要求），各圖的軸與圓點比例必須相同，相關係數只用該 Lot；Worst 依各 Monitor 分別標示，判斷同 Box Plot（中位數，相同時比平均）。By wafer 維持一張圖。
- Vmin Box Plot 每片 Wafer 一個 box。選多個 Monitor 時可切換並排（預設，合成一張圖）或每個 Monitor 一張圖，計算仍各自獨立（2026-12-24）。中位數最低與最高以藍色（較好）、紅色（較差）標示，中位數相同時比平均值，可交換好壞。縱軸依所選 Monitor 的 sweep 範圍，不使用固定電壓。每個測試電壓階等距排列，不按電壓差比例，只顯示電壓數字，不標示 break。只有確定電壓的 Chip 列入 box，不得以任何電壓代入計算。—、? 與缺資料合併為軸外的 Can't Judge，≤最低電壓畫在軸外；無 Fail 不畫在圖上，只列在 tooltip 與 Excel 資料表。片號一律顯示 #01 格式。提供 Studio 與 Excel 兩種風格；Export Excel 由 vmin_excel.py 產生可編輯的圖表，配色與頁面 Excel 風格一致。Wafer Map 下方不放電壓圖例。
- 0–n bit 下方的 Vmin level of every chip 直接使用 Database 的 `lotGroupPlot`（2026-12-25 使用者要求），外觀只改 `lot.js`，不得在 `vmin.js` 另畫一份。Chip Vmin Check 與 BLK 的 Fail Address 表不放 Why 欄（同日使用者要求移除）。
- Sigma 分頁為 bit 等級統計（2026-12-24 使用者確認）：所有 Chip 在各電壓的累計不重複 Fail Bit ÷（Chip 數 × 每顆 bit 數），換算為單邊常態 σ。與 n bit 定義無關，不以 BLK 為 Base。Address 範圍為 256 BLK × 1024 WL × 16 BL × 16 IO = 64 Mbit（預設值，可修改）。Chip 的 Vmin 為離散且兩端截斷的電壓階，不套用高斯分布或 mean ± σ。離群 Chip 預設不排除。
- 介面、匯出與文件一律稱 FBC，即 ASC 的 FCNTD 欄位（2026-12-24）。例外：Chip／BLK Vmin 檢查表的表頭寫 Fail Bit :、Recorded :、Total :，以免與 FBC1 混淆。讀取 ASC 的程式仍比對 FCNTD，不可改名。
- ASC 的 FBC by BLK 記錄 256 個 BLK 各自的 FBC，加總等於該 TNO 的 FBC。Address 未超過 1,000 筆時，Address 筆數也等於這個加總。超過時用它判斷哪些 BLK 還有未記錄的 Fail Bit。

## FBM info.（Address Failure Type，2026-12-24 使用者同意以建議規則建立）

- 類別為 1-Bit、2-Bits (V)、2-Bits (H)、4-Bits、BL、WL、Huge-Bits，其餘形狀歸為 Others 並列出顆數，不拆成較小的類別。計算在 `fbm_workspace.py`，每顆 Fail Bit 只算一次。
- BL 看同一個 BLK、同一個 IO 的同一條 BL 上**累計**幾顆 Fail Bit，WL 看同一個 BLK 的同一條 WL（跨 16 個 IO）累計幾顆，不連續都算（使用者 2026-12-24 確認）。先認最長的線，之後的線要有至少半個門檻的 Bit 不在已認定的線上，避免多條整條 WL 讓每條 BL 都湊到門檻。整條 BL Fail、旁邊正常時算 BL，不算 Huge-Bits（使用者確認），WL 比照。交叉算 BL + WL，交叉點只算一次。並排的線每條各算 1 筆（使用者 2026-12-24確認）。多條 WL 並排時，不因每個 IO 內各自成塊而算成多個 Huge-Bits。
- BL、WL 各分為 Whole、Partial、Scattered（使用者 2026-12-24 要求並同意判斷方式）。該線全部位元（BL 1,024、WL 256）達 90 %（Setting 可改，`studio.fbmWhole`）為 Whole；過半的 Fail Bit 落在一段填滿 80 % 以上的區間為 Partial；其餘為 Scattered。範圍示意圖只畫 BL、WL、Huge-Bits、Others（使用者確認）。
- Vmin info. 可選只看部分類別（預設全部）。每個 BLK 以位址完整的最低電壓分類一次，之後長成 BL 或 Huge-Bits 的 Bit 在高電壓也屬於該類別。位址不完整的部分列為無法判定，不推測類別。
- 相連顆數達到 Huge-Bits 門檻，且長邊小於短邊兩倍、外框內至少 40 % 是 Fail Bit，整塊算 Huge-Bits。細長的實心區塊不算，並排的整條 BL 或 WL 不論幾條都每條各算 1 筆（使用者 2026-12-24 選擇）。使用者以 16 顆的不規則圖形詢問後加入，該圖列在測試中。兩倍與 40 % 是開發時訂的值，使用者未指定。
- 手動更改類型（2026-12-25 使用者要求）：存於 `Database/Settings/failure_types.json`（`fbm_changes.py`），以 Raw data 的 sha256、X、Y 與確切的 Fail Address 記錄，不改動自動判斷與原始資料。所有頁面一律經由 `fbm_workspace.sorted_types` 取得類型，不得直接用 `classify`，以保持一致。只有當這些 Bit 剛好是一筆或多筆完整的失效時才套用。清單、匯出與晶圓圖須標明哪些是手動更改。All voltages 的一半 Bit 門檻、預設只套用到相同的 Bit、以及只能合併同一個 BLK，是開發時訂的，使用者未指定。
- Sort again without …（2026-12-25 使用者要求）：排除目前較高優先的類型，由程式用後面的規則重新判斷（`sort_again`）。Huge-Bits 排除後判斷 BL／WL 與較小形狀（存為 `No Huge-Bits`），BL／WL 排除後只判斷較小形狀（存為 `Split`）。先於其他手動更改套用，由整體到部分。對任一筆按 Back to automatic 時整筆一起還原。4-Bits 以下不提供，因為排除後只會剩 Others。連續三顆以上歸為 Others，沿用原本的形狀定義。
- BLK 0～255 的排列（2026-12-25 使用者確認）：BLK 0 在左上角，由上往下，每欄 16 個，再換右邊一欄。所有 BLK 排列圖與匯出一律用 `app.js` 的 `blkColumn`、`blkRow`、`blkAt`，不得另寫算式。
- Wafer Map 同時顯示一顆 chip 的多種類型（2026-12-25 使用者要求）：每種一個字母，最多三個（`app.js` 的 `typeParts`）。使用者指定 1-Bit + 2-Bits (V) = `1V`、1 + BL + WL = `1BW`、1 + BL + Others = `1BX`。Huge-Bits 用 G，以及超過三種時依 `failureTypes` 的順序保留前三種並加底線，是開發時訂的。只影響顯示，不影響分類與計數。
- 斜角不算相連。每個 BLK 分開看。每個電壓分開分類，並先補齊 shmoo hole。Fail Bit > Recorded 時只分類有紀錄的位址，並標記 ＊。
- 門檻在 Setting 設定，留空時用預設 WL 8、BL 8、Huge-Bits 16、同一個 IO 內才算相連。這些預設是開發時訂的起始值，實際門檻以及 WL／BL／IO 編號是否為實體相鄰順序，待使用者以公司資料確認。
- 站別溫度（2026-12-25 使用者要求）：Setting 為 WT2、WT3、FT2、FT3、QT2、QT3 選擇高溫或低溫，存於 `settings.json` 的 `stage_temperatures`。ASC 沒有溫度資訊，未選擇時不推測。目前資料只有 WT，FT／QT 僅保留設定，等使用者補充。溫度只用於顯示（`stageText`、`stageMenuText`）與資料比對，不影響任何判定；`lotStageLabel` 與 scope 是比對用的鍵值，不得加入溫度文字。

### Sweep Group（2026-12-25 使用者要求）

- FBM info. 的 sweep 由 Flow 產生，不寫死 TNO：各 Monitor（`vmin_workspace.monitor_groups`）、同一階段與 pattern 的測項（`fbm_workspace.pattern_sweeps`），以及從一次 AFM Reset 起輪流測試的多個 pattern 合併成一組（`joint_sweeps`）。名稱中等於測試電壓的數字與類型括號內的文字不算 pattern 或階段。
- 電壓沒有低於前面所有測項時不列入（例如最後才測的 1.26 V、Stress 之後的 Scan4N）。沒有 Fail address 的測項（SWT、Register）不組成 sweep。
- `sweep_kind` 依 AFM Reset 分三類：每一階前都有 Reset、沒有 Reset 但只含自己的 pattern、沒有 Reset 且可能含其他 pattern 的 Fail。Flow 沒有 AFM Reset 時不分類。
- Database 的 Current sweep 由 `lot.js` 的 `currentSweeps` 產生：同一電源（ISB_VDD／VDDC／VDDIT）、階段與名稱的各電壓，或同一電壓的三個以上 pattern。電流不受 AFM Reset 影響。各測項可個別關閉（2026-12-25 使用者要求，`sweepItems`），程式關閉後恢復全開。
- Database 的 Fail Bit Count Sweep Group 由 `fbm_workspace.fail_bit_sweeps` 提供，與 FBM info. 同一套分組與 AFM Reset 名稱，`failBitSweeps` 只列出已選晶圓測過的測項（2026-12-25 使用者要求）。圖表畫的是各測項自己的 FCNTD，不累計 Address；同一電壓有多個 pattern 的合併組只在 FBM info. 提供。
- 這些 sweep 不得加入 Vmin info.。Vmin 的 n bit 功能以目前程式碼為準，除非使用者修正定義（2026-12-25 使用者確認）。
- Flow 檔案的 Sweep Group 分頁只供查閱，程式不讀取；組別以 Flow 分頁即時計算。

### AFM Reset（2026-12-25 使用者確認）

- AFM Reset 會重置 Fail address，之後的測項不繼承前一個測項的 Fail bit address。沒有 Reset 的連續測項會繼承。
- Flow 的 AFM Reset 列讀成下一個測項的 `afm_reset`，寫回 Flow 時還原成一列。Flow 沒有任何 AFM Reset 時，選單不標示。
- 選單只對 Fail Bit Count 測項標示：同一段有兩個以上測項時，群組加註 `no AFM Reset, TNO 第一個 to 最後一個`（`lot.js` 的 `afmSections`）；FBM info. 的 sweep 由 `fbm_workspace.sweep_kind` 分類。只影響選單與可選的 sweep，不影響 Yield、Vmin、Cat 與 FBM 計算。

## Correlation 的 Hard Fail Stop Sign（2026-12-25 使用者要求）

- 沿用 Extra BLK Analysis 的算法：Stop Sign 所在測項（含）以前為 Hard Fail，任一項 Fail 的 BLK 都排除，Scan 從下一個測項開始。預設為 TNO 502，None 為不排除。存於 `studio.hardStop`，Report 使用同一個設定，兩者數字必須一致。
- 只影響 Correlation 與 Report 的關聯分析，不影響 Cat 的 Hard Fail（C9）、Fail Tree 與 Data Chain。Scan 與 March 的終點維持 Flow 中的最後一個測項。

## WAT Analysis（2026-12-25 使用者要求）

- 2026-12-26 使用者確認保留兩張獨立卡片。寬螢幕左側 WAT and Mode，右側 WAT Sites 或 WAT Points。窄視窗維持上下排列。

- 使用者確認：WAT 只有 PU、PD、PG 的 Vt、Idsat、Ioff（檔案可能寫 Ion，視為 Idsat），左右已合併。兩種模式：By site（預設，在晶圓上點選或框選 Site 1～N，以附近 chip 與 WAT 做關聯）與 Mapping（依檔案 X、Y）。報表採業界慣用格式。
- Read SNM 為讀取蝴蝶圖的最大正方形（Seevinck）；只有一個穩定點時為 0。Write trip 為 WL = BLB = VDD 時使 cell 翻轉的 BL 電壓，愈高愈易寫，負值表示需要負 BL。兩者代表典型 cell，不含 mismatch，不可用於 sign-off。
- Ion 在 Vg = Vd = 0.9 V 下量測，為預設值並可在頁面修改（使用者確認）；檔案有 VDD 欄時以檔案為準。
- 元件模型（開發時訂，使用者尚未確認）：Cell VDD 0.9 V，速度飽和 N 0.3 V、P 0.6 V，Swing 由 Ioff 求得（60～140 mV/dec，超出時改用 90）。不含 body effect 與 DIBL。
- 匯入時不猜單位：中位數超出可能範圍即停止並說明；Ioff 沒有單位時不採用；有左右欄位時拒絕。同一片重新匯入時取代舊資料。
- 只標一顆 chip 的 site 取周圍 3 × 3（可選 1 顆或 5 × 5，開發時訂），標多顆時只用所標的。
- Site 預設為固定位置，共用一份預設 Map，也可依 Lot 或晶圓另設（使用者要求）。順序為晶圓、Lot、預設 Map，整份取代、不逐點合併。預設 Map 未設定時用檔案的 X、Y；沒有座標且 site 編號剛好是 1～5、1～9 或 1～13 時用內建配置（由上方順時針編號，開發時訂），其他點數不推測。
- Cpk 用晶圓內 σ，Ppk 用全部 site 的 σ，Ioff 先取對數（開發時訂）。
- 關聯分成晶圓之間、site 之間、扣除晶圓與 site 平均後三種，不可混用；機率經 Holm 校正，低於 5% 才判定。第三種以整片晶圓置換計算機率。
- Vmin 的 μ、σ 由 chip 的 ECDF 在常態座標上加權擬合，至少要三個電壓介於 0 與 100%；與 Vmin info. 的 Bit Fail Sigma 不同，不可混稱。
- WAT 存於 `Database/WAT`，site 位置與規格存於 `Database/Settings/wat_sites.json`、`wat_specs.json`。更動計算後另外執行 `python tests/known_margin.py 10 1`。

## Split Analysis（2026-12-24 使用者要求）

- 最終目的是以現有數據比較製程條件優劣。整合提供的分批表沒有固定格式，因此不做匯入，由使用者針對 Key layer 手動建立。
- 分批表以 Lot 主批號為單位，不分程式版本。Lot（與 Wafer）在 X 軸，Key layer 在 Y 軸，合成一張表（使用者指定）。
- Recipe、Layer、Lot、Wafer 是各自獨立的元件，一律為圓角矩形，盡量都能拖曳；相鄰同 Recipe 合併成一塊。右鍵可改名與複製。Lot 改名只存為顯示名稱，不改 Lot ID（使用者確認的示意圖 v2）。
- Wafer 可在自己的 Lot 內移動，Recipe 跟著走，色塊依相鄰關係自動合併或拆開（使用者要求）。條件一律以 Wafer 編號儲存，順序另存，不得影響比較。
- 每批不一定有 25 片（2026-12-25 使用者要求）。晶圓可排除（留在表格但不比較，存為 `masked`）或移除（不顯示，存為 `removed`），兩者都保留 recipe 並可還原，只影響 Split Analysis，不改動原始資料與其他頁面。所有比較一律經由 `comparedRuns` 過濾，匯出須註明有測試資料但未列入的晶圓。欄位位置用 `startOf`、`spanOf`、`blockOf` 計算，不得假設每批 25 欄。
- 元件區放在表格上方；Recipe 屬於 Layer，列在該 Layer 底下並可收折。分批表也可收折，收折後保留矮列（使用者要求）。
- 條件比較在同一頁，先做 Vmin（使用者選擇）。以 Wafer 為單位、只在同一 Lot 內比較，用排列檢定與 Holm 校正；片數太少、不在同一 Lot、其他 Key layer 同時改變時必須標明。

- 兩個 recipe 的交互作用（`split_model.interactions`）另外檢定，不改變 Impact Ranking 的數值，只在效果不能相加時警告。每種組合至少 2 片、以及估計片數採用的 5 次中看出 4 次，是開發時訂的值。
- All Readings（2026-12-25 加入，計算在 `split_overview.py`）一次比較多個讀值。每個讀值沿用 `split_model.impact`，數值與結果必須和 Impact Ranking 相同，參考 recipe 也必須一致，無法一致時顯示 —。明顯變好與明顯變差同時存在才稱 Trade-off。Function（Scan、March）只用 Fail bit 比例，不推算 Vmin。
- 讀值之間的關係以 Lot 內排名計算，不跨 Lot，經 Holm 校正，並在 Guide 註明相關不代表因果。5 % 門檻、12 個上限與預設讀值（W-Low pBL、R-Low pBL、ISB VDDC、Scan 與 March 最後一個測項）是開發時訂的值，使用者未指定。

## Recipe Tree（2026-12-25 使用者選擇，位於 Split Analysis 的 Compare Conditions）

- 路徑為 Key layer → Recipe → 讀值 → Fail Cat → Failure type → 可能原因。讀值與影響沿用 All Readings，不得另算；讀值以下以每片失效 chip 比例套用 `split_model.impact`（`split_overview.branches`），同一層的所有分支與 recipe 一起做 Holm 校正。
- chip 歸在它失效的讀值底下，可同時屬於多個讀值，分支不可相加。晶圓缺少該讀值時，不列入該讀值的分支。
- 畫樹的 `drawTree` 在 `web/tree.js`，與 Fail Tree 共用；頁面在 `web/recipe-tree.js`。原因一律取自 Logic，不另建規則。
- 歸屬方式、Holm 的範圍與 Names this layer 的文字比對是開發時訂的，使用者未指定。

## Fail Tree（2026-12-25 使用者要求）

- 目的是把現有資訊整合成一套邏輯資料庫：fail Cat → judge 測項與 Fail 電壓 → 同電壓的所有 Monitor → FBM Address Failure Type → 可能原因 → 是否為某道製程造成。基礎分支由 Flow 產生（`branches`），不得寫死 TNO。計算在 `fail_tree.py`，規則在 `fail_logic.py`，頁面在 `web/tree.js`。
- 使用者的規則存於 `Database/Settings/fail_logic.json`，只存自訂與改過的部分。由上到下採用第一條符合的規則，自訂規則在前，Ruled out 跳過。
- 內建原因是開發時依一般 SRAM 知識寫的建議，使用者未確認，一律標示 Suggested，不得寫成結論。
- 製程比較的所選分支與子分支共用一次 Holm 校正（`overview(together=True)`）。各自判定時，沒有差異的資料每次檢視約 35 % 會出現假的明顯結果。
- judge 電壓的 Bit 有一半以上在較低電壓屬於同一條 BL／WL 時，該 chip 以 Scattered 代表（`grown`），FBM info. 的分類不變。
- Yield Loss 每顆失效 chip 只算一次，加總必須等於總損失，且與 Yield Table 的 C5 以上一致。改善後的良率一律標示為上限。
- 修改判定或內建規則後，執行 `python tests/known_lot.py 12 <seed>` 以已知答案的模擬 chip 核對。模擬資料不得引用 `fail_logic.py` 的規則產生。
- 開發時訂的值，使用者未指定：Monitor 要列出 judge 測項至少一半的 Address 才算重現；Retention 取 0.02 V 內最接近的電壓；製程比較最多列 7 個子分支。
- 沒有 judge 測項時改用 Monitor 推定，必須標明，不得當作 judge 結果。
- 製程比較沿用 `split_overview.py`，數值與 Split Analysis 相同，排除與移除的晶圓不列入並註明。

### Data Chain（2026-12-25 使用者要求，Fail Tree 的分頁）

- 目的是每片晶圓都有一條完整資料串：Judge fail Cat 測項 → Scan／March 掃描 → Monitor 掃描與 0 bit Vmin → FBM Failure Type → Fail Address 分布 → 可能原因。計算在 `fail_chain.py`，頁面在 `web/chain.js`；路徑與 judge 位址沿用 `fail_tree.walk`、`evidence_of`，Vmin 沿用 `vm.evaluate`，類型沿用 `fbm.chip_steps`，數值必須與各頁相同，不得另算。
- 每個掃描各自往低電壓累計 judge 位址，第一個達到一半的電壓就是重現電壓。位址有缺漏而無法證明時為 Can't tell，不得當作 Pass。該掃描在 judge 電壓沒有測試的 chip 不列入比例。
- Flow 中排在較低電壓之後才測的步驟（March 1.26 V）只顯示，不計入掃描。由順序判斷，不寫死 TNO。
- Monitor 預測的 Cat 不看位址，依 Flow 順序取同電壓有 Fail 的第一個 judge 測項，也用在 Pass 的 chip。
- 資料串缺少 judge、Monitor 或位址時，停在第一個缺口（`gap`），不得以其他資料補成完整。
- 位址分布以 chip 為單位，每個範圍只算一次；達到位址輸出上限的 chip 不列入，因為 ASC 由 BLK 0 開始列出。
- 修改後執行 `python tests/known_chain.py 8 <seed>`，以已知寫入、讀取與 March 臨界電壓的模擬 chip 核對。
- 開發時訂的值，使用者未指定：一半位址、每軸 16 個範圍、5 % 門檻與 64 個範圍共用校正。

## Report（2026-12-25 使用者要求）

- 依所選 Lot 或晶圓自動產生一份 PowerPoint，整合良率、Fail Tree、Data Chain、Function 與 Monitor 關聯、Vmin 與 Split Analysis。計算在 `wafer_report.py`，檔案格式在 `ppt_book.py`（不使用額外套件），頁面在 `web/report.js`，位於 Wafer Analysis。
- 數字一律取自各頁面的計算函式，不得另寫一套判定。標題由數字產生，不得寫出頁面沒有的結論；內建原因維持 Suggested。沒有資料的部分略過，並在最後一頁寫明原因。
- 投影片固定亮色、英文、Calibri，只顯示主批號。表格與圖表須為 PowerPoint 原生物件。修改版面後，以 PowerPoint 開啟並逐頁檢查文字是否超出或重疊。
- 開發時訂的值，使用者未指定：Fail Tree 畫 11 條路徑（保留最多 3 條 Hard Fail）、原因與下一步各列 7 項、recipe 對原因比較前 6 項、超過 60 片時良率改以 Lot 為單位、Vmin 固定用 0 bit 與 W-Low／R-Low pBL、資料串每頁 9 片且每格最多 3 行。
- 資料串與交叉分析（2026-12-25 使用者要求）取自 `fail_chain.report` 與 `spread`，計數方式與 `web/chain.js` 相同，改動其中一邊時要同時改另一邊。矩陣只畫重現 chip 數最多的 Monitor。
- recipe 對原因的影響只用有 Function 資料的晶圓，因此片數可能少於 Fail Tree 頁面的比較。

## Vmin Wafer Map 顏色規則

- FBC1 = 0 表示這顆 Chip 在分析範圍內的全部測試 Pattern 都沒有 Fail。該 Chip 在 Vmin Wafer Map 使用淺藍色。實際有測試結果才可判成無 Fail。
- Retention 以外，1.20 V 至 0.56 V 的各實際電壓 Step 使用固定顏色。同一電壓在不同 Wafer、Lot 和 Pattern 的顏色一致。
- Retention 使用獨立色階。淺藍色保留作 FBC1 = 0 的狀態色。

## 程式名稱

- 程式名稱為 **EDM Studio**，開啟程式在 Windows 為 `EDM Studio.cmd`，在 macOS 為 `EDM Studio.command`。程式、文件、檔名、Release 與提交訊息一律不得出現公司名稱、個人姓名或電子郵件。

## 資料夾結構（2026-12-25 使用者要求）

- 主畫面只放 `EDM Studio.cmd`、`EDM Studio.command`（2026-12-25 使用者要求支援 macOS）、`Program`、`Database`（專案另有 README.md、AGENTS.md、CLAUDE.md、Download）。新檔案一律放進 `Program` 或 `Database`，不得放在主畫面。
- 使用者的所有資料、設定與輸出都在 `Database`，升級時只需剪下貼上這個資料夾。`lot.sqlite3` 為資料庫，`TNO_Flows` 為測試流程，`Settings` 為所有設定，`Output` 為依 Lot 分類的輸出，`Records` 為拒收 ASC 與用過的 Flow，`Cache` 可刪除。新增設定檔放 `Settings`，新增輸出經由 `LotDatabase.output_folder`。
- 舊版的 `Lot_Data`、`Chart_Output`、`settings.local.json`、`TNO_Flows` 在啟動時由 `data_folder.arrange` 自動搬入，只搬移，不覆蓋、不刪除，並更新資料庫記錄的輸出路徑。只能在 `app.main` 呼叫，不得在 import 時執行，以免測試搬動正式資料。
- `Database` 內的資料夾名稱（除 `TNO_Flows` 外）是開發時訂的，使用者未指定。

## 介面風格（2026-12-23 使用者確認）

- 2026-12-26 使用者要求晶圓圖每列預設 5 張，以 Zoom 滑桿放大時減少每列張數。多片晶圓圖共用 lot.js 的 mapZoom，窄視窗依可用寬度減少欄數，縮放不改動計算與匯出排列。

- 新增介面沿用現有頁面的風格，以 Yield Table 為準。Lot 選取使用白底細框按鈕，選取後才填色，各 Lot 以細線分隔。
- 每個 Lot 依序使用 `web/lot.js` 的 `lotTones` 識別色，選片區與圖表的顏色一致。表格首列為深藍底白字。各頁共用 `web/style.css` 末段的 Studio style。

### 測項選單（2026-12-25 使用者要求）

- 所有以 TNO 選測項的選單都比照 FBM info.：Index 縮小範圍，Item 依名稱把相同類別放在一起（`itemFamilies`，其餘以名稱為類別），列出「TNO · 名稱 · 電壓 · Test Flow 群組」。Maps、Database、Split Analysis 與 FBM info. 共用 `lot.js` 的 `fillItemMenu`、`itemMenuRow`、`inItemIndex`，不得各頁另寫一份。
- 有電流的頁面，電流排在最前面，分成 `Current · ISB_VDDIT`、`ISB_VDD`、`ISB_VDDC` 三類，無法歸類的放在 `Current · Other`（2026-12-25 使用者要求）。FBM info. 只分析位址，沒有電流。
- Test Flow 的 G 欄 Test Cat. 將測項分成 `-`、Power pin、Fail Bit Count、Vmin、Current 五類，選單目前只使用 Current 與 Fail Bit Count（使用者要求）。沒有 G 欄的版本只套用其他版本中 TNO 與名稱都相同的分類，仍沒有時依 ASC 讀值。Test Cat. 只影響選單，不影響 Yield、Vmin 與 Cat 判定。
- 選單文字只用於畫面。圖表標題、檔名與匯出內容沿用原本的名稱。

### 外觀（2026-12-24 使用者要求蘋果風格圓角與液態玻璃，且不影響基礎架構）

- 外觀放在 `web/theme.css`、`web/theme.json`、`web/theme.js`。`desktop_html` 把原本四份 CSS 包進 `@layer base`，再接上 theme.css，因此 theme.css 的一般選擇器一定勝過原本的規則，不要為了蓋過舊樣式而提高選擇器權重。
- 使用者規定風格完全一致：亮色模式全亮，黑色模式連表格、Wafer Map、圖表都是黑色。匯出的圖片與 Excel 一律維持亮色，由 theme.js 的 `inLight` 處理。新增會讀取畫面顏色的匯出函式時，也要包進去。
- `theme.json` 的 `sheets` 是「原色 → 亮色、黑色模式文字與框線、黑色模式底色」，`drawn` 是圖表內以屬性寫入的中性色。帶有資料意義的顏色不列入，黑色模式的版本寫在 theme.css 最後一段。
- 功能分區（2026-12-25 使用者要求整合零散的功能）：側欄只有六項，Wafer Analysis 含 Database（原 Lot Database，使用者要求改名並排在最左；與存放資料的 `Database` 資料夾不同）、Yield Table、Maps（原 Wafer Maps，匯出檔名仍用 Wafer Maps；均為 2026-12-25）、Similar Wafers（原 Analysis）、WAT Analysis（使用者指定名稱，並排在 Fail Tree 左方）、Fail Tree 與 Report，Vmin & Fail Bits 含 Vmin info.、FBM info.、Correlation，其餘為 Raw Data、Split Analysis、Setting、Guide。分組寫在 `app.js` 的 `workspaces`，分頁按鈕在標題列。各頁的 `data-page` 與 `page-` id 不變；目前頁面寫在 `body[data-page]`，樣式從這裡判斷，不要從側欄按鈕判斷。新功能先考慮放進現有分組，不另加側欄項目。
- 六個選片頁共用 Lot 與 Wafer，由 `lot.js` 的 `linkedChoice` 在換頁時帶入，可在 Setting 關閉。新增選片頁時要提供 `chosen` 與 `choose`。程式自行指定選片後換頁時，用 `navigate(page,{own:true})`。
- Split Analysis 的 All Readings、Recipe Tree 與單一讀值在同一張 Compare Conditions 卡片切換。
- 每一頁一種主色（`--film`）。Logo 固定用藍紫色，由 `tools/make_icon.py` 同時產生 `studio.ico` 與 `index.html` 內的圖。
- 計算進度條（2026-12-25 使用者要求）：全程式只有一個，在 `app.js`（`startWork`、`progress`），由 `api()` 自動帶出，超過 0.4 秒才顯示。新功能分批計算時呼叫 `progress(文字,完成片數,總片數)`，不要另做進度文字。只有真的知道比例時才填滿，否則只移動，不得顯示推估的百分比。會開啟檔案視窗的動作列入 `quietActions`。0.4 秒、3 秒後顯示時間是開發時訂的。
- 動畫只給新出現、移動或收折的內容；滑塊、輸入與拖曳造成的重畫不播放。所有動畫須先問 `calm()`（CSS 用 `.calm`），由 Setting 的 Animations and glass effect 控制，未選過時跟隨 Windows。
- 不依顯示卡自動降低效果。新增 `backdrop-filter` 時，須同時加上 `.calm` 的純色寫法。
- 選單的 O／✕ 顯示目前狀態（`markChoice`）：未選取時 ✕ 高亮、全選時 O 高亮、只選部分時 O 為外框加半滿的圓。Lots 列依展開的 Lot 計算，Lot 列依選取的 wafer 計算。
- 五個頁面的 Lot／Wafer 選單只有一份：`web/lot.js` 的 `paintPicker`（Vmin、FBM、Yield、Maps 經由 `paintRunPicker`），標記為 `.picker`，不要在個別頁面另做。行為也一致：點 Lot 只展開、不預選片號，✓／✕ 全選與清除，Shift + 點擊只留一個，右側顯示 `N lots · M wafers`，拆批套用到所有頁面。Lot 多時可逐一或一次全部收折（2026-12-25 使用者要求），收折狀態各頁共用，只影響顯示，不得改變選取。
- `web/lots.js` 讓 Lot 上下移動，順序存在 `studio.lotOrder`，各頁共用，只影響選單順序，圖表與匯出不變。
- 控制項只有一種尺寸：高 30 px、字 13 px／600（圖標、把手、分段切換也是），定義在 theme.css 的「One size for every control」。表格內的按鈕、選單與標籤一律高 24 px。例外為 Map 格、分批表色塊與類別卡片。
- 解說文字一律放在 `web/guide.js` 的 Guide 頁，頁面上只留狀態、警告與短圖例。新功能要同時加一則說明，`guide.js` 寫英文，第三個欄位放中文搜尋關鍵字；`guide-zh.js` 在相同位置寫中文，按鈕名稱維持英文。圖內文字用 `guideSay()`。`tests/test_guide.py` 會比對兩個版本。Guide 以外的介面仍為英文。
- 黑色模式中，保留原色的格子（Vmin、Cat、分區色）必須使用深色字。新增有底色的格子後，亮暗兩種模式都要量文字對比，至少 3.5。
- Database 的 Gaussian、ECDF、Sigma 可切換 By Lot（預設）與 By wafer（2026-12-25 使用者要求）。By wafer 的 Gaussian 只畫曲線；每片晶圓的顏色須有明顯對比，不用同一色系的深淺（2026-12-25 使用者要求，`waferTone`），但 Sigma 維持每個 Lot 同一色系的深淺（`shadeTone`）。三種圖的 best／worst 都用藍色與紅色標示（2026-12-25 使用者要求），`waferTone` 避開這兩個色相，判斷沿用 Box plot 的 `medianMarks`；圖例用 `shortLots` 的簡寫（FAX000 #01 → X000#01，2026-12-25 使用者改為三碼），重複時保留較長名稱，Excel 與提示用完整名稱。圖例可關閉。
- Database 標記線（2026-12-25 使用者要求）：依測項存於 `studio.lotMarks`，以資料庫單位保存。分為高於與等於或低於兩側，計數一律用全部讀值，不受 Max value 影響。註解位置由 `paintMarks` 選擇遮住最少資料處（使用者要求以 UI 布局優先）。最多 4 條、註解 60 字、恰好等於線的讀值歸在下側，是開發時訂的，使用者未指定。標記線不改變任何 Cat 判定。Sweep 的標記線（2026-12-25 使用者要求）計算讀值筆數，同一顆 chip 在每個測項各算一次。
- Database 的 Max value 也用於 Sweep 的 Box plot（2026-12-26 使用者要求），只影響顯示。`g.points` 不存在且上鬚超過上限時，超出顆數未知，▲ 不寫數字。工具列排成一列（2026-12-26 使用者要求），匯出按鈕共用一個 Export 標題（`shortExports`）；寬度不足時才換列。
- Database 工具列（2026-12-25 使用者要求）：Median labels／Legend、Width、Height 與匯出放在右側（`chartSide`），其他功能在左側。Sweep 的 Median 表預設收折。
- Yield Table 的滑鼠提示顯示 Cat 與 judge 測項（2026-12-25 使用者要求），測項為該 Cat 在 Flow 順序中第一個 FBC > 0 的測項，必須與 Fail Tree 一致。
- 功能上的其他改動在 `web/lot.js`：共用選單、圖表高度隨視窗放大、並排兩張等高。

## Lot 命名與輸出原則（上下文壓縮與交接時保留）

- 新增 Demo、合成 ASC 與文件範例時，預設使用產品主批號 `FAX000`。實際資料沿用各自 Lot 的前六碼，第七碼起為子批識別。
- Database 圖表的 Lot 標籤可直接改名（2026-12-25 使用者確認，`labelLots`；Lot 列右側有標籤時顯示重置圖示）。整批的標籤不連動到單片：By wafer 的每片、同批不同站的色條各自命名（`lotSections`，存於 `settings.json` 的 `studio.lotSections`，以封存 Lot、版本、站別、片號為鍵），允許重複。Ctrl + Z 由 `changeLabels` 逐步復原。整批標籤，只改圖表的標籤列、圖例與匯出圖。Lot ID、Lot 選單、位置、顏色、其他頁面與 Excel 都不變。標籤存在 `lot_splits.json` 該組的 `label`。要改所有頁面的 Lot ID 時使用 Split or rename。Split Analysis 的顯示名稱仍各自獨立。使用者輸入的名稱不縮寫。
- 除非明確要求子批資訊，介面、提示、圖表、Excel、PPT、匯出檔名及資料夾等輸出一律只顯示主批號。檢查引用來源檔名、路徑及錯誤訊息時是否間接帶出完整 Lot。
- 前六碼規則只適用於顯示與命名。原始 ASC、原檔還原內容與內部追溯保留完整 Lot，避免同主批不同子批誤合併或覆寫。

