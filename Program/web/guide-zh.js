// The Chinese edition of the Guide. Same pages, entries and paragraphs in the same order as guidePages in guide.js.
// Names of controls (**...**) stay as they are written on the screen. tests/test_guide.py compares the two editions.
const guideChinese={
start:[
  ['快速上手',['1. **Raw Data**：放好 Test Flow，匯入 ASC 檔案。2. **Yield Table** 和 **Wafer Maps**：看哪幾片、哪個區域 Fail。3. **Vmin info.**：比較最低可工作的電壓。','4. **FBM info.**：看 Fail bit 的形狀。5. **Correlation**：看 Function 的 Fail 能由哪個 Monitor 解釋。6. **Split Analysis**：填入 recipe，看哪一個影響最大。','**Fail Tree** 把這些步驟串在一起：從每個 fail Cat 追到 judge 測項、Monitor、失效類型和可能原因。']],
  ['頁面在哪裡',['**Wafer Analysis** 包含 Yield Table、Wafer Maps、Lot Database、Similar Wafers、Fail Tree 和 Report。**Vmin & Fail Bits** 包含 Vmin info.、FBM info. 和 Correlation。分頁按鈕在標題列，點側邊欄會打開上次使用的分頁。','選好的 Lot 和晶圓會帶到這兩組的其他頁面，但只限該頁的 Flow / Stage 裡有的晶圓。可以在 Setting 關閉 **Same choice on all pages**。**Split Analysis** 使用自己的 Lot 表格。']],
  ['選擇 Lot 和晶圓',['點擊 Lot 可以打開它，再點選要看的晶圓；再點一次就取消。','**O** 是全選，**✕** 是清除。放在某個 Lot 旁邊時只作用於該 Lot 的晶圓，放在 **Lots** 旁邊時作用於所有 Lot。','按住 **Shift** 點擊，只留下該 Lot 或該片晶圓。右側的數字是目前選取的數量。']],
  ['收折很多 Lot',['每個 Lot 那一列最右側的箭頭會收折它的晶圓。**Lots** 那一行最右側的箭頭會一次收折或展開全部 Lot，所有頁面一起適用。','收折的 Lot 集中在 **Folded** 一行，並顯示已選的晶圓數，選取狀態不變。點擊其中一個可以展開它的晶圓。']],
  ['拆分或重新命名 Lot',['點擊 Lot 那一列的分叉圖示可以打開分組。先選一組，再點擊或拖過晶圓，把它們分到該組。最多 12 組，每組可以有自己的 Lot ID。','所有頁面都會把一組當成一個 Lot，有自己的一列、顏色和統計。已封存的資料不會改變，匯出檔案仍放在原 Lot 的資料夾。']],
  ['移動與釘選晶圓圖',['拖曳晶圓圖的標題可以移動位置，也可以使用左右方向鍵。在晶圓圖上按右鍵選擇 **Pin to top**，可以固定在最前面。**Reset order** 會恢復所有位置。']],
  ['匯出圖片和表格',['檔案存在 Database/Output，依 Lot、類別和項目分資料夾。完成後會自動打開資料夾，不會覆蓋舊檔。','圖片和 Excel 一律是淺色，在深色模式下也一樣。']],
  ['圖表標題、大小與座標軸',['點擊鉛筆可以修改標題。拖曳圖表右側的把手，或在 **Width** 輸入數值，可以縮小寬度；在把手上按兩下恢復全寬。','Lot Database 的圖表可以拖曳底部的把手，或在 **Height** 輸入數值來調整高度。在把手上按兩下或清空欄位，會恢復預設高度。']],
  ['計算進度條',['視窗下方出現進度條，代表電腦正在計算，不是數據有問題。結果準備好後會自動消失。','知道晶圓片數時，進度條會依完成的片數增加，例如 5 / 25 wafers；無法預估時只會持續移動。超過 3 秒會顯示已經過的時間。']],
  ['深色模式與側邊欄',['標題列的太陽或月亮用來切換淺色和深色。標題左側的按鈕會把側邊欄收成只剩圖示。兩者都會記住。']]],
import:[
  ['匯入 Raw Data',['1. 每個測試版本各放一份 Test Flow 檔案到 Flow 資料夾。2. 選擇 ASC 檔案或資料夾，會包含子資料夾。3. 選擇輸出方式後開始。','資料庫裡已經有的檔案會自動略過。']],
  ['輸出方式',['**Function Excel**：輸出所選 Lot 和版本的所有已封存晶圓。可以另外提供 wafer plan（CSV），核對預期的片號和實際收到的片號。','**Measurement Excel**：依程式版本對應 Test Flow 檔案。每份報表都包含 Test Flow 和量測涵蓋範圍。','**Lot Database only**：只保存檔案和量測值，供之後使用。']],
  ['Test Flow 檔案',['每個版本一份 Excel 或 CSV。直接用 Excel 修改，回到本視窗時就會重新讀取。**Setting** 會列出每個檔案，以及無法讀取的原因。','G 欄 **Test Cat.** 將測項分成 -、Power pin、Fail Bit Count、Vmin、Current 五類，選單只使用 Current 與 Fail Bit Count。沒有這一欄的版本，會套用其他版本中編號與名稱都相同的測項分類；找不到時依 ASC 的讀值判斷。']]],
yield:[
  ['BL=1 與 BL=0',['**BL=1** 取 TNO 1000 的 CATLST 中第一個值為 1 的 Cat。**BL=0** 對 TNO 0 有測試的每顆 die，取 Test Flow 順序中第一個失效的測項。']],
  ['良率',['良率是 C1 到 C4 的數量除以參考 die 數。參考值取同版本、同站點中 die 數最多的晶圓，所以不論選哪些片，分母都一樣。','**Hard Fail** 是 C9。**Soft Fail** 是 C5 到 C8、C18 和 C19。每片晶圓失效率最高的 Cat 用紅字顯示。']],
  ['指向一顆 die',['顯示這顆 die 的 Cat，以及判定它的測項和 VDDC 電壓，也就是該 Cat 在 Test Flow 順序中第一個失效的測項。原始資料沒有這類測項的結果時，提示會註明。BL=1 和 BL=0 的 Cat 不同時，另外顯示 Flow 中的第一個失效。']],
  ['排序與改名',['點擊 Cat 編號、**Fail %** 或 **Yield** 可以排序。點擊第三列表頭的測項名稱可以改名。']],
  ['First Fail Summary',['針對 BL=1 和 BL=0 的 Cat 不同的 die，統計第一個失效的 Pattern 和當時的 VDDC 電壓。']],
  ['尋找類似的失效',['選擇一片晶圓，或把它的 Map 拖進面板，再框選或點選 die；在相同的 die 上再做一次就會移除。會比對同版本、同站點的所有晶圓。','判定為類似的條件：區域內的失效率高於區域外，而且碰巧發生的機率低於 1%（Fisher 精確檢定）。位置相同不代表原因相同。']]],
maps:[
  ['看懂晶圓圖',['每顆 die 顯示它的讀值。灰色代表沒有讀值，或是狀態碼。點擊數值會在 Lot Database 打開該片晶圓。','**Scale**、**Colors** 和 Map 上方的滑塊只改變顏色，不會改變數值。']],
  ['晶圓分區',['打開 **Wafer zones** 可以把晶圓分區。Wafer Maps 和 Vmin info. 共用同一個設定。','**Center / Middle ring / Edge**：三個 die 數相同的環，可以用滑塊調整比例。**Quadrants**：分成 2 到 4 份，用圓形把手旋轉。','**Custom**：在模擬晶圓上框選或點選 die 來定義一個區域，再按 **+ Area** 新增下一個。在相同的 die 上再做一次就會移除。其餘的 die 自動成為最後一區。','**Saved zones** 可以替分區命名並保存在 Database。']],
  ['和模擬晶圓對照',['抓住 Map 的標題拖到分區面板，或在 **Compare with a wafer** 選擇晶圓。兩片晶圓上都可以畫區域。']],
  ['各分區的中位數',['每片晶圓一列。紅色是該列最高的分區。Gap 是最高和最低中位數的差，以及這個差占最低值的百分比。']]],
lot:[
  ['Box plot（箱型圖）',['箱子是 Q1 到 Q3，中間的線是中位數。鬚線延伸到 1.5 × IQR 以內最遠的讀值，紅點是離群值。點擊任一點可以查看該 chip 和數值。Q1、IQR、P95、平均和標準差等統計值列在 **Export Excel**。','中位數最低和最高的晶圓會特別標示。圖表上方可以開關標示和中位數標籤。']],
  ['直方圖與高斯分布',['長條是實際數量，所有資料使用相同的分組，每個 Lot 或分區一種顏色。Gaussian 會加上相同平均值和標準差的常態曲線，虛線是 ±σ。','CURRENT 至少要有 8 個數值，其中 4 個不同，才會畫曲線。FBC 是計數、Vmin 是階梯電壓，所以不畫曲線。']],
  ['ECDF（累積分布）',['小於或等於某個數值的讀值占多少百分比。曲線越靠左，讀值越低。','**Reach** 輸入一個累積百分比，圖上會標出每個 Lot 有這麼多比例的讀值小於或等於多少。滑鼠移到圖上可以讀其他百分比，點一下就會保留。']],
  ['Sigma',['常態機率圖。虛線通過 Q1 和 Q3，讀值貼著虛線代表接近常態分布，彎曲代表有尾端。**Sigma range** 設定尾端要畫到多遠。']],
  ['By wafer 與圖例',['**By wafer** 讓 **Gaussian**、**ECDF**、**Sigma** 每片晶圓各畫一條曲線，**By Lot** 是預設的畫法。滑鼠移到曲線或圖例的名稱上，該片就會突顯。ECDF 會標出 **Reach** 處最低與最高的晶圓。Gaussian 只畫曲線，Expected count 是常態曲線在 **Histogram** 一個分組裡應有的讀值數。','名稱採簡寫：X00#01 是 FAX000 的 #01。簡寫後會重複的 Lot 會保留較長的名稱。**Legend** 可以隱藏或顯示圖例，匯出的圖片也一樣。這時 **Export Excel** 會逐片列出，並使用完整名稱。']],
  ['標記線',['**+ Mark line** 在指定的讀值畫一條線，例如 C1 和 C2 之間的電流界線。可以輸入數值或直接拖曳，並在旁邊寫註解。每條線會顯示有幾顆 chip 高於它、幾顆等於或低於它；超過 **Max value** 的讀值也算在內。註解會放在遮住最少資料的位置，點擊它就能修改文字。','**List chips** 列出線任一側 chip 的 X / Y。每個測項最多保留 4 條線，各種圖都看得到。匯出的圖片會包含標記線，**Export Excel** 會加上每片晶圓的顆數，以及每條線的 chip 清單。']],
  ['兩張圖並排',['把圖表類型（例如 **Gaussian**）往下拖到左半邊或右半邊。拖曳中間的分隔線可以調整寬度，按 **✕** 關閉其中一張。']],
  ['Index 與 Item',['**Item** 的排列方式與 FBM info. 相同：依 Test Flow 的群組列出編號、名稱與電壓。電流排在最前面，群組名稱以 **Current** 開頭。滑鼠停在選單上可看三路電壓。','**Index** 可選 **Current**、**Fail Bit Count** 或兩者都列。分類來自 Test Flow 的 G 欄 **Test Cat.**，標為 -、Power pin、Vmin 的測項不列出。選 Fail bit 測項時，**Block** 可以從整顆 chip 切換成所有 block 或單一 BLK。','Wafer Maps 有相同的兩個選單，Split Analysis 的測項也用相同的分類。']]],
analysis:[
  ['尋找類似的晶圓',['在 Wafer Maps 或 Vmin info. 打開 **Wafer zones**，把一片晶圓放到模擬晶圓旁邊，再按 **Find similar wafers**。會比對 Lot Database 裡的所有晶圓，不限於目前選取的。']],
  ['Separation（分離度）',['從區域內和區域外各取一顆 die，區域內較高（或較低）的比例。50% 代表沒有差異。','判定為類似的條件：至少 67% 的配對偏向同一邊，而且碰巧發生的機率低於 1%（Mann-Whitney）。每片晶圓只和自己比較，所以整片都偏高的晶圓不會列入。','比較 Vmin 時，沒有失效和 ≤ 視為最低，在最高電壓就失效視為最高；**?** 和缺少的資料不計入。位置相同不代表原因相同。']]],
tree:[
  ['追蹤一個失效',['每顆失效的 chip（BL=1）由左到右經過：**Fail**、**Cat**、**Fail voltage**、**Monitors at this voltage**、**Failure type**、**Suspected cause**。卡片上的數字是 chip 數，線越粗代表越多。點擊卡片會選取並展開；**+** 和 **−** 展開或收起分支。','在 Yield Table 點擊失效率，會直接打開該 Cat 的分支。']],
  ['Fail 電壓與 Monitor',['Fail 電壓取該 Cat 在 Flow 順序中，這顆 chip 第一個失效的 judge 測項電壓。同電壓的 Monitor 列出 judge 測項至少一半的 fail address 時，才算重現這個失效。Retention 只和 Retention Monitor 中最接近的電壓比較，差距在 0.02 V 以內。','**Write side**：W-Low pBL 重現，R-Low pBL 沒有。**Read side**：相反。**Write + Read**：兩者都重現，或合在一起才達到一半。**Other Monitor**：同電壓的其他測項重現。**No Monitor**：沒有任何 Monitor 重現。','**From the Monitors**：原始資料沒有 judge 測項，改用 Monitor 有失效的最高 judge 電壓。**No test shows it**：沒有 judge 測項的紀錄，也沒有 Monitor 失效。']],
  ['Hard Fail：哪種失效類型、什麼原因',['選取 **C9**。**Address failure types** 依 FBM info. 的形狀排名，門檻用 Setting 的設定。每顆 chip 只計入它最大的類型。**Grows at lower voltage**：在 judge 電壓只有幾顆 bit 失效，但到更低電壓時屬於同一條 BL 或 WL，所以算成漏電的線。整條線或整塊的失效，若在 Monitor 最高電壓仍以相同位址失效，就比較像缺陷，因為提高電壓也沒有用。','**Position on the wafer** 把所選晶圓疊在一起。失效集中在同一個位置，代表可能和某個製程或傳送步驟有關。']],
  ['Soft Fail：是不是某一道製程造成',['**Is it one process step?** 用 Split Analysis 的 recipe，比較所選分支和它最大幾個子分支的每片失效 chip 比例。計算方式和 Impact Ranking 相同，Lot 和其他 key layer 都固定。在那裡排除或移除的晶圓不會列入。','**named in the logic** 標出可能原因也提到的 key layer。No clear impact 不代表這道製程沒有問題，也可能是晶圓不夠多。畫面上所有分支共用一次機率校正，以 5% 判定。']],
  ['每片晶圓的資料串（Data Chain）',['**Data Chain** 拿 judge 測項的 fail address，沿著每個掃描的每個電壓往下追。judge 測項看得到失效、有 Monitor 列出至少一半的相同位址、位址沒有缺漏，而且 Logic 有符合的規則，才算完整。每張卡片顯示還剩幾顆 chip；點擊卡片會列出停在那一步的 chip。','**Chain of every wafer** 把 judge Cat 與電壓、Function Pattern、Monitor、0 bit Vmin、失效類型、fail address 和原因放在同一列。點擊晶圓，下方就只看這一片。','**Show** 打開一顆 chip 的所有掃描。格子上方是 fail bit 數，下方是到這個電壓為止列出了幾個 judge 位址。深色代表在 judge 位址失效，淺色代表只在其他位址失效。']],
  ['Judge 測項對照每個掃描',['**Same address at the judge voltage** 是在 judge 電壓或更高電壓就重現的 chip，**Only at lower voltage** 是到更低電壓才重現的。掃描在該 chip 的 judge 電壓沒有測試時，不列入計算。**Can\'t tell**：位址有缺漏，不能證明是 Pass。Scan 和 March 是 Function 測項；March 的 1.26 V 最後才測，不算在它的掃描裡。','**Foresees the Cat** 不看位址：依 Flow 順序，取這個 Monitor 在該電壓有失效的第一個 judge 測項，得到一個 Cat，再和 chip 實際的 Cat 比較。**Fails when the judge passes** 是 Pass 的 chip 中，這個 Monitor 會判為失效的比例。點擊掃描名稱會顯示它的對照表。']],
  ['Fail address 分布',['每個失效依它的 BLK、WL、BL 和 IO 各算一次，可以看全部類型，或只看 FBM info. 的一種類型。長條是在這個範圍失效的 chip 數，橫線是平均分布時的數量。純粹靠機率出現這麼多 chip 的機會低於 5% 時，這個範圍才會標出，64 個範圍共用一次校正。','下方列出在多顆 chip 重複失效的位址，並附上靠機率會出現的組數。這種位址可能和光罩、layout 或測試 pattern 有關。位址有缺漏的 chip 不列入，因為測項會從編號小的 BLK 開始列出。']],
  ['良率損失（Yield Loss）',['**Yield Loss** 依 **Fail Cat**、**Failure type**、**Suspected cause** 或 **Lot** 排出損失最大的項目。每顆失效 chip 只算一次，所以各列加起來就是總損失。**Worst Lot** 是這一項損失最大的 Lot，數字是占該 Lot chip 的百分點。點擊 Cat 會打開它的分支。','在 **% recovered** 輸入改善後能救回多少。**Yield if recovered** 是上限：測試停在第一個失效，救回的 chip 仍可能在後面的測項失效。']],
  ['Chip 與連結',['每顆 chip 有兩個按鈕。**Vmin** 打開共用位址最多的 Monitor 的 Chip Vmin Check。**FBM** 打開它在 fail 電壓的失效。其他頁面保留原本選的晶圓。']],
  ['Test Flow 與 Logic',['**Test Flow** 顯示只靠 Flow 就能建立的基礎分支：每個 fail Cat、它的 judge 測項，以及同電壓的 Monitor 測項。不需要選晶圓。選了晶圓之後，Monitor 上的數字是它重現的 chip 數／在該測項判定的 chip 數，後面接這些 chip 的失效類型與 0 bit Vmin。','**Logic** 存放從路徑推到可能原因的規則。由上到下採用第一條符合的規則，自己新增的規則排在最前面。內建原因是一般的 SRAM 知識，不是貴廠製程的分析結果，所以一開始都是 **Suggested**。做完失效分析後改成 **Confirmed**，或改成 **Ruled out** 讓它不再採用，並把結論寫在 **Note**。','**+ Rule** 新增規則。**Export Excel** 會存下路徑、chip、Test Flow 分支和所有規則。']]],
report:[
  ['製作 PowerPoint 報告',['選擇 Lot 和晶圓，開關報告要包含的部分，再按 **Create PowerPoint**。**Title** 留空時，第一頁的標題是 SRAM Wafer Report。檔案會存到每個所選 Lot 的 Database/Output 資料夾，並打開該資料夾。','每片晶圓第一次做報告時比較久，因為要讀取一次原始資料。']],
  ['投影片的內容',['依序是摘要、良率與損失最大的項目、晶圓圖、Fail Tree 與 Hard／Soft Fail 的原因、資料串與交叉分析、Function 與 Monitor 的關聯、Vmin、分批表與各 recipe 的影響、下一步，最後一頁說明資料與方法。沒有資料的部分會略過，並在最後一頁寫出原因。','數字和各頁面相同。表格和圖表都是 PowerPoint 原生物件：在圖表上按右鍵選「編輯資料」，就能在 Excel 看到數字。','**Data chain and sweep check** 重現 Fail Tree 的 **Data Chain**：每個環節都完整的 chip 有幾顆、每片晶圓一列的資料串、每個 judge 測項與每個 Function、Monitor 掃描的比對，以及 Fail Address 落在哪裡。judge 電壓表與 Cat 表採用重現最多失效的 Monitor。']],
  ['閱讀時要注意',['可能原因來自 **Logic**，在那裡確認之前都只是建議。在 Split Analysis 排除或移除的晶圓，只有 recipe 影響不列入。','recipe 對原因的影響只用有 Function 資料的晶圓。沒有 Function 時常常無法判斷原因，少算的失效會被誤認為改善。']]],
vmin:[
  ['Vmin(FBC1) = n bit',['n 是一顆 chip 允許的 Fail bit 數。從最高電壓往低電壓看，找到第一個出現新 Fail 的電壓：累計 Fail bit 不超過 n，這個電壓就是 Vmin；超過 n，則取高一階的電壓。','一個 bit 只要失效過，在更低的電壓都算失效。只使用 Monitor 測項，而且每個 Monitor 分開計算。']],
  ['Map 上的符號',['淺藍色：整個電壓範圍都沒有 Fail bit。**≤**：累計一直沒有達到 n 個 Fail bit，所以 Vmin 是最低一階或更低。**—**：缺少資料，或在最高電壓就已經超過 n。','**?**：失效位址清單不完整，無法判定是哪一階。每個測項最多列出 1,000 個位址。']],
  ['Selected Failure Types',['留空時計算所有 Fail bit。放入類型後，本頁所有的 Map、圖表和匯出檔案都只計算這些類型的 Fail bit。','每個 BLK 以位址清單完整的最低電壓來分類，所以後來長成較大失效的 bit，在每個電壓都算較大的類型。這時淺藍色代表沒有這些類型的失效。']],
  ['Box plot（箱型圖）',['每片晶圓一個箱子，每顆 chip 一個點。電壓階等距排列，不按實際比例。箱子是 Q1 到 Q3 和中位數，只用 Vmin 確定的 chip 計算。鬚線為 1.5 × IQR，紅點是離群值。','**Can’t Judge** 放的是 Vmin 不確定的 chip。點擊任一點會打開它的 Chip Vmin Check。選多個 Monitor 時，**Side by side** 會把同一片晶圓排在一起。']],
  ['ECDF（累積分布）',['Vmin 小於或等於各電壓的 chip 占多少百分比。沒有失效和 ≤ 的 chip 從最低一階開始計入，缺少或不完整的資料不計入。','**Reach** 會在指定的百分比畫一條線，並顯示每條曲線到達該比例時的電壓。']],
  ['0–n bit：圖表',['在一整段允許的 Fail bit 數內比較晶圓或 Lot。每條線代表能涵蓋 **Reach** 比例的 chip 的 Vmin 電壓。線與線之間稍微錯開，避免互相遮住。','範圍和 Reach 不受頁面最上方的 Vmin(FBC1) 影響。']],
  ['0–n bit：Level、Gap 與 Pairs',['**Level**：先算每顆 chip 在整段範圍內的平均電壓階，再取所有 chip 的中位數。第 1 階是最低電壓，所以越低越好。**≈ V** 是對應的電壓。','**Gap**：n bit 比 0 bit 低了幾階。Gap 大，代表 Vmin 是由少數弱 bit 決定。','**Pairs**：和參考組兩兩相比，一顆 chip（By Lot 時為一片晶圓）較高或較低的比例。']],
  ['0–n bit：判定結果',['判定有差異必須同時符合：至少 67% 的配對偏向同一邊、碰巧發生的機率低於 1%（Mann-Whitney）、兩條線相差至少一階。By Lot 時每一邊需要 5 片晶圓。','同一張圖有多個 Pattern 時，每顆 chip 和自己比較：至少 67% 偏向同一邊、機率低於 1%（符號檢定），而且相差至少一階。By Lot 時需要 7 片晶圓。','只要有任何一個 bit 數無法判定，該 chip 就不列入。']],
  ['每顆 chip 的 Vmin level',['每顆 chip 一個點，代表它在整段範圍內的平均電壓階。可以看出被中位數蓋掉的個別異常 chip。點擊任一點會打開它的 Chip Vmin Check。','這張圖和 Lot Database 的 Box plot 相同：藍色是最好的晶圓，紅色是最差的。**Median labels** 顯示最接近中位數的電壓階。拖曳下緣可調整高度，兩頁共用同一個高度。']],
  ['Sigma',['σ 的算法：所有 chip 的 Fail bit 總數 ÷ 測試的 bit 總數，再換算成單邊常態分位數。線越高越好。正常的 bit cell 會接近直線，彎曲或變平代表可能有缺陷。','空心符號代表沒有 Fail bit，所以實際的 σ 比符號更高。目標 σ 的電壓取自兩個測試電壓之間的直線。結果不受 Vmin(FBC1) 影響。','**Exclude outlier chips** 會排除 Fail bit 超過該片 Q3 + 3 × IQR，而且至少有 100 個 Fail bit 的 chip。']],
  ['Chip Vmin Check',['點擊 Map 上的 chip。第一張表列出 0 到 10 bit 的 Vmin。第二張表列出每個失效位址：P 是通過，F 是失效，深紅色是第一次失效，★ 是 Vmin。','**Fail Bit**：測試回報的失效數。**Recorded**：有列出位址的數量。**Total**：到該電壓為止，不重複的 Fail bit 總數。']],
  ['BLK Vmin Map',['該 chip 256 個 BLK 各自的 Vmin。BLK 0 在左上角，由上往下編號，排滿一欄再換右邊一欄。點擊任一 BLK 會列出它的失效位址。']]],
fbm:[
  ['選擇測項（Item）',['**Monitor sweeps**：從最高電壓往下累計 Fail bit。其他在 Raw Data 中有 FCNTD 的測項各自獨立，列在 Test Flow 的群組下，因為同一群組可能使用不同的 pattern。','**Function sweeps**：把同一 pattern 的 Function 測項從最高電壓往下串起來，Fail bit 的累計方式相同。Stress 之前的測項自成一組。電壓沒有低於前面所有測項時不串入，例如最後才測的 March 1.26 V。每個 Function 測項仍可單獨選擇。Vmin info. 不使用這些 sweep。','**Index** 預設為 **Address items**，只列出會記錄 Fail bit 位址的測項，資料庫中還沒有資料的放在 **No data yet**。**All items** 會再加上其他有 FCNTD 的測項。','清單依已封存的檔案產生，只要有一片晶圓含有該測項就可以選。沒有該測項的晶圓顯示 **—**。']],
  ['Fail bit 如何分類',['每個 Fail bit 只屬於一個失效，每個 BLK、每個電壓分開分類。在 Monitor 掃描中，失效過的 bit 在更低的電壓都算失效。只有角碰角的 bit 不算相連。','點擊類型，Map 只顯示該類型；點擊表格中的電壓，查看該電壓的 Map。**＊** 代表 Fail Bit > Recorded，只能分類有列出位址的部分。']],
  ['各電壓的失效類型（Failure Types by Voltage）',['**Count** 是所選晶圓的失效筆數或 Fail bit 數。**Ratio** 是有該類別的 chip 數 ÷ **Chip count**，也就是在該電壓有測到的 chip 數。','同一顆 chip 有多種類別時，每一類都會計入，所以各類相加可能超過 100 %。']],
  ['失效類型',['數字會跟著 Setting 的設定改變。']],
  ['判斷順序',['前一步已經歸類的 bit，後面的步驟不會再看。']],
  ['BL、WL、Huge-Bits 與 Others 的範圍',['哪些仍屬於該類型，哪些已經不算。']],
  ['手動更改失效類型',['點擊 chip，再點清單中的一筆失效，在清單上方選擇類型後按 **Change**。Ctrl + 點擊可以加選一筆，Shift + 點擊選到該筆為止。選取同一個 BLK 的多筆失效時，**As one failure** 會合併成一筆，例如屬於同一條 BL、但數量未達門檻的單顆 bit。','**Sort again without** … 排除所選失效目前的類型，依判斷順序中後面的規則重新自動判斷。Huge-Bits 會變成 BL、WL 和較小的形狀；BL 或 WL 會變成 2-Bits (V)、2-Bits (H)、1-Bit 或 Others，連續三顆以上算 Others。結果各筆仍保持選取，再按一次就往下一階。','**These fail bits**：只要是完全相同的這些 bit 失效，都用新的類型。**All voltages**：其他電壓中至少一半 bit 相同的失效也一起更改。沒有選它時，失效加入其他 bit 後會重新自動判斷。','清單會在新類型下方顯示原本自動判斷的類型，晶圓圖上的 chip 右上角有深色標記。**Back to automatic** 恢復自動判斷；選重新判斷後的任何一筆，原本整筆失效都會恢復。','Vmin info.、Fail Tree、Data Chain、Recipe Tree 和 Report 分類到相同的 Fail bit 時，都使用新的類型。Raw data、Cat 和 FBC 不變。更改存在 Database，備份時請一併保留。']],
  ['Chip Map 與 BLK Map',['點擊晶圓圖上的 chip。清單先列出 100 筆失效，按 **Show all** 顯示其餘的。點擊任一筆，可以看它的 Bit map 和在 BLK Map 上的位置。','**Bit map**：按 **+**、**−**，或按住 Ctrl 滾動滑鼠滾輪，可以在 6 到 256 個 bit 的範圍之間縮放，放大看單一 bit，縮小看周圍還有哪些失效。點其他失效時會保留縮放；按 **Fit** 或在圖上按兩下就恢復。BL 或 WL 下方的長條是整條線，上面的框是 Bit map 目前顯示的部分。','**Chip Map**：全部 256 個 BLK，BLK 0 在左上角，由上往下編號，排滿一欄再換右邊一欄，和 **BLK Vmin Map** 相同。圓圈越大，失效越多；長條是 BL 或 WL。**BLK** 選單列出有失效的 BLK，Fail bit 最多的排最前面；從選單選擇或直接點擊 BLK，就只看該 BLK 的失效。','**BLK Map**：橫向是 IO 和 BL，縱向是 WL。標記會畫得比實際的 bit 大，BL 和 WL 畫成粗線。帶數字的淡色圓圈代表失效集中的位置。']]],
correlation:[
  ['選擇要比對的項目',['把方塊拖進框裡，或直接點擊。**Function** 可以放 Scan、March 或兩者。**Monitor A** 和 **Monitor B** 可以放 Test Flow 裡的任何 Monitor。同一個框放多個 Monitor 時合併計算，其中一個有就算有。','預設 A 是 R-Low pBL，B 是 W-Low pBL，按 **Default** 可以回到預設。**Swap A and B** 把兩個框對調。']],
  ['四格怎麼看',['每一個 Function Fail address，都拿去比對同一片晶圓、同一次測試的 Monitor：X、Y、BLK、WL、BL、IO 完全相同才算對到，Monitor 任一電壓有就算。格子裡的數字是位址數。','左上：只有 Monitor A 有。右上：只有 Monitor B 有。左下：兩邊都有。右下 **No monitor item Fail**：兩邊都沒有。預設組合下，前三格就是 **Read Fail**、**Write Fail**、**Write&Read Fail**。','虛線框代表該 chip 有測項達到 1,000 個位址的輸出上限，可能有位址沒列出來。']],
  ['哪些位址會列入',['依照測試流程一關一關過濾。1. **Hard Fail**（預設為 TNO 500 到 502）：這裡的 Fail bit 視為 defect 造成，該 BLK 後面都不再列入。2. **Scan**（到 TNO 598 為止）：比對在最後一個測項 Fail 的 BLK。3. **March**（TNO 706 到 785）：只比對 Scan Pass 的 BLK。','**Hard Fail Stop Sign** 設定 Hard Fail 到哪一個測項為止。到這個測項為止，任何一項 Fail 的 BLK 都會排除，Scan 從下一個測項開始。設得電壓越低，排除的 BLK 越多。**None** 表示不排除 Hard Fail，Scan 從第一個測項開始。選擇會保留，**Report** 也使用同一個設定；**Default** 還原預設值。','Scan 和 March 都選時，兩者放在同一張圖：Scan Fail，以及 Scan Pass 但 March Fail。只選 March 時，仍然會排除 Scan Fail。同一個位址不管被幾個測項列出，都只算一次。','WT2、WT3 規則相同，另外還會排除前面 WT 的 Hard Fail 或 Function 測項曾經 Fail 的 BLK，所以同一片晶圓前面的 WT 也要先匯入 Lot Database。','DC fail（C10、C11、C14 到 C17、C20）的 chip 不列入。']],
  ['統計表（Fail Type Summary）',['**% of chips** 是該類至少有一個位址的 chip 數 ÷ **DC Pass Chips**。一顆 chip 可以同時算在好幾類，所以加起來可能超過 100 %。','**BLKs without address**：該 BLK 有 Fail bit，但沒有列出位址，所以無法比對。']],
  ['單顆 chip 的位址清單',['點擊 chip 會列出它的位址，以及找到該位址的所有 Function 和 Monitor 測項。**Show** 可以只看其中一類。']]],
split:[
  ['建立分批表',['從 **Parts** 把 Lot 和 layer 拖進表格，再把 recipe 拖到格子上；也可以選取格子後直接輸入 recipe。拉動色塊兩端可以改變長度。','相鄰的晶圓 recipe 相同時會合併成一塊。把任何元件拖到 **Drop here to remove** 就會移除。如果還有 Lot 在用這個 layer 或 recipe（包括沒顯示在表中的 Lot），按 **Remove everywhere** 才會一併移除，**Undo** 可以復原。修改會立即保存。']],
  ['複製、改名與貼上',['拖曳時按住 **Ctrl** 是複製。在元件上按右鍵可以改名、複製或移除。支援 Ctrl+C、V、Z、Y，也可以和 Excel 互相複製貼上。']],
  ['排除或移除晶圓',['**Exclude from comparison** 會把晶圓留在表格裡並加上刪除線，但不列入任何比較，適合有異常的晶圓。**Compare again** 恢復比較。','**Remove wafer** 會移除該 Lot 實際上沒有的晶圓，把片號拖到 **Drop here to remove** 也一樣。Lot 名稱旁的數字（例如 −3）可以把晶圓連同 recipe 一起還原。**Remove wafers without test data** 在 Lot 的右鍵選單。','點擊片號，或用 Shift + 點擊選取多片，再使用表格上方的按鈕或滑鼠右鍵。測試資料仍留在 Lot Database 和其他頁面。匯出檔案會列出有測試資料但未列入比較的晶圓。']],
  ['晶圓的順序',['在 Lot 內拖曳片號，recipe 會跟著移動。**Group wafers** 把該 layer 相同的 recipe 排在一起，**Order by number** 恢復成 #01 到 #25。比較結果不會改變。']],
  ['全部讀值總表（All Readings）',['一次看每個 recipe 對多個讀值的影響：Monitor 的 Vmin、ISB，以及 Scan 和 March 最後一個測項的 Fail bit。數值和 **Impact Ranking** 相同：相對於參考 recipe 的變化量，已經扣掉 Lot 差異和其他 key layer 的影響。越低越好。','**Trade-off**：某個讀值明顯變好，另一個明顯變差，例如 Vmin 降低但 ISB 升高。**Better** 和 **Worse**：至少一個讀值有明顯變化，而且沒有相反的結果。結果不明顯不代表沒有變化，把滑鼠移到格子上可以看它的範圍。','在 Compare Conditions 選好讀值後按 **+ All Readings** 就會加入，最多 12 個；點欄位標題會在下方打開該讀值。每個讀值各自以 5% 機率判定，所以欄位很多時，單獨一個不強的結果可能只是碰巧。']],
  ['Recipe 分枝樹（Recipe Tree）',['從 recipe 往下追到原因：**Key layer**、**Recipe**、**Reading**、**Fail Cat**、**Failure type**、**Suspected cause**。讀值和影響量與 **All Readings** 相同。讀值以下的數字，是該分支每片失效 chip 比例的變化（百分點），已經固定 Lot 和其他 key layer。紅色是明顯變差，藍色是明顯變好，黃色是有好有壞，灰色是不明顯。','Monitor 底下是它在 judge 電壓重現失效的 chip；Function 或 Monitor 測項底下是在該測項失效的 chip；ISB 測項底下是它所屬的 Cat。同一顆 chip 可能出現在多個讀值底下，所以各分支不能相加。**Other fails** 是不屬於任何讀值的失效 chip。','**Only what gets worse** 會隱藏沒有增加的分支。因為同時比較很多分支，同一層會一起做 Holm 校正，以 5% 機率判定，所以小分支很少會判定為明顯。灰色分支只能當作線索，不是結論。','**Names this layer** 標出製程欄位提到這個 key layer 的原因。這代表它和分批結果一致，但不是證明。原因來自 Fail Tree 的 **Logic**。']],
  ['讀值之間的關係',['兩個讀值在晶圓之間會不會一起變動？**r** 是同一個 Lot 內晶圓排名的相關係數：+1 是一起變高，−1 是一個高另一個就低，0 是沒有關係。綠色或黃色代表經 Holm 校正後機率低於 5%。','看 Scan 和 March 那幾列對應 Monitor 的欄位，就知道 Function fail 跟著哪個 Monitor 變動。這裡比的是晶圓，**Correlation** 比的是 chip 的 Fail address。','點數字會顯示散布圖，一個圓點是一片晶圓。**Take out Lot differences** 把各 Lot 移到相同的平均值，和 r 的算法一致。兩個讀值可能只是因為同一個 recipe 同時影響兩者才一起變動，所以有關係不代表有因果。']],
  ['影響力排名（Impact Ranking）',['看哪個 recipe 對讀值的影響最大。**Effect**：相對於參考 recipe 的變化量，已經扣掉 Lot 差異和其他 key layer 的影響。細線是 95% 範圍，碰到中線就代表影響不明顯。','彩色長條：同一個 Lot 內晶圓之間的差異，各 layer 能解釋多少。一起變動的 layer 會平分共同的部分。**Not explained** 是分批表以外的所有原因。','使用線性模型（最小平方法），以晶圓為單位，經 Holm 校正後機率低於 5% 才算有影響。模型是把各 layer 的效果相加。**Recipes that act together** 會提醒哪兩個 recipe 一起使用時，效果比相加更大或更小；這時要把兩者當成一組判斷，不要看單獨的效果。每種組合至少需要 2 片晶圓。**Cannot be separated**：兩個 layer 永遠一起變，下次分批時要錯開。點一列會展開下方的該 layer。','**Difference that matters**：輸入你在意的最小變化量。影響不明顯的 recipe 會顯示這麼大的變化是否已經排除，或該 recipe 大約要幾片晶圓，才能在 5 次中看出 4 次。這是依目前晶圓的離散程度估計。']],
  ['各 layer 的比較（Key Layers）',['每個 layer 一列，影響比例最大的在最上面。收起時也看得到各 recipe 的影響和結果；點一下展開表格和圖，可以同時展開好幾個 layer 對照。**Expand all** 和 **Collapse all** 一次展開或收起全部。']],
  ['比較哪些指標',['**Vmin**：chip 的平均電壓階。**ISB**：chip 電流的中位數。**Monitor** 和 **Function fail bits**：Fail bit 數超過你輸入數字的 chip 比例；points 是兩個百分比相減的差。','Fail bit 會排除 DC fail（C10、C11、C14 到 C17、C20），ISB 則保留。所有指標都是越低越好。幾乎沒有 chip 或幾乎所有 chip 都 Fail 的測項看不出差異，請換電壓或調整數字。']],
  ['Compare Conditions：圖表',['Vmin 的長條是每個電壓階的 chip 比例。圓點是一片晶圓的平均電壓階。實線是各片晶圓的平均，虛線是參考組的平均。ISB 的方塊是中間一半的 chip，細線是 5% 到 95%。Fail bit 的長條是各片晶圓的平均。','**50%** 和 **90% of chips**：能涵蓋該比例 chip 的 Vmin 電壓。']],
  ['Compare Conditions：Shift 與 Result',['**Shift**：同一個 Lot 內，晶圓平均值的差異，單位是電壓階、µA 或百分點。小於 0 代表較好。和 **Impact Ranking** 不同，這裡沒有扣掉其他 layer 的影響。','比較的單位是晶圓，不是 chip。碰巧發生的機率低於 5% 才算有差異（排列檢定，並依條件數量校正），每一邊大約需要 4 片晶圓。','**Also changes**：同一批晶圓中，其他也不同的 key layer，所以差異也可能來自這些 layer。']]],
settings:[
  ['Test Flow 資料夾',['每個版本一份 Excel 或 CSV。直接用 Excel 修改並存檔，回到本視窗時就會重新讀取。']],
  ['Address Failure Type',['**WL**：同一條 WL 上、跨所有 IO 的 Fail bit 數，不必連續。**BL**：同一個 IO、同一條 BL 上的 Fail bit 數，不必連續。','**Huge-Bits**：集中成一塊、互相連接的 Fail bit 數；細長的區域算 WL 或 BL。**Whole line**：整條線失效的比例，BL 以 1,024 bit、WL 以 256 bit 計算。','**IO**：一個 IO 的 BL15 和下一個 IO 的 BL0 是否算相鄰。欄位留空時使用灰色的預設值。']],
  ['各頁共用選片',['開啟時，頁面會沿用前一頁選取的 Lot 和晶圓。在別頁改過選取後才會再次沿用，因此某一頁另外選的晶圓會保留到那時。關閉時，每頁各自保留自己的選取。']],
  ['動畫與玻璃效果',['開啟：播放所有動畫，玻璃有模糊效果。關閉：換頁、收折和圖表直接切換，玻璃改為純色，電腦的負擔最小。選擇會保存；還沒選過時，跟隨 Windows 或 macOS 的動畫設定。']]]};
