/* =========================================================================
   프롬프타 택스 — 내보내기 (CSV / 세무용 XLSX 3시트)
   XLSX는 xlsx-js-style 로 서식(굵은 머리글·테두리·천 단위 서식·열 너비)까지
   적용해 사장님이 바로 세무사에게 넘길 수 있는 형태로 만듭니다.
   ========================================================================= */
(function () {
  "use strict";

  var NAVY = "0C2340";
  var NAVY_SOFT = "E8EEF6";
  var LINE = "D7DFEA";
  var MUTED = "64748B";

  var FONT = "맑은 고딕";

  function border(color) {
    var b = { style: "thin", color: { rgb: color || LINE } };
    return { top: b, bottom: b, left: b, right: b };
  }

  var ST = {
    head: {
      font: { name: FONT, sz: 10.5, bold: true, color: { rgb: "FFFFFF" } },
      fill: { patternType: "solid", fgColor: { rgb: NAVY } },
      alignment: { horizontal: "center", vertical: "center", wrapText: true },
      border: border(NAVY)
    },
    headLeft: {
      font: { name: FONT, sz: 10.5, bold: true, color: { rgb: "FFFFFF" } },
      fill: { patternType: "solid", fgColor: { rgb: NAVY } },
      alignment: { horizontal: "left", vertical: "center" },
      border: border(NAVY)
    },
    text: {
      font: { name: FONT, sz: 10, color: { rgb: "1F2A37" } },
      alignment: { vertical: "center" },
      border: border()
    },
    textWrap: {
      font: { name: FONT, sz: 10, color: { rgb: "1F2A37" } },
      alignment: { vertical: "center", wrapText: true },
      border: border()
    },
    center: {
      font: { name: FONT, sz: 10, color: { rgb: "1F2A37" } },
      alignment: { horizontal: "center", vertical: "center" },
      border: border()
    },
    muted: {
      font: { name: FONT, sz: 10, color: { rgb: MUTED } },
      alignment: { horizontal: "center", vertical: "center" },
      border: border()
    },
    money: {
      font: { name: FONT, sz: 10, color: { rgb: "1F2A37" } },
      alignment: { horizontal: "right", vertical: "center" },
      numFmt: "#,##0;[Red]-#,##0",
      border: border()
    },
    moneyBold: {
      font: { name: FONT, sz: 10, bold: true, color: { rgb: "1F2A37" } },
      alignment: { horizontal: "right", vertical: "center" },
      numFmt: "#,##0;[Red]-#,##0",
      border: border(LINE),
      fill: { patternType: "solid", fgColor: { rgb: NAVY_SOFT } }
    },
    pct: {
      font: { name: FONT, sz: 10, color: { rgb: "1F2A37" } },
      alignment: { horizontal: "center", vertical: "center" },
      numFmt: "0.0%",
      border: border()
    },
    totalLabel: {
      font: { name: FONT, sz: 10.5, bold: true, color: { rgb: NAVY } },
      fill: { patternType: "solid", fgColor: { rgb: NAVY_SOFT } },
      alignment: { horizontal: "center", vertical: "center" },
      border: border(LINE)
    }
  };

  function fmtMoney(n) {
    var v = Math.round(n || 0);
    return v.toLocaleString("ko-KR");
  }

  function categoryAgg(txs) {
    var map = {};
    txs.forEach(function (t) {
      if (t.direction === "입금" || t.expense === "제외") return;
      var key = t.category;
      if (!map[key]) map[key] = { category: key, count: 0, total: 0, biz: 0 };
      map[key].count++;
      map[key].total += t.amount;
      if (t.expense === "사업경비") map[key].biz += t.amount;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.total - a.total; });
  }

  function monthAgg(txs) {
    var map = {};
    txs.forEach(function (t) {
      var m = (t.date || "").slice(0, 7) || "날짜 없음";
      if (!map[m]) map[m] = { month: m, count: 0, total: 0, biz: 0, income: 0 };
      if (t.direction === "입금") { map[m].income += t.amount; return; }
      if (t.expense === "제외") return;
      map[m].count++;
      map[m].total += t.amount;
      if (t.expense === "사업경비") map[m].biz += t.amount;
    });
    return Object.keys(map).sort().map(function (k) { return map[k]; });
  }

  function totals(txs) {
    var t = { count: 0, total: 0, biz: 0, income: 0, excluded: 0, excludedCount: 0 };
    txs.forEach(function (x) {
      if (x.direction === "입금") { t.income += x.amount; return; }
      if (x.expense === "제외") { t.excluded += x.amount; t.excludedCount++; return; }
      t.count++;
      t.total += x.amount;
      if (x.expense === "사업경비") t.biz += x.amount;
    });
    return t;
  }

  function styleRange(ws, maxRow, maxCol, styleFor) {
    for (var r = 0; r <= maxRow; r++) {
      for (var c = 0; c <= maxCol; c++) {
        var addr = window.XLSX_WRITE.utils.encode_cell({ r: r, c: c });
        var cell = ws[addr];
        if (!cell) continue;
        var s = styleFor(r, c, cell);
        if (s) cell.s = s;
      }
    }
  }

  function buildWorkbook(txs, meta) {
    var X = window.XLSX_WRITE;
    var wb = X.utils.book_new();
    var cat = meta && meta.categoryName ? meta.categoryName : function (id) { return id; };
    var catMeta = meta && meta.categoryMeta ? meta.categoryMeta : function () { return {}; };

    /* ---------- 시트 1: 통합 거래내역 ---------- */
    var head1 = ["날짜", "시간", "금융사", "가맹점", "카테고리", "경비구분", "금액(원)", "거래구분", "할부", "승인번호", "비고"];
    var aoa1 = [head1];
    txs.forEach(function (t) {
      var note = [];
      if (t.duplicate) note.push("중복 의심");
      if (t.userMemo) note.push(t.userMemo);
      if (t.memo) note.push(t.memo);
      if (t.source) note.push(t.source);
      aoa1.push([
        t.date || "", t.time || "", t.provider || "", t.merchant || "",
        cat(t.category), t.expense || "", Math.round(t.amount), t.direction || "",
        t.installment || "", t.approval || "", note.join(" · ")
      ]);
    });
    var ws1 = X.utils.aoa_to_sheet(aoa1);
    styleRange(ws1, aoa1.length - 1, head1.length - 1, function (r, c) {
      if (r === 0) return c === 3 ? ST.headLeft : ST.head;
      if (c === 6) return ST.money;
      if (c === 0 || c === 1 || c === 7 || c === 8) return ST.center;
      if (c === 10) return ST.textWrap;
      return ST.text;
    });
    ws1["!cols"] = [{ wch: 11 }, { wch: 7 }, { wch: 12 }, { wch: 30 }, { wch: 12 }, { wch: 10 }, { wch: 13 }, { wch: 8 }, { wch: 7 }, { wch: 14 }, { wch: 34 }];
    ws1["!rows"] = [{ hpt: 24 }];
    ws1["!autofilter"] = { ref: "A1:K" + aoa1.length };

    /* ---------- 시트 2: 카테고리별 집계 ---------- */
    var agg = categoryAgg(txs);
    var tot = totals(txs);
    var head2 = ["카테고리", "건수", "지출 합계(원)", "비중", "사업경비(원)", "세무 참고"];
    var aoa2 = [head2];
    agg.forEach(function (a) {
      var cm = catMeta(a.category) || {};
      aoa2.push([
        cat(a.category), a.count, Math.round(a.total),
        tot.total ? a.total / tot.total : 0, Math.round(a.biz), cm.note || ""
      ]);
    });
    aoa2.push(["합계", tot.count, Math.round(tot.total), tot.total ? 1 : 0, Math.round(tot.biz),
      "입금 " + fmtMoney(tot.income) + "원" + (tot.excludedCount ? " · 이체/현금 " + tot.excludedCount + "건 " + fmtMoney(tot.excluded) + "원" : "") + "은 지출에서 제외"]);
    var ws2 = X.utils.aoa_to_sheet(aoa2);
    var last2 = aoa2.length - 1;
    styleRange(ws2, last2, head2.length - 1, function (r, c) {
      if (r === 0) return c === 0 || c === 5 ? ST.headLeft : ST.head;
      if (r === last2) {
        if (c === 0) return ST.totalLabel;
        if (c === 1) return Object.assign({}, ST.totalLabel, { alignment: { horizontal: "center", vertical: "center" } });
        if (c === 2 || c === 4) return ST.moneyBold;
        if (c === 3) return Object.assign({}, ST.totalLabel, { numFmt: "0.0%" });
        return ST.totalLabel;
      }
      if (c === 0) return ST.text;
      if (c === 1) return ST.center;
      if (c === 2 || c === 4) return ST.money;
      if (c === 3) return ST.pct;
      return ST.textWrap;
    });
    ws2["!cols"] = [{ wch: 14 }, { wch: 7 }, { wch: 15 }, { wch: 8 }, { wch: 15 }, { wch: 42 }];
    ws2["!rows"] = [{ hpt: 24 }];

    /* ---------- 시트 3: 월별 지출 요약 ---------- */
    var months = monthAgg(txs);
    var head3 = ["월", "건수", "지출 합계(원)", "사업경비(원)", "입금 합계(원)", "전월 대비"];
    var aoa3 = [head3];
    months.forEach(function (m, i) {
      var prev = i > 0 ? months[i - 1].total : null;
      var delta = prev && prev !== 0 ? (m.total - prev) / prev : "";
      aoa3.push([m.month, m.count, Math.round(m.total), Math.round(m.biz), Math.round(m.income), delta]);
    });
    aoa3.push(["합계", tot.count, Math.round(tot.total), Math.round(tot.biz), Math.round(tot.income), ""]);
    var ws3 = X.utils.aoa_to_sheet(aoa3);
    var last3 = aoa3.length - 1;
    styleRange(ws3, last3, head3.length - 1, function (r, c) {
      if (r === 0) return c === 0 ? ST.headLeft : ST.head;
      if (r === last3) {
        if (c === 0) return ST.totalLabel;
        if (c === 1) return Object.assign({}, ST.totalLabel, { alignment: { horizontal: "center", vertical: "center" } });
        if (c >= 2 && c <= 4) return ST.moneyBold;
        return ST.totalLabel;
      }
      if (c === 0) return ST.text;
      if (c === 1) return ST.center;
      if (c >= 2 && c <= 4) return ST.money;
      return { font: { name: FONT, sz: 10, color: { rgb: c === 5 ? MUTED : "1F2A37" } }, alignment: { horizontal: "center", vertical: "center" }, numFmt: "0.0%", border: border() };
    });
    ws3["!cols"] = [{ wch: 11 }, { wch: 7 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 10 }];
    ws3["!rows"] = [{ hpt: 24 }];

    X.utils.book_append_sheet(wb, ws1, "통합 거래내역");
    X.utils.book_append_sheet(wb, ws2, "카테고리별 집계");
    X.utils.book_append_sheet(wb, ws3, "월별 지출 요약");

    wb.Props = {
      Title: "프롬프타 택스 통합 거래내역",
      Subject: "카드·은행 내역 세무 정리",
      Author: "프롬프타 택스 PROMPTA TAX",
      Company: "프롬프타 택스",
      CreatedDate: new Date()
    };
    return wb;
  }

  function todayStamp() {
    var d = new Date();
    return d.getFullYear() + ("0" + (d.getMonth() + 1)).slice(-2) + ("0" + d.getDate()).slice(-2);
  }

  function downloadXlsx(txs, meta) {
    var wb = buildWorkbook(txs, meta);
    var out = window.XLSX_WRITE.write(wb, { bookType: "xlsx", type: "array" });
    var blob = new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    triggerDownload(blob, "프롬프타택스_통합내역_" + todayStamp() + ".xlsx");
  }

  function toCSV(txs, meta) {
    var cat = meta && meta.categoryName ? meta.categoryName : function (id) { return id; };
    var head = ["날짜", "시간", "금융사", "가맹점", "카테고리", "경비구분", "금액", "거래구분", "할부", "승인번호", "비고"];
    var lines = [head.join(",")];
    txs.forEach(function (t) {
      var note = [];
      if (t.duplicate) note.push("중복 의심");
      if (t.userMemo) note.push(t.userMemo);
      if (t.memo) note.push(t.memo);
      var cells = [t.date, t.time, t.provider, t.merchant, cat(t.category), t.expense, Math.round(t.amount), t.direction, t.installment, t.approval, note.join(" ")];
      lines.push(cells.map(function (v) {
        var s = v == null ? "" : String(v);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(","));
    });
    return "\uFEFF" + lines.join("\r\n");
  }

  function downloadCSV(txs, meta) {
    var blob = new Blob([toCSV(txs, meta)], { type: "text/csv;charset=utf-8" });
    triggerDownload(blob, "프롬프타택스_내역_" + todayStamp() + ".csv");
  }

  function triggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  window.LS = window.LS || {};
  window.LS.xport = {
    buildWorkbook: buildWorkbook,
    downloadXlsx: downloadXlsx,
    downloadCSV: downloadCSV,
    toCSV: toCSV,
    totals: totals,
    categoryAgg: categoryAgg,
    monthAgg: monthAgg
  };
})();
