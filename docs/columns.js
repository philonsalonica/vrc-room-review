/** コラム：画像ファイルがまだ無い図版は、枠ごと隠す（画像を置けば自動で表示される） */
(function () {
  "use strict";
  document.querySelectorAll("figure[data-optional] img").forEach(function (img) {
    var fig = img.closest("figure");
    function hide() { fig.hidden = true; }
    if (img.complete && img.naturalWidth === 0) hide();
    img.addEventListener("error", hide);
  });
})();
