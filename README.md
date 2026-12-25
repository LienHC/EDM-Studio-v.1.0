# EDM Studio v1.0

SRAM 晶圓測試資料分析工具（Windows）。匯入 ASC 後可看良率、Wafer Map、Vmin、Fail Bit 類型、Function 與 Monitor 關聯、分批比較，並匯出 Excel 與 PowerPoint。

## 下載

### **[⬇ 下載 EDM Studio v1.0（ZIP，約 0.7 MB）](https://github.com/LienHC/EDM-Studio-v.1.0/releases/download/v1.0/EDM-Studio-v1.0.zip)**

[備用下載](https://github.com/LienHC/EDM-Studio-v.1.0/raw/main/Download/EDM-Studio-v1.0.zip) · [圖解說明書 PDF](https://github.com/LienHC/EDM-Studio-v.1.0/releases/download/v1.0/EDM-Studio-Manual-zh.pdf)

## 開始使用

1. 解壓縮 ZIP，雙擊 **EDM Studio.cmd**。
2. 第一次啟動會用 pip 安裝套件，只裝在這個資料夾內，不需要系統管理員權限。

需要 Python 3.11 以上與 Microsoft Edge WebView2（Windows 10／11 通常已內建）。公司使用內部套件伺服器時，先設定一次：

```
python -m pip config set global.index-url https://套件伺服器/simple
```

## 更新版本

關閉程式，將舊版的 **Database** 資料夾剪下，貼到新版的 **EDM Studio.cmd** 旁，再開啟新版。資料、Test Flow、設定與輸出都在裡面。

## 資料保密

- 所有資料只存在本機的 **Database**，程式不會上傳，執行時的對外連線也已封鎖。只有第一次安裝套件時由 pip 連線。
- ZIP 只含程式與合成範例。實際的 Test Flow 請自行放入 `Database/TNO_Flows`。

操作方式見程式內的 **Guide** 或[使用手冊](Program/docs/user-guide.md)。使用代理 AI 修改程式時，請讓它先讀 [AGENTS.md](AGENTS.md)。
