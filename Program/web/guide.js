// The Guide page: what the functions and charts mean, page by page, with a search.
// Each entry: title, paragraphs (**name of a control**), more words to find it by. The Chinese edition is in guide-zh.js. The search knows both, whatever is on screen.
const guidePages=[
['start','Everywhere',[
  ['Quick Start',['1. **Raw Data**: put the Test Flow in place and import the ASC files. 2. **Yield Table** and **Maps**: see which wafers and which areas fail. 3. **Vmin info.**: compare the lowest working voltage.','4. **FBM info.**: see the shape of the fail bits. 5. **Correlation**: see which Monitor explains the Function fails. 6. **Split Analysis**: enter the recipes and see which one has the largest impact.','**Fail Tree** joins these steps: it follows every fail Cat to its judge test, the Monitors, the failure type and a suspected cause.'],'懶人包 快速 上手 教學 流程 新手 第一次 tutorial'],
  ['Find your way',['**Wafer Analysis** holds Database, Yield Table, Maps, Similar Wafers, WAT Analysis, Fail Tree and Report. **Vmin & Fail Bits** holds Vmin info., FBM info. and Correlation. Their tabs stand in the title bar, and the sidebar opens the tab you used last.','The Lots and wafers you choose are also chosen on the other pages of both groups, as far as they exist in its Flow / Stage. Turn this off with **Same choice on all pages** in Setting. **Split Analysis** has its own table of Lots.'],'導覽 分頁 選單 位置 找不到 頁面 共用 選片 同步 側邊欄'],
  ['Choose Lots and wafers',['Click a Lot to open it, then click its wafers. A second click turns it off again.','**O** selects all, **✕** clears. Next to a Lot they apply to its wafers, next to **Lots** to all Lots. ✕ lights up while nothing is chosen, O while all is chosen. A half-filled O means some.','Hold **Shift** and click to keep only that Lot or wafer. The number at the right counts what is selected.'],'選擇 選取 晶圓 批號 片號 全選 清除 只留 選單'],
  ['Fold many Lots',['The arrow at the end of the row of a Lot folds its wafers. The arrow at the end of the **Lots** line folds or shows all Lots at once, on every page.','Folded Lots share the line **Folded**, with the number of chosen wafers. They stay chosen. Click one to show its wafers.'],'收折 收合 展開 太多 很多 摺疊 全部 Lot 批號'],
  ['Split or rename a Lot',['The fork icon in the row of a Lot opens the groups. Choose a group, then click or drag wafers to give them to it. Up to 12 groups, each with its own Lot ID. To name a Lot in the charts of Database only, click its label above a box plot or in the legend, type and press Enter. Where a label stands for one wafer, as in a sweep by wafer, only that wafer is named. Ctrl + Z takes the last change back. The Lot list and the other pages keep the Lot ID. Empty takes the label away, as does the round arrow beside the box. The arrow in the row of a Lot resets the Lot and its wafers, the one in the Lots row every chosen Lot.','All pages treat a group as a Lot with its own row, color and statistics. The archived data do not change, and exports stay in the folder of the original Lot.'],'拆批 分批 子批 改名 更名 批號'],
  ['Move and pin wafer maps',['Drag the heading of a map to move it, or use the Left and Right arrow keys. Right-click a map and choose **Pin to top** to keep it in front. **Reset order** restores all places.'],'釘選 置頂 地圖 移動 拖曳 晶圓圖'],
  ['Export pictures and tables',['Files are saved in Database/Output, sorted by Lot, category and item. The folder opens by itself, and a file is never overwritten.','Pictures and Excel files are always light, also in dark mode.'],'匯出 輸出 圖片 表格 資料夾 存檔'],
  ['Chart title, size and axis',['Click the pencil to change a title. Drag the handle at the right of a chart, or type a **Width**, to make it narrower. Double-click the handle for the full width.','In Database, drag the handle at the bottom of a chart, or type a **Height**, to make it lower or taller. Double-click the handle, or clear the box, for the usual height.'],'標題 高度 寬度 座標軸 最大值 編輯'],
  ['Progress bar',['A bar at the bottom of the window means that the computer is calculating. Nothing is wrong with the data. It goes away when the result is ready.','The bar fills when the number of wafers is known, such as 5 / 25 wafers. Otherwise it only moves. After 3 seconds it also shows the time.'],'進度條 計算中 等待 讀取 很久 沒反應 當機 loading'],
  ['Dark mode and sidebar',['The sun or moon in the title bar changes between light and dark. The button at the left of the title folds the sidebar to its icons. Both are remembered.'],'黑色 深色 暗色 護眼 側邊欄 收折']]],
['import','Raw Data',[
  ['Import Raw Data',['1. Put a Test Flow file for each test version in the Flow folder. 2. Choose ASC files or a folder; subfolders are included. 3. Choose the output and start.','A file that is already in the library is skipped.'],'匯入 原始資料 資料夾 上傳 重複'],
  ['Outputs',['**Function Excel**: all archived wafers of the selected Lots and versions. A wafer plan (CSV) checks the expected wafer IDs against those received.','**Measurement Excel**: matches the program version to a Test Flow file. Each report includes the Test Flow and the measurement coverage.','**Database only**: stores the files and measurements for later use.'],'輸出 報表 計畫 片號'],
  ['Test Flow files',['One Excel or CSV file per version. Edit it in Excel; the change is read when you return to this window. **Setting** lists every file and why one cannot be read.','Column G, **Test Cat.**, sorts the tests: -, Power pin, Fail Bit Count, Vmin or Current. The menus use Current and Fail Bit Count. A version without this column takes the kind of the same test, by number and name, from another version. If there is none, the reading in the ASC decides.'],'流程 測項 版本']]],
['yield','Yield Table',[
  ['BL=1 and BL=0',['**BL=1** uses the first Cat with value 1 in the CATLST of TNO 1000. **BL=0** uses the first failing test of the Test Flow for every die tested in TNO 0.'],'良率 分類'],
  ['Yield',['Yield is C1 to C4 divided by the reference dies. The reference is the wafer with the most dies of the same version and stage, so the denominator stays the same for every selection.','**Hard Fail** is C9. **Soft Fail** is C5 to C8, C18 and C19. The highest fail Cat of a wafer is red.'],'良率 分母 硬 軟 失效 紅字'],
  ['Point at a die',['Shows the Cat of the die and the test that judged it, with its VDDC voltage: the first failing test of that Cat in the Test Flow. If the raw data hold no result of such a test, the tip says so. A die whose Cat differs between BL=1 and BL=0 also shows its first fail in the Flow.'],'滑鼠 提示 judge 測項 名稱 指向'],
  ['Sort and rename',['Click a Cat number, **Fail %** or **Yield** to sort. Click a test name in the third heading row to rename it.'],'排序 改名 欄位 測項名稱'],
  ['First Fail Summary',['Counts the first failing Pattern and its VDDC voltage for dies whose Cat differs between BL=1 and BL=0.'],'首個 失效 電壓 圖案'],
  ['Find similar fails',['Choose a wafer or drag its map into the panel, then draw a box or click dies. Repeat on the same dies to remove them. Every wafer of the same version and stage is compared.','Similar: the fail rate in the area is higher than outside, with less than 1% probability of happening by chance (Fisher exact test). The same position does not mean the same cause.'],'類似 相似 尋找 區域 框選']]],
['maps','Maps',[
  ['Read a map',['Maps reuses loaded readings. When you switch quickly, only the latest selection is displayed. Every die shows its reading. A grey die has no reading or a status code. Click a value to open its wafer in Database.','**Scale** and **Colors** change the colors only. Wafer map grids show up to 5 maps per row. Move **Zoom** right for larger maps, down to 1 per row. Move it left to fit more. Zoom does not change exports.'],'晶圓圖 數值 顏色 色階 灰色 點擊'],
  ['Wafer zones',['Turn on **Wafer zones** to divide the wafer. The setting is shared by Maps and Vmin info. In Maps, switching zones on or off keeps the wafer order and scroll position within each map.','**Center / Middle ring / Edge**: three rings of equal die count; the sliders change their share. **Quadrants**: two to four parts, turned with the round handle.','**Custom**: draw a box or click dies on the simulated wafer to define an area, then **+ Area**. Repeat on the same dies to remove them. All other dies form the last area.','**Saved zones** keeps a division in Database under a name.','In Maps and Vmin info., right-click a wafer map and choose **Add to Wafer zones** to put it next to the simulated wafer. The zones turn on if they were off. **Remove from Wafer zones** takes it away.'],'分區 區域 象限 中心 邊緣 自訂 框選 旋轉 存檔'],
  ['Compare with the simulated wafer',['Drag a map by its heading onto the zone panel, or choose it in **Compare with a wafer**. An area can be drawn on either wafer.'],'模擬 對照 拖曳'],
  ['Median by wafer zone',['One row per wafer. Red: the highest zone of the row. Gap: highest minus lowest median, and its percent of the lowest.'],'中位數 分區 差距 紅色']]],
['lot','Database',[
  ['Box plot',['Use **Wafer Maps →** to open the chart wafers for a single Current or whole-chip Fail Bit Count item and one Stage. Click a point, then **Show die →** in a row to locate that die on its wafer. Box: Q1 to Q3 with the median. Whiskers: farthest readings within 1.5 × IQR. Red dots: outliers. Click a dot to see its chip and value.','The lowest and highest median are marked. **Export Excel** lists every statistic, such as Q1, IQR, P95, mean and SD. Turn the marks and median labels on or off above the chart.'],'箱型圖 中位數 離群 四分位 紅點'],
  ['Histogram and Gaussian',['Bars show observed counts on shared bins, one color per Lot or zone. Gaussian adds the normal curve with the same mean and SD; dashed lines mark ±σ.','CURRENT needs at least eight values, four of them different, for a curve. FBC counts and stepped Vmin have none.'],'直方圖 高斯 常態 分布 標準差'],
  ['ECDF',['Percent of readings at or below each value. A curve further left has lower readings.','**Reach** marks a percentage and shows the value that this share of readings is at or below, for every Lot. Point at the chart to read any other percentage; click to keep it.'],'reach 對應 累積 百分比 分布'],
  ['Sigma',['Normal probability plot. Readings on the dashed line through Q1 and Q3 are close to normal; a bend shows a tail. **Sigma range** sets how much of the tails is drawn.'],'常態機率圖 西格瑪 尾端'],
  ['By wafer and Legend',['**By wafer** gives **Gaussian**, **ECDF** and **Sigma** one curve per wafer. **By Lot** is the usual view. Point at a curve or at its name in the legend to bring it out. ECDF names the lowest and the highest wafer at **Reach**. Gaussian draws the curves only: Expected count is the number of readings the normal curve puts in one bin of **Histogram**.','Every wafer has a color of its own; with several Lots each Lot has its own range of colors. **Sigma** keeps one color per Lot. In all three charts two wafers stand out: blue has the best median, red the worst. **Lower is better ⇄** swaps them. Names are short: X000#01 is wafer #01 of FAX000. Lots that would read the same keep more of their name. **Legend** hides or shows the legend, also in exported pictures. **Export Excel** then lists every wafer with its whole name.'],'每片 晶圓 分片 圖例 簡稱 曲線'],
  ['Mark lines',['**+ Mark line** draws a line at a reading, for example the current limit between C1 and C2. Type its value or drag the line, and write a note beside it. Each line shows how many chips are above it and how many are at or below it. Every reading counts, also those beyond **Max value**. The note is placed where it covers the least data; click it to edit the text.','**List chips** lists the X / Y of the chips on either side. An item keeps up to 4 lines in every chart kind. Exported pictures show the lines, and **Export Excel** adds the counts of every wafer and the chips of each line. In a sweep the lines count the readings of all items that are on, and the list tells how many each item has.'],'標記線 直線 門檻 界線 註解 備註 以上 以下 C1 C2 ISB'],
  ['Two charts side by side',['Drag a chart type, such as **Gaussian**, down to the left or right half. Drag the bar between them to change the widths, or press **✕** to close one.'],'並排 兩張圖 比較 同時'],
  ['Index and Item',['**Item** puts tests of one kind together by their name, whatever their group in the Test Flow: Scan0, Scan1, pBL Write, Retention and so on. Currents come first, as **ISB_VDDIT**, **ISB_VDD** and **ISB_VDDC**. Each line has number, name, voltage and the group of the Test Flow.','**Current sweep** in Database shows several currents at once: the same test over its voltages, or the patterns at one voltage. Every Lot has one box per test, a line joins the medians, and the folded table below lists them. **By wafer** shows each wafer. Click an item above the chart to turn it off or on again; the chart, the table and the export show only the items that are on. **Max value** sets the top of the axis, so far outliers do not flatten the boxes; a red ▲ marks readings above it. Tests of another stage, such as after Function, have their own sweep. The **Sweep** groups below it do the same with the fail bit counts of one pattern; their names tell what an AFM Reset leaves, as in FBM info. Each box holds the count of its own test.','**Index** shows **Current**, **Fail Bit Count** or both. The kinds come from **Test Cat.**, column G of the Test Flow; tests marked -, Power pin or Vmin are not listed. For a fail bit test, **Block** switches from the whole chip to all blocks or one BLK.','Maps has the same two menus, and Split Analysis sorts its tests in the same way.'],'測項 群組 電流 量測']]],
['analysis','Similar Wafers',[
  ['Find similar wafers',['Turn on **Wafer zones** on Maps or Vmin info., put a wafer next to the simulated wafer and press **Find similar wafers**. Every wafer in the Database is compared, not only the selected ones.'],'類似 相似 尋找 資料庫'],
  ['Separation',['Take one die in the area and one outside: how often is the one in the area higher (or lower)? 50% is no difference.','Similar: at least 67% of these pairs and less than 1% probability by chance (Mann-Whitney). A wafer is only compared with itself, so one that is high everywhere is not listed.','For Vmin, no fail and ≤ count as the lowest and a fail at the highest step as the highest. **?** and missing data are left out. The same position does not mean the same cause.'],'分離 比例 檢定 判斷 機率']]],
['margin','WAT Analysis',[
  ['Import the WAT',['On wide screens, WAT and Mode is on the left and the site or point map is on the right. **Import WAT** takes Excel or CSV with the columns Lot, Wafer, Site and the Vt, Idsat and Ioff of PU, PG and PD. Ion is taken as Idsat; **Ion at Vg = Vd** under **Cell model** is the voltage it was measured at, 0.9 V unless you change it. Write the unit into the column name, such as PU Vt (mV). **Load example** imports a simulated file.','Left and right devices must be merged into one PU, PG and PD. A wafer that is imported again replaces its earlier sites. Ioff may be missing: then the swing under **Cell model** is used.'],'WAT 匯入 Vt Idsat Ion Ioff device 元件 單位'],
  ['Set the sites on the wafer',['**By site**: choose a site, then click a chip or drag a box around the chips next to its test key. The same chips again take them out. **Use X, Y of file** sets the open sites from the file, **Undo** goes one step back. Every change is saved at once, and works before a WAT file is imported: add the sites with **＋ Site**. **Remove Site** takes out the chosen site, **Clear** only the chips, **Reset map** everything.','**Positions of**: the default map counts for all Lots. It starts with the X and Y of the file. Without them, sites numbered 1 to 5, 9 or 13 get a built-in layout; check it against your test keys. Choose a Lot or a wafer to give it its own map; **Use default map** takes it away again.','**Mapping**: every WAT point belongs to the chip at the X and Y of the file.','**Chips around a site**: a site with one marked chip takes its neighbours along. Several marked chips are used as they are.'],'點位 站點 框選 點選 mapping 座標 site'],
  ['Read SNM and Write trip',['**Read SNM** is the largest square in the read butterfly: how much noise the cell stands while it is read. **Write trip** is the bit line voltage at which the cell flips with the word line at VDD. Higher is easier to write; below 0 it needs a negative bit line.','Both come from a model of the typical cell of each site. Use them to compare sites and wafers, not for sign-off. Mismatch between left and right, which decides the weakest bits, is not in this WAT. Set the cell VDD near the Vmin you look at.'],'SNM 讀取 寫入 雜訊 蝴蝶圖 butterfly write margin'],
  ['WAT Summary and limits',['Click a parameter to see its trend, its correlation and its wafer maps. **Edit limits** opens LSL, Target and USL. Cpk uses the σ within the wafers, Ppk the σ of all sites. For Ioff both use its logarithm.'],'規格 Cpk Ppk 統計 報表 LSL USL'],
  ['Does the WAT explain the Vmin?',['**Compare with** takes the yield or the n bit Vmin of a Monitor. R-Low goes with Read SNM, W-Low with Write trip. **Between wafers** and **Between sites** compare averages; center and edge differ in nearly everything, so a relation between sites alone proves little. **Within wafer and site** is the strongest sign.','Chance is corrected for the number of parameters, and a relation needs less than 5%. A relation is still no proof of the cause.'],'關聯 相關 Vmin 良率 因果 R-Low W-Low'],
  ['Vmin ECDF and Sigma',['The sites are split into three groups with a low, a middle and a high value of the parameter. **ECDF** shows the share of their chips that work at each voltage, **Sigma** the same on a normal scale. Lines that lie apart side by side mean that the parameter shifts the Vmin.','μ and σ of every wafer come from the line through its ECDF. This σ is that of the chips, not the Bit Fail Sigma of Vmin info. Without mismatch in the WAT, expect a relation to μ rather than to σ.'],'分布 ECDF sigma 標準差 n bit']]],
['tree','Fail Tree',[
  ['Follow a fail',['Every failing chip (BL=1) goes from left to right: **Fail**, **Cat**, **Fail voltage**, **Monitors at this voltage**, **Failure type**, **Suspected cause**. The number on a card is its chips, and a thicker line has more of them. Click a card to select and open it; **+** and **−** open and close a branch.','A click on a fail ratio in Yield Table opens its Cat here.'],'分枝樹 技能樹 追蹤 失效 原因 fail cat judge 分類'],
  ['Fail voltage and Monitors',['The fail voltage is that of the first judge test of the Cat, in Flow order, that fails on the chip. A Monitor repeats the fail when it lists at least half of the fail addresses of the judge test at the same voltage. Retention compares with the closest step of the Retention Monitor, within 0.02 V.','**Write side**: W-Low pBL repeats it and R-Low pBL does not. **Read side**: the reverse. **Write + Read**: both, or only the two together. **Other Monitor**: any other test at this voltage. **No Monitor**: none repeats it.','**From the Monitors**: the raw data have no judge test, so the highest judge voltage at which a Monitor fails is used. **No test shows it**: no judge test was recorded and no Monitor fails.'],'電壓 橫向 monitor item 讀 寫 write read 重複 位址 一半'],
  ['Hard Fail: which failure type and cause',['Select **C9**. **Address failure types** ranks the shapes of FBM info., with the limits of Setting. A chip counts under its largest type. **Grows at lower voltage**: only a few bits fail at the judge voltage, but at a lower one they belong to a whole BL or WL, so the chip counts as a leaky line. A line or a cluster that also fails with the same addresses at the top voltage of the Monitors points to a defect: more voltage does not help.','**Position on the wafer** adds up all chosen wafers. Many fails at one place point to a process or handling step.'],'hard fail 缺陷 defect top voltage 失效類型 最高電壓 位置'],
  ['Soft Fail: is it one process step?',['**Is it one process step?** compares the share of failing chips per wafer between the recipes of Split Analysis, for the selected branch and its largest sub-branches. It uses the model of Impact Ranking: the Lot and all other key layers are held constant. Wafers excluded or removed there are left out.','**named in the logic** marks a key layer that the suspected cause also names. No clear impact does not prove that a step is innocent; it may need more wafers. All branches shown share one correction for chance, at 5%.'],'soft fail 製程 recipe split 分批 影響 key layer'],
  ['Data Chain of every wafer',['**Data Chain** follows the fail addresses of the judge test through every voltage of every sweep. A chain is complete when the judge test shows the fail, a Monitor lists at least half of the same addresses, no address is missing and a rule of Logic fits. Each card tells how many chips are left; click one to list the chips that stop there.','**Chain of every wafer** puts judge Cat and voltage, Function pattern, Monitor, 0 bit Vmin, failure type, fail address and cause in one row. Click a wafer to limit everything below to it.','**Show** opens all sweeps of one chip. A cell has the fail bits, and below them how many judge addresses the sweep has listed down to that voltage. Dark cells fail at the judge addresses, light cells only at other ones.'],'資料串 完整 每片 晶圓 vmin fbm 位址 sweep 掃描 交叉 chain'],
  ['Judge tests against every sweep',['**Same address at the judge voltage** counts chips whose fail a sweep repeats at the judge voltage or above it, **Only at lower voltage** those it repeats later. A chip is left out when the sweep has no step at its judge voltage. **Can\'t tell**: addresses are missing, so a pass is not proven. Scan and March are the Function tests; the 1.26 V step of March runs last and does not count as part of its sweep.','**Foresees the Cat** uses no addresses: the first judge test of the Flow at whose voltage the Monitor fails gives a Cat, which is compared with the Cat of the chip. **Fails when the judge passes** is the share of passing chips that this Monitor would call a fail. Click a sweep for its tables.'],'scan march 交叉 比對 soft fail 預測 cat 誤判 漏判 monitor function'],
  ['Fail address distribution',['Each failure counts once at its BLK, WL, BL and IO, for all types or one type of FBM info. A bar is the number of chips that fail in this range, and the line is an even spread. A range stands out when chance alone would give so many chips less than 5% of the time, with one correction for all 64 ranges.','Below it are addresses that fail in several chips, with the number of pairs expected by chance. They point to a mask, a layout or a test pattern. Chips with missing addresses are left out, because a test lists its lowest BLKs first.'],'位址 分布 blk wl bl io 集中 重複 光罩 系統性 fbm 失效類型'],
  ['Yield Loss',['**Yield Loss** ranks what costs the most, by **Fail Cat**, **Failure type**, **Suspected cause** or **Lot**. Each failing chip counts once, so the rows add up to the whole loss. **Worst Lot** is the Lot in which the row costs the most, in points of its own chips. Click a Cat to open its branch.','Enter under **% recovered** how much of a row an improvement would save. **Yield if recovered** is an upper limit: testing stops at the first fail, so a recovered chip may still fail a later test.'],'良率 損失 排名 柏拉圖 pareto 改善 預估 優先 先修 yield'],
  ['Chips and links',['Each chip has two buttons. **Vmin** opens its Chip Vmin Check on the Monitor that shares the most addresses. **FBM** opens its failures at the fail voltage. The other pages keep their wafer choice.'],'連結 跳轉 chip vmin fbm'],
  ['Test Flow and Logic',['**Test Flow** shows the base branches that come from the Flow alone: every fail Cat, its judge tests and the Monitor tests at the same voltage. It needs no wafer. With wafers selected, the number on a Monitor is the chips it repeats out of the chips judged there, followed by their failure types with the 0 bit Vmin.','**Logic** holds the rules from a path to a suspected cause. The first rule that fits applies, and your own rules come first. The built-in causes are general SRAM knowledge, not results of your process, so they start as **Suggested**. After failure analysis set them to **Confirmed**, or to **Ruled out** to pass them over, and keep the finding under **Note**.','**+ Rule** adds one. **Export Excel** saves the paths, chips, Test Flow branches and all rules.'],'規則 邏輯 資料庫 流程 確認 排除 新增 編輯 基礎分支']]],
['report','Report',[
  ['Make a PowerPoint report',['Choose the Lots and wafers, turn the parts of the report on or off and press **Create PowerPoint**. Without a **Title** the first slide says SRAM Wafer Report. The file goes to the Database/Output folder of every chosen Lot, and the folder opens.','The first report of a wafer takes longer, because its raw data is read once.'],'簡報 投影片 報告 輸出 匯出 powerpoint pptx 製作'],
  ['What the slides show',['A summary, the yield and what costs the most, the wafer maps, the Fail Tree with the causes of Hard and Soft Fail, the data chain with the sweep check, the correlation of Function and Monitor, the Vmin, the split table with the effect of every recipe, the next steps, and a last slide on data and method. A part without data is left out, and the last slide says why.','The numbers are those of the pages. Tables and charts are real PowerPoint objects: right-click a chart and choose Edit Data to see its numbers in Excel.','**Data chain and sweep check** repeats **Data Chain** of Fail Tree: how many chips keep every link, one row per wafer, every judge test against every Function and Monitor sweep, and where the fail addresses lie. The table of judge voltages and the table of Cats show the Monitor that repeats the most fails.'],'資料串 交叉分析 內容 頁面 章節 圖表 編輯 摘要'],
  ['Read it with care',['Suspected causes come from **Logic** and stay suggestions until they are confirmed there. Wafers excluded or removed in Split Analysis are left out of the recipe effects only.','The effect on the causes uses the wafers with Function data. Without it a cause is often unknown, and a missing fail would look like an improvement.'],'限制 注意 原因 建議 排除']]],
['vmin','Vmin info.',[
  ['Vmin(FBC1) = n bit',['n is the number of fail bits a chip may have. Go from the highest voltage down to the first voltage with a new fail. Up to n fail bits in total: that voltage is the Vmin. More than n: the voltage one step higher is the Vmin.','A bit that has failed once counts as a fail at every lower voltage. Only Monitor tests are used, each on its own.'],'定義 判斷 規則 失效 位元 允許 最低電壓'],
  ['Signs on a map',['Light blue: no fail bit in the whole sweep. **≤**: never reached n fail bits, so the Vmin is the lowest step or below. **—**: missing data, or already more than n at the highest step.','**?**: the fail address list is incomplete, so the step cannot be decided. A test lists at most 1,000 addresses.'],'符號 問號 淺藍 灰色 缺資料 小於等於 記號'],
  ['Selected Failure Types',['Empty: all fail bits count. Otherwise only the fail bits of the chosen types count, on every map, chart and export of this page.','Each BLK is sorted at the lowest voltage with a complete address list, so a bit that grows into a larger failure has the larger type at every voltage. Light blue then means no fail of these types.'],'類別 篩選 失效類型 種類'],
  ['Box plot',['One box per wafer, one dot per chip. Voltage steps are evenly spaced, not to scale. Box: Q1 to Q3 with the median, from chips with an exact Vmin. Whiskers: 1.5 × IQR. Red dots: outliers.','**Can’t Judge** holds chips without an exact Vmin. Click a dot to open its Chip Vmin Check. With several Monitors, **Side by side** puts the same wafer together.'],'箱型圖 無法判定 並排 離群'],
  ['ECDF',['Percent of chips whose Vmin is at or below each voltage. No fail and ≤ count from the lowest step. Missing or incomplete data are left out.','**Reach** draws a line at a percentage and shows the voltage where each curve gets there.'],'累積 達到 百分比'],
  ['0–n bit: the chart',['Compares wafers or Lots over a whole range of allowed fail bits. Each line is the voltage that covers the Vmin of the **Reach** share of chips. Lines are drawn slightly apart so none hides another.','Range and Reach do not depend on the Vmin(FBC1) at the top of the page.'],'範圍 允許 線 達到'],
  ['0–n bit: Level, Gap and Pairs',['**Level**: the mean voltage step of a chip over the range, then the median of all chips. Step 1 is the lowest voltage, so lower is better. **≈ V** is the matching voltage.','**Gap**: how many steps n bit saves over 0 bit. A large Gap means a few weak bits decide the Vmin.','**Pairs**: how often a chip (By Lot: a wafer) is above or below one of the reference.'],'階數 差距 比較 配對 表格 中位數'],
  ['0–n bit: Result',['A difference needs at least 67% of the pairs, less than 1% chance (Mann-Whitney) and lines at least one step apart. By Lot needs 5 wafers on each side.','With several Patterns in one chart, every chip is compared with itself: at least 67% on one side, less than 1% chance (sign test) and one step. By Lot needs 7 wafers.','Chips that cannot be judged at every bit number are left out.','Click a column heading to sort the table: lowest first, then highest first, then the order of the page. **Higher Vmin**, **Lower Vmin** and **No clear difference** above the table show only those rows and the reference. **Export Excel** always lists all rows, in the colors of the table.'],'排序 篩選 結果 檢定 顯著 較高 較低 機率'],
  ['Vmin level of every chip',['One dot per chip: its mean voltage step over the range. Shows single bad chips that a median hides. Click a dot to open its Chip Vmin Check.','It is the box plot of the Database: blue is the best wafer, red the worst. **Median labels** shows the voltage step nearest to each median. Drag the lower edge for the height, which both pages share.'],'每顆 分布 離群'],
  ['Sigma',['σ: fail bits of all chips together ÷ tested bits, as a one-sided normal quantile. A higher line is better. Normal bit cells give a nearly straight line; a bend or a flat part suggests defects.','Hollow marks: no fail bit, so σ is above the mark. The voltage at the target σ is read on the straight line between two tested voltages. It does not depend on Vmin(FBC1).','**Exclude outlier chips** leaves out chips over Q3 + 3 × IQR of their wafer with at least 100 fail bits.','Every bit has a Vmin of its own. Together they form a bell curve, and σ is the distance from its mean to the test voltage, counted in standard deviations. Click the picture to enlarge it and move the values.'],'西格瑪 良率 目標 位元 失效率 離群 常態分布 鐘形 標準差 分位數','guide-bell','bell'],
  ['Correlation',['The Vmin of the same chip in two Monitors, usually R-Low pBL and W-Low pBL. **X** and **Y** choose them. **By chip**: one chart per Lot with the Lot as its title, on the same axes and dot scale. **Worst** marks the Lot with the highest median Vmin of a Monitor. The larger the dot, the more chips are at that pair of voltages. The color names the Monitor with the higher Vmin, the one that limits the chip. On the dashed line both are equal. **By wafer**: one dot per wafer at its two medians.','**r** is the rank correlation, from −1 to +1. Below 0, chips that are weak in Read are strong in Write: a trade-off, such as a shift of the pass gate. Above 0, both get worse together: more variation or defects. Near 0, look at each on its own.','**r inside wafers** compares a chip only with chips of its own wafer, **r between wafers** the medians of the wafers of a Lot. The two can differ, so read them apart. The chance is that of an accident, and is given for wafers only, because neighboring chips are not independent.','No fail and ≤ count as the lowest place, a fail at the highest step as the highest. Chips that cannot be judged in both Monitors are left out. A relation is no proof of a cause: compare the recipes in Split Analysis.'],'讀寫 讀取 寫入 散布圖 散佈圖 相關性 取捨 關聯 correlation scatter trade-off spearman'],
  ['Chip Vmin Check',['Click a chip on a map. The first table gives its Vmin at 0 to 10 bit. The second lists every fail address: P pass, F fail, dark red the first fail, ★ the Vmin.','**Fail Bit**: fails reported by the test. **Recorded**: addresses listed. **Total**: different fail bits so far.'],'查看 位址 星號 單顆'],
  ['BLK Vmin Map',['The Vmin of each of the 256 BLKs of the chip. BLK 0 is at the top left, and the numbers go down each column. Click a BLK to list its fail addresses.'],'區塊 分布']]],
['fbm','FBM info.',[
  ['Item',['**Sweep** groups add the fail bits up from the highest voltage down: the Monitors, and the tests of one pattern outside of them. A test at a voltage that is not below all earlier ones, such as March at 1.26 V, is not part of a sweep. Every other test stands alone, together with tests of the same kind.','The sweeps are sorted by **AFM Reset**. **AFM Reset before every step**: each test starts without earlier fails. **no AFM Reset, own patterns only**: fails carry over, but only from tests of this sweep. **no AFM Reset, with fails of other patterns**: a bit can come from another pattern tested before, so use the sweep with all patterns to be sure. Vmin info. uses the Monitors only.','**AFM Reset** clears the fail addresses, so the next test does not take over those of the tests before it. It is a row of its own in the Test Flow. A group marked **no AFM Reset** names the first and last test that share their addresses: each of them can still hold the fails of the tests before it, also of another pattern. The menus of Maps, Database and Split Analysis are marked in the same way.','**Index** set to **Address items**, the default, lists the tests that record fail bit addresses. Those without data in the database stand under **No data yet**. **All items** adds every other test with FCNTD.','The list follows the archived files, so a test can be chosen as soon as one wafer has it. A wafer without the test shows **—**.'],'測項 項目 選單 群組 掃描'],
  ['How fail bits are sorted',['Each fail bit belongs to one failure, sorted per BLK and per voltage. In a Monitor sweep, a bit that has failed counts at every lower voltage. Bits that only touch at a corner are not connected.','Click a type to show only that type on the maps, and a voltage in the table to see its maps. **＊**: Fail Bit > Recorded, so only the listed addresses are sorted.','A chip with several types shows one letter for each, on the color of the type: 1, V, H, 4, G for Huge-Bits, B for BL, W for WL and X for Others. 1BW is 1-Bit, BL and WL. With more than three types the larger ones stay and the letters are underlined. Point at the chip to see every type.'],'分類 失效類型 位址 星號 電壓 多種 同時 縮寫'],
  ['Failure Types by Voltage',['**Count** gives the failures or fail bits of the selected wafers. **Ratio** gives the chips with a type ÷ **Chip count**, the chips tested at that voltage.','A chip with several types counts in each, so the types can add up to more than 100 %.'],'比例 百分比 良率 chip count'],
  ['Failure types',['The numbers follow the limits in Setting.'],'整條 半條 零散 位元線 字元線 大塊 單顆 雙顆 種類','fbm-rules','ul'],
  ['Order of the decision',['What one step takes is not looked at again.'],'順序 流程 優先 判斷','fbm-flow','ol'],
  ['Range of BL, WL, Huge-Bits and Others',['What still belongs to a type, and what no longer does.'],'範圍 示意圖','fbm-range','div'],
  ['Change a failure type by hand',['Click a chip, then a failure in its list. Choose the type above the list and press **Change**. Ctrl + click adds a failure, Shift + click all up to it. With several failures of the same BLK, **As one failure** puts them together, for example single bits that belong to one BL but stay below its limit.','**Sort again without** … lets the program decide once more without the type of the selected failure, by the rules that come after it in the order of the decision. Huge-Bits become BL, WL and smaller shapes. A BL or WL becomes 2-Bits (V), 2-Bits (H), 1-Bit or Others; three or more bits in a row are Others. All parts stay selected, so another click goes one step further.','**These fail bits** changes the failure wherever exactly these bits fail. **All voltages** also changes it where at least half of the bits are the same. A failure that takes in further bits is otherwise sorted automatically again.','The list shows the automatic type below the new one, and the chip has a dark corner on the wafer map. **Back to automatic** takes the change back; for one part of a failure that was sorted again, the whole failure returns.','Vmin info., Fail Tree, Data Chain, Recipe Tree and Report use the new type where they sort the same fail bits. Raw data, Cat and FBC stay as they are. The changes are saved in Database, so keep them with your backup.'],'手動 修改 更改 判斷 類型 誤判 合併 還原 拆開 拆線 split 重新判斷 排除 優先 others bl wl huge'],
  ['Chip Map and BLK Map',['Click a chip on a wafer map. The list starts with 100 failures; **Show all** adds the others. Click a failure to see its Bit map and its place on the BLK Map.','**Bit map**: **+** and **−**, or Ctrl and the mouse wheel, zoom from 6 to 256 bits across, to see one bit closely or what else fails around it. The zoom stays when you click another failure; **Fit** or a double-click resets it. For a BL or WL, the bar below shows the whole line, and the frame on it the part in the Bit map.','**Chip Map**: all 256 BLKs. BLK 0 is at the top left, and the numbers go down each column, as on the **BLK Vmin Map**. A larger circle has more failures, a bar is a BL or WL. **BLK** lists the BLKs with fails, most fail bits first; choose one there or click it to see only its failures.','**BLK Map**: IO and BL across, WL down. Marks are drawn larger than their bits, BL and WL as thick lines. A pale circle with a number shows where failures lie close together.'],'位址 分布 點陣 區塊 最差 集中 散布 清單 縮放 放大 縮小 zoom']]],
['correlation','Correlation',[
  ['Choose what to compare',['Drag the blocks into the boxes, or click them. **Function** takes Scan, March or both. **Monitor A** and **Monitor B** take any Monitor of the Test Flow. Several Monitors in one box count together: one of them is enough.','The page starts with R-Low pBL as A and W-Low pBL as B; **Default** brings this back. **Swap A and B** exchanges the two boxes.'],'拖曳 積木 選擇 monitor item 比對 swap'],
  ['Read the four parts',['Each Function fail address is looked up in the fail addresses of the Monitors of the same wafer run: same X, Y, BLK, WL, BL and IO, at any Monitor voltage. The numbers are addresses.','Top left: only Monitor A has it. Top right: only Monitor B. Bottom left: both. Bottom right **No monitor item Fail**: neither. With the default these are **Read Fail**, **Write Fail** and **Write&Read Fail**.','A dashed frame marks a chip where a test reached its limit of 1,000 addresses, so some may be missing.'],'四格 比對 位址 讀 寫 march scan match address'],
  ['Which addresses count',['Fails are filtered in the order of the Flow. 1. **Hard Fail** (usually TNO 500 to 502): these fail bits are seen as defects, so their BLKs are left out of everything after it. 2. **Scan** (up to TNO 598): the BLKs that fail at its last test are compared. 3. **March** (TNO 706 to 785): only BLKs that pass Scan are compared.','**Hard Fail Stop Sign** sets the last Hard Fail test. BLKs that fail at any test up to it are left out, and Scan starts at the next test. At a lower voltage more BLKs are left out. **None** leaves out no Hard Fail, and Scan starts at its first test. The choice is kept and also used by **Report**; **Default** brings the usual one back.','Scan and March together show both on one map: the Scan fails, and the March fails that pass Scan. March alone still leaves out the Scan fails. An address counts once, however many tests list it.','WT2 and WT3 work the same way, and also leave out BLKs that failed a Hard Fail or Function test in an earlier WT. The earlier WTs of the wafer have to be in Database.','DC fails (C10, C11, C14 to C17, C20) are left out.'],'規則 範圍 排除 hard fail stop sign blk'],
  ['Fail Type Summary',['**% of chips** is the chips with at least one address in that part ÷ **DC Pass Chips**. A chip can count in several parts, so they can add up to more than 100 %.','**BLKs without address**: the BLK has fail bits but no address was listed, so it cannot be matched.'],'比例 統計 百分比 遺失'],
  ['Chip Fail Addresses',['Click a chip to list its addresses with every Function and Monitor test that found them. **Show** keeps one part only.'],'明細 清單 單顆']]],
['split','Split Analysis',[
  ['Build a split table',['Drag a Lot and a layer from **Parts** into the table, then a recipe onto the cells. Or select cells and type the recipe. Pull the ends of a block to change its length.','Neighbouring wafers with the same recipe become one block. Drag anything to **Drop here to remove**. A layer or recipe that a Lot still uses, also one not shown, is removed after a click on **Remove everywhere**; **Undo** brings it back. Changes are saved at once.'],'分批表 建立 配方 層 拖曳 拉長'],
  ['Copy, rename and paste',['Hold **Ctrl** while you drag to copy. Right-click any part to rename, copy or remove it. Ctrl+C, V, Z and Y work, also with Excel.'],'複製 改名 貼上 復原 右鍵'],
  ['Exclude or remove wafers',['**Exclude from comparison** keeps a wafer in the table, struck through, and leaves it out of every comparison. Use it for wafers with trouble. **Compare again** takes it back.','**Remove wafer** takes out a wafer the Lot does not have; dragging its number to **Drop here to remove** does the same. The number beside the Lot name, such as −3, brings wafers back with their recipes. **Remove wafers without test data** is in the menu of the Lot.','Click a wafer number, or Shift + click for several, then use the buttons above the table or the right mouse button. The test data stay in the Database and on the other pages. Exports name the left out wafers that have test data.'],'刪除 屏蔽 排除 移除 異常 trouble 不存在 片數 25 污染 還原 mask'],
  ['Order of the wafers',['Drag a wafer number inside its Lot; its recipes move with it. **Group wafers** puts equal recipes of a layer together, **Order by number** goes back to #01 to #25. Results do not change.'],'順序 移動 合併 晶圓'],
  ['All Readings',['Every recipe against several readings at once: Vmin of the Monitors, ISB, and the fail bits at the last test of Scan and of March. The numbers are those of **Impact Ranking**: the change against the reference recipe, with the Lot and all other key layers held constant. Lower is better.','**Trade-off**: clearly better in one reading and clearly worse in another, such as a lower Vmin with a higher ISB. **Better** and **Worse**: clear in at least one reading and never the other way. A reading without a clear result can still have changed, so look at its range: point at the cell.','Choose a reading in Compare Conditions and press **+ All Readings** to add it, up to 12. Click a column heading to open it there. Every reading is judged on its own at 5% chance, so with many columns a single weak result can be an accident.'],'總表 全部 讀值 取捨 權衡 vmin isb scan march trade off 一次 比較 scorecard overview'],
  ['Recipe Tree',['From a recipe down to a cause: **Key layer**, **Recipe**, **Reading**, **Fail Cat**, **Failure type**, **Suspected cause**. The readings and their effects are those of **All Readings**. Below a reading the number is the change in % points of the chips per wafer on that branch, with the Lot and all other key layers held constant. Red: clearly worse. Blue: clearly better. Amber: a trade-off. Grey: not clear.','Under a Monitor stand the chips whose fail that Monitor repeats at the judge voltage. Under a Function or Monitor test stand the chips that fail it. Under an ISB test stand the Cats it belongs to. A chip can stand under several readings, so the branches do not add up. **Other fails** holds the chips of none of them.','**Only what gets worse** hides branches without an increase. Many branches are compared at once, so all of one level share a Holm correction at 5% chance, and small branches are rarely clear. Read a grey branch as a hint, not as a result.','**Names this layer** marks a cause whose process names the key layer. It then agrees with the split, but it is no proof. The causes come from **Logic** in Fail Tree.'],'分枝樹 技能樹 recipe 往下追 變差 原因 製程 cat 失效類型'],
  ['Relation of the readings',['Do two readings go together from wafer to wafer? **r** is the rank correlation of the wafers inside their Lot: +1 both high together, −1 one high where the other is low, 0 no relation. Green or yellow: below 5% chance after Holm correction.','Read the rows of Scan and March under the columns of the Monitors to see which Monitor goes with the Function fails. This compares wafers; **Correlation** compares the fail addresses of the chips.','Click a number for its chart, one dot per wafer. **Take out Lot differences** moves every Lot to the same mean, as r sees it. Readings can go together only because the same recipe changes both, so a relation is not a cause.'],'相關 關係 散布圖 scatter correlation scan march monitor 對應 r 值 圓點'],
  ['Impact Ranking',['Which recipe changes the reading most. **Effect**: the change against the reference recipe, with the Lot and all other key layers held constant. The thin line is its 95% range; a range that touches the middle is not a clear impact.','The colored bar: how much of the differences between wafers of the same Lot each layer explains. Layers that change together share what they have in common. **Not explained** is everything that is not in the split table.','A linear model (least squares) with wafers as unit, below 5% chance after Holm correction. It adds the effects up. **Recipes that act together** warns where two recipes do more or less together than the sum; judge such a pair as a whole, not by its single effects. It needs at least 2 wafers of each combination. **Cannot be separated**: two layers always change together, so split them differently next time. Click a row to open that layer below.','**Difference that matters**: enter the smallest change you care about. A recipe without a clear impact then says whether such a change is ruled out, or about how many wafers of the recipe would show it in 4 of 5 cases. It is an estimate from the scatter of these wafers.'],'交互作用 片數 樣本數 檢定力 影響 排名 模型 貢獻 迴歸 量化 哪個 recipe 最大 regression'],
  ['Key Layers',['One line per layer, with the largest share on top. Closed, it shows the effect and result of its recipes. Click it to open the table and chart; several layers can be open at once. **Expand all** and **Collapse all** work on all of them.'],'收折 展開 layer 面板 fold'],
  ['What is compared',['**Vmin**: mean voltage step of the chips. **ISB**: median current of the chips. **Monitor** and **Function fail bits**: chips with more fail bits than the number you enter, in percent; points are the difference between two percentages.','Fail bits leave out DC fails (C10, C11, C14 to C17, C20). ISB keeps them. Lower is better everywhere. A test where nearly no or nearly all chips fail cannot show a difference: choose another voltage or number.'],'電流 失效 bit isb current 中位數 指標'],
  ['Compare Conditions: chart',['Vmin bars: share of chips at each voltage step. Dots: mean step of one wafer. Solid line: mean of the wafers. Dashed line: mean of the reference. ISB box: middle half of the chips, with 5% to 95% as the thin line. Fail bit bar: mean of the wafers.','**50%** and **90% of chips**: the voltage that covers the Vmin of that share.'],'比較 條件 圖 長條 虛線'],
  ['Compare Conditions: Shift and Result',['**Shift**: difference of the wafer means inside the same Lot, in voltage steps, µA or percentage points. Below zero is better. Unlike **Impact Ranking**, other layers are not taken out.','Wafers are compared, not chips. A difference counts below 5% chance (permutation test, corrected for the number of conditions). It takes about four wafers on each side.','**Also changes**: other key layers that differ between the same wafers, so the difference may come from them.'],'優劣 顯著 檢定 結果 製程 差異']]],
['settings','Setting',[
  ['Test Flow folder',['One Excel or CSV file per version. Edit the files in Excel; saved changes are read when you return to this window.'],'流程 資料夾 版本'],
  ['Stage Temperature',['Choose **High** or **Low** for WT2, WT3, FT2, FT3, QT2 and QT3. Click the chosen one again to take it away. The raw data hold no temperature, so nothing is assumed.','**Test data** compares the choice with the database: how many wafers a stage has, or a red note when it has wafers but no temperature. The choice stands behind the stage in the Flow / Stage menus, the wafer maps and the lines under the chart titles. It changes no result. FT and QT are kept for later.'],'高溫 低溫 溫度 站別'],
  ['Address Failure Type',['**WL**: fail bits on one WL through all IOs, consecutive or not. **BL**: fail bits on one BL of one IO, consecutive or not.','**Huge-Bits**: connected fail bits in one compact area. Long, thin areas count as WL or BL. **Whole line**: share of the 1,024 bits of a BL or the 256 bits of a WL that fail.','**IO**: whether BL15 of one IO touches BL0 of the next. An empty field uses the default in grey.'],'門檻 設定 連續 整條 預設'],
  ['Same choice on all pages',['On: a page takes over the Lots and wafers of the page you come from. It takes them again only after you changed them elsewhere, so a different choice on one page stays until then. Off: every page keeps its own choice.'],'共用 選片 同步 Lot 晶圓 各頁 獨立'],
  ['Animations and glass effect',['When enabled, charts fade in briefly and the glass is blurred. Large tables animate only the first few rows. Off: pages, folding and charts change at once and the glass is a plain tint, which is the lightest for the computer. The choice is saved. Until you choose, the program follows the animation setting of Windows or macOS.'],'動畫 效果 開關 效能 變慢 卡頓 玻璃']]]];