// Words of the Guide itself and of its pictures. {0} is replaced by a number.
const guideTerms={
  'Everywhere':'共通操作','All':'全部','Open page →':'開啟頁面 →','Search the Guide':'搜尋功能解說','{0} result':'{0} 筆結果','{0} results':'{0} 筆結果','Nothing found. Try another word.':'找不到，請換個關鍵字。',
  '≥ {0} connected bits in one compact area':'集中成一塊，相連 ≥ {0} bit','≥ {0} % of all bits of one {1}':'整條 {1} 有 ≥ {0} % 的 bit 失效','≥ {0} bits, most in one filled section':'≥ {0} bit，多數集中在其中一段',
  '≥ {0} bits spread over the {1}':'≥ {0} bit，零散分布在 {1} 上','2 × 2 bits':'2 × 2 bit','2 neighbouring bits on one BL':'同一條 BL 上相鄰的 2 個 bit','2 neighbouring bits on one WL':'同一條 WL 上相鄰的 2 個 bit',
  'Any other connected shape':'其他相連的形狀','1 bit alone':'單獨 1 個 bit',
  'Fail bits':'Fail bit','All fails down to this voltage, BLK by BLK':'累計到該電壓為止的所有失效，逐個 BLK 判斷','≥ {0} connected bits, compact':'相連 ≥ {0} bit，且集中成一塊',
  'BL ≥ {0} or WL ≥ {1} bits. Longest line first. ≥ 2 lines side by side: each counts as 1. Then whole, partial or scattered':'BL ≥ {0} 或 WL ≥ {1} bit，最長的線優先。≥ 2 條並排時，每條各算 1。再分成整條、半條或零散',
  '2 × 2 of the bits left':'剩下的 bit 中的 2 × 2','2 neighbours left':'剩下的相鄰 2 個 bit','1 bit left alone':'剩下的單獨 1 個 bit',
  'Any other shape left. From {0} bits over several lines: Huge-Bits':'剩下的其他形狀。跨多條線且達到 {0} bit 時，算 Huge-Bits',
  'One BLK with a whole, a partial and a scattered {0}':'一個 BLK 中整條、半條和零散的 {0}','≥ {0} of {1}':'{1} 中 ≥ {0}','> half in a section':'過半集中在一段','≥ {0}, no such section':'≥ {0}，沒有集中',
  '{0} in one BLK':'一個 BLK 裡的 {0}','One IO, WL 0 to 1023: 1,024 bits':'單一 IO，WL 0 到 1023：1,024 bit','16 IO × 16 BL: 256 bits':'16 IO × 16 BL：256 bit',
  '≥ {0} connected bits, length < 2 × width, ≥ 40 % of the frame filled':'相連 ≥ {0} bit，長度 < 2 × 寬度，外框填滿 ≥ 40 %','Not: 3 lines':'不算：3 條線','Too long and narrow. Each line at its limit counts as 1':'太細長。每條達到門檻的線各算 1',
  'Not: BL + WL':'不算：BL + WL','Less than 40 % of the frame filled':'外框填滿不到 40 %','3 or more in a row, below the BL limit of {0}':'連續 3 個以上，但未達 BL 門檻 {0}','Corners and steps':'轉角和階梯形',
  'Blocks other than 2 × 2, below {0} bits':'2 × 2 以外的方塊，未達 {0} bit','Not: 2 × 1-Bit':'不算：2 個 1-Bit','Touching at a corner is not connected':'角碰角不算相連'};
// Until someone chooses a language in the Guide, the system decides.
const guideLanguage=()=>pageStore.get('studio.guideLanguage')??(/^zh/i.test(navigator.language)?'zh':'en');
const guideFill=(text,...values)=>text.replace(/\{(\d)\}/g,(_,i)=>values[i]);
const guideSay=(text,...values)=>guideFill(guideLanguage()==='zh'?guideTerms[text]??text:text,...values);
