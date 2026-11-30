// node tests/run.js — 依存なし。期待値は国税庁 Q&A の条件から先に決めてある（docs/SOURCES.md）。
// 登録番号は国税庁 checkdigit.pdf の計算例 8700110005901（仮定の番号）を使う。
"use strict";
var M = require("../core/modoranu.js");
var pass = 0, fail = 0;
function t(name, got, want) {
  var ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "\n     got  " + JSON.stringify(got) + "\n     want " + JSON.stringify(want)));
}
function has(r, word) { return r.findings.some(function (f) { return f.msg.indexOf(word) >= 0; }); }
var O = { today: "2026-11-30" };
var REG = "T8700110005901";
function base(extra) {
  var b = { kind: "請求書", issuer: "株式会社テスト", regNo: REG, date: "2026-11-04", recipient: "自社", description: "備品",
    amount: 11000, r10Total: 11000, r10Tax: 1000, basis: "税込" };
  for (var k in extra) b[k] = extra[k];
  return b;
}

// --- 経過措置の割合（令和8年度改正: 80→70→50→30→0）---
t("01 2026-09-30 は 80%", M.transitionalRate("2026-09-30").rate, 80);
t("02 2026-10-01 は 70%（改正前は 50% の予定だった）", M.transitionalRate("2026-10-01").rate, 70);
t("03 2028-10-01 は 50%", M.transitionalRate("2028-10-01").rate, 50);
t("04 2030-10-01 は 30%", M.transitionalRate("2030-10-01").rate, 30);
t("05 2031-10-01 は 0%", M.transitionalRate("2031-10-01").rate, 0);
t("06 制度開始前は対象外", M.transitionalRate("2023-09-30"), null);

// --- 端数処理の範囲（税率ごとに 1 回・方法は任意）---
t("07 税込 2,160 円（10%）→ 196〜197", M.taxRange(2160, 10, "税込"), { floor: 196, ceil: 197 });
t("08 税抜 20,000 円（10%）→ 2,000", M.taxRange(20000, 10, "税抜"), { floor: 2000, ceil: 2000 });
t("09 税込 550 円（8%）→ 40〜41", M.taxRange(550, 8, "税込"), { floor: 40, ceil: 41 });

// --- 読み取り ---
t("10 日付の書き方いろいろ", ["2026/11/3", "2026年11月3日", "R8.11.3", "令和8年11月3日", "２０２６-１１-０３"].map(M.parseDate),
  ["2026-11-03", "2026-11-03", "2026-11-03", "2026-11-03", "2026-11-03"]);
t("11 存在しない日付は読めない", [M.parseDate("2026-02-30"), M.parseDate("2026-13-01")], [null, null]);
t("12 金額の書き方いろいろ", ["12,800円", "¥12800", "１２，８００"].map(M.parseYen), [12800, 12800, 12800]);
t("13 種類の言い換え", ["新幹線", "自販機", "日当", "タクシー", "請求書", ""].map(M.parseKind),
  ["transit", "vending", "travel", "simple", "invoice", "invoice"]);

