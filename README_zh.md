# Lively OLED Audio Stages

[English](README.md) | [中文 (繁體)](README_zh.md)

純黑 `#000000` OLED 即時音訊 Lively Wallpaper 獨立舞台桌布合輯（`v1.0.0`），收錄零設定全自動柔霧彩虹 Logo 舞台、WebGL2 Transform Feedback 全 GPU 彩虹晶格舞台，以及單曲時間軸特製版。所有舞台皆僅透過 `window.livelyAudioListener` 被動接收 Windows WASAPI 128 頻段迴路音訊，不含任何 HTML 設定介面、Web Audio（`AudioContext`）或麥克風擷取。

---

## 發布套件清單

本倉庫採單一 `main` 分支架構，各舞台分資料夾維護並對應獨立的 GitHub Release 標籤：

| 發布壓縮檔 | Release 標籤 | 舞台類型 | 核心視覺與引擎規格 | 進入點 |
| :--- | :--- | :--- | :--- | :--- |
| `Lively_ILLIT_Logo_Stage_v1.0.0.zip` | `illit-v1.0.0` | 通用 Logo 舞台 | ILLIT `:II:+` 7 區塊／5 視覺單元柔霧彩虹舞台，具四層決定論編舞、四邊流光、空心追光與 2D R2 背景漣漪 | [`stages/illit/index.html`](stages/illit/index.html) |
| `Lively_BABYMONSTER_BM_Stage_v1.0.0.zip` | `babymonster-bm-v1.0.0` | 通用 Logo 舞台 | BABYMONSTER 4 筆畫幾何 `BM` 圖徽（`Path2D` 三次貝茲曲線），支援 `B ↔ M` 與三段編舞 | [`stages/babymonster_bm/index.html`](stages/babymonster_bm/index.html) |
| `Lively_BABYMONSTER_Full_Stage_v1.0.0.zip` | `babymonster-full-v1.0.0` | 通用 Logo 舞台 | BABYMONSTER 12 區塊裂 `O` 全名橫幅（11 邏輯單元），支援 `BABY ↔ MONSTER` 與 `BABY → MON → STER` 編舞 | [`stages/babymonster_full/index.html`](stages/babymonster_full/index.html) |
| `Lively_Rainbow_Lattice_Stage_v1.0.1.zip` | `rainbow-lattice-v1.0.1` | 通用粒子舞台 | 零旋轉全螢幕比例 2,800 顆銳利圓點彩虹沙粒，採 WebGL2 Transform Feedback 全 GPU 管線與樂段 `K` 階切換 | [`stages/rainbow_lattice/index.html`](stages/rainbow_lattice/index.html) |
| `Lively_BABYMONSTER_Full_CHOOM_Special_v1.0.0.zip` | `choom-special-v1.0.0` | 單曲特製版 | 對應 BABYMONSTER〈CHOOM〉（`120.000 BPM`）之首音起跑完整時間軸劇本；僅含純前端程式碼，不含任何音檔 | [`special/babymonster_full_choom/index.html`](special/babymonster_full_choom/index.html) |

---

## 視覺預覽

| ILLIT `:II:+` | BABYMONSTER `BM` | BABYMONSTER Full |
| :---: | :---: | :---: |
| ![ILLIT Stage](stages/illit/assets/preview.png) | ![BABYMONSTER BM Stage](stages/babymonster_bm/assets/preview.png) | ![BABYMONSTER Full Stage](stages/babymonster_full/assets/preview.png) |

| Rainbow Lattice | BABYMONSTER Full（CHOOM 特製版） |
| :---: | :---: |
| ![Rainbow Lattice Stage](stages/rainbow_lattice/assets/preview.png) | ![BABYMONSTER CHOOM Special Stage](special/babymonster_full_choom/assets/preview.png) |

---

## 動態展示影片

### ILLIT `:II:+` 舞台

https://github.com/user-attachments/assets/325bb4f1-0297-44cf-b98e-1e870a5e6002

### Rainbow Lattice 舞台

