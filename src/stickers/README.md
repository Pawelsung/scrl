# 貼圖包格式

每個貼圖包是 `src/stickers/packs/<packId>.js`，預設匯出：

```js
export default {
  id: "arrows",          // 和檔名相同，小寫英數與連字號
  name: "箭頭",           // 面板上的分組名稱
  stickers: [
    {
      id: "curve-right",   // 包內唯一，小寫英數與連字號，最長 40 字
      name: "彎箭頭",       // 面板與圖層清單顯示的名稱
      viewBox: [120, 80],  // 繪圖座標的寬、高；預設尺寸照這個比例
      d: "M0 0 ...",       // 一條 SVG path，一律用填色畫（不用描邊，縮放才不會變形）
      fillRule: "evenodd", // 選填，預設 nonzero
      color: "#ffffff",    // 加入時的預設顏色
    },
  ],
};
```

- 貼圖都是單色、可換色。多色貼圖之後再做。
- 貼圖包要在 `src/stickers/index.js` 登記，載入方式是動態 `import()`，打開「元素」面板時才下載。
- 作品存的是 `stickerType: "pack"`、`packId`、`stickerId`。已發布的 id 不要改名或刪除，否則舊作品會顯示佔位框。
- 所有貼圖都是本專案原創，不取自第三方圖庫。「標籤印章」裡的 NEW、SALE、HOT、BEST 字形取自 Bebas Neue（SIL OFL 1.1，已是本專案的依賴）。
- `packs/*.js` 由 `scripts/sticker-art.mjs` 產生：要改圖或加圖，改那支腳本後執行 `npm run stickers:art`，不要直接改 pack 檔。
- 加入畫布時，最長邊是 300px，另一邊照 viewBox 比例。
