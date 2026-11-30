// app.js — 画面の配線だけ。判定は core/modoranu.js。通信はしない。
(function () {
  "use strict";
  var M = window.Modoranu;
  var $ = function (id) { return document.getElementById(id); };
  var last = null;

  function localToday() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  $("today").value = localToday();

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function showMsg(s) { $("msg").textContent = s; $("msg").hidden = !s; }

  function run() {
    showMsg("");
    var p = M.parseTable($("bulk").value);
    if (!p.rows.length) { showMsg("明細がありません。1 行目に列名、2 行目から明細を入れてください。"); $("out").hidden = true; return; }
    var notes = [];
    if (p.missing.length) {
      var names = { issuer: "取引先", date: "取引日", amount: "支払額" };
      notes.push("必須の列が見つかりません: " + p.missing.map(function (k) { return names[k]; }).join("・"));
    }
    if (p.unknown.length) notes.push("読まなかった列: " + p.unknown.join("・"));
    showMsg(notes.join(" ／ "));

    var opts = { today: $("today").value || localToday(), smallAmountEligible: $("small").checked, submitLimitDays: Number($("limit").value) || 0 };
    last = M.checkAll(p.rows, opts);
    render(last);
  }

  function render(res) {
    var sum = $("summary");
    sum.textContent = "";
    sum.appendChild(el("span", null, res.summary.total + " 件："));
    [["back", "差し戻し"], ["check", "要確認"], ["ok", "OK"]].forEach(function (x) {
      sum.appendChild(el("span", "badge b-" + x[0], x[1] + " " + res.summary[x[0]]));
    });
    var dl = el("button", null, "結果を CSV で保存");
    dl.addEventListener("click", download);
    sum.appendChild(dl);

    var tb = $("tbody");
    tb.textContent = "";
    res.results.forEach(function (r) {
      var tr = el("tr", "s-" + r.status);
      tr.appendChild(el("td", "nw", String(r.line)));
      var td = el("td"); td.appendChild(el("span", "badge b-" + r.status, r.label)); tr.appendChild(td);
      tr.appendChild(el("td", null, r.item.issuer || ""));
      tr.appendChild(el("td", "nw", r.date || r.item.date || ""));
      tr.appendChild(el("td", "num", r.amount == null ? (r.item.amount || "") : r.amount.toLocaleString("ja-JP") + "円"));
      tr.appendChild(el("td", null, r.kindLabel));
      var f = el("td");
      if (!r.findings.length) f.textContent = "指摘はありません";
      else {
        var ul = el("ul");
        r.findings.forEach(function (x) {
          var li = el("li", "l-" + x.level, x.msg);
          if (x.basis) { li.appendChild(document.createTextNode(" ")); li.appendChild(el("span", "basis", "（" + x.basis + "）")); }
          ul.appendChild(li);
        });
        f.appendChild(ul);
      }
      tr.appendChild(f);
      tb.appendChild(tr);
    });
    $("out").hidden = false;
  }

  function download() {
    if (!last) return;
    var blob = new Blob(["﻿" + M.toCSV(last.results)], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "modoranu_結果.csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // UTF-8 で読めなければ Shift_JIS として読む。
  function readFile(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var buf = new Uint8Array(fr.result), text;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); }
      catch (e) { text = new TextDecoder("shift_jis").decode(buf); }
      $("bulk").value = text;
      run();
    };
    fr.readAsArrayBuffer(file);
  }

  $("run").addEventListener("click", run);
  $("sample").addEventListener("click", function () { $("bulk").value = M.SAMPLE; $("today").value = "2026-11-30"; run(); });
  $("clear").addEventListener("click", function () { $("bulk").value = ""; $("out").hidden = true; showMsg(""); last = null; });
  $("file").addEventListener("change", function (e) { if (e.target.files[0]) readFile(e.target.files[0]); e.target.value = ""; });
  ["today", "limit", "small"].forEach(function (id) { $(id).addEventListener("change", function () { if (last) run(); }); });
})();
