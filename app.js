/* =========================================================================
   장부뚝딱 — 앱 로직
   업로드 → 파싱 → 분류 → 검토 → 내보내기까지 전부 브라우저 안에서 실행됩니다.
   ========================================================================= */
(function () {
  "use strict";

  var CFG = window.LS_CONFIG || {};
  var P = window.LS.parse;
  var C = window.LS.classify;
  var X = window.LS.xport;

  var FREE = CFG.freeLimit || 25;
  var PAY = CFG.price || { amount: 4900, label: "4,900원" };
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var state = {
    files: [],
    txs: [],
    pro: false,
    view: { q: "", month: "all", category: "all", dupOnly: false, sort: "date_desc", page: 1, pageSize: 50 },
    seq: 0,
    busy: 0
  };

  /* ======================================================================
     작은 도우미
     ====================================================================== */
  function money(n) {
    var v = Math.round(n || 0);
    return (v < 0 ? "-" : "") + Math.abs(v).toLocaleString("ko-KR");
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toast(msg, kind) {
    var wrap = $("#toasts");
    var el = document.createElement("div");
    el.className = "toast" + (kind === "err" ? " err" : "");
    el.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#' + (kind === "err" ? "i-close" : "i-check") + '"/></svg><span>' + esc(msg) + "</span>";
    wrap.appendChild(el);
    setTimeout(function () {
      el.classList.add("out");
      setTimeout(function () { el.remove(); }, 220);
    }, kind === "err" ? 5200 : 3200);
  }

  /* ---- SHA-256 (라이선스 키 검증용, 외부 라이브러리 없이) ---- */
  function sha256hex(str) {
    var K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
    var bytes = new TextEncoder().encode(str);
    var l = bytes.length;
    var total = ((l + 9 + 63) >> 6) << 6;
    var buf = new Uint8Array(total);
    buf.set(bytes);
    buf[l] = 0x80;
    var dv = new DataView(buf.buffer);
    var bits = l * 8;
    dv.setUint32(total - 8, Math.floor(bits / 4294967296));
    dv.setUint32(total - 4, bits >>> 0);
    var w = new Uint32Array(64);
    for (var i = 0; i < total; i += 64) {
      for (var j = 0; j < 16; j++) w[j] = dv.getUint32(i + j * 4);
      for (j = 16; j < 64; j++) {
        var s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        var s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (j = 0; j < 64; j++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + K[j] + w[j]) >>> 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map(function (x) { return ("00000000" + x.toString(16)).slice(-8); }).join("");
  }

  function normKey(raw) {
    return String(raw || "").toUpperCase().replace(/\s+/g, "").replace(/[^A-Z0-9\-]/g, "");
  }
  function keyHash(key) { return sha256hex(normKey(key)).slice(0, 16); }

  function licenseHashes() {
    return (CFG.licenseHashes || []).map(function (h) { return String(h).toLowerCase(); });
  }
  function verifyKey(key) {
    if (!normKey(key)) return false;
    return licenseHashes().indexOf(keyHash(key)) !== -1;
  }

  function loadLicense() {
    try {
      var urlKey = "";
      try {
        urlKey = new URLSearchParams(window.location.search).get("key") || "";
      } catch (e) {}
      if (urlKey && verifyKey(urlKey)) {
        var nk = normKey(urlKey);
        saveLicense(nk);
        state.pro = true;
        state.license = nk;
        try {
          if (window.history && window.history.replaceState) {
            window.history.replaceState(null, "", window.location.pathname + window.location.hash);
          }
        } catch (e) {}
        return;
      }
      var saved = localStorage.getItem("ledgersnap.license");
      if (saved && verifyKey(saved)) { state.pro = true; state.license = normKey(saved); }
    } catch (e) { /* 파일로 직접 열면 저장이 막힐 수 있음 */ }
  }
  function saveLicense(key) {
    try { localStorage.setItem("ledgersnap.license", key); } catch (e) {}
  }
  function clearLicense() {
    try { localStorage.removeItem("ledgersnap.license"); } catch (e) {}
    state.pro = false; state.license = null;
  }

  /* ======================================================================
     파일 읽기
     ====================================================================== */
  function parseBuffer(name, buffer) {
    if (/\.pdf$/i.test(name)) return P.parsePDF(buffer, name);
    if (/\.(xlsx|xls)$/i.test(name)) return Promise.resolve(P.parseWorkbook(buffer, name));
    return Promise.resolve(P.parseTextBuffer(buffer, name));
  }

  function addParsed(parsed, name) {
    var id = "f" + (++state.seq);
    var file = {
      id: id,
      name: name,
      provider: parsed.provider,
      kind: parsed.kind,
      encoding: parsed.encoding,
      sheetName: parsed.sheetName,
      headers: parsed.headers,
      mapping: parsed.mapping,
      parsed: parsed,
      rows: parsed.rows,
      warnings: parsed.warnings || []
    };
    state.files.push(file);
    // 열을 못 찾은 파일은 매핑 패널을 펼쳐 바로 고칠 수 있게 한다.
    if ((file.warnings || []).some(function (w) { return w.indexOf("찾지 못했습니다") !== -1; })) file._open = true;
    return file;
  }

  function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    state.busy++;
    setBusy(true);
    var chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () {
        return f.arrayBuffer()
          .then(function (buf) { return parseBuffer(f.name, buf); })
          .then(function (parsed) { addParsed(parsed, f.name); })
          .catch(function (err) {
            console.error(err);
            toast(f.name + " — " + (err && err.message ? err.message : "읽지 못했습니다."), "err");
          });
      });
    });
    chain.then(function () {
      state.busy--;
      setBusy(false);
      finishImport(files.length);
    });
  }

  function setBusy(on) {
    var dz = $("#dropzone");
    if (dz) dz.classList.toggle("is-busy", on);
    $$(".dz-actions .btn").forEach(function (b) { b.disabled = on; });
  }

  function finishImport(attempted) {
    if (!state.files.length) {
      if (attempted) toast("읽을 수 있는 내역서가 없습니다. 열 매핑을 확인해 주세요.", "err");
      return;
    }
    rebuild();
    showWorkspace(true);
    var added = state.files[state.files.length - 1];
    if (added) {
      toast(state.files.length + "개 파일 · " + state.txs.length + "건을 불러왔습니다.");
    }
  }

  /* ======================================================================
     거래 재구성 + 중복 표시
     ====================================================================== */
  function rebuild() {
    var all = [];
    state.files.forEach(function (f) {
      f.rows.forEach(function (t, i) {
        t.id = f.id + "-" + i;
        var cls = C.classify(t.merchant, t.direction);
        t.category = cls.category;
        t.expense = t.direction === "입금" ? "제외" : cls.expense;
        t.keyword = cls.keyword;
        all.push(t);
      });
    });
    markDuplicates(all);
    all.sort(function (a, b) {
      var da = a.date + " " + (a.time || "00:00");
      var db = b.date + " " + (b.time || "00:00");
      return da < db ? 1 : da > db ? -1 : 0;
    });
    state.txs = all;
    state.view.page = 1;
    renderAll();
  }

  function markDuplicates(list) {
    var seen = {};
    list.forEach(function (t) {
      t.duplicate = false;
      if (t.direction === "입금") return;
      var key = t.date + "|" + Math.abs(t.amount) + "|" + C.normalize(t.merchant);
      if (seen[key]) {
        t.duplicate = true;
        t.dupOf = seen[key].id || null;
      } else {
        seen[key] = t;
      }
    });
  }

  /* ======================================================================
     필터 / 집계
     ====================================================================== */
  function filtered() {
    var v = state.view;
    var q = v.q.trim().toLowerCase();
    var list = state.txs.filter(function (t) {
      if (q && (t.merchant + " " + (t.memo || "") + " " + t.provider).toLowerCase().indexOf(q) === -1) return false;
      if (v.month !== "all" && (t.date || "").slice(0, 7) !== v.month) return false;
      if (v.category !== "all" && t.category !== v.category) return false;
      if (v.dupOnly && !t.duplicate) return false;
      return true;
    });
    var s = v.sort;
    list.sort(function (a, b) {
      if (s === "amount_desc") return Math.abs(b.amount) - Math.abs(a.amount);
      if (s === "merchant") return a.merchant.localeCompare(b.merchant, "ko");
      var da = a.date + (a.time || ""), db = b.date + (b.time || "");
      return s === "date_asc" ? (da < db ? -1 : da > db ? 1 : 0) : (da > db ? -1 : da < db ? 1 : 0);
    });
    return list;
  }

  function summarize(list) {
    var s = { count: list.length, expenseCount: 0, total: 0, biz: 0, review: 0, personal: 0, income: 0, dup: 0, cancel: 0, excluded: 0, excludedCount: 0 };
    list.forEach(function (t) {
      if (t.direction === "입금") { s.income += t.amount; return; }
      s.expenseCount++;
      if (t.direction === "취소") s.cancel++;
      if (t.expense === "제외") { s.excluded += t.amount; s.excludedCount++; return; }
      s.total += t.amount;
      if (t.expense === "사업경비") s.biz += t.amount;
      else if (t.expense === "판단필요") s.review += t.amount;
      else if (t.expense === "개인") s.personal += t.amount;
      if (t.duplicate) s.dup++;
    });
    return s;
  }

  function byCategory(list) {
    var map = {};
    list.forEach(function (t) {
      if (t.direction === "입금" || t.expense === "제외") return;
      if (!map[t.category]) map[t.category] = { id: t.category, total: 0, count: 0 };
      map[t.category].total += t.amount;
      map[t.category].count++;
    });
    return Object.keys(map).map(function (k) { return map[k]; })
      .sort(function (a, b) { return b.total - a.total; });
  }

  function byMonth(list) {
    var map = {};
    list.forEach(function (t) {
      if (t.direction === "입금" || t.expense === "제외") return;
      var m = (t.date || "").slice(0, 7) || "—";
      if (!map[m]) map[m] = { month: m, total: 0, count: 0 };
      map[m].total += t.amount;
      map[m].count++;
    });
    return Object.keys(map).sort().map(function (k) { return map[k]; });
  }

  /* ======================================================================
     렌더링
     ====================================================================== */
  function renderAll() {
    renderFiles();
    renderToolbarOptions();
    renderDashboard();
    renderTable();
    renderSteps();
    renderLicenseUI();
  }

  function renderSteps() {
    var step = state.txs.length ? (state.pro || state.txs.length <= FREE ? 3 : 2) : 1;
    $$("#stepper li").forEach(function (li) {
      var n = +li.getAttribute("data-step");
      li.classList.toggle("is-active", n === step);
      li.classList.toggle("is-done", n < step);
    });
  }

  function renderFiles() {
    var wrap = $("#fileList");
    if (!state.files.length) { wrap.innerHTML = ""; return; }
    var html = state.files.map(function (f) {
      var open = f._open ? " is-open" : "";
      var needsMap = f.warnings.some(function (w) { return w.indexOf("찾지 못했") !== -1; });
      var warn = f.warnings.length
        ? '<div class="' + (needsMap ? "file-warn" : "file-note") + '">' + f.warnings.map(esc).join("<br>") + "</div>" : "";
      var mapFields = ["date", "merchant", "amount", "deposit", "direction", "installment", "approval", "memo", "category"];
      var fields = mapFields.map(function (field) {
        var opts = ['<option value="-1">사용 안 함</option>'].concat(f.headers.map(function (h, i) {
          var label = (h || "(빈 열)") + (i === f.mapping[field] ? "" : "");
          return '<option value="' + i + '"' + (i === f.mapping[field] ? " selected" : "") + ">" + esc(label) + "</option>";
        })).join("");
        return '<div class="map-field"><label>' + esc(P.FIELD_LABELS[field]) + "</label>" +
          '<select data-file="' + f.id + '" data-map="' + field + '">' + opts + "</select></div>";
      }).join("");

      return '<div class="file-item' + open + '" data-file-item="' + f.id + '">' +
        '<div class="file-main">' +
          '<div class="file-icon"><svg class="icon" aria-hidden="true"><use href="#i-file"/></svg></div>' +
          '<div class="file-meta">' +
            '<div class="file-name">' + esc(f.name) + "</div>" +
            '<div class="file-sub">' +
              '<span class="file-badge">' + esc(f.provider) + "</span>" +
              "<span>" + f.rows.length + "건</span>" +
              "<span>" + esc(f.kind === "xlsx" ? "엑셀" : f.kind === "pdf" ? "PDF" : "CSV/텍스트") + "</span>" +
              (f.encoding && f.encoding !== "Excel" ? "<span>" + esc(f.encoding) + "</span>" : "") +
              (f.sheetName ? '<span class="hidden-xs">시트 ' + esc(f.sheetName) + "</span>" : "") +
              (f.warnings.some(function (w) { return w.indexOf("찾지 못했") !== -1; }) ? '<span class="file-badge warn">매핑 확인</span>' : "") +
            "</div>" +
          "</div>" +
          '<div class="file-actions">' +
            '<button class="icon-btn" type="button" data-act="map" data-id="' + f.id + '" title="열 매핑" aria-label="열 매핑">' +
              '<svg class="icon" aria-hidden="true"><use href="#i-chevron"/></svg></button>' +
            '<button class="icon-btn" type="button" data-act="remove" data-id="' + f.id + '" title="파일 삭제" aria-label="파일 삭제">' +
              '<svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg></button>' +
          "</div>" +
        "</div>" +
        warn +
        '<div class="file-map"><div class="map-head">열 매핑 <span>— 머리글과 실제 열이 다르면 직접 지정하세요.</span></div>' +
          '<div class="map-grid">' + fields + "</div>" +
        "</div>" +
      "</div>";
    }).join("");
    wrap.innerHTML = html;
  }

  function renderToolbarOptions() {
    var months = byMonth(state.txs).map(function (m) { return m.month; }).sort();
    var monthSel = $("#monthFilter");
    var curM = state.view.month;
    monthSel.innerHTML = '<option value="all">전체 기간</option>' + months.map(function (m) {
      return '<option value="' + m + '"' + (m === curM ? " selected" : "") + ">" + m.replace("-", "년 ") + "월</option>";
    }).join("");

    var cats = C.categories().filter(function (c) {
      return state.txs.some(function (t) { return t.category === c.id; });
    });
    var catSel = $("#categoryFilter");
    var curC = state.view.category;
    catSel.innerHTML = '<option value="all">모든 카테고리</option>' + cats.map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === curC ? " selected" : "") + ">" + esc(c.name) + "</option>";
    }).join("");
  }

  function renderDashboard() {
    var list = filtered();
    var s = summarize(list);

    var kpi = [
      { label: "총 지출", value: money(s.total) + "<small>원</small>", sub: s.excludedCount ? "이체·현금 " + s.excludedCount + "건 " + money(s.excluded) + "원 제외" : "지출 " + s.expenseCount + "건 기준", cls: "" },
      { label: "거래 건수", value: s.count + "<small>건</small>", sub: "지출 " + s.expenseCount + " · 입금 " + (s.count - s.expenseCount), cls: "" },
      { label: "사업경비 추정", value: money(s.biz) + "<small>원</small>", sub: "총 지출의 " + (s.total ? Math.round(s.biz / s.total * 100) : 0) + "%", cls: "is-accent" },
      { label: "중복 의심", value: s.dup + "<small>건</small>", sub: s.dup ? "금액·가맹점이 같은 거래" : "중복 거래 없음", cls: s.dup ? "is-warn" : "" }
    ];
    $("#kpiGrid").innerHTML = kpi.map(function (k) {
      return '<div class="kpi ' + k.cls + '"><div class="kpi-label">' + esc(k.label) + "</div>" +
        '<div class="kpi-value">' + k.value + "</div>" +
        '<div class="kpi-sub">' + esc(k.sub) + "</div></div>";
    }).join("");

    /* 카테고리 차트 */
    var cats = byCategory(list).filter(function (c) { return c.total !== 0; });
    var catTotal = cats.reduce(function (a, c) { return a + c.total; }, 0);
    $("#catTotal").textContent = money(catTotal) + "원 · " + cats.length + "개 분류";
    var maxCat = cats.length ? Math.max.apply(null, cats.map(function (c) { return Math.abs(c.total); })) : 1;
    $("#catChart").innerHTML = cats.length ? cats.slice(0, 9).map(function (c) {
      var meta = C.meta(c.id);
      var pct = catTotal ? Math.round(c.total / catTotal * 100) : 0;
      return '<div class="cat-row">' +
        '<span class="cat-name"><i class="cat-dot" style="background:' + meta.color + '"></i>' + esc(meta.name) + "</span>" +
        '<span class="cat-bar"><i style="width:' + Math.max(2, Math.abs(c.total) / maxCat * 100) + "%;background:" + meta.color + '"></i></span>' +
        '<span class="cat-value">' + money(c.total) + '<span>' + pct + "% · " + c.count + "건</span></span>" +
      "</div>";
    }).join("") : '<p class="cat-empty">표시할 지출이 없습니다.</p>';

    /* 경비 판단 */
    var buckets = [
      { key: "사업경비", value: s.biz, color: "#0FA36B" },
      { key: "판단필요", value: s.review, color: "#D97706" },
      { key: "개인", value: s.personal, color: "#94A3B8" }
    ];
    var maxB = Math.max.apply(null, buckets.map(function (b) { return Math.abs(b.value); }).concat([1]));
    $("#expenseBars").innerHTML = buckets.map(function (b) {
      var pct = s.total ? Math.round(b.value / s.total * 100) : 0;
      return '<div class="exp-row"><span class="exp-label">' + b.key + "</span>" +
        '<span class="exp-track"><i style="width:' + Math.max(4, Math.abs(b.value) / maxB * 100) + "%;background:" + b.color + '"></i>' +
        '<span class="exp-amount">' + money(b.value) + "원 · " + pct + "%</span></span></div>";
    }).join("");

    /* 월별 */
    var months = byMonth(list).slice(-4);
    $("#monthList").innerHTML = months.length ? months.map(function (m) {
      return '<li class="month-row"><span class="m">' + esc(m.month.replace("-", ".")) + '</span>' +
        '<span class="v">' + money(m.total) + "원<span>" + m.count + "건</span></span></li>";
    }).join("") : '<li class="month-row"><span class="m">—</span></li>';

    /* 지불 안내 */
    var locked = !state.pro && list.length > FREE;
    var paywall = $("#paywall");
    paywall.hidden = !locked;
    if (locked) {
      $("#paywallTitle").textContent = "무료 체험은 " + FREE + "건까지 미리보기입니다 (전체 " + list.length + "건)";
      $("#paywallDesc").textContent = "Pro 패스(" + PAY.label + ")를 등록하면 전체 건수를 세무용 엑셀로 내보낼 수 있습니다.";
    }
    $("#xlsxLock").style.display = state.pro ? "none" : "";
  }

  function renderTable() {
    var list = filtered();
    var total = list.length;
    var body = $("#txBody");
    var empty = $("#tableEmpty");

    var showAll = state.pro;
    var limit = showAll ? total : Math.min(FREE, total);
    var pageCount = showAll ? Math.max(1, Math.ceil(total / state.view.pageSize)) : 1;
    if (state.view.page > pageCount) state.view.page = pageCount;
    var page = state.view.page;
    var start = showAll ? (page - 1) * state.view.pageSize : 0;
    var end = showAll ? Math.min(start + state.view.pageSize, total) : limit;
    var slice = list.slice(start, end);

    body.innerHTML = slice.map(rowHTML).join("");
    empty.hidden = slice.length > 0;

    var shownText = "전체 " + total + "건";
    if (!showAll && total > FREE) shownText = "전체 " + total + "건 중 " + FREE + "건 미리보기";
    else if (showAll && total > state.view.pageSize) shownText += " · " + (start + 1) + "–" + end + " 표시";
    $("#resultCount").textContent = shownText;

    /* 페이지네이션 */
    var pager = $("#pager");
    if (!showAll || pageCount <= 1) { pager.innerHTML = ""; return; }
    var btns = ['<button class="page-btn" data-page="' + (page - 1) + '"' + (page === 1 ? " disabled" : "") + ">이전</button>"];
    for (var i = 1; i <= pageCount; i++) {
      if (pageCount > 7 && i > 2 && i < pageCount - 1 && Math.abs(i - page) > 1) {
        if (i === 3) btns.push('<span class="page-btn" style="border:0;background:none;pointer-events:none">…</span>');
        continue;
      }
      btns.push('<button class="page-btn' + (i === page ? " is-active" : "") + '" data-page="' + i + '">' + i + "</button>");
    }
    btns.push('<button class="page-btn" data-page="' + (page + 1) + '"' + (page === pageCount ? " disabled" : "") + ">다음</button>");
    pager.innerHTML = btns.join("");
  }

  function rowHTML(t) {
    var meta = C.meta(t.category);
    var catOpts = C.categories().map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === t.category ? " selected" : "") + ">" + esc(c.name) + "</option>";
    }).join("");
    var expOpts = ["사업경비", "판단필요", "개인", "제외"].map(function (e) {
      return '<option value="' + e + '"' + (e === t.expense ? " selected" : "") + ">" + e + "</option>";
    }).join("");

    var tags = [];
    if (t.duplicate) tags.push('<span class="tag tag-dup">중복 의심</span>');
    if (t.direction === "취소") tags.push('<span class="tag tag-cancel">취소</span>');
    if (t.direction === "입금") tags.push('<span class="tag tag-install">입금</span>');
    if (t.installment && !/^(0|일시불|-)$/.test(t.installment)) tags.push('<span class="tag tag-install">' + esc(t.installment) + "</span>");

    var amtClass = t.direction === "입금" ? " income" : t.direction === "취소" ? " cancel" : "";
    var amtText = (t.direction === "입금" ? "+" : t.amount < 0 ? "-" : "") + Math.abs(t.amount).toLocaleString("ko-KR");

    return '<tr data-id="' + t.id + '" class="' + (t.duplicate ? "is-dup" : "") + '">' +
      '<td class="c-date">' + esc((t.date || "").replace(/-/g, ".")) +
        (t.time ? '<span style="display:block;font-size:10.5px;color:#93A1B5">' + esc(t.time) + "</span>" : "") + "</td>" +
      '<td class="c-prov">' + esc(t.provider) + "</td>" +
      '<td class="c-merchant"><span class="tx-merchant">' + esc(t.merchant) +
        (t.memo && t.memo !== t.merchant ? '<span class="memo">' + esc(t.memo) + "</span>" : "") + "</span></td>" +
      '<td class="c-amount"><span class="amount' + amtClass + '">' + amtText + '<span class="unit">원</span></span></td>' +
      '<td class="c-cat"><select class="cat-select" data-act="cat" data-id="' + t.id + '" data-cat="' + t.category + '" aria-label="카테고리">' + catOpts + "</select></td>" +
      '<td class="c-exp"><select class="exp-select" data-act="exp" data-id="' + t.id + '" data-exp="' + t.expense + '" aria-label="경비구분">' + expOpts + "</select></td>" +
      '<td class="c-note"><span class="note-cell">' + (tags.join("") || '<span class="tag-none">—</span>') + "</span></td>" +
    "</tr>";
  }

  function renderLicenseUI() {
    var pill = $("#licensePill");
    pill.hidden = !state.pro;
    $("#licensePillText").textContent = state.pro ? "Pro 사용 중" : "";
    $("#headerLicense").innerHTML = state.pro
      ? '<svg class="icon" aria-hidden="true"><use href="#i-spark"/></svg>Pro 라이선스'
      : '<svg class="icon" aria-hidden="true"><use href="#i-shield"/></svg>100% 로컬 처리';
    $("#btnReset").hidden = !state.files.length;
    $("#btnAddMore").hidden = !state.files.length;
    $("#btnPasteToggle2").hidden = !state.files.length;
    renderTable();
  }

  /* ======================================================================
     화면 전환
     ====================================================================== */
  function showWorkspace(on) {
    $("#uploadPanel").hidden = on;
    $("#workspace").hidden = !on;
    if (on) {
      renderAll();
      var top = $("#workspace").getBoundingClientRect().top + window.scrollY - 90;
      if (window.scrollY > top || true) window.scrollTo({ top: top, behavior: "smooth" });
    } else {
      renderSteps();
    }
  }

  /* ======================================================================
     이벤트
     ====================================================================== */
  function bind() {
    /* 스크롤 버튼 */
    $$("[data-scroll]").forEach(function (b) {
      b.addEventListener("click", function () {
        var el = $(b.getAttribute("data-scroll"));
        if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 76, behavior: "smooth" });
      });
    });

    /* 업로드 */
    var dz = $("#dropzone");
    var input = $("#fileInput");
    $("#btnPick").addEventListener("click", function (e) { e.stopPropagation(); input.click(); });
    dz.addEventListener("click", function () { input.click(); });
    dz.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); }
    });
    input.addEventListener("change", function () {
      handleFiles(input.files);
      input.value = "";
    });
    ["dragenter", "dragover"].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add("is-drag"); });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove("is-drag"); });
    });
    dz.addEventListener("drop", function (e) {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
    });
    window.addEventListener("dragover", function (e) { e.preventDefault(); });
    window.addEventListener("drop", function (e) { e.preventDefault(); });

    /* 붙여넣기 */
    var pastePanel = $("#pastePanel");
    function togglePaste(force) {
      var show = force === undefined ? pastePanel.hidden : force;
      pastePanel.hidden = !show;
      if (show) { $("#pasteText").focus(); window.scrollTo({ top: pastePanel.getBoundingClientRect().top + window.scrollY - 90, behavior: "smooth" }); }
    }
    $$("#btnPasteToggle, #btnPasteToggle2").forEach(function (b) {
      b.addEventListener("click", function (e) { e.stopPropagation(); togglePaste(); });
    });
    $("#btnAddMore").addEventListener("click", function () { input.click(); });
    $("#btnPasteCancel").addEventListener("click", function () { pastePanel.hidden = true; });
    $("#btnParsePaste").addEventListener("click", function () {
      try {
        var parsed = P.parsePastedText($("#pasteText").value);
        addParsed(parsed, "붙여넣은 텍스트");
        finishImport(1);
        pastePanel.hidden = true;
      } catch (err) {
        toast(err.message || "표를 읽지 못했습니다.", "err");
      }
    });

    /* 샘플 */
    $("#btnSample").addEventListener("click", function (e) {
      e.stopPropagation();
      loadSamples();
    });

    /* 파일 목록 */
    $("#fileList").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-act]");
      if (!btn) return;
      var id = btn.getAttribute("data-id");
      var file = state.files.filter(function (f) { return f.id === id; })[0];
      if (!file) return;
      if (btn.getAttribute("data-act") === "map") {
        file._open = !file._open;
        var item = $('[data-file-item="' + id + '"]');
        if (item) item.classList.toggle("is-open", !!file._open);
      }
      if (btn.getAttribute("data-act") === "remove") removeFile(id);
    });
    $("#fileList").addEventListener("change", function (e) {
      var sel = e.target.closest("select[data-map]");
      if (!sel) return;
      var id = sel.getAttribute("data-file");
      var file = state.files.filter(function (f) { return f.id === id; })[0];
      if (!file) return;
      var mapping = {};
      $$('select[data-file="' + id + '"]').forEach(function (s) {
        mapping[s.getAttribute("data-map")] = parseInt(s.value, 10);
      });
      try {
        var out = P.rebuild(file.parsed, mapping);
        if (!out.rows.length) throw new Error("선택한 열에서 거래를 찾지 못했습니다.");
        file.mapping = out.mapping;
        file.rows = out.rows;
        file.warnings = out.skipped ? [out.skipped + "개 행을 건너뛰었습니다."] : [];
        rebuild();
        toast(file.name + " — " + out.rows.length + "건으로 다시 읽었습니다.");
      } catch (err) {
        toast(err.message || "매핑을 적용하지 못했습니다.", "err");
      }
    });

    function removeFile(id) {
      state.files = state.files.filter(function (f) { return f.id !== id; });
      if (!state.files.length) { resetAll(); return; }
      rebuild();
      toast("파일을 뺐습니다.");
    }

    /* 필터 */
    $("#searchInput").addEventListener("input", debounce(function (e) {
      state.view.q = e.target.value;
      state.view.page = 1;
      renderDashboard(); renderTable();
    }, 180));
    $("#monthFilter").addEventListener("change", function (e) {
      state.view.month = e.target.value; state.view.page = 1; renderDashboard(); renderTable();
    });
    $("#categoryFilter").addEventListener("change", function (e) {
      state.view.category = e.target.value; state.view.page = 1; renderDashboard(); renderTable();
    });
    $("#sortSelect").addEventListener("change", function (e) {
      state.view.sort = e.target.value; state.view.page = 1; renderTable();
    });
    $("#dupToggle").addEventListener("change", function (e) {
      state.view.dupOnly = e.target.checked; state.view.page = 1; renderDashboard(); renderTable();
    });

    /* 표 안 편집 */
    $("#txBody").addEventListener("change", function (e) {
      var sel = e.target.closest("select[data-act]");
      if (!sel) return;
      var t = state.txs.filter(function (x) { return x.id === sel.getAttribute("data-id"); })[0];
      if (!t) return;
      if (sel.getAttribute("data-act") === "cat") {
        t.category = sel.value;
        t.expense = t.direction === "입금" ? "제외" : C.meta(t.category).expense;
        sel.setAttribute("data-cat", t.category);
        var row = document.querySelector('tr[data-id="' + t.id + '"]');
        if (row) {
          var expSel = row.querySelector(".exp-select");
          if (expSel) { expSel.value = t.expense; expSel.setAttribute("data-exp", t.expense); }
        }
      } else {
        t.expense = sel.value;
        sel.setAttribute("data-exp", t.expense);
      }
      renderDashboard();
      renderTable();
    });

    /* 페이지 */
    $("#pager").addEventListener("click", function (e) {
      var b = e.target.closest("[data-page]");
      if (!b || b.disabled) return;
      state.view.page = parseInt(b.getAttribute("data-page"), 10) || 1;
      renderTable();
      var wrap = $(".table-card");
      if (wrap) window.scrollTo({ top: wrap.getBoundingClientRect().top + window.scrollY - 90, behavior: "smooth" });
    });

    /* 내보내기 */
    $("#btnCsv").addEventListener("click", exportCSV);
    $("#btnXlsx").addEventListener("click", function () { exportXLSX(); });
    $("#btnUnlock").addEventListener("click", openPro);
    $("#btnPricingBuy").addEventListener("click", openPro);
    $("#btnReset").addEventListener("click", function () {
      if (state.files.length && !window.confirm("올린 내역서를 모두 지울까요? 저장된 내용은 없습니다.")) return;
      resetAll();
    });

    /* Pro 모달 */
    $$("[data-close='pro']").forEach(function (el) { el.addEventListener("click", function () { closeModal("pro"); }); });
    $$("[data-close='legal']").forEach(function (el) { el.addEventListener("click", function () { closeModal("legal"); }); });
    $("#licenseForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var key = $("#licenseInput").value;
      var msg = $("#licenseMsg");
      if (verifyKey(key)) {
        state.pro = true;
        state.license = normKey(key);
        saveLicense(state.license);
        msg.className = "license-msg ok";
        msg.textContent = "Pro 잠금이 해제되었습니다. 이제 전체 건수를 내보낼 수 있습니다.";
        $("#licenseInput").value = "";
        setTimeout(function () { closeModal("pro"); }, 650);
        renderAll();
        toast("Pro 잠금이 해제되었습니다.");
      } else {
        msg.className = "license-msg err";
        msg.textContent = "키를 확인해 주세요. 결제 후 받은 라이선스 키를 그대로 입력하세요.";
      }
    });

    /* 법적 문서 */
    $$("[data-legal]").forEach(function (b) {
      b.addEventListener("click", function () { openLegal(b.getAttribute("data-legal")); });
    });

    /* ESC */
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { closeModal("pro"); closeModal("legal"); }
    });
  }

  function debounce(fn, ms) {
    var timer;
    return function (e) { clearTimeout(timer); var t = e; timer = setTimeout(function () { fn(t); }, ms); };
  }

  /* ======================================================================
     내보내기
     ====================================================================== */
  function exportableRows(all) {
    var list = filtered();
    if (state.pro) return list;
    return list.slice(0, FREE);
  }

  function meta() {
    return { categoryName: C.name, categoryMeta: C.meta };
  }

  function exportCSV() {
    var list = filtered();
    var rows = exportableRows();
    if (!rows.length) { toast("내보낼 거래가 없습니다.", "err"); return; }
    X.downloadCSV(rows, meta());
    if (!state.pro && list.length > FREE) {
      toast(FREE + "건만 내려받았습니다. 전체 " + list.length + "건은 Pro 패스가 필요합니다.");
    } else {
      toast(rows.length + "건을 CSV로 내려받았습니다.");
    }
  }

  function exportXLSX() {
    var list = filtered();
    if (!list.length) { toast("내보낼 거래가 없습니다.", "err"); return; }
    if (!state.pro && list.length > FREE) {
      openPro();
      return;
    }
    try {
      X.downloadXlsx(list, meta());
      toast(list.length + "건 · 3시트 엑셀을 내려받았습니다.");
    } catch (err) {
      console.error(err);
      toast("엑셀을 만들지 못했습니다: " + (err.message || err), "err");
    }
  }

  /* ======================================================================
     샘플 · 초기화
     ====================================================================== */
  function loadSamples() {
    var files = [
      { name: "신한카드_이용내역_2026-11.csv", url: "samples/신한카드_이용내역_2026-11.csv" },
      { name: "카카오뱅크_거래내역_2026-12.xlsx", url: "samples/카카오뱅크_거래내역_2026-12.xlsx" }
    ];
    setBusy(true);
    var chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () {
        return fetch(encodeURI(f.url))
          .then(function (res) {
            if (!res.ok) throw new Error("샘플 파일을 불러오지 못했습니다. samples 폴더에서 내려받아 올려 주세요.");
            return res.arrayBuffer();
          })
          .then(function (buf) { return parseBuffer(f.name, buf); })
          .then(function (parsed) { addParsed(parsed, f.name); })
          .catch(function (err) { toast(err.message || "샘플을 읽지 못했습니다.", "err"); });
      });
    });
    chain.then(function () {
      setBusy(false);
      finishImport(files.length);
    });
  }

  function resetAll() {
    state.files = [];
    state.txs = [];
    state.view = { q: "", month: "all", category: "all", dupOnly: false, sort: "date_desc", page: 1, pageSize: 50 };
    $("#searchInput").value = "";
    $("#dupToggle").checked = false;
    $("#pastePanel").hidden = true;
    showWorkspace(false);
    $("#workspace").hidden = true;
    $("#uploadPanel").hidden = false;
    renderSteps();
    toast("작업대를 비웠습니다.");
  }

  /* ======================================================================
     모달
     ====================================================================== */
  var lastFocus = null;
  function openPro() {
    lastFocus = document.activeElement;
    var modal = $("#proModal");
    modal.hidden = false;
    $("#proPrice").textContent = PAY.label + (PAY.amount ? "" : "");
    $("#proPriceNote").textContent = PAY.note || "";
    $("#proEmail").textContent = CFG.contactEmail || "";
    var buy = $("#btnBuy");
    if (CFG.paymentUrl) {
      buy.href = CFG.paymentUrl;
      buy.textContent = "결제하고 라이선스 받기";
      buy.classList.remove("is-disabled");
      buy.removeAttribute("aria-disabled");
      $("#payNote").textContent = (CFG.paymentProvider ? CFG.paymentProvider + " 결제 페이지" : "결제 페이지") + "에서 결제를 마치면 라이선스 키가 발급됩니다.";
    } else {
      buy.href = "#";
      buy.textContent = "결제 링크 준비 중";
      buy.setAttribute("aria-disabled", "true");
      buy.classList.add("is-disabled");
      $("#payNote").textContent = "결제 링크를 준비 중입니다. 이미 키를 받으셨다면 아래에 입력해 주세요.";
    }
    setTimeout(function () { $("#licenseInput").focus(); }, 60);
  }
  function closeModal(which) {
    var el = which === "pro" ? $("#proModal") : $("#legalModal");
    if (!el.hidden) {
      el.hidden = true;
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
  }

  var LEGAL = {
    terms: {
      title: "이용약관",
      body:
        "<p class='muted'>최종 업데이트: 2026년 12월</p>" +
        "<h4>1. 목적</h4><p>본 약관은 장부뚝딱(이하 “서비스”)이 제공하는 카드·은행 내역 정리 도구의 이용 조건을 정합니다.</p>" +
        "<h4>2. 서비스의 내용</h4><p>서비스는 이용자가 올린 내역 파일을 이용자의 브라우저 안에서 읽고 분류하여 CSV·엑셀 파일로 변환하는 기능을 제공합니다. 서비스는 파일을 서버로 전송하거나 보관하지 않습니다.</p>" +
        "<h4>3. 라이선스</h4><ul><li>Pro 패스는 1회 결제로 1인 1라이선스를 부여합니다.</li><li>라이선스 키의 공유·재판매·복제는 금지됩니다.</li><li>라이선스는 결제한 이용자의 업무에 한해 사용할 수 있습니다.</li></ul>" +
        "<h4>4. 이용자의 의무</h4><p>이용자는 본인이 정당하게 보유한 내역서만 사용해야 하며, 관련 법령과 제3자의 권리를 침해해서는 안 됩니다.</p>" +
        "<h4>5. 책임의 제한</h4><p>서비스의 분류·경비 표시는 정리를 돕기 위한 참고 정보입니다. 세무 신고의 정확성과 경비 인정 여부에 대한 최종 판단은 이용자와 세무 전문가의 책임입니다. 서비스는 세무 대리·신고를 제공하지 않습니다.</p>" +
        "<h4>6. 서비스의 변경</h4><p>서비스는 기능 개선을 위해 사전 고지 후 내용을 변경할 수 있습니다. 중대한 변경은 서비스 화면 또는 이메일로 안내합니다.</p>" +
        "<h4>7. 준거법</h4><p>본 약관은 대한민국 법률에 따릅니다.</p>"
    },
    privacy: {
      title: "개인정보처리방침",
      body:
        "<p class='muted'>최종 업데이트: 2026년 12월</p>" +
        "<h4>1. 수집하지 않는 정보</h4><p>서비스는 <strong>이용자가 올린 카드·은행 내역 파일과 그 내용을 수집·전송·보관하지 않습니다.</strong> 파일은 이용자의 브라우저 메모리에서만 처리되며, 탭을 닫으면 즉시 사라집니다. 서비스에는 파일을 외부로 보내는 기능이 없습니다.</p>" +
        "<h4>2. 수집하는 정보</h4><ul><li>결제 시: 결제대행사가 처리하는 결제 정보와 라이선스 발급을 위한 이메일 주소</li><li>라이선스 키: 이용자의 브라우저(localStorage)에만 저장되며 서버로 전송되지 않습니다.</li></ul>" +
        "<h4>3. 보관 및 파기</h4><p>결제·라이선스 관련 기록은 전자상거래법 등 관계 법령이 정한 기간 동안 보관 후 파기합니다. 브라우저에 저장된 라이선스는 이용자가 직접 삭제할 수 있습니다.</p>" +
        "<h4>4. 제3자 제공</h4><p>결제 처리를 위해 결제대행사(예: Polar.sh, 래피드)에 결제 정보가 제공될 수 있으며, 그 범위는 결제 처리에 필요한 최소한입니다. 내역 파일은 어떤 경우에도 제공되지 않습니다.</p>" +
        "<h4>5. 이용자의 권리</h4><p>이용자는 언제든지 브라우저 저장 데이터를 삭제하거나 문의처로 개인정보 열람·삭제를 요청할 수 있습니다.</p>" +
        "<h4>6. 문의처</h4><p>개인정보 관련 문의: <span class='muted'>문의 이메일은 하단 사업자 정보를 참고하세요.</span></p>"
    },
    refund: {
      title: "환불규정",
      body:
        "<p class='muted'>최종 업데이트: 2026년 12월</p>" +
        "<h4>1. 환불 가능 기간</h4><p>결제일로부터 7일 이내에, 유료 엑셀 파일을 아직 내려받지 않은 경우 전액 환불해 드립니다.</p>" +
        "<h4>2. 환불이 제한되는 경우</h4><ul><li>유료 기능으로 엑셀 파일을 내려받은 뒤에는 복제가 가능해 환불이 제한됩니다.</li><li>라이선스 키를 제3자와 공유하거나 재판매한 경우</li><li>결제일로부터 7일이 지난 경우</li></ul>" +
        "<h4>3. 환불 절차</h4><p>문의 이메일로 결제 일시와 결제 수단을 알려 주시면 확인 후 3영업일 안에 처리합니다. 카드 결제는 카드사 정책에 따라 취소 반영에 시간이 걸릴 수 있습니다.</p>" +
        "<h4>4. 서비스 장애</h4><p>서비스의 중대한 오류로 사용이 불가능한 경우, 환불 기간과 관계없이 환불 또는 수정 버전을 제공합니다.</p>"
    }
  };

  function openLegal(key) {
    var doc = LEGAL[key] || LEGAL.terms;
    $("#legalTitle").textContent = doc.title;
    $("#legalBody").innerHTML = doc.body;
    lastFocus = document.activeElement;
    $("#legalModal").hidden = false;
  }

  /* ======================================================================
     설정 반영
     ====================================================================== */
  function applyConfig() {
    $("#year").textContent = new Date().getFullYear();
    $("#proPrice").textContent = PAY.label;
    $("#proPriceNote").textContent = PAY.note || "";
    var footerEmail = $("#footerEmail");
    if (footerEmail && CFG.contactEmail) {
      footerEmail.textContent = CFG.contactEmail;
      footerEmail.href = "mailto:" + CFG.contactEmail;
    }
    $("#proEmail").textContent = CFG.contactEmail || "";

    var b = CFG.business || {};
    var parts = [];
    if (b.company) parts.push("상호 " + b.company);
    if (b.owner) parts.push("대표 " + b.owner);
    if (b.registrationNo) parts.push("사업자등록번호 " + b.registrationNo);
    if (b.mailOrderNo) parts.push("통신판매업신고 " + b.mailOrderNo);
    if (b.address) parts.push(b.address);
    if (b.phone) parts.push("고객센터 " + b.phone);
    var info = $("#bizInfo");
    if (parts.length) {
      info.textContent = parts.join(" · ");
    } else {
      info.textContent = "장부뚝딱 · 문의 " + (CFG.contactEmail || "") + " · 전자상거래법에 따른 사업자 정보는 배포 전에 config.js에 입력합니다.";
    }

    /* 가격 섹션 */
    var sectionAmount = $(".price-card-pro .price .amount");
    if (sectionAmount) sectionAmount.textContent = "4,900";
  }

  /* ======================================================================
     시작
     ====================================================================== */
  function init() {
    applyConfig();
    loadLicense();
    bind();
    renderSteps();
    renderLicenseUI();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  /* 테스트·디버그용 (앱 동작에는 쓰이지 않습니다) */
  window.LS.app = {
    state: state,
    verifyKey: verifyKey,
    summarize: summarize,
    filtered: filtered,
    reset: resetAll
  };
})();
