/* ===================================================================
   VRC ルーム系ワールド検索サイト — アプリケーションロジック
   ビルドツール無し。data.json を fetch して画面に描画する。
=================================================================== */

(() => {
  "use strict";

  const state = {
    all: [],
    layouts: new Set(),
    moods: new Set(),
    facilities: new Set(),
    features: new Set(),
    platforms: new Set(),
    query: "",
    capacityMax: null,
    sort: "favorites-desc",
    shots: {},        // ワールドID → 写真（shots.json。現地調査で撮って公開を選んだもの）
  };
  const gallery = { list: [], index: 0, title: "" };

  const els = {
    grid: document.getElementById("listing-grid"),
    resultCount: document.getElementById("result-count"),
    emptyState: document.getElementById("empty-state"),
    dataNotice: document.getElementById("data-notice"),
    layoutFilter: document.getElementById("layout-filter"),
    moodFilter: document.getElementById("mood-filter"),
    facilityFilter: document.getElementById("facility-filter"),
    featureFilter: document.getElementById("feature-filter"),
    layoutGroup: document.getElementById("layout-group"),
    moodGroup: document.getElementById("mood-group"),
    facilityGroup: document.getElementById("facility-group"),
    featureGroup: document.getElementById("feature-group"),
    platformFilter: document.getElementById("platform-filter"),
    searchInput: document.getElementById("search-input"),
    capacityMax: document.getElementById("capacity-max"),
    sortSelect: document.getElementById("sort-select"),
    resetBtn: document.getElementById("reset-filters"),
    generatedAt: document.getElementById("generated-at"),
    gallery: document.getElementById("gallery"),
    galleryTitle: document.getElementById("gallery-title"),
    galleryImg: document.getElementById("gallery-img"),
    galleryCaption: document.getElementById("gallery-caption"),
    galleryCount: document.getElementById("gallery-count"),
    galleryPrev: document.getElementById("gallery-prev"),
    galleryNext: document.getElementById("gallery-next"),
    galleryClose: document.getElementById("gallery-close"),
  };

  const WID_RE = /wrld_[0-9a-f-]{36}/;
  // shots.json の画像パスは、この形のものだけを使う（他のURLを読み込まない）
  const SHOT_SRC_RE = /^shots\/wrld_[0-9a-f-]{36}\/[0-9a-f]{12}\.webp$/;

  function worldIdOf(w) {
    const m = String(w.worldUrl || "").match(WID_RE);
    return m ? m[0] : "";
  }

  async function loadShots() {
    try {
      const res = await fetch("shots.json", { cache: "no-store" });
      if (!res.ok) return;
      const payload = await res.json();
      const worlds = payload.worlds || {};
      Object.keys(worlds).forEach((wid) => {
        if (!WID_RE.test(wid)) return;
        const list = (worlds[wid] || []).filter((s) => SHOT_SRC_RE.test(String(s.src || "")));
        if (list.length) state.shots[wid] = list;
      });
    } catch (_) {
      // 写真が無くてもサイトは表示する
    }
  }

  /** "最大32人" や "32" など揺れのある表記から先頭の数値だけを取り出す */
  function extractNumber(value) {
    if (value === null || value === undefined) return null;
    const m = String(value).match(/\d+/);
    return m ? parseInt(m[0], 10) : null;
  }

  function escapeHtml(str) {
    return String(str ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  /**
   * href / img src に入れてよいURLかを検証する。https:// 以外（javascript: や data: 等）は
   * 空文字にして、リンクや画像を出さない。data.json が改ざん・誤入力されていても
   * クリックでスクリプトが走らないようにするための、サイト側の二重の防御。
   */
  function safeUrl(value) {
    if (!value) return "";
    try {
      const u = new URL(String(value));
      return u.protocol === "https:" ? u.href : "";
    } catch (_) {
      return "";
    }
  }

  async function loadData() {
    try {
      const res = await fetch("data.json", { cache: "no-store" });
      const payload = await res.json();
      state.all = payload.listings || [];

      if (payload.generatedAt) {
        const d = new Date(payload.generatedAt);
        if (!isNaN(d)) {
          els.generatedAt.textContent = `物件情報 最終更新：${d.toLocaleString("ja-JP", { dateStyle: "long", timeStyle: "short" })}`;
        }
      }
    } catch (err) {
      console.error("データの読み込みに失敗しました", err);
      state.all = [];
    }

    await loadShots();
    updateStats();
    renderNewListings();
    loadNews();
    applyUrlParams();
    buildFilterOptions();
    render();
  }

  /**
   * コラムなどからのリンク用：?facility=ミラー&feature=動画プレイヤー&platform=Quest&mood=北欧&layout=1R&cap=4&q=語句
   * 値は state に入れるだけで、HTMLには textContent / value 経由でしか出さない。
   */
  function applyUrlParams() {
    let params;
    try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
    const take = (key, set) => params.getAll(key).slice(0, 10).forEach((v) => {
      const t = String(v).trim().slice(0, 40);
      if (t) set.add(t);
    });
    take("layout", state.layouts);
    take("mood", state.moods);
    take("facility", state.facilities);
    take("feature", state.features);
    take("platform", state.platforms);
    const cap = parseInt(params.get("cap") || "", 10);
    if (Number.isFinite(cap) && cap > 0 && cap < 1000) {
      state.capacityMax = cap;
      els.capacityMax.value = String(cap);
    }
    const q = (params.get("q") || "").slice(0, 60);
    if (q) {
      state.query = q;
      els.searchInput.value = q;
    }
  }

  /** 選択肢を集めてチップを並べる。選択肢が無いグループは丸ごと隠す */
  function fillChips(container, group, values, selectedSet) {
    container.innerHTML = "";
    // URLで指定された条件がデータに無くても、押された状態のチップを出して外せるようにする
    const sorted = [...new Set([...values, ...selectedSet])].sort((a, b) => a.localeCompare(b, "ja"));
    sorted.forEach((v) => container.appendChild(makeChip(v, selectedSet, () => render())));
    if (group) group.hidden = sorted.length === 0;
  }

  function buildFilterOptions() {
    const layoutSet = new Set();
    const moodSet = new Set();
    const facilitySet = new Set();
    const featureSet = new Set();
    const platformSet = new Set();
    state.all.forEach((w) => {
      if (w.layoutCategory) layoutSet.add(w.layoutCategory);
      (w.moods || []).forEach((m) => moodSet.add(m));
      (w.facilities || []).forEach((f) => facilitySet.add(f));
      (w.features || []).forEach((f) => featureSet.add(f));
      (w.platform || []).forEach((p) => platformSet.add(p));
    });

    fillChips(els.layoutFilter, els.layoutGroup, layoutSet, state.layouts);
    fillChips(els.moodFilter, els.moodGroup, moodSet, state.moods);
    fillChips(els.facilityFilter, els.facilityGroup, facilitySet, state.facilities);
    fillChips(els.featureFilter, els.featureGroup, featureSet, state.features);

    els.platformFilter.innerHTML = "";
    [...new Set([...platformSet, ...state.platforms])].sort().forEach((p) => {
      els.platformFilter.appendChild(makeChip(p, state.platforms, () => render()));
    });
  }

  function makeChip(label, selectedSet, onChange) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = label;
    btn.setAttribute("aria-pressed", selectedSet.has(label) ? "true" : "false");
    btn.addEventListener("click", () => {
      if (selectedSet.has(label)) {
        selectedSet.delete(label);
        btn.setAttribute("aria-pressed", "false");
      } else {
        selectedSet.add(label);
        btn.setAttribute("aria-pressed", "true");
      }
      onChange();
    });
    return btn;
  }

  function applyFilters() {
    const q = state.query.trim().toLowerCase();

    return state.all.filter((w) => {
      if (q) {
        const haystack = [w.name, w.authorName, w.description, w.layoutType,
          ...(w.moods || []), ...(w.facilities || []), ...(w.features || []), ...(w.gimmicks || [])]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      // 間取り・雰囲気: 選んだどれかに当てはまる / 設備・VRChat機能: 選んだものがすべてある
      if (state.layouts.size > 0 && !state.layouts.has(w.layoutCategory)) return false;
      if (state.moods.size > 0 && !(w.moods || []).some((m) => state.moods.has(m))) return false;
      if (state.facilities.size > 0) {
        const have = new Set(w.facilities || []);
        if (![...state.facilities].every((f) => have.has(f))) return false;
      }
      if (state.features.size > 0) {
        const have = new Set(w.features || []);
        if (![...state.features].every((f) => have.has(f))) return false;
      }

      if (state.platforms.size > 0) {
        const hasPlatform = (w.platform || []).some((p) => state.platforms.has(p));
        if (!hasPlatform) return false;
      }

      if (state.capacityMax !== null) {
        const cap = extractNumber(w.recommendedCapacity) ?? extractNumber(w.capacity);
        if (cap !== null && cap > state.capacityMax) return false;
      }

      return true;
    });
  }

  function sortListings(list) {
    const sorted = [...list];
    switch (state.sort) {
      case "favorites-desc":
        sorted.sort((a, b) => (b.favorites ?? -1) - (a.favorites ?? -1));
        break;
      case "updated-desc":
        sorted.sort((a, b) => (b.updatedDate || "").localeCompare(a.updatedDate || ""));
        break;
      case "built-desc":
        sorted.sort((a, b) => (b.publicationDate || "").localeCompare(a.publicationDate || ""));
        break;
      case "capacity-asc": {
        const capOf = (w) => extractNumber(w.recommendedCapacity) ?? extractNumber(w.capacity) ?? 9999;
        sorted.sort((a, b) => capOf(a) - capOf(b));
        break;
      }
      case "name-asc":
        sorted.sort((a, b) => (a.name || "").localeCompare(b.name || "", "ja"));
        break;
    }
    return sorted;
  }

  function specRow(label, value, note) {
    if (!value) return "";
    return `
      <div class="spec-row">
        <div class="spec-row__label">${escapeHtml(label)}</div>
        <div class="spec-row__value">${escapeHtml(value)}${note ? `<span class="spec-row__note">${escapeHtml(note)}</span>` : ""}</div>
      </div>`;
  }

  /** "2022-06-26" → Date（無効なら null） */
  function parseDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }

  function monthsSince(d) {
    const now = new Date();
    let months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
    if (now.getDate() < d.getDate()) months -= 1;
    return Math.max(0, months);
  }

  /** 公開日から「築◯年◯か月」 */
  function builtAge(w) {
    const d = parseDate(w.publicationDate);
    if (!d) return "";
    const m = monthsSince(d);
    const y = Math.floor(m / 12), r = m % 12;
    if (y === 0) return r === 0 ? "新築" : `築${r}か月`;
    return r === 0 ? `築${y}年` : `築${y}年${r}か月`;
  }

  function formatYmd(s) {
    const d = parseDate(s);
    return d ? `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日` : "";
  }

  /* ---------------- 新着情報（お知らせ・新着物件） ---------------- */
  const NEWS_MAX = 5;               // お知らせの表示件数
  const NEW_LISTING_DAYS = 30;      // 「新着物件」に出す期間（掲載日から）
  const NEW_BADGE_DAYS = 14;        // カードに「新着」バッジを付ける期間
  const NEWS_LOCAL_URL_RE = /^(?:#[a-z0-9-]+|columns\/[a-z0-9-]+\.html(?:#[a-z0-9-]+)?|company\.html|index\.html\?[^\s"'<>]*)$/;

  function daysSince(d) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((today - d) / 86400000);
  }

  function formatDate(d) {
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
  }

  /** お知らせのリンク先。サイト内の決まった形のパスか、https:// だけを通す */
  function newsUrl(value) {
    const v = String(value || "").trim();
    if (!v) return "";
    if (NEWS_LOCAL_URL_RE.test(v)) return v;
    return safeUrl(v);
  }

  function newsItemHtml(date, category, title, url) {
    const cat = category ? `<span class="news-list__cat">${escapeHtml(category)}</span>` : "";
    const body = url
      ? `<a class="news-list__title" href="${escapeHtml(url)}"${/^https:/.test(url) ? ' target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(title)}</a>`
      : `<span class="news-list__title">${escapeHtml(title)}</span>`;
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    return `<li><time class="news-list__date" datetime="${iso}">${formatDate(date)}</time>${cat}${body}</li>`;
  }

  function showNewsSection() {
    const sec = document.getElementById("news");
    const a = document.getElementById("news-list");
    const b = document.getElementById("new-listings");
    if (!sec || !a || !b) return;
    document.getElementById("news-col").hidden = a.children.length === 0;
    document.getElementById("new-listings-col").hidden = b.children.length === 0;
    sec.hidden = a.children.length === 0 && b.children.length === 0;
  }

  /** news.json（手で書くお知らせ）を読んで、新しい順に表示する */
  async function loadNews() {
    const box = document.getElementById("news-list");
    if (!box) return;
    try {
      const res = await fetch("news.json", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const payload = await res.json();
      const items = (Array.isArray(payload.items) ? payload.items : [])
        .map((it) => ({
          date: parseDate(it && it.date),
          category: String((it && it.category) || "").slice(0, 12),
          title: String((it && it.title) || "").slice(0, 100),
          url: newsUrl(it && it.url),
        }))
        .filter((it) => it.date && it.title)
        .sort((x, y) => y.date - x.date)
        .slice(0, NEWS_MAX);
      box.innerHTML = items.map((it) => newsItemHtml(it.date, it.category, it.title, it.url)).join("");
    } catch (err) {
      box.innerHTML = "";
    }
    showNewsSection();
  }

  /** data.json の掲載日（listedAt）から、最近掲載した物件を並べる */
  function renderNewListings() {
    const box = document.getElementById("new-listings");
    if (!box) return;
    const items = state.all
      .map((w) => ({ w, d: parseDate(w.listedAt) }))
      .filter((x) => x.d && daysSince(x.d) <= NEW_LISTING_DAYS)
      .sort((x, y) => y.d - x.d)
      .slice(0, NEWS_MAX);
    box.innerHTML = items.map(({ w, d }) => {
      const sub = [w.layoutType, (w.moods || []).slice(0, 2).join("・")].filter(Boolean).join("／");
      const title = `${w.name || "物件"}${sub ? `（${sub}）` : ""}`;
      return newsItemHtml(d, "", title, `index.html?q=${encodeURIComponent(w.name || "")}#search`);
    }).join("");
    showNewsSection();
  }

  /** 物件の特徴バッジ（データから機械的に付ける。評価はしない） */
  function badges(w, shots) {
    const out = [];
    const listed = parseDate(w.listedAt);
    if (listed && daysSince(listed) <= NEW_BADGE_DAYS) out.push(["新着", "badge--new"]);
    const pub = parseDate(w.publicationDate);
    const upd = parseDate(w.updatedDate);
    if (pub && monthsSince(pub) < 12) out.push(["築浅", "badge--new"]);
    if (upd && monthsSince(upd) < 2) out.push(["リフォーム直後", "badge--new"]);
    if (shots.length) out.push(["内見写真あり", ""]);
    const rc = extractNumber(w.recommendedCapacity);
    if (rc !== null && rc <= 4) out.push(["少人数向け", ""]);
    out.push(["即入居可", ""]);
    return out.map(([t, c]) => `<span class="badge ${c}">${escapeHtml(t)}</span>`).join("");
  }

  function renderCard(w) {
    const capacity = extractNumber(w.capacity);
    const recommended = extractNumber(w.recommendedCapacity);
    const capacityText = capacity !== null ? `${capacity}名` : (w.capacity || "");
    const capacityNote = recommended !== null ? `（ゆったり過ごせるのは${recommended}名まで）` : "";
    const platformText = (w.platform || []).join(" / ");
    const chipRow = (label, items, cls) => (items && items.length)
      ? `<div class="card__tags"><span class="card__tags-label">${escapeHtml(label)}</span>${
          items.map((t) => `<span class="tag ${cls}">${escapeHtml(t)}</span>`).join("")}</div>`
      : "";
    const facilitiesHtml = chipRow("設備", w.facilities, "");
    const featuresHtml = chipRow("VRChat機能", w.features, "tag--feature");
    const gimmicksHtml = chipRow("ギミック", w.gimmicks, "tag--gimmick");

    // サムネイルはCSSのurl()ではなく<img>で表示する。
    // CSSのurl('...')の中ではHTMLエスケープ(&#39;)が効かず、引用符で抜け出せてしまうため。
    const shots = state.shots[worldIdOf(w)] || [];
    const thumbUrl = (shots[0] ? shots[0].src : "") || safeUrl(w.thumbnailUrl);
    const thumb = thumbUrl
      ? `<div class="card__thumb"><img src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(w.name || "物件")}の外観・室内" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div>`
      : `<div class="card__thumb card__thumb--empty">写真準備中</div>`;

    const reviewUrl = safeUrl(w.reviewVideoUrl);
    const reviewBtn = reviewUrl
      ? `<a class="btn" href="${escapeHtml(reviewUrl)}" target="_blank" rel="noopener noreferrer">ルームツアー動画</a>`
      : "";

    const worldUrl = safeUrl(w.worldUrl);
    const photoBtn = shots.length
      ? `<button type="button" class="btn" data-gallery="${escapeHtml(worldIdOf(w))}">写真を見る（${shots.length}枚）</button>`
      : "";

    const worldBtn = worldUrl
      ? `<a class="btn btn--primary" href="${escapeHtml(worldUrl)}" target="_blank" rel="noopener noreferrer">VRChatで内見する</a>`
      : "";

    const built = builtAge(w);
    const builtNote = w.publicationDate ? `（${formatYmd(w.publicationDate)} 公開）` : "";

    return `
      <article class="card">
        ${thumb}
        <div class="card__body">
          <div class="card__badges">${badges(w, shots)}</div>
          <h3 class="card__title">${escapeHtml(w.name || "名称未設定の物件")}</h3>
          <p class="card__author">設計・施工：${escapeHtml(w.authorName || "不明")}</p>

          <div class="price">
            <div class="price__main"><span class="price__label">賃料</span><span class="price__value">0</span><span class="price__unit">円</span></div>
            <p class="price__sub">管理費 0円／敷金 なし／礼金 なし</p>
          </div>

          ${w.description ? `<p class="card__desc">${escapeHtml(w.description)}</p>` : ""}

          <div class="spec-table">
            ${specRow("間取り", w.layoutType)}
            ${specRow("定員", capacityText, capacityNote)}
            ${specRow("築年数", built, builtNote)}
            ${specRow("最終リフォーム", formatYmd(w.updatedDate))}
            ${specRow("交通", "ポータルから徒歩0分")}
            ${specRow("雰囲気", (w.moods || []).join("・"))}
            ${specRow("対応機種", platformText)}
          </div>

          ${facilitiesHtml}
          ${featuresHtml}
          ${gimmicksHtml}

          <div class="card__footer">
            ${worldBtn}
            ${photoBtn}
            ${reviewBtn}
          </div>
        </div>
      </article>`;
  }

  /** ページ上部の数字（掲載物件数・写真枚数）。データから数えるだけで、作った数字は出さない */
  function updateStats() {
    const count = state.all.length;
    const photos = state.all.reduce((n, w) => n + (state.shots[worldIdOf(w)] || []).length, 0);
    const c = document.getElementById("stat-count");
    const p = document.getElementById("stat-photos");
    if (c) c.textContent = String(count);
    if (p) p.textContent = String(photos);
  }

  function render() {
    const filtered = sortListings(applyFilters());

    els.resultCount.textContent = filtered.length;
    els.dataNotice.hidden = state.all.length !== 0;

    if (filtered.length === 0) {
      els.grid.innerHTML = "";
      els.emptyState.hidden = state.all.length === 0; // データが0件の時はdata-noticeで案内するので二重表示しない
    } else {
      els.emptyState.hidden = true;
      els.grid.innerHTML = filtered.map(renderCard).join("");
    }
  }

  /* ---------- 写真ギャラリー ---------- */
  function showGallery(i) {
    const n = gallery.list.length;
    gallery.index = (i + n) % n;
    const s = gallery.list[gallery.index];
    els.galleryImg.src = s.src;
    els.galleryImg.width = s.w || 1280;
    els.galleryImg.height = s.h || 720;
    els.galleryImg.alt = s.caption ? `${gallery.title}：${s.caption}` : `${gallery.title}の写真 ${gallery.index + 1}`;
    els.galleryCaption.textContent = s.caption || "";
    els.galleryCount.textContent = `${gallery.index + 1} / ${n}`;
    els.galleryPrev.disabled = els.galleryNext.disabled = n < 2;
  }

  els.grid.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-gallery]");
    if (!btn) return;
    const wid = btn.getAttribute("data-gallery");
    const w = state.all.find((x) => worldIdOf(x) === wid);
    gallery.list = state.shots[wid] || [];
    if (!gallery.list.length) return;
    gallery.title = (w && w.name) || "ワールド";
    els.galleryTitle.textContent = gallery.title;
    showGallery(0);
    els.gallery.showModal();
  });
  els.galleryPrev.addEventListener("click", () => showGallery(gallery.index - 1));
  els.galleryNext.addEventListener("click", () => showGallery(gallery.index + 1));
  els.galleryClose.addEventListener("click", () => els.gallery.close());
  els.gallery.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") showGallery(gallery.index - 1);
    if (e.key === "ArrowRight") showGallery(gallery.index + 1);
  });
  els.gallery.addEventListener("click", (e) => { if (e.target === els.gallery) els.gallery.close(); });

  els.searchInput.addEventListener("input", (e) => {
    state.query = e.target.value;
    render();
  });

  els.capacityMax.addEventListener("input", (e) => {
    const v = parseInt(e.target.value, 10);
    state.capacityMax = Number.isFinite(v) ? v : null;
    render();
  });

  els.sortSelect.addEventListener("change", (e) => {
    state.sort = e.target.value;
    render();
  });

  els.resetBtn.addEventListener("click", () => {
    state.layouts.clear();
    state.moods.clear();
    state.facilities.clear();
    state.features.clear();
    state.platforms.clear();
    state.query = "";
    state.capacityMax = null;
    els.searchInput.value = "";
    els.capacityMax.value = "";
    document.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", "false"));
    render();
  });

  loadData();
})();
