// core/toroku.js — インボイス登録番号（T＋13桁）の形式チェック。純関数・依存なし。
// 検査用数字の式: 国税庁「チェックデジットの計算」
//   https://www.houjin-bangou.nta.go.jp/documents/checkdigit.pdf
//   12 桁の基礎番号を最下位から数え、偶数桁の和×2＋奇数桁の和 を 9 で割った余りを 9 から引く。
// 登録番号の構成: 法人番号を有する課税事業者は「T＋法人番号」、それ以外は「T＋13桁の数字」
//   （国税庁タックスアンサー No.6498）。後者の 13 桁に同じ式が使われるかは公式資料で確認できていない。
(function (root) {
  "use strict";

  var KOHYO_URL = "https://www.invoice-kohyo.nta.go.jp/regno-search/detail?selRegNo=";

  // 法人格を示す語。これを含む名前なら「法人の登録番号＝T＋法人番号」とみなせる。
  var CORP_WORDS = [
    "株式会社", "有限会社", "合同会社", "合資会社", "合名会社",
    "一般社団法人", "公益社団法人", "一般財団法人", "公益財団法人",
    "社会福祉法人", "医療法人", "学校法人", "宗教法人", "特定非営利活動法人", "NPO法人",
    "独立行政法人", "国立大学法人", "地方独立行政法人", "協同組合", "信用金庫", "相互会社",
    "弁護士法人", "税理士法人", "監査法人", "司法書士法人", "行政書士法人", "社会保険労務士法人",
    "(株)", "(有)", "(同)", "(合)", "(社)", "(財)", "(医)", "(学)", "(福)", "(特非)"
  ];

  // ハイフン・長音・ダッシュ類（NFKC 後でも残るもの）
  var DASHES = /[\-‐‑‒–—―−ーｰ⁃﹣－]/g;

  function nfkc(s) { return String(s == null ? "" : s).normalize("NFKC"); }

  // 12 桁の基礎番号から検査用数字（1〜9）を出す。
  function checkDigit(base12) {
    if (!/^\d{12}$/.test(base12)) throw new Error("基礎番号は 12 桁の数字です");
    var sum = 0;
    for (var n = 1; n <= 12; n++) {
      var d = base12.charCodeAt(12 - n) - 48; // 最下位から n 桁目
      sum += (n % 2 === 0) ? d * 2 : d;
    }
    return 9 - (sum % 9);
  }

  // 13 桁が「検査用数字＋基礎番号」の形として正しいか。
  function isValidCorporateNumber(d13) {
    return /^\d{13}$/.test(d13) && Number(d13.charAt(0)) === checkDigit(d13.slice(1));
  }

  // 名前に法人格を示す語があるか（全角括弧・㈱ なども NFKC で拾う）。
  function looksLikeCorporation(name) {
    var s = nfkc(name).replace(/\s/g, "");
    for (var i = 0; i < CORP_WORDS.length; i++) if (s.indexOf(CORP_WORDS[i]) >= 0) return true;
    return false;
  }

  // 入力を整える。どこを直したかを notes に、直せない問題を problems に入れる。
  function normalize(raw) {
    var src = String(raw == null ? "" : raw);
    var notes = [], problems = [];
    var r = { raw: src, digits: "", hadT: false, notes: notes, problems: problems };
    if (src.trim() === "") { problems.push("登録番号が空です"); return r; }

    if (nfkc(src) !== src && /[！-～　]/.test(src)) notes.push("全角の文字を半角に直しました");
    var s = nfkc(src);

    if (/^\s*[+-]?\d+(\.\d+)?[eE][+-]?\d+\s*$/.test(s)) {
      problems.push("「" + s.trim() + "」は Excel の指数表示です。桁が失われているので元の請求書から入れ直してください");
      return r;
    }

    // 前後の見出し・括弧・引用符
    var before = s;
    s = s.replace(/^\s*(適格請求書発行事業者)?(の)?(登録番号|登録No\.?|インボイス番号|インボイス登録番号)\s*[:：]?\s*/i, "");
    s = s.replace(/^[\s"'“”‘’「」『』()\[\]【】〔〕<>]+|[\s"'“”‘’「」『』()\[\]【】〔〕<>]+$/g, "");
    if (s !== before.trim()) notes.push("前後の見出し・括弧・引用符を外しました");

    if (/\s/.test(s)) { notes.push("途中の空白を取りました"); s = s.replace(/\s+/g, ""); }
    if (s.replace(DASHES, "") !== s) { notes.push("ハイフンを取りました"); s = s.replace(DASHES, ""); }

    var m = /^([Tt])?/.exec(s);
    if (m[1]) {
      r.hadT = true;
      if (m[1] === "t") notes.push("小文字の t を T と読みました");
      s = s.slice(1);
    }

    var bad = s.replace(/\d/g, "");
    if (bad) {
      var hint = "";
      if (/[OoＯ]/.test(bad)) hint += "（英字の O は数字の 0 の打ち間違いかもしれません）";
      if (/[lIi|]/.test(bad)) hint += "（英字の l / I は数字の 1 の打ち間違いかもしれません）";
      if (/^[A-SU-Za-su-z]/.test(s)) hint += "（先頭は T のはずです）";
      problems.push("数字以外の文字「" + uniq(bad.split("")).join("") + "」が混じっています" + hint);
      return r;
    }
    r.digits = s;
    if (s.length !== 13) {
      var msg = "数字が " + s.length + " 桁です（T のあとは 13 桁）";
      if (s.length === 12) {
        msg += "。1 桁抜けています";
        msg += "。12 桁が法人番号の基礎番号（会社法人等番号）なら、先頭の検査用数字 " + checkDigit(s) + " が抜けている可能性があります（推測。請求書で確認してください）";
      } else if (s.length === 14 && !r.hadT) {
        msg += "。1 桁多いか、T の代わりに数字が入っています";
      } else if (s.length > 13) {
        msg += "。数字が多すぎます";
      }
      problems.push(msg);
    }
    return r;
  }

  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }

  function diffPositions(a, b) {
    var out = [];
    for (var i = 0; i < Math.max(a.length, b.length); i++) if (a.charAt(i) !== b.charAt(i)) out.push(i + 1);
    return out;
  }

  // 法人番号（取引先マスタ側）を整える。
  function normalizeCorp(raw) {
    var s = nfkc(raw).replace(/\s+/g, "").replace(DASHES, "");
    if (s === "") return { present: false };
    if (/^[Tt]/.test(s)) s = s.slice(1);
    if (!/^\d{13}$/.test(s)) return { present: true, ok: false, digits: s, problem: "取引先マスタの法人番号「" + nfkc(raw).trim() + "」が 13 桁の数字ではありません" };
    if (!isValidCorporateNumber(s)) return { present: true, ok: false, digits: s, problem: "取引先マスタの法人番号 " + s + " 自体の検査用数字が合いません（マスタ側の誤りの可能性）" };
    return { present: true, ok: true, digits: s };
  }

  var LIMIT = "検査用数字が合っても、登録されていること・取消や失効がないことは分かりません。公表サイトで確認してください。";

  // 1 行を判定する。status: "ok" | "warn" | "error"
  // opts.strictFormat（既定 true）: 全角・空白・ハイフン・T 抜けなど表記の揺れも「要確認」にする。
  function check(row, opts) {
    row = row || {};
    opts = opts || {};
    var strict = opts.strictFormat !== false;
    var n = normalize(row.regNo);
    var reasons = [], status = "ok";
    function up(s) { if (s === "error" || (s === "warn" && status === "ok")) status = s; }

    n.problems.forEach(function (p) { reasons.push(p); up("error"); });

    var corp = normalizeCorp(row.corpNo);
    var isCorpName = looksLikeCorporation(row.name);

    if (n.digits.length === 13) {
      var cdOk = isValidCorporateNumber(n.digits);
      if (!cdOk) {
        var expect = checkDigit(n.digits.slice(1));
        var base = "先頭の検査用数字が合いません（入力 " + n.digits.charAt(0) + "、残り 12 桁から計算すると " + expect + "）。どこかの桁の打ち間違いの可能性があります";
        if (isCorpName || (corp.present && corp.ok)) {
          reasons.push(base + "。法人の登録番号は T＋法人番号なので、誤りです");
          up("error");
        } else {
          reasons.push(base + "。法人の番号なら誤りです。個人事業者・人格のない社団等の番号に同じ式が使われるかは公式資料で確認できていません");
          up("warn");
        }
      }
      if (!n.hadT) {
        reasons.push("先頭の T がありません（登録番号は T＋13 桁）");
        if (strict) up("warn");
      }
    }

    if (corp.present) {
      if (!corp.ok) { reasons.push(corp.problem); up("warn"); }
      else if (n.digits.length === 13 && n.digits !== corp.digits) {
        reasons.push("取引先マスタの法人番号 " + corp.digits + " と一致しません（違う桁: " + diffPositions(n.digits, corp.digits).join("・") + " 桁目）。法人の登録番号は T＋法人番号です");
        up("error");
      } else if (n.digits === corp.digits) {
        reasons.push("取引先マスタの法人番号と一致");
      }
    }

    if (n.notes.length) {
      n.notes.forEach(function (x) { reasons.push("表記: " + x); });
      if (strict) up("warn");
    }

    if (status === "ok" && reasons.filter(function (x) { return x.indexOf("一致") < 0; }).length === 0) {
      reasons.unshift("形式と検査用数字に問題はありません");
    }

    var normalized = n.digits.length === 13 ? "T" + n.digits : "";
    return {
      name: row.name == null ? "" : String(row.name),
      input: n.raw,
      corpInput: row.corpNo == null ? "" : String(row.corpNo),
      normalized: normalized,
      status: status,
      label: { ok: "OK", warn: "要確認", error: "誤り" }[status],
      reasons: reasons,
      url: normalized ? KOHYO_URL + n.digits : ""
    };
  }

  // ---- 貼り付けの読み取り（Excel のタブ区切り / CSV） ----
  function splitLine(line, sep) {
    if (sep === "\t") return line.split("\t");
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

  // 列: 取引先名・登録番号・（任意）法人番号。見出し行があれば列名で探す。
  function parseTable(text) {
    var lines = String(text || "").replace(/^﻿/, "").split(/\r\n|\r|\n/).filter(function (l) { return l.trim() !== ""; });
    if (!lines.length) return { rows: [], header: false };
    var sep = lines[0].indexOf("\t") >= 0 ? "\t" : ",";
    var cells = lines.map(function (l) { return splitLine(l, sep).map(function (c) { return c.trim(); }); });
    var first = cells[0], idx = { name: -1, reg: -1, corp: -1 }, header = false;
    var firstNorm = first.map(nfkc);
    if (!firstNorm.some(function (c) { return /\d{10,}/.test(c.replace(/\D/g, "")) && /\d/.test(c); })) {
      firstNorm.forEach(function (c, i) {
        if (idx.corp < 0 && /法人番号/.test(c)) idx.corp = i;
        else if (idx.reg < 0 && /(登録番号|インボイス|登録No|適格)/i.test(c)) idx.reg = i;
        else if (idx.name < 0 && /(取引先|名称|社名|会社|氏名|屋号|仕入先|得意先|name)/i.test(c)) idx.name = i;
      });
      header = idx.reg >= 0;
    }
    if (!header) {
      var w = first.length;
      if (w === 1) idx = { name: -1, reg: 0, corp: -1 };
      else idx = { name: 0, reg: 1, corp: w >= 3 ? 2 : -1 };
    }
    var body = header ? cells.slice(1) : cells;
    var startLine = header ? 2 : 1;
    return {
      header: header,
      rows: body.map(function (c, i) {
        return { line: startLine + i, name: idx.name >= 0 ? (c[idx.name] || "") : "", regNo: c[idx.reg] || "", corpNo: idx.corp >= 0 ? (c[idx.corp] || "") : "" };
      })
    };
  }

  // まとめて判定。同じ番号が別の取引先名で出てきたら要確認にする。
  function checkAll(rows, opts) {
    var results = rows.map(function (r) { var x = check(r, opts); x.line = r.line; return x; });
    var seen = {};
    results.forEach(function (x, i) { if (x.normalized) (seen[x.normalized] = seen[x.normalized] || []).push(i); });
    Object.keys(seen).forEach(function (k) {
      var list = seen[k];
      if (list.length < 2) return;
      var names = uniq(list.map(function (i) { return nfkc(results[i].name).replace(/\s/g, ""); }));
      list.forEach(function (i) {
        var others = list.filter(function (j) { return j !== i; }).map(function (j) { return results[j].line || j + 1; });
        var x = results[i];
        if (names.length > 1) {
          x.reasons.push("同じ登録番号が別の取引先名の行（" + others.join("・") + " 行目）にもあります");
          if (x.status === "ok") { x.status = "warn"; x.label = "要確認"; }
        } else {
          x.reasons.push("同じ取引先・同じ番号の行が " + others.join("・") + " 行目にもあります（重複）");
        }
      });
    });
    var summary = { total: results.length, ok: 0, warn: 0, error: 0 };
    results.forEach(function (x) { summary[x.status]++; });
    return { results: results, summary: summary };
  }

  // ---- CSV 書き出し ----
  function csvCell(v) {
    var s = String(v == null ? "" : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // 表計算ソフトでの数式実行を防ぐ
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(results) {
    var head = ["行", "取引先名", "入力された登録番号", "整えた登録番号", "入力された法人番号", "判定", "理由", "公表サイトで確認"];
    var lines = [head.map(csvCell).join(",")];
    results.forEach(function (x, i) {
      lines.push([x.line || i + 1, x.name, x.input, x.normalized, x.corpInput, x.label, x.reasons.join(" / "), x.url].map(csvCell).join(","));
    });
    return lines.join("\r\n") + "\r\n";
  }

  // Shift_JIS への変換。TextDecoder("shift_jis") から逆引き表を作る（通信なし）。
  // 表にない文字（一部の環境依存文字・絵文字など）は「?」にし、その数を返す。
  var sjisTable = null;
  function buildSjisTable(TD) {
    var dec = new TD("shift_jis"), map = {};
    var buf = new Uint8Array(2);
    for (var hi = 0x81; hi <= 0xFC; hi++) {
      if (hi > 0x9F && hi < 0xE0) continue;
      for (var lo = 0x40; lo <= 0xFC; lo++) {
        if (lo === 0x7F) continue;
        buf[0] = hi; buf[1] = lo;
        var ch = dec.decode(buf);
        if (ch.length === 1 && ch !== "�" && !(ch in map)) map[ch] = (hi << 8) | lo;
      }
    }
    var one = new Uint8Array(1);
    for (var b = 0xA1; b <= 0xDF; b++) { one[0] = b; map[dec.decode(one)] = b; }
    return map;
  }
  function encodeShiftJIS(str, TD) {
    TD = TD || (typeof TextDecoder !== "undefined" ? TextDecoder : null);
    if (!TD) throw new Error("この環境では Shift_JIS に変換できません");
    if (!sjisTable) sjisTable = buildSjisTable(TD);
    var out = [], lost = 0;
    for (var i = 0; i < str.length; i++) {
      var cp = str.codePointAt(i), ch = String.fromCodePoint(cp);
      if (cp > 0xFFFF) i++;
      if (cp < 0x80) { out.push(cp === 0x5C ? 0x5C : cp); continue; }
      var code = sjisTable[ch];
      if (code == null && ch === "−") code = sjisTable["－"];
      if (code == null && ch === "〜") code = sjisTable["～"];
      if (code == null) { out.push(0x3F); lost++; continue; }
      if (code > 0xFF) out.push(code >> 8, code & 0xFF); else out.push(code);
    }
    return { bytes: new Uint8Array(out), lost: lost };
  }

  var api = {
    KOHYO_URL: KOHYO_URL, LIMIT: LIMIT,
    checkDigit: checkDigit, isValidCorporateNumber: isValidCorporateNumber,
    looksLikeCorporation: looksLikeCorporation,
    normalize: normalize, check: check,
    parseTable: parseTable, checkAll: checkAll,
    toCSV: toCSV, encodeShiftJIS: encodeShiftJIS
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Toroku = api;
})(this);
