// core/modoranu.js — 経費精算で経理から「差し戻し」になる点を、提出前に見つける。純関数・通信なし。
// ルールの根拠は docs/SOURCES.md（国税庁 インボイス Q&A 令和8年5月改訂版 ほか）。
// 登録番号の形式チェックは toroku（core/toroku.js）を使う。
(function (root) {
  "use strict";

  var Toroku = (typeof module !== "undefined" && module.exports) ? require("./toroku.js") : root.Toroku;

  var LEVEL_RANK = { info: 0, check: 1, back: 2 };
  var STATUS_LABEL = { ok: "OK", check: "要確認", back: "差し戻し" };

  // 免税事業者等（登録番号のない相手）からの仕入れで控除できる割合。
  // 国税庁「インボイス制度に関する令和8年度税制改正について」（令和8年4月）と Q&A 問113。
  var TRANSITION = [
    { from: "2023-10-01", to: "2026-09-30", rate: 80 },
    { from: "2026-10-01", to: "2028-09-30", rate: 70 },
    { from: "2028-10-01", to: "2030-09-30", rate: 50 },
    { from: "2030-10-01", to: "2031-09-30", rate: 30 }
  ];
  var INVOICE_START = "2023-10-01";
  var SMALL_FROM = "2023-10-01", SMALL_TO = "2029-09-30"; // 少額特例（Q&A 問111）

  var KINDS = {
    invoice: "適格請求書（請求書・納品書など）",
    simple: "適格簡易請求書（レシート・領収書）",
    transit: "公共交通機関（電車・バス・船）",
    vending: "自動販売機・自動サービス機",
    travel: "出張旅費・宿泊費・日当（社内規程で支給）"
  };

  function nfkc(s) { return String(s == null ? "" : s).normalize("NFKC"); }
  function blank(v) { return v == null || nfkc(v).trim() === ""; }

  // "2026/11/3" "2026-11-03" "2026年11月3日" "R8.11.3" "令和8年11月3日" → "2026-11-03"
  function parseDate(v) {
    var s = nfkc(v).trim();
    if (!s) return null;
    var m = /^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?$/.exec(s);
    var y, mo, d;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else {
      m = /^(?:R|令和)\s*(\d{1,2}|元)[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?$/i.exec(s);
      if (!m) return null;
      y = 2018 + (m[1] === "元" ? 1 : +m[1]); mo = +m[2]; d = +m[3];
    }
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return y + "-" + pad(mo) + "-" + pad(d);
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }

  // "12,800円" "¥12800" "１２８００" → 12800。空なら null、読めなければ NaN。
  function parseYen(v) {
    if (v == null) return null;
    if (typeof v === "number") return v;
    var s = nfkc(v).replace(/[,，\s円¥￥]/g, "");
    if (s === "") return null;
    return /^-?\d+$/.test(s) ? parseInt(s, 10) : NaN;
  }
  function yen(n) { return Number(n).toLocaleString("ja-JP") + "円"; }

  function parseBool(v) {
    if (typeof v === "boolean") return v;
    var s = nfkc(v).trim().toLowerCase();
    return /^(あり|有|○|〇|◯|はい|yes|y|true|1|済)$/.test(s);
  }

  function parseKind(v) {
    var s = nfkc(v).trim();
    if (!s) return "invoice";
    if (KINDS[s]) return s;
    if (/(交通|電車|鉄道|バス|地下鉄|新幹線|フェリー|船)/.test(s)) return "transit";
    if (/(自販機|自動販売機|自動サービス|券売機|コインロッカー)/.test(s)) return "vending";
    if (/(出張旅費|日当|宿泊手当|旅費規程|通勤手当)/.test(s)) return "travel";
    if (/(レシート|領収|簡易|タクシー|飲食|小売|駐車場)/.test(s)) return "simple";
    return "invoice";
  }

  // 登録番号のない相手からの仕入れについて、取引日で決まる控除割合。
  function transitionalRate(date) {
    if (!date || date < INVOICE_START) return null;
    for (var i = 0; i < TRANSITION.length; i++) {
      var p = TRANSITION[i];
      if (date >= p.from && date <= p.to) return { rate: p.rate, from: p.from, to: p.to };
    }
    return { rate: 0, from: "2031-10-01", to: "" };
  }

  // 税率ごとの合計から消費税額等の範囲（端数処理は任意: 切捨て〜切上げ）。Q&A 問57。
  function taxRange(total, rate, basis) {
    var num = total * rate, den = basis === "税抜" ? 100 : 100 + rate;
    return { floor: Math.floor(num / den), ceil: Math.ceil(num / den) };
  }

  // 1 件を判定する。
  // item: { kind, issuer, regNo, date, recipient, description, amount,
  //         r10Total, r10Tax, r8Total, r8Tax, basis("税込"|"税抜"), rateShown, reducedMarked, submitDate }
  // opts: { today, smallAmountEligible, submitLimitDays }
  function check(item, opts) {
    item = item || {};
    opts = opts || {};
    var today = parseDate(opts.today) || new Date().toISOString().slice(0, 10);
    var findings = [];
    function add(level, msg, basis) { findings.push({ level: level, msg: msg, basis: basis || "" }); }

    var kind = parseKind(item.kind);
    var date = parseDate(item.date);
    var amount = parseYen(item.amount);
    var basis = nfkc(item.basis).indexOf("抜") >= 0 ? "税抜" : "税込";
    var rates = [
      { rate: 10, total: parseYen(item.r10Total), tax: parseYen(item.r10Tax) },
      { rate: 8, total: parseYen(item.r8Total), tax: parseYen(item.r8Tax) }
    ];

    // --- 取引日・金額（どの種類でも必要） ---
    if (blank(item.date)) add("back", "取引日がありません", "消法57の4①二");
    else if (!date) add("back", "取引日「" + nfkc(item.date).trim() + "」が日付として読めません（存在しない日付の可能性）", "");
    else if (date > today) add("back", "取引日 " + date + " が未来の日付です（基準日 " + today + "）", "");

    if (amount === null) add("back", "支払額がありません", "");
    else if (isNaN(amount)) add("back", "支払額「" + nfkc(item.amount).trim() + "」が金額として読めません", "");
    else if (amount <= 0) add("back", "支払額が 0 円以下です", "");

    var amountOk = typeof amount === "number" && !isNaN(amount) && amount > 0;

    // 社内の提出期限
    var limit = Number(opts.submitLimitDays);
    if (date && limit > 0) {
      var sub = parseDate(item.submitDate) || today;
      var lag = daysBetween(date, sub);
      if (lag > limit) add("check", "取引日から " + lag + " 日たっています（社内の提出期限 " + limit + " 日）", "社内規程");
    }

    // --- 帳簿のみの保存で足りる取引（請求書のチェックをしない） ---
    var bookOnly = null;
    if (kind === "travel") {
      bookOnly = "従業員に支給する通常必要と認められる出張旅費等は、帳簿のみの保存で仕入税額控除ができます。社内の旅費規程の範囲内かを確認してください";
      add("info", bookOnly, "Q&A 問104⑩");
    } else if ((kind === "transit" || kind === "vending") && amountOk) {
      var what = kind === "transit" ? "公共交通機関の運賃" : "自動販売機・自動サービス機";
      if (amount < 30000) {
        bookOnly = what + "で 3 万円未満なので、請求書は不要です（帳簿に特例の対象である旨などを記載）";
        add("info", bookOnly, kind === "transit" ? "Q&A 問104①・問110" : "Q&A 問104⑧・問110");
      } else {
        add("check", what + "でも 3 万円以上は請求書（適格簡易請求書）の保存が必要です。3 万円は 1 回の取引の税込金額で判定します（切符 1 枚ごとではない）", "Q&A 問43・問105");
      }
    }
    if (!bookOnly && opts.smallAmountEligible && amountOk && amount < 10000 && date && date >= SMALL_FROM && date <= SMALL_TO) {
      bookOnly = "少額特例（1 万円未満）の対象なので、請求書がなくても帳簿のみで控除できます。1 万円は 1 回の取引の税込金額で判定します";
      add("info", bookOnly, "Q&A 問111・問112");
    }
    if (!bookOnly && date && date < INVOICE_START) {
      bookOnly = "インボイス制度（2023-10-01）より前の取引です。区分記載請求書の要件で確認してください";
      add("info", bookOnly, "");
    }

    if (!bookOnly) checkInvoice();

    function checkInvoice() {
      var simpleOk = kind === "simple" || kind === "transit" || kind === "vending";

      if (blank(item.issuer)) add("back", "発行者（取引先）の名前がありません", "消法57の4①一");

      if (blank(item.regNo)) {
        var tr = transitionalRate(date);
        var msg = "登録番号がありません。適格請求書ではないので、消費税の仕入税額控除は全額にはなりません";
        if (tr) msg += tr.rate > 0
          ? "（取引日 " + date + " は経過措置で " + tr.rate + "% 控除。期間 " + tr.from + "〜" + tr.to + "）"
          : "（取引日 " + date + " は経過措置の期間外で 0%）";
        msg += "。請求書に番号の書き漏れがないか確認してください";
        add("check", msg, "消法57の4①一・Q&A 問113・令和8年度改正");
      } else {
        var t = Toroku.check({ name: item.issuer, regNo: item.regNo });
        if (t.status === "error") add("back", "登録番号: " + t.reasons.join(" / "), "国税庁 チェックデジットの計算");
        else if (t.status === "warn") add("check", "登録番号: " + t.reasons.join(" / "), "");
      }

      if (blank(item.description)) add("back", "取引内容（品名・サービス名）がありません", "消法57の4①三");

      var present = rates.filter(function (r) { return r.total !== null; });
      rates.forEach(function (r) {
        if (r.total !== null && isNaN(r.total)) add("back", r.rate + "% 対象の金額が数字として読めません", "");
        if (r.tax !== null && isNaN(r.tax)) add("back", r.rate + "% の消費税額が数字として読めません", "");
      });
      present = present.filter(function (r) { return !isNaN(r.total); });

      if (!present.length) {
        add("back", "税率ごとの合計金額（10% 対象・8% 対象）がありません", "消法57の4①四");
        return;
      }

      var r8 = rates[1];
      if (r8.total !== null && !isNaN(r8.total) && r8.total > 0 && !parseBool(item.reducedMarked)) {
        add("back", "8% 対象があるのに「軽減税率の対象である旨」（※印など）がありません", "消法57の4①三");
      }

      present.forEach(function (r) {
        var hasTax = r.tax !== null && !isNaN(r.tax);
        if (!hasTax) {
          if (simpleOk) {
            if (!parseBool(item.rateShown)) add("back", r.rate + "% 対象について、消費税額も適用税率も書かれていません（レシートはどちらか一方が必要）", "消法57の4②五・Q&A 問58");
          } else {
            add("back", r.rate + "% 対象の消費税額がありません（請求書は税率ごとの消費税額が必要。レシート・領収書なら種類を「レシート」に）", "消法57の4①五");
          }
          return;
        }
        var rg = taxRange(r.total, r.rate, basis);
        if (r.tax < rg.floor || r.tax > rg.ceil) {
          var exp = rg.floor === rg.ceil ? yen(rg.floor) : yen(rg.floor) + "（切捨て）〜" + yen(rg.ceil) + "（切上げ）";
          var hint = Math.abs(r.tax - rg.floor) <= 5 && Math.abs(r.tax - rg.ceil) <= 5
            ? "。差が数円なので、品目ごとに端数処理して足した可能性があります（1 枚の請求書につき税率ごとに 1 回の端数処理が必要）"
            : "。税込・税抜の取り違えか、転記の誤りの可能性があります";
          add("back", r.rate + "% の消費税額 " + yen(r.tax) + " が、" + basis + "合計 " + yen(r.total) + " から計算した " + exp + " と合いません" + hint, "Q&A 問57（消令70の10）");
        }
      });

      if (kind === "invoice" && blank(item.recipient)) {
        add("back", "宛名（自社名）がありません。小売・飲食・タクシーなどのレシートなら不要なので、種類を「レシート」に", "消法57の4①六・Q&A 問24");
      }

      if (amountOk && present.every(function (r) { return basis === "税込" || (r.tax !== null && !isNaN(r.tax)); })) {
        var sum = present.reduce(function (s, r) { return s + r.total + (basis === "税抜" ? r.tax : 0); }, 0);
        if (sum !== amount) add("check", "支払額 " + yen(amount) + " と、税率ごとの合計（" + basis + (basis === "税抜" ? "＋消費税" : "") + "）" + yen(sum) + " が合いません（差 " + yen(amount - sum) + "）", "");
      }
    }

    var status = "ok";
    findings.forEach(function (f) {
      if (f.level === "back") status = "back";
      else if (f.level === "check" && status === "ok") status = "check";
    });
    findings.sort(function (a, b) { return LEVEL_RANK[b.level] - LEVEL_RANK[a.level]; });
    return { kind: kind, kindLabel: KINDS[kind], date: date, amount: amountOk ? amount : null, status: status, label: STATUS_LABEL[status], findings: findings };
  }

  function issuerKey(s) { return nfkc(s).replace(/\s/g, "").replace(/(株式会社|\(株\)|有限会社|\(有\))/g, "").toLowerCase(); }

  // まとめて判定し、同じ取引先・同じ日・同じ金額の 2 件目以降を「二重申請の可能性」にする。
  function checkAll(items, opts) {
    var results = items.map(function (it, i) {
      var r = check(it, opts);
      r.line = it.line || i + 1;
      r.item = it;
      return r;
    });
    var seen = {};
    results.forEach(function (r) {
      if (!r.date || r.amount == null || blank(r.item.issuer)) return;
      var k = issuerKey(r.item.issuer) + "|" + r.date + "|" + r.amount;
      if (seen[k] != null) {
        r.findings.unshift({ level: "back", msg: "二重申請の可能性: " + seen[k] + " 行目と同じ取引先・日付・金額です", basis: "" });
        r.status = "back"; r.label = STATUS_LABEL.back;
      } else seen[k] = r.line;
    });
    var summary = { total: results.length, ok: 0, check: 0, back: 0 };
    results.forEach(function (r) { summary[r.status]++; });
    return { results: results, summary: summary };
  }

  // ---- 貼り付け・CSV の読み取り ----
  var COLS = [
    ["kind", /^(種類|区分|証憑|書類)/],
    ["regNo", /(登録番号|インボイス|T番号)/i],
    ["issuer", /(取引先|発行者|支払先|店名|相手先|仕入先)/],
    ["date", /(取引日|日付|利用日|購入日|年月日)/],
    ["submitDate", /(申請日|提出日)/],
    ["recipient", /(宛名|受領者)/],
    ["description", /(内容|摘要|品名|用途|明細)/],
    ["r10Tax", /10\s*%.*(税額|消費税)/],
    ["r8Tax", /8\s*%.*(税額|消費税)/],
    ["r10Total", /10\s*%/],
    ["r8Total", /8\s*%/],
    ["amount", /(支払額|金額|合計|精算額)/],
    ["basis", /(税込.*税抜|税抜.*税込|価格の種類|表示)/],
    ["rateShown", /(税率の記載|税率表示|適用税率)/],
    ["reducedMarked", /(軽減)/]
  ];

  function splitLine(line, sep) {
    var out = [], cur = "", q = false;
    for (var i = 0; i < line.length; i++) {
      var c = line.charAt(i);
      if (q) {
        if (c === '"') { if (line.charAt(i + 1) === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === sep) { out.push(cur); cur = ""; }
      else cur += c;
    }
    out.push(cur);
    return out;
  }

  // 1 行目は見出し（列名）。列の順番は自由。
  function parseTable(text) {
    var lines = String(text || "").replace(/^﻿/, "").split(/\r\n|\r|\n/).filter(function (l) { return l.trim() !== ""; });
    if (!lines.length) return { rows: [], unknown: [], missing: [] };
    var sep = lines[0].indexOf("\t") >= 0 ? "\t" : ",";
    var head = splitLine(lines[0], sep).map(function (c) { return nfkc(c).trim(); });
    var map = {}, unknown = [];
    head.forEach(function (h, i) {
      for (var j = 0; j < COLS.length; j++) {
        var key = COLS[j][0];
        if (map[key] == null && COLS[j][1].test(h)) { map[key] = i; return; }
      }
      if (h) unknown.push(h);
    });
    var missing = ["issuer", "date", "amount"].filter(function (k) { return map[k] == null; });
    var rows = lines.slice(1).map(function (l, n) {
      var c = splitLine(l, sep).map(function (x) { return x.trim(); });
      var row = { line: n + 2 };
      Object.keys(map).forEach(function (k) { row[k] = c[map[k]] == null ? "" : c[map[k]]; });
      return row;
    });
    return { rows: rows, unknown: unknown, missing: missing };
  }

  function csvCell(v) {
    var s = String(v == null ? "" : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // 表計算ソフトでの数式実行を防ぐ
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(results) {
    var lines = [["行", "取引先", "取引日", "支払額", "種類", "判定", "指摘", "根拠"].map(csvCell).join(",")];
    results.forEach(function (r) {
      lines.push([r.line, r.item.issuer, r.date || r.item.date, r.amount == null ? r.item.amount : r.amount, r.kindLabel, r.label,
        r.findings.map(function (f) { return "[" + STATUS_LABEL[f.level === "info" ? "ok" : f.level].replace("OK", "メモ") + "] " + f.msg; }).join(" / "),
        r.findings.map(function (f) { return f.basis; }).filter(Boolean).join(" / ")].map(csvCell).join(","));
    });
    return lines.join("\r\n") + "\r\n";
  }

  var SAMPLE = [
    "種類,取引先,登録番号,取引日,宛名,内容,支払額,10%対象,10%税額,8%対象,8%税額,税込/税抜,税率の記載,軽減の表示",
    "請求書,株式会社サンプル商事,T8700110005901,2026-11-04,自社株式会社,会議用備品,11000,11000,1000,,,税込,あり,",
    "請求書,株式会社サンプル商事,T8700110005901,2026-11-04,自社株式会社,会議用備品,11000,11000,1000,,,税込,あり,",
    "請求書,合同会社ダミー企画,T8700110005902,2026-11-10,自社株式会社,資料作成,55000,55000,5000,,,税込,あり,",
    "レシート,架空カフェ,T8700110005901,2026-11-12,,打合せ飲食,1650,1100,100,550,40,税込,あり,",
    "レシート,架空ストア,T8700110005901,2026-11-15,,菓子・文具,3240,2160,200,1080,80,税込,あり,あり",
    "請求書,テスト工房,,2026-11-18,自社株式会社,デザイン修正,33000,33000,3000,,,税込,あり,",
    "電車,架空鉄道,,2026-11-20,,客先訪問の運賃,980,,,,,税込,,",
    "電車,架空鉄道,,2026-11-21,,新幹線 4人分,52000,52000,,,,税込,あり,",
    "請求書,株式会社サンプル商事,T8700110005901,2026-11-25,,保守費用,22000,20000,2000,,,税抜,あり,"
  ].join("\n");

  var api = {
    KINDS: KINDS, TRANSITION: TRANSITION, SAMPLE: SAMPLE, STATUS_LABEL: STATUS_LABEL,
    parseDate: parseDate, parseYen: parseYen, parseKind: parseKind,
    transitionalRate: transitionalRate, taxRange: taxRange,
    check: check, checkAll: checkAll, parseTable: parseTable, toCSV: toCSV
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Modoranu = api;
})(this);
