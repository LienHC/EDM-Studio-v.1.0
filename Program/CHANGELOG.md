# 更新紀錄

| 版本 | 日期 | 內容 |
| --- | --- | --- |
| 下一版 | 未發佈 | 支援 macOS，雙擊 `EDM Studio.command` 開啟，快捷鍵用 ⌘。Windows 上的功能不變。 |
| v1.1 | 2026-12-26 | 新增 WAT Analysis：匯入 WAT（PU、PG、PD 的 Vt、Idsat 或 Ion、Ioff），計算各 site 的 Read SNM 與 Write trip，並與良率、n bit Vmin 的平均、ECDF 與 Sigma 做關聯。可在 Linux 雲端環境執行測試與預覽，Windows 上的功能不變。Maps、Database、Split Analysis 與 FBM info. 的測項選單依名稱整合相同類別，並依 Test Flow 的 G 欄 Test Cat. 列出 Current 與 Fail Bit Count。FBM info. 依 AFM Reset 提供 Sweep Group，Database 新增 Current 與 Fail Bit Count 的 sweep，可關閉其中部分測項並加上標記線。晶圓簡稱由 X00#01 改為 X000#01，By wafer 的各片曲線改用對比明顯的顏色，並以藍色與紅色標示最好與最差的晶圓。提示訊息右側新增關閉按鈕。Setting 可設定 WT2、WT3、FT2、FT3、QT2、QT3 為高溫或低溫，並與資料庫比對。移除 Raw Data 的 FAX000 Function demo 範例。Lot Database 頁改名為 Database 並移到分頁最左邊，Wafer Maps 頁改名為 Maps。Database 圖表的 Lot 標籤可點擊改名，只改圖表顯示，不改 Lot ID；單片晶圓可各自命名，Ctrl + Z 回到上一個名稱，並可在 Lot 列重置。Lot 與 wafer 選擇列的 O／✕ 依未選、部分、全選顯示不同狀態。FBM info. 的 Wafer Map 同時顯示一顆 chip 的多種失效類型。 |
| v1.0 | 2026-12-25 | 首次公開版本。資料、設定與輸出集中在 `Database`，更新時只需移動這個資料夾。執行時不對外連線。 |
