# Duet

夫妻共享每週菜單、食譜、採買清單和出社／接小孩行事曆的 Web App（中文／日文）。

## 上線

Firebase 沿用「まいにちスタンプ」的專案（`mainichi-stamp`），資料存在同一個家庭帳號底下的 `fw_*` 集合。
原本的 `firestore.rules` 已經涵蓋，不需要修改。

1. 在 GitHub 建立 repository（例：`futari-week`），上傳這個資料夾的檔案
2. Settings → Pages → Deploy from a branch → `main`、`/ (root)` → Save
3. 如果網域和「まいにちスタンプ」不同，到 Firebase「Authentication → 設定 → 授權網域」加入新網域
4. 兩支手機各自打開網址 → 加入主畫面 → 用同一組家庭帳號登入 → 選「這支手機是誰的」

> 家庭帳號是共用的，所以知道密碼的人也能打開「まいにちスタンプ」的資料。
> 想完全分開的話，另建 Firebase 專案並換掉 `js/firebase-config.js`。

## 在電腦上試用

```bash
python3 -m http.server 8766
```

<http://localhost:8766/?fakecloud> 使用模擬雲端：按「開始試用」就能進去，不用帳號，資料只存在這個瀏覽器。

## 檔案

| 檔案 | 內容 |
|---|---|
| `js/app.js` | 畫面與操作 |
| `js/store.js` | 資料、輪流與採買計算 |
| `js/cloud.js` | Firebase |
| `js/i18n.js` | 中文／日文文字 |
| `js/dev/cloud-fake.js` | 測試用模擬雲端 |