https://github.com/user-attachments/assets/0c144a48-2d54-48d8-a3eb-4a7da0359f2b

### BABYMONSTER Full（CHOOM 特製版）

https://github.com/user-attachments/assets/646d0419-dab3-4803-abad-648ee4cf6f51

---

## 檔案清單與模組職責

| 路徑 | 角色 | 核心職責 |
| :--- | :--- | :--- |
| [`stages/illit/`](stages/illit/) | 通用舞台 | ILLIT `:II:+` 舞台 HTML、`LivelyInfo.json`（`--audio`）與 `assets/preview.png`。 |
| [`stages/babymonster_bm/`](stages/babymonster_bm/) | 通用舞台 | BABYMONSTER `BM` 圖徽舞台 HTML、`LivelyInfo.json` 與 `assets/preview.png`。 |
| [`stages/babymonster_full/`](stages/babymonster_full/) | 通用舞台 | BABYMONSTER 12 區塊全名橫幅 HTML、`LivelyInfo.json` 與 `assets/preview.png`。 |
| [`stages/rainbow_lattice/`](stages/rainbow_lattice/) | 通用粒子舞台 | WebGL2 Transform Feedback 2,800 顆彩虹圓點晶格 HTML、`LivelyInfo.json` 與 `assets/preview.png`。 |
| [`special/babymonster_full_choom/`](special/babymonster_full_choom/) | 單曲特製版舞台 | 〈CHOOM〉（`120.000 BPM`）單曲時間軸編舞 HTML、`LivelyInfo.json` 與 `assets/preview.png`。 |
| [`docs/STAGE_TRIGGER_RULES.md`](docs/STAGE_TRIGGER_RULES.md) | 觸發規格文件 | 四個聲學通道頻段、四層編舞門檻、全舞台 9 項共用特效與護眼零爆閃規範。 |
| [`tests/test_logo_stages.js`](tests/test_logo_stages.js) | 無頭 Edge 冒煙測試 | 驗證 3 款 Logo 舞台之 DOM／音訊純淨度、低音量喚醒、`STEP_LR`、`isSlam`、2D R2 漣漪排斥區與 `< 6.94ms` 幀耗時。 |
| [`tests/test_rainbow_lattice.js`](tests/test_rainbow_lattice.js) | 無頭 Edge GPU 測試 | 驗證 WebGL2 Transform Feedback（零 `bufferSubData`）、144Hz 連續節拍中央密度維持、`IDLE` 略過模擬與 `K` 階切換。 |
| [`tests/test_special_stages.js`](tests/test_special_stages.js) | 特製版舞台測試 | 驗證 DOM／音訊純淨度、首音觸發 `songClock` 起跑、暫停／恢復閘門與靜音歸零重置。 |
| [`build.ps1`](build.ps1) | 發布打包腳本 | 隔離打包並稽核全部 5 份獨立 `.zip` 至 `releases/`。 |
| [`verify_build.ps1`](verify_build.ps1) | 自動驗收腳本 | 檢查 5 份版本清單、執行全部無頭 Edge 測試並稽核 5 份 `.zip` 完整性。 |

---

## 架構與技術規格

### 1. 柔霧彩虹 Logo 舞台（`illit`、`babymonster_bm`、`babymonster_full`）
- **純黑 `#000000` OLED 畫布與護眼防線**：零 `Math.random()`、零 `shadowBlur`、熱迴圈零 `ctx.filter = 'blur(...)'`；內填亮度採三階反差（空心 `0.03`／半亮底 `0.17`／波峰 `0.85`，上限鎖定 `0.94`），四邊流光亮度上限鎖定 `0.72`。
- **四層跨曲目通用決定論編舞**：
  - **伴奏底色與推升（`bedEnv`、`riserVis`）**：以尺度不變頻譜密度維持稀疏前奏空心（`0.03`）、飽滿段拉起半亮底（`0.17`），並於情緒爬升段執行 `25% → 50% → 75% → 100%` 四階推升。
  - **事件分流路由（`STEP_LR`／`SEG2`／`SEG3`）**：安靜窄頻單音與主副歌走左至右 `STEP_LR`，乾脆拍手／中高頻喊聲切 2 段 `SEG2`，低音重音切 3 段 `SEG3`。
  - **寬頻滿版重擊（`isSlam`）**：高瞬態全頻寬爆發觸發全字瞬間滿亮（`0.11s`），隨即進入 `0.18s` 全暗回彈（`slamDip`）。
  - **共用背景與邊框特效**：固定厚度 `90°` 銳利直角四邊彩虹流光（6 檔減速階梯）、空心輪廓追光、質心微彈跳、極低音中央震波，以及 2D R2 準均勻分布背景漣漪（含 Logo 排斥框）。

