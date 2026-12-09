/**
 * 会社案内ページ：代表写真の撮影場所に、掲載中の物件ならリンクを付ける。
 * data.json に該当ワールドが載るまでは文字だけを表示する。
 */
(function () {
  "use strict";
  var KEYWORD = "メゾン荘"; // 撮影場所のワールド名（部分一致）
  var target = document.getElementById("ceo-world");
  if (!target || !window.fetch) return;

  fetch("data.json", { cache: "no-cache" })
    .then(function (res) { return res.ok ? res.json() : null; })
    .then(function (data) {
      var list = (data && data.listings) || [];
      var hit = list.find(function (w) { return (w.name || "").indexOf(KEYWORD) !== -1; });
      if (!hit || !hit.worldUrl) return;
      var url;
      try { url = new URL(hit.worldUrl); } catch (e) { return; }
      if (url.protocol !== "https:" || !/^(www\.)?vrchat\.com$/.test(url.hostname)) return;
      var a = document.createElement("a");
      a.href = url.href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = target.textContent;
      target.textContent = "";
      target.appendChild(a);
    })
    .catch(function () { /* リンクが付かないだけで表示は変わらない */ });
})();
