# 手勢相簿

在左側看即時攝影機畫面並切換手勢或表情偵測，在右側瀏覽圖片。桌機使用雙欄，手機改為上下排列。四個按鈕和圖片縮圖可直接操作，攝影機影像與辨識結果留在使用者的瀏覽器。

## 規劃流程

1. 用 Flask 提供首頁、圖片與其他靜態檔案，再建立 `/health` 供 Render 檢查服務。
2. 建立攝影機區、圖片展示區、縮圖及第一張、上一張、下一張、最後一張按鈕。
3. 取得攝影機權限後載入 MediaPipe Hand Landmarker，從即時影像取得手部座標。
4. 用手掌位移、手掌朝向與手指關節判定手勢，加入短暫停留與防連發，讓手勢和按鈕共用同一套換圖邏輯。
5. 加入 FaceAPI 表情分類與偵測模式切換，讓使用者選擇全部表情或單一項目。
6. 在本機確認功能，再以 `render.yaml` 建立 Render Web Service。

## 套件安裝清單

| 套件 | 版本 | 用途 |
| --- | --- | --- |
| Flask | 3.1.3 | 產生首頁、提供靜態檔案及健康檢查 |
| Gunicorn | 27.0.1 | Render Linux 環境的 WSGI 伺服器，Windows 安裝時自動略過 |
| MediaPipe Tasks Vision | 0.10.21 | 瀏覽器按需從 jsDelivr 載入 JavaScript 和 WebAssembly，手部模型由 Google 提供 |
| @vladmandic/face-api | 1.7.15 | 瀏覽器按需從 jsDelivr 載入表情偵測套件及模型 |

專案使用 Python 3.12。Flask 和 Gunicorn 透過 `requirements.txt` 安裝。瀏覽器套件會在所選模式第一次啟用時自動載入，需要網路連線。[FaceAPI 使用說明](https://github.com/vladmandic/face-api/blob/master/TUTORIAL.md)

## 本機啟動

若已安裝 uv，在 Windows PowerShell 的專案根目錄執行 `uv run main.py`，由 uv 安裝所需套件並啟動網站。uv 快取位於專案內的 `.uv-cache`。

也可以使用 Python 和 pip 安裝後啟動。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe main.py
```

啟動後保留終端機視窗，在本機瀏覽器開啟 `http://127.0.0.1:5000`，點選「啟用攝影機」並允許存取。已部署的網站應直接以 HTTPS 開啟。[MDN 攝影機安全環境說明](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)

## 手勢操作

| 手勢 | 功能 |
| --- | --- |
| 張開手掌，向鏡像畫面左側移動 | 上一張 |
| 張開手掌，向鏡像畫面右側移動 | 下一張 |
| 伸出食指，彎曲中指、無名指和小指 | 第一張 |
| 伸出小指，彎曲食指、中指和無名指 | 最後一張 |
| 張開手掌並大致保持位置，將手心轉成手背或反向轉回 | 左右翻轉目前圖片 |

一次使用一隻手，讓整隻手掌出現在鏡頭內。食指和小指手勢請維持約 0.3 秒。可以隨時按「關閉攝影機」，並繼續使用按鈕或縮圖。相簿到達首尾時會停在該頁。

翻轉時，先讓手心或手背朝向鏡頭，轉到另一面後稍作停留。再轉一次可恢復原方向。切換照片時，新照片會以原方向顯示。

## 表情偵測

1. 啟用攝影機並點選「表情偵測」。可隨時切回「手勢偵測」。
2. 選「全部」偵測開心、難過、生氣，或點選單一項目。
3. 臉部正對鏡頭，下方即時顯示偵測結果。模型判斷沒有符合所選項目時，會顯示未偵測到該表情。表情模式下也能使用相簿按鈕和縮圖。

難過以兩側嘴角同時低於嘴唇中央為判定依據。生氣以眉頭向下靠攏或雙眼瞇起為判定依據，需持續約半秒，以降低眨眼造成的誤判。

## Render 部署

1. 將專案檔案推送到 Git 儲存庫。
2. 在 Render 建立 **Blueprint**，連接該儲存庫並套用根目錄的 `render.yaml`。
3. 部署完成後開啟 Render 提供的 HTTPS 網址，確認圖片、按鈕與攝影機功能。

Blueprint 選用免費 Web Service。若從 Render 主控台手動建立 Web Service，請使用下列設定。[Render Blueprint 參考](https://render.com/docs/blueprint-spec) · [Render Flask 部署說明](https://render.com/docs/deploy-flask)

| 設定 | 值 |
| --- | --- |
| Runtime | Python |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `gunicorn --bind 0.0.0.0:$PORT main:app` |
| Health Check Path | `/health` |

## 專案檔案

| 路徑 | 內容 |
| --- | --- |
| `main.py` | 本機啟動與 Gunicorn 入口 |
| `src/_20261218_pro/__init__.py` | Flask 路由、圖片順序和標題 |
| `src/_20261218_pro/templates/index.html` | 相簿版面 |
| `src/_20261218_pro/static/` | 樣式、相簿操作、手勢判定及示範照片 |
| `requirements.txt`、`pyproject.toml`、`uv.lock` | 安裝清單與 uv 專案設定 |
| `render.yaml` | Render 服務設定 |

要更換示範圖片，請把檔案放入 `src/_20261218_pro/static/images/`，再依展示順序修改 `src/_20261218_pro/__init__.py` 中的 `PHOTOS`。

示範照片依展示順序列出，皆來自 Unsplash。[Micah & Sammie Chaffin](https://unsplash.com/photos/zWTmywY3nyg) · [Fabrizio Coco](https://unsplash.com/photos/pCuJuy7Ic5c) · [Bob van Aubel](https://unsplash.com/photos/2ZXJjUlmzjw) · [Hikerwise.com](https://unsplash.com/photos/pRwqHCdr39k) · [Unsplash License](https://unsplash.com/license)