const openGuide=(()=>{
  let page='';
  const field=$('guide-search'),view=$('guide-view'),tabs=$('guide-pages');
  const rich=(tag,text)=>{
    const node=el(tag);
    keyNames(text).split('**').forEach((part,i)=>node.append(i%2?el('b',part):part));
    return node;
  };
  const cards=[],headings=[];
  for(const [id,name,entries] of guidePages){
    const section=el('section',null,'guide-section'),head=el('div',null,'guide-head'),list=el('div',null,'guide-list');
    const heading=el('h2',name);
    headings.push([heading,name]);
    head.append(heading);
    if(labels[id]){
      const open=el('button','Open page →','quiet');
      headings.push([open,'Open page →']);
      open.type='button';open.dataset.page=id;
      head.append(open);
    }
    entries.forEach(([title,lines,words,host,tag],i)=>{
      const card=el('article',null,'card'+(host?' guide-wide':''));
      const picture=host&&(tag==='bell'?bellPicture():el(tag)),chinese=guideChinese[id][i];
      if(host)picture.id=host;
      list.append(card);
      cards.push({card,page:id,words:words.split(' '),text:[name,title,...lines,chinese[0],...chinese[1]].join(' ').replaceAll('**','').toLowerCase(),
        write:([title,lines])=>card.replaceChildren(el('h3',title),...lines.map(line=>rich('p',line)),...(picture?[picture]:[])),editions:{en:[title,lines],zh:chinese}});
    });
    section.append(head,list);
    view.append(section);
  }
  const tab=(id,name)=>{
    const button=el('button',name);
    button.type='button';button.dataset.guide=id;
    button.onclick=()=>{page=id;show();};
    return button;
  };
  for(const [id,name] of [['','All'],...guidePages]){
    const button=tab(id,name);
    headings.push([button,name]);
    tabs.append(button);
  }
  // Both editions have the same entries, so the page and the search stay where they are.
  const languages=[['en','English'],['zh','中文']].map(([id,name])=>{
    const button=el('button',name);
    button.type='button';button.dataset.language=id;
    button.onclick=()=>{pageStore.set('studio.guideLanguage',id);speak();paint();};
    return button;
  });
  $('guide-language').append(...languages);
  function speak(){
    const language=guideLanguage();
    $('page-guide').lang=language==='zh'?'zh-Hant':'en';
    for(const [node,text] of headings)node.textContent=guideSay(text);
    for(const item of cards)item.write(item.editions[language]);
    $('guide-bell').speak();
    for(const button of languages)button.classList.toggle('active',button.dataset.language===language);
    field.placeholder=guideSay('Search the Guide');
    field.setAttribute('aria-label',field.placeholder);
  }
  function mark(terms){
    if(!globalThis.Highlight)return;
    const ranges=[],walk=document.createTreeWalker(view,NodeFilter.SHOW_TEXT);
    while(terms.length&&walk.nextNode()){
      const text=walk.currentNode.data.toLowerCase();
      for(const term of terms)for(let at=text.indexOf(term);at>=0;at=text.indexOf(term,at+term.length)){
        const range=new Range();
        range.setStart(walk.currentNode,at);range.setEnd(walk.currentNode,at+term.length);
        ranges.push(range);
      }
    }
    CSS.highlights.set('guide',new Highlight(...ranges));
  }
  function show(){
    const terms=field.value.toLowerCase().split(/\s+/).filter(Boolean);
    // Chinese is written without spaces, so a whole question may hold one of the words.
    const found=item=>terms.every(term=>item.text.includes(term)||item.words.some(word=>word.includes(term)||term.includes(word)));
    let count=0;
    for(const item of cards){
      // A search looks through all pages.
      const on=terms.length?found(item):!page||item.page===page;
      item.card.hidden=!on;
      count+=on;
    }
    for(const section of view.children)section.hidden=![...section.querySelectorAll('article')].some(card=>!card.hidden);
    for(const button of tabs.children)button.classList.toggle('active',!terms.length&&button.dataset.guide===page);
    $('guide-count').textContent=terms.length?guideSay(!count?'Nothing found. Try another word.':count===1?'{0} result':'{0} results',count):'';
    mark(terms.filter(term=>term.length>1));
  }
  field.oninput=show;
  // The pictures of the failure types follow the limits in Setting.
  let drawn;
  const paint=()=>{
    const rules=JSON.stringify([failureRules(),guideLanguage()]);
    if(rules!==drawn)refreshFbm.paintTypes();
    drawn=rules;
    show();
  };
  $('help').onclick=safe(()=>{
    if(s.page!=='guide'){field.value='';page=s.page;}
    return navigate('guide');
  });
  speak();
  return paint;
})();
// The bell curve behind Bit Fail Sigma: a small picture in the Guide, and a large one to try the values.
function bellPicture(){
  const say=guideSay,values={mean:.5,spread:.06,volt:.8},usual={...values},x=volt=>40+(volt-.2)/.8*600;
  const examples=[[.5,.06,()=>say('Wide')],[.5,.05,()=>say('Narrow')],[.7,.02,()=>say('Narrowest, but the mean is too high')]];
  const density=z=>Math.exp(-z*z/2)/Math.sqrt(2*Math.PI);
  // The area of the curve above z, summed in thin strips.
  const areaAbove=z=>{let sum=0;for(let at=z+.001;at<z+9;at+=.002)sum+=density(at)*.002;return sum;};
  const shareText=share=>{
    if(share>=.001)return (share*100).toFixed(2)+'%';
    const power=Math.floor(Math.log10(share));
    return (share/10**power).toFixed(1)+' × 10⁻'+[...String(-power)].map(digit=>'⁰¹²³⁴⁵⁶⁷⁸⁹'[digit]).join('');
  };
  const countText=count=>count>=100?Math.round(count).toLocaleString('en-US'):count>=.01?String(Number(count.toPrecision(2))):'< 0.01';
  function drawing({mean,spread,volt}){
    const svg=exportSvgNode('svg',{viewBox:'0 0 680 306',role:'img'}),add=(tag,attributes,text)=>svg.append(exportSvgNode(tag,attributes,text)),z=((volt-mean)/spread).toFixed(1);
    svg.setAttribute('aria-label',say('Mean {0} V',mean.toFixed(2))+' · '+say('Test voltage {0} V',volt.toFixed(2))+' · '+z+'σ');
    const curve=Array.from({length:401},(_,i)=>{const at=.2+i*.002;return (i?'L':'M')+x(at).toFixed(1)+' '+(240-density((at-mean)/spread)/spread*9.8).toFixed(1);}).join('');
    add('rect',{class:'bell-fail',x:x(volt),y:34,width:640-x(volt),height:206});
    add('path',{class:'bell-area',d:curve+'L640 240L40 240Z'});
    add('path',{class:'bell-curve',d:curve});
    add('line',{class:'bell-axis',x1:40,x2:640,y1:240,y2:240});
    for(let i=2;i<=10;i++)add('text',{x:x(i/10),y:257,'text-anchor':'middle'},(i/10).toFixed(1));
    // The lines leave the numbers of the axis free.
    for(const [look,at] of [['bell-mean',mean],['bell-volt',volt]])for(const [y1,y2] of [[34,240],[264,284]])add('line',{class:look,x1:x(at),x2:x(at),y1,y2});
    add('text',{x:x(mean)+4,y:24,'text-anchor':'end'},say('Mean {0} V',mean.toFixed(2)));
    add('text',{x:x(volt)-4,y:24},say('Test voltage {0} V',volt.toFixed(2)));
    add('text',{class:'bell-strong',x:630,y:56,'text-anchor':'end'},say('Fail'));
    const from=x(mean)+3,to=x(volt)-3;
    add('path',{class:'bell-gap',d:'M'+from+' 274H'+to+'M'+(from+6)+' 270L'+from+' 274L'+(from+6)+' 278M'+(to-6)+' 270L'+to+' 274L'+(to-6)+' 278'});
    add('text',{class:'bell-strong',x:(from+to)/2,y:298,'text-anchor':'middle'},z+'σ');
    return svg;
  }
  const small=el('button'),box=el('dialog'),head=el('div',null,'bell-head'),title=el('h2'),close=el('button',null,'secondary'),picks=el('div',null,'chips'),plot=el('div',null,'bell-plot'),
    numbers=el('div',null,'bell-numbers'),fields=el('div',null,'bell-fields'),note=el('p');
  small.type=close.type='button';
  box.id='bell-box';
  box.setAttribute('aria-labelledby','bell-title');title.id='bell-title';
  numbers.setAttribute('aria-live','polite');
  head.append(title,close);
  box.append(head,picks,plot,numbers,fields,note);
  document.body.append(box);
  const choices=examples.map(([mean,spread,name])=>{
    const pick=el('button');
    pick.type='button';
    pick.onclick=()=>{Object.assign(values,{mean,spread,volt:usual.volt});paint();};
    picks.append(pick);
    return {pick,name,on:()=>values.mean===mean&&values.spread===spread&&values.volt===usual.volt};
  });
  const results=[[()=>say('Distance'),z=>z.toFixed(1)+'σ'],[()=>say('Share of fail bits'),(z,share)=>shareText(share)],[()=>say('Fail bits per 64 Mbit chip'),(z,share)=>countText(share*64*1048576)]].map(([name,text])=>{
    const cell=el('div'),label=el('span'),value=el('b');
    cell.append(label,value);numbers.append(cell);
    return {label,name,value,text};
  });
  const sliders=[['mean',.4,.7,.01,2,()=>say('Mean Vmin')],['spread',.02,.1,.005,3,()=>say('Standard deviation')],['volt',.75,.85,.01,2,()=>say('Test voltage')]].map(([key,min,max,step,places,name])=>{
    const label=el('label'),text=el('span'),input=el('input'),value=el('b');
    Object.assign(input,{type:'range',min,max,step});
    input.oninput=()=>{values[key]=Number(input.value);paint();};
    label.append(text,input,value);fields.append(label);
    return {text,name,input,value,key,places};
  });
  function paint(){
    const z=(values.volt-values.mean)/values.spread,share=areaAbove(z);
    plot.replaceChildren(drawing(values));
    for(const {pick,on} of choices){pick.classList.toggle('active',on());pick.setAttribute('aria-pressed',on());}
    for(const {value,text} of results)value.textContent=text(z,share);
    for(const {input,value,key,places} of sliders){input.value=values[key];value.textContent=values[key].toFixed(places)+' V';}
  }
  // The large picture grows out of the small one and goes back to it, while the page behind it fades.
  const calm=()=>document.documentElement.classList.contains('calm');
  const fromSmall=()=>{
    const a=small.getBoundingClientRect(),b=box.getBoundingClientRect();
    return {opacity:0,transform:`translate(${a.left+a.width/2-b.left-b.width/2}px,${a.top+a.height/2-b.top-b.height/2}px) scale(${a.width/b.width})`};
  };
  const leave=()=>{
    if(!box.open||box.classList.contains('bell-leaving'))return;
    if(calm())return box.close();
    box.classList.add('bell-leaving');
    const move=box.animate([{opacity:1,transform:'none'},fromSmall()],{duration:260,easing:'ease-in',fill:'forwards'});
    // Not onfinish: it can come late while the window is covered.
    setTimeout(()=>{box.close();box.classList.remove('bell-leaving');move.cancel();},260);
  };
  small.onclick=()=>{
    Object.assign(values,usual);
    paint();
    box.showModal();
    if(!calm())box.animate([fromSmall(),{opacity:1,transform:'none'}],{duration:420,easing:'cubic-bezier(.2,.8,.2,1)'});
  };
  close.onclick=leave;
  box.oncancel=event=>{event.preventDefault();leave();};
  box.onclick=event=>{  // Beside the picture.
    const {left,right,top,bottom}=box.getBoundingClientRect();
    if(event.target===box&&(event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom))leave();
  };
  small.speak=()=>{
    box.lang=guideLanguage()==='zh'?'zh-Hant':'en';
    small.replaceChildren(drawing(usual),el('span',say('Click to enlarge and try the values')));
    title.textContent=say('Bell curve of the bit Vmin');
    close.textContent=say('Close');
    note.textContent=say('Example values, not your wafers. At 5σ only 1 bit in 3.5 million fails, too few to see at this scale.');
    for(const {pick,name} of choices)pick.textContent=name();
    for(const {label,name} of results)label.textContent=name();
    for(const {text,name} of sliders)text.textContent=name();
    paint();
  };
  return small;
}