// --- 1 件の判定 ---
var r = M.check(base({}), O);
t("14 要件を満たす請求書 → OK", [r.status, r.findings.length], ["ok", 0]);
r = M.check(base({ date: "2026-12-01" }), O);
t("15 未来の日付 → 差し戻し", [r.status, has(r, "未来")], ["back", true]);
r = M.check(base({ date: "" }), O);
t("16 取引日なし → 差し戻し", [r.status, has(r, "取引日がありません")], ["back", true]);
r = M.check(base({ regNo: "" }), O);
t("17 登録番号なし → 要確認・70% を案内", [r.status, has(r, "70%")], ["check", true]);
r = M.check(base({ regNo: "", date: "2026-09-30" }), O);
t("18 登録番号なし・2026-09-30 → 80%", has(r, "80%"), true);
r = M.check(base({ regNo: "T8700110005902" }), O);
t("19 検査用数字が合わない法人の番号 → 差し戻し", [r.status, has(r, "検査用数字")], ["back", true]);
r = M.check(base({ regNo: "Ｔ８７００１１０００５９０１" }), O);
t("20 全角の登録番号 → 要確認", r.status, "check");
r = M.check(base({ recipient: "" }), O);
t("21 請求書で宛名なし → 差し戻し", [r.status, has(r, "宛名")], ["back", true]);
r = M.check(base({ kind: "レシート", recipient: "" }), O);
t("22 レシートは宛名なしで OK", r.status, "ok");
r = M.check(base({ r10Tax: "" }), O);
t("23 請求書で税額なし → 差し戻し", [r.status, has(r, "消費税額がありません")], ["back", true]);
r = M.check(base({ kind: "レシート", r10Tax: "", rateShown: "あり" }), O);
t("24 レシートは税率の記載があれば税額なしで OK", r.status, "ok");
r = M.check(base({ kind: "レシート", r10Tax: "", rateShown: "" }), O);
t("25 レシートで税額も税率もなし → 差し戻し", [r.status, has(r, "どちらか一方")], ["back", true]);
r = M.check(base({ amount: 2160, r10Total: 2160, r10Tax: 200 }), O);
t("26 品目ごとの端数処理らしい税額のずれ → 差し戻し・理由つき", [r.status, has(r, "品目ごとに端数処理")], ["back", true]);
r = M.check(base({ amount: 2160, r10Total: 2160, r10Tax: 197 }), O);
t("27 切上げの税額も認める", r.status, "ok");
r = M.check(base({ amount: 11000, r10Total: 11000, r10Tax: 1100 }), O);
t("28 税込を税抜と取り違えた税額 → 差し戻し", [r.status, has(r, "取り違え")], ["back", true]);
r = M.check(base({ amount: 1650, r10Total: 1100, r10Tax: 100, r8Total: 550, r8Tax: 40 }), O);
t("29 8% 対象で軽減の表示なし → 差し戻し", [r.status, has(r, "軽減税率")], ["back", true]);
r = M.check(base({ amount: 1650, r10Total: 1100, r10Tax: 100, r8Total: 550, r8Tax: 40, reducedMarked: "あり" }), O);
t("30 軽減の表示があれば OK", r.status, "ok");
r = M.check(base({ amount: 22000, r10Total: 20000, r10Tax: 2000, basis: "税抜" }), O);
t("31 税抜の請求書・支払額が合う → OK", r.status, "ok");
r = M.check(base({ amount: 12000 }), O);
t("32 支払額と合計が合わない → 要確認", [r.status, has(r, "差 1,000円")], ["check", true]);
r = M.check({ kind: "電車", issuer: "架空鉄道", date: "2026-11-20", amount: 980 }, O);
t("33 3 万円未満の電車 → 請求書不要で OK", [r.status, has(r, "請求書は不要")], ["ok", true]);
r = M.check({ kind: "新幹線", issuer: "架空鉄道", date: "2026-11-20", amount: 52000, description: "4人分", r10Total: 52000, rateShown: "あり", regNo: REG }, O);
t("34 4 人分 52,000 円の新幹線 → 3 万円以上として要確認", [r.status, has(r, "1 回の取引")], ["check", true]);
r = M.check({ kind: "日当", issuer: "自社", date: "2026-11-20", amount: 3000 }, O);
t("35 出張の日当 → 帳簿のみで OK", r.status, "ok");
r = M.check(base({ regNo: "", r10Tax: "", recipient: "", amount: 8800, r10Total: 8800 }), { today: "2026-11-30", smallAmountEligible: true });
t("36 少額特例の会社・1 万円未満 → 請求書の要件を問わない", [r.status, has(r, "少額特例")], ["ok", true]);
r = M.check(base({ regNo: "", amount: 8800, r10Total: 8800, r10Tax: 800 }), O);
t("37 少額特例の設定なしなら登録番号なしは要確認", r.status, "check");
r = M.check(base({ date: "2026-08-01" }), { today: "2026-11-30", submitLimitDays: 60 });
t("38 提出期限 60 日を過ぎた → 要確認", [r.status, has(r, "121 日")], ["check", true]);

// --- まとめて・CSV ---
var all = M.checkAll([base({ line: 2 }), base({ line: 3, issuer: "(株)テスト" }), base({ line: 4, amount: 5500, r10Total: 5500, r10Tax: 500 })], O);
t("39 同じ取引先（表記ゆれ）・日付・金額 → 2 件目を二重申請に", [all.results[0].status, all.results[1].status, all.results[2].status, all.summary.back], ["ok", "back", "ok", 1]);
var p = M.parseTable(M.SAMPLE);
t("40 サンプル CSV の列をすべて読める", [p.rows.length, p.missing, p.unknown], [9, [], []]);
var s = M.checkAll(p.rows, O).summary;
t("41 サンプルの集計", [s.ok, s.check, s.back], [2, 2, 5]);
var csv = M.toCSV(M.checkAll([base({ issuer: "=HYPERLINK(\"x\")" })], O).results);
t("42 書き出し CSV で数式を無効化", csv.indexOf(",\"'=HYPERLINK") > 0, true);
p = M.parseTable("取引日\t支払額\t取引先\t内容\n2026/11/3\t1,100\tテスト\t文具");
t("43 タブ区切り・列順が違っても読める", [p.rows[0].date, p.rows[0].amount, p.rows[0].issuer], ["2026/11/3", "1,100", "テスト"]);
t("44 必須列がないと知らせる", M.parseTable("内容,メモ\nx,y").missing, ["issuer", "date", "amount"]);

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
