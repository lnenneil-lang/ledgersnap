/* =========================================================================
   프롬프타 택스 — 파일 파서
   CSV(UTF-8/EUC-KR 자동 판별) · XLSX/XLS · 텍스트형 PDF · 붙여넣기 텍스트를
   모두 같은 형태({ headers, rows, mapping })로 바꿉니다.
   외부 전송은 없습니다. FileReader/ArrayBuffer → 브라우저 메모리 안에서 끝.
   ========================================================================= */
(function () {
  "use strict";

  /* ---------------- 필드 사전 ---------------- */
  var FIELDS = {
    date: ["이용일시", "거래일시", "승인일시", "사용일시", "이용일자", "거래일자", "승인일자", "사용일자", "매출일자", "이용일", "승인일", "매출일", "거래일", "사용일", "일자", "날짜", "거래년월일", "date"],
    merchant: ["가맹점명", "가맹점", "이용가맹점", "사용처", "이용처", "거래내용", "거래상대", "받는분", "수취인", "적요", "내용", "상호명", "상호", "merchant", "description"],
    deposit: ["입금금액", "입금액", "입금", "deposit"],
    amount: ["이용금액", "승인금액", "결제금액", "청구금액", "사용금액", "거래금액", "출금금액", "출금액", "지출금액", "승인액", "금액", "amount", "withdrawal"],
    direction: ["거래구분", "입출금구분", "입출구분", "거래종류", "구분", "유형", "type"],
    category: ["업종명", "업종", "카테고리", "분류"],
    installment: ["할부개월수", "할부개월", "할부기간", "할부"],
    approval: ["승인번호", "거래번호", "승인no", "승인넘버", "참조번호", "거래일련번호"],
    card: ["카드번호", "카드종류", "카드명", "결제수단", "카드"],
    memo: ["비고", "메모", "참고", "note", "remark"],
    balance: ["잔액", "balance"]
  };

  /* 매칭 순서: 입금을 금액보다 먼저 잡아야 '입금액'을 놓치지 않는다. */
  var FIELD_ORDER = ["date", "merchant", "deposit", "amount", "direction", "category", "installment", "approval", "card", "memo", "balance"];

  var FIELD_LABELS = {
    date: "날짜", merchant: "가맹점/적요", amount: "금액", deposit: "입금액",
    direction: "거래구분", category: "업종", installment: "할부", approval: "승인번호",
    card: "카드", memo: "비고", balance: "잔액"
  };

  function normHeader(s) {
    return String(s == null ? "" : s).toLowerCase().replace(/[\s\-_()\/.,:*#]/g, "");
  }

  /** 헤더 셀 하나가 어떤 필드에 가장 잘 맞는지 */
  function matchField(cell) {
    var h = normHeader(cell);
    if (!h) return null;
    var best = null;
    Object.keys(FIELDS).forEach(function (field) {
      FIELDS[field].forEach(function (syn) {
        var s = normHeader(syn);
        if (!s) return;
        var score = 0;
        if (h === s) score = 1000 + s.length;
        else if (h.indexOf(s) === 0) score = 600 + s.length;
        else if (h.indexOf(s) !== -1 && s.length >= 2) score = 400 + s.length;
        if (score && (!best || score > best.score)) best = { field: field, score: score, syn: syn };
      });
    });
    return best;
  }

  /* ---------------- 인코딩 ---------------- */
  function decodeBytes(buffer) {
    var u8 = new Uint8Array(buffer);
    if (u8.length >= 3 && u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) {
      return { text: new TextDecoder("utf-8").decode(u8.subarray(3)), encoding: "UTF-8 (BOM)" };
    }
    if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) {
      return { text: new TextDecoder("utf-16le").decode(u8.subarray(2)), encoding: "UTF-16LE" };
    }
    if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
      return { text: new TextDecoder("utf-16be").decode(u8.subarray(2)), encoding: "UTF-16BE" };
    }
    try {
      return { text: new TextDecoder("utf-8", { fatal: true }).decode(u8), encoding: "UTF-8" };
    } catch (e) {
      try {
        return { text: new TextDecoder("euc-kr", { fatal: true }).decode(u8), encoding: "EUC-KR/CP949" };
      } catch (e2) {
        return { text: new TextDecoder("euc-kr").decode(u8), encoding: "EUC-KR (추정)" };
      }
    }
  }

  /* ---------------- 구분자 · CSV ---------------- */
  function detectDelimiter(text) {
    var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); }).slice(0, 6);
    var cands = [",", "\t", ";", "|"];
    var best = { d: ",", n: 0 };
    cands.forEach(function (d) {
      var n = 0;
      lines.forEach(function (l) { n += l.split(d).length - 1; });
      if (n > best.n) best = { d: d, n: n };
    });
    return best.n ? best.d : ",";
  }

  function parseDelimited(text, delim) {
    var rows = [], row = [], field = "", inQuotes = false;
    text = text.replace(/^\uFEFF/, "");
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += ch;
      } else if (ch === '"' && field === "") {
        inQuotes = true;
      } else if (ch === delim) {
        row.push(field); field = "";
      } else if (ch === "\n") {
        row.push(field); rows.push(row); row = []; field = "";
      } else if (ch !== "\r") {
        field += ch;
      }
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows.map(function (r) {
      return r.map(function (c) { return typeof c === "string" ? c.trim() : c; });
    });
  }

  /* ---------------- 머리글 찾기 ---------------- */
  function findHeaderRow(matrix) {
    var upto = Math.min(matrix.length, 25), best = { idx: -1, score: 0 };
    for (var i = 0; i < upto; i++) {
      var row = matrix[i] || [];
      var cells = row.filter(function (c) { return c != null && String(c).trim() !== ""; });
      if (cells.length < 2) continue;
      var score = 0, hit = {};
      cells.forEach(function (c) {
        var f = matchField(c);
        if (f && !hit[f.field]) { hit[f.field] = true; score += (f.score >= 1000 ? 3 : 2); }
      });
      if (score > best.score) best = { idx: i, score: score };
    }
    if (best.score >= 4) return { index: best.idx, confident: true };
    if (best.score >= 2) return { index: best.idx, confident: false };
    return { index: -1, confident: false };
  }

  function detectMapping(headers) {
    var mapping = {}, used = {};
    FIELD_ORDER.forEach(function (field) {
      var best = null;
      (headers || []).forEach(function (h, idx) {
        if (used[idx]) return;
        var m = matchField(h);
        if (m && m.field === field && (!best || m.score > best.score)) best = { idx: idx, score: m.score };
      });
      if (best && best.score >= 400) {
        mapping[field] = best.idx;
        used[best.idx] = true;
      }
    });
    return mapping;
  }

  /* ---------------- 금액 · 날짜 ---------------- */
  function parseAmount(raw) {
    if (raw == null) return null;
    if (typeof raw === "number") return isFinite(raw) ? Math.round(raw) : null;
    if (raw instanceof Date) return null;
    var s = String(raw).trim();
    if (!s || s === "-" || s === "--" || s === "0") return s === "0" ? 0 : null;
    var negative = /^\(.*\)$/.test(s) || s.indexOf("-") !== -1;
    var digits = s.replace(/[^\d.]/g, "");
    if (!digits) return null;
    var n = parseFloat(digits);
    if (!isFinite(n)) return null;
    return Math.round(negative ? -n : n);
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  function parseDate(raw) {
    if (raw == null) return null;
    if (raw instanceof Date && !isNaN(raw)) {
      return { date: raw.getFullYear() + "-" + pad(raw.getMonth() + 1) + "-" + pad(raw.getDate()), time: null };
    }
    var s = String(raw).trim();
    if (!s) return null;
    var time = null;
    var tm = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?/);
    if (tm) time = pad(+tm[1]) + ":" + tm[2];

    s = s.replace(/\([^)]*\)/g, " ").replace(/[일]/g, " ").replace(/년/g, ".").replace(/월/g, ".").trim();
    var m = s.match(/(\d{4})[.\-\/\s]\s*(\d{1,2})[.\-\/\s]\s*(\d{1,2})/);
    if (m) return { date: m[1] + "-" + pad(+m[2]) + "-" + pad(+m[3]), time: time };
    m = s.match(/^(\d{4})(\d{2})(\d{2})/);
    if (m) return { date: m[1] + "-" + pad(+m[2]) + "-" + pad(+m[3]), time: time };
    m = s.match(/^(\d{2})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/);
    if (m) return { date: (2000 + +m[1]) + "-" + pad(+m[2]) + "-" + pad(+m[3]), time: time };
    m = s.match(/^(\d{1,2})[.\-\/](\d{1,2})/);
    if (m) return { date: new Date().getFullYear() + "-" + pad(+m[1]) + "-" + pad(+m[2]), time: time, missingYear: true };
    return null;
  }

  function parseTime(raw) {
    if (raw == null) return null;
    var s = String(raw).trim();
    if (raw instanceof Date) return pad(raw.getHours()) + ":" + pad(raw.getMinutes());
    var m = s.match(/(\d{1,2}):(\d{2})/);
    if (m) return pad(+m[1]) + ":" + m[2];
    m = s.match(/^(\d{2})(\d{2})$/);
    if (m && +m[1] < 24) return m[1] + ":" + m[2];
    return null;
  }

  function cleanMerchant(raw) {
    if (raw == null) return "";
    return String(raw)
      .replace(/\s+/g, " ")
      .replace(/^[\s\-|/,]+|[\s\-|/,]+$/g, "")
      .trim();
  }

  var TOTAL_RE = /^(합\s*계|총\s*계|소\s*계|누\s*계|총\s*사용|총\s*지출|합산|계\s*$)/;

  /* ---------------- 금융사 인식 ---------------- */
  var PROVIDERS = [
    { name: "신한카드", keys: ["신한카드", "신한카드사"] },
    { name: "삼성카드", keys: ["삼성카드"] },
    { name: "현대카드", keys: ["현대카드"] },
    { name: "KB국민카드", keys: ["kb국민카드", "국민카드", "kb카드"] },
    { name: "하나카드", keys: ["하나카드"] },
    { name: "롯데카드", keys: ["롯데카드"] },
    { name: "우리카드", keys: ["우리카드"] },
    { name: "NH농협카드", keys: ["nh농협카드", "농협카드", "nh카드"] },
    { name: "비씨카드", keys: ["비씨카드", "bc카드"] },
    { name: "카카오뱅크", keys: ["카카오뱅크", "kakaobank"] },
    { name: "토스뱅크", keys: ["토스뱅크", "tossbank"] },
    { name: "케이뱅크", keys: ["케이뱅크", "kbank"] },
    { name: "국민은행", keys: ["kb국민은행", "국민은행"] },
    { name: "신한은행", keys: ["신한은행"] },
    { name: "우리은행", keys: ["우리은행"] },
    { name: "하나은행", keys: ["하나은행", "keb하나은행"] },
    { name: "NH농협은행", keys: ["nh농협은행", "농협은행"] },
    { name: "IBK기업은행", keys: ["기업은행", "ibk"] },
    { name: "카카오페이", keys: ["카카오페이", "kakaopay"] },
    { name: "네이버페이", keys: ["네이버페이", "naverpay"] }
  ];

  function detectProvider(filename, sampleText) {
    var name = String(filename || "").toLowerCase();
    var hay = String(sampleText || "").toLowerCase();
    var i, j, p;
    // 1) 파일 이름이 가장 확실한 단서
    for (i = 0; i < PROVIDERS.length; i++) {
      p = PROVIDERS[i];
      for (j = 0; j < p.keys.length; j++) {
        if (name.indexOf(p.keys[j].toLowerCase()) !== -1) return p.name;
      }
    }
    // 2) 문서 본문(머리말)에서 확인
    for (i = 0; i < PROVIDERS.length; i++) {
      p = PROVIDERS[i];
      for (j = 0; j < p.keys.length; j++) {
        if (hay.indexOf(p.keys[j].toLowerCase()) !== -1) return p.name;
      }
    }
    return null;
  }

  /* ---------------- 행렬 → 거래 ---------------- */
  function matrixToTransactions(matrix, headerIdx, mapping, provider, filename, sourceLabel) {
    var headers = (matrix[headerIdx] || []).map(function (h) { return h == null ? "" : String(h).trim(); });
    var txs = [], skipped = 0, totalRows = 0;

    for (var i = headerIdx + 1; i < matrix.length; i++) {
      var row = matrix[i] || [];
      var joined = row.join(" ").trim();
      if (!joined) continue;
      totalRows++;

      var firstText = String(row[0] == null ? "" : row[0]);
      var merchantRaw = mapping.merchant >= 0 ? row[mapping.merchant] : "";
      if (TOTAL_RE.test(firstText.trim()) || TOTAL_RE.test(String(merchantRaw).trim())) { skipped++; continue; }

      var dateCell = mapping.date >= 0 ? row[mapping.date] : null;
      var parsedDate = parseDate(dateCell);
      var timeCell = null;
      if (mapping.date >= 0) timeCell = parseTime(dateCell);
      if (!timeCell && mapping.date >= 0) timeCell = parseTime(row[mapping.date]);

      var amount = mapping.amount >= 0 ? parseAmount(row[mapping.amount]) : null;
      var deposit = mapping.deposit >= 0 ? parseAmount(row[mapping.deposit]) : null;

      if (!parsedDate && amount == null && deposit == null) { skipped++; continue; }

      var direction = "지출";
      var dirCell = mapping.direction >= 0 ? String(row[mapping.direction] || "") : "";
      var amt = amount;
      if (deposit != null && deposit > 0 && (amount == null || amount === 0)) {
        direction = "입금";
        amt = deposit;
      } else if (/취소|환불|승인취소/.test(dirCell)) {
        direction = "취소";
      } else if (/입금|매출|수입/.test(dirCell)) {
        direction = "입금";
      } else if (/출금|승인|결제|지출/.test(dirCell)) {
        direction = "지출";
      }
      if (amt == null && deposit != null) { amt = deposit; }
      if (amt == null) { skipped++; continue; }
      if (amt < 0) { direction = "취소"; }
      if (amt === 0) { skipped++; continue; }

      var merchant = cleanMerchant(merchantRaw);
      if (!merchant) merchant = cleanMerchant(mapping.memo >= 0 ? row[mapping.memo] : "") || "이름 없는 거래";

      txs.push({
        date: parsedDate ? parsedDate.date : "",
        time: parsedDate && parsedDate.time ? parsedDate.time : (timeCell || ""),
        merchant: merchant,
        amount: amt,
        direction: direction,
        installment: mapping.installment >= 0 ? String(row[mapping.installment] || "").trim() : "",
        approval: mapping.approval >= 0 ? String(row[mapping.approval] || "").trim() : "",
        card: mapping.card >= 0 ? String(row[mapping.card] || "").trim() : "",
        memo: mapping.memo >= 0 ? String(row[mapping.memo] || "").trim() : "",
        provider: provider || sourceLabel || "직접 입력",
        source: filename || "붙여넣기",
        originalCategory: mapping.category >= 0 ? String(row[mapping.category] || "").trim() : ""
      });
    }

    return { txs: txs, skipped: skipped, totalRows: totalRows, headers: headers };
  }

  /* ---------------- 공통 마무리 ---------------- */
  function finalize(matrix, opts) {
    var head = findHeaderRow(matrix);
    var warnings = [];
    var headerIdx = head.index;

    if (headerIdx === -1) {
      // 머리글을 못 찾으면 첫 번째 '값이 두 개 이상인 행'을 머리글로 사용
      for (var i = 0; i < Math.min(matrix.length, 10); i++) {
        var cells = (matrix[i] || []).filter(function (c) { return c != null && String(c).trim() !== ""; });
        if (cells.length >= 2) { headerIdx = i; break; }
      }
      if (headerIdx === -1) throw new Error("표 형태의 데이터를 찾지 못했습니다.");
      warnings.push("머리글을 자동으로 찾지 못해 " + (headerIdx + 1) + "번째 행을 머리글로 사용했습니다. 열 매핑을 확인해 주세요.");
    } else if (!head.confident) {
      warnings.push("머리글 인식 신뢰도가 낮습니다. 열 매핑을 확인해 주세요.");
    }

    var headers = (matrix[headerIdx] || []).map(function (h) { return h == null ? "" : String(h).trim(); });
    var mapping = detectMapping(headers);

    var needs = [];
    if (mapping.date === undefined) needs.push("날짜");
    if (mapping.merchant === undefined) needs.push("가맹점/적요");
    if (mapping.amount === undefined && mapping.deposit === undefined) needs.push("금액(또는 입금액)");
    if (needs.length) warnings.push(needs.join(", ") + " 열을 자동으로 찾지 못했습니다. 아래에서 직접 지정해 주세요.");

    mapping = fillMapping(mapping, headers);

    var provider = opts.provider || detectProvider(opts.filename, matrix.slice(0, 12).map(function (r) { return (r || []).join(" "); }).join(" "));
    var built = matrixToTransactions(matrix, headerIdx, mapping, provider, opts.filename, opts.sourceLabel);

    if (built.skipped > 0) {
      warnings.push("합계·빈 줄 등 " + built.skipped + "개 행은 집계에서 제외했습니다.");
    }
    if (!built.txs.length) {
      warnings.push("거래 내역을 읽지 못했습니다. 아래 열 매핑에서 날짜·금액 열을 지정해 주세요.");
    }

    return {
      headers: headers,
      headerIndex: headerIdx,
      matrix: matrix,
      filename: opts.filename || "",
      mapping: mapping,
      rows: built.txs,
      provider: provider || "기타",
      warnings: warnings,
      rowCount: built.txs.length,
      encoding: opts.encoding || "",
      kind: opts.kind || "csv",
      sheetName: opts.sheetName || ""
    };
  }

  function fillMapping(mapping, headers) {
    var out = {};
    FIELD_ORDER.forEach(function (f) {
      out[f] = mapping[f] === undefined ? -1 : mapping[f];
    });
    return out;
  }

  /** 사용자가 열 매핑을 바꿨을 때 같은 표를 다시 읽는다. */
  function rebuild(parsed, mapping) {
    var m = fillMapping(mapping, parsed.headers);
    var built = matrixToTransactions(parsed.matrix, parsed.headerIndex, m, parsed.provider, parsed.filename, "직접 입력");
    return { rows: built.txs, mapping: m, rowCount: built.txs.length, skipped: built.skipped };
  }

  /* ---------------- 공개 API ---------------- */
  function parseTextBuffer(buffer, filename) {
    var dec = decodeBytes(buffer);
    var delim = detectDelimiter(dec.text);
    var matrix = parseDelimited(dec.text, delim);
    if (!matrix.length) throw new Error("파일이 비어 있습니다.");
    return finalize(matrix, {
      filename: filename,
      encoding: dec.encoding,
      kind: "csv",
      sourceLabel: "직접 입력"
    });
  }

  function parseWorkbook(buffer, filename) {
    var lib = window.XLSX_READ || window.XLSX;
    var wb = lib.read(buffer, { type: "array", cellDates: true, cellText: false, dense: false });
    var best = null;
    wb.SheetNames.forEach(function (name) {
      var matrix;
      try {
        matrix = lib.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: false });
      } catch (e) { return; }
      if (!matrix || matrix.length < 2) return;
      var head = findHeaderRow(matrix);
      var score = (head.confident ? 100 : head.index >= 0 ? 40 : 0) + Math.min(matrix.length, 500);
      if (!best || score > best.score) best = { name: name, matrix: matrix, score: score };
    });
    if (!best) throw new Error("엑셀 파일에서 표를 찾지 못했습니다.");
    var parsed = finalize(best.matrix, {
      filename: filename,
      kind: "xlsx",
      sheetName: best.name,
      encoding: "Excel",
      sourceLabel: "직접 입력"
    });
    if (wb.SheetNames.length > 1) {
      parsed.warnings.push("시트 " + wb.SheetNames.length + "개 중 '" + best.name + "' 시트를 읽었습니다.");
    }
    return parsed;
  }

  /* ---------------- PDF (텍스트형만) ---------------- */
  function parsePDF(buffer, filename) {
    if (!window.pdfjsLib) return Promise.reject(new Error("PDF 라이브러리를 불러오지 못했습니다."));
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "libs/pdf.worker.min.js";

    return window.pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise.then(function (doc) {
      var pages = [];
      for (var p = 1; p <= doc.numPages; p++) pages.push(p);
      return pages.reduce(function (chain, p) {
        return chain.then(function (acc) {
          return doc.getPage(p).then(function (page) { return page.getTextContent(); })
            .then(function (tc) { return acc.concat(extractLines(tc)); });
        });
      }, Promise.resolve([])).then(function (lines) {
        var rows = interpretPDFLines(lines);
        if (!rows.length) {
          throw new Error("PDF에서 거래 표를 찾지 못했습니다. 스캔 이미지 PDF는 지원하지 않습니다(텍스트형 PDF만 가능).");
        }
        var matrix = [["날짜", "가맹점", "금액"]].concat(rows);
        return finalize(matrix, {
          filename: filename,
          kind: "pdf",
          encoding: "PDF 텍스트",
          provider: detectProvider(filename, lines.join(" ")),
          sourceLabel: "PDF"
        });
      });
    });
  }

  function extractLines(textContent) {
    // 1) 같은 높이(y)의 텍스트 조각을 모은다. PDF는 글자 단위로 쪼개져 오는 경우가 많다.
    var rows = [];
    textContent.items.forEach(function (it) {
      if (!it.str || !it.str.trim()) return;
      var y = it.transform[5];
      var row = null;
      for (var i = 0; i < rows.length; i++) {
        if (Math.abs(rows[i].y - y) <= 2) { row = rows[i]; break; }
      }
      if (!row) { row = { y: y, parts: [] }; rows.push(row); }
      row.parts.push({ x: it.transform[4], w: it.width || 0, s: it.str });
    });

    rows.sort(function (a, b) { return b.y - a.y; });

    return rows.map(function (row) {
      var parts = row.parts.sort(function (a, b) { return a.x - b.x; });
      var text = "", prevEnd = null;
      parts.forEach(function (pt) {
        if (prevEnd != null) {
          var gap = pt.x - prevEnd;
          if (gap > 14) text += "\t";
          else if (gap > 1.2 && !/\s$/.test(text) && !/^\s/.test(pt.s)) text += " ";
        }
        text += pt.s;
        prevEnd = pt.x + (pt.w || pt.s.length * 5);
      });
      return text.replace(/[ ]{2,}/g, " ").trim();
    }).filter(function (l) { return l; });
  }

  var MONEY_RE = /(-?\d{1,3}(?:,\d{3})+|-?\d{4,})\s*원?/g;

  function interpretPDFLines(lines) {
    var out = [];
    lines.forEach(function (line) {
      var dateM = line.match(/(20\d{2}[.\-\/]\d{1,2}[.\-\/]\d{1,2}|\d{2}[.\-\/]\d{1,2}[.\-\/]\d{1,2})/);
      if (!dateM) return;
      var rest = line.replace(dateM[0], " ");
      var monies = rest.match(MONEY_RE);
      if (!monies || !monies.length) return;
      var amountText = monies[monies.length - 1];
      var amount = parseAmount(amountText);
      if (amount == null || Math.abs(amount) < 100) return; // 승인번호·할부 개월 등 제외
      var idx = rest.lastIndexOf(amountText);
      var merchant = rest.slice(0, idx).replace(/[\s|\t]+$/g, "").replace(/^[\s|\t]+/g, "").replace(/\s{2,}/g, " ").trim();
      merchant = merchant.replace(/(승인|일시불|할부)\s*\d*$/g, "").trim();
      if (!merchant || merchant.length < 2) return;
      out.push([dateM[0], merchant, amount]);
    });
    return out;
  }

  /* ---------------- 붙여넣기 ---------------- */
  function parsePastedText(text) {
    var clean = String(text || "").replace(/\r\n/g, "\n").trim();
    if (!clean) throw new Error("붙여넣은 내용이 없습니다.");
    var delim = detectDelimiter(clean);
    var matrix = parseDelimited(clean, delim);
    return finalize(matrix, {
      filename: "붙여넣은 텍스트",
      encoding: "텍스트",
      kind: "paste",
      sourceLabel: "직접 입력"
    });
  }

  window.LS = window.LS || {};
  window.LS.parse = {
    decodeBytes: decodeBytes,
    detectDelimiter: detectDelimiter,
    parseDelimited: parseDelimited,
    parseTextBuffer: parseTextBuffer,
    parseWorkbook: parseWorkbook,
    parsePDF: parsePDF,
    parsePastedText: parsePastedText,
    rebuild: rebuild,
    parseAmount: parseAmount,
    parseDate: parseDate,
    detectMapping: detectMapping,
    detectProvider: detectProvider,
    matchField: matchField,
    FIELDS: FIELDS,
    FIELD_LABELS: FIELD_LABELS,
    FIELD_ORDER: FIELD_ORDER,
    PROVIDERS: PROVIDERS,
    findHeaderRow: findHeaderRow
  };
})();