### 2. Rainbow Lattice 舞台（`stages/rainbow_lattice`）
- **WebGL2 Transform Feedback 全 GPU 管線**：透過 `simProg` 雙緩衝於 GPU 端運算座標與收斂、`drawProg` 實例化繪製，零每幀 `bufferSubData` 上傳，音訊與樂段狀態分析皆採用預配置緩衝重用物件。
- **零旋轉全螢幕比例晶格**：以 2,800 顆銳利圓點彩虹沙粒（`baseDiam` `2.8–5.0` CSS px 搭配 `resScale` `0.85–1.20`）延展至 100% 螢幕比例（`+1%` 超掃描貼齊四邊），支援斜向／放射／環形 360° 漸層與樂段 `K` 階切換（預設 `K = 7`）。
- **高更新率中央防推空與連續擴散**：節拍漣漪位移僅於 `drawProg` 繪製期瞬時套用（疊加封頂 `0.085`），搭配獨立波池支援最多 16 道低音震波與 8 道旋律波並存，密集重拍下外圈震波仍可一路擴散不收回。
- **平滑慣性減速與待機省電**：音訊停止後先經非對稱包絡平滑減速過渡至待機呼吸，待完全收斂後才啟用 60 FPS 節流與略過 Pass 1 模擬演算。

### 3. 單曲時間軸特製版（`special/babymonster_full_choom`）
- **純前端程式碼**：不含任何版權音檔，須搭配原曲音訊（BABYMONSTER〈CHOOM〉、`120.000 BPM`）播放使用。
- **首音觸發自動對拍**：於靜音 `≥ 0.8s` 進入 `IDLE`（`songClock = -1`）後播放原曲，將於首個有效音訊幀自動以 `songClock = 0` 起跑執行 `[00]`–`[14]` 劇本；播畢或暫停靜音 `≥ 0.8s` 即自動重置回待機。

---

## 安裝與使用方式

1. 至 [GitHub Releases](https://github.com/bryanhuang0511/Lively-OLED-Audio-Stages/releases) 下載需要的舞台 `.zip` 壓縮檔。
2. 開啟 [Lively Wallpaper](https://rocksdanister.github.io/lively/)，將單份或多份 `.zip` 直接拖曳進 Lively 視窗即可匯入並套用。
3. 播放任一系統音樂來源（瀏覽器或本機播放器），舞台即透過 Windows WASAPI 迴路訊號（`--audio`）自動反應。

---

## 開發建置與自動化驗證

環境需求：Node.js、PowerShell 與 Microsoft Edge（供無頭 CDP／WebGL2 驗證腳本使用）。

```powershell
# 1. 於 releases/ 產出全部 5 份乾淨舞台發布 ZIP
.\build.ps1 -PackageZip

# 2. 驗證版本清單、執行全部無頭 Edge 測試與 5 份 ZIP 完整性稽核
.\verify_build.ps1
```

---

## 關聯專案

- [Lively-AOD-Music-Hub](https://github.com/bryanhuang0511/Lively-AOD-Music-Hub) — WebGL2 星空曲速與同步歌詞 AOD 音樂視覺播放器。

---

## 授權條款

本專案採用 [MIT License](LICENSE) 授權。
