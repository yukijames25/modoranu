/* 使い方ガイドの台本（modoranu）。初めて開いた人には自動で再生する（約 35 秒）。 */
window.addEventListener("load", function () {
  // 結果の表は横に長い。広い画面では指摘の行をまるごと光らせる。
  // スマホでは表を横に送って「指摘」の列を左端に合わせ、その指摘だけを光らせる。
  var ROW = "#tbody tr:nth-child(4)"; // 見本の 5 行目（架空カフェ）。指摘が短く読みやすい
  var findings = { sel: ROW, ms: 6000,
    title: "理由と根拠も出ます",
    text: "なぜ戻されるかと、その根拠（国税庁 Q&A の問番号や法律の条文）が書いてあります。",
    onEnter: function () {
      var w = document.querySelector("#out .tablewrap"), c = document.querySelector(ROW + " td:last-child");
      if (!w || !c) return;
      if (w.scrollWidth <= w.clientWidth + 4) { findings.sel = ROW; return; }
      w.scrollLeft += c.getBoundingClientRect().left - w.getBoundingClientRect().left;
      findings.sel = ROW + " td:last-child ul";
    } };
  Tour.init({ key: "modoranu-v2", steps: [
    { sel: ".lead", ms: 4800,
      title: "経費精算の「差し戻し」を、出す前に見つけます",
      text: "明細を貼るだけ。データはこの端末の中だけで扱い、どこにも送りません。" },
    { sel: "#bulk", ms: 4200,
      title: "ここに明細を貼ります",
      text: "Excel の表をコピーして貼るか、CSV を開きます。" },
    { sel: "#sample", act: "click", real: true, ms: 4200,
      title: "見本で試してみます",
      text: "「見本を入れる」を押すと、例の明細で判定します。" },
    { sel: "#summary", ms: 4800,
      title: "何件が戻されそうか、ひと目で分かります",
      text: "赤は「差し戻し」、黄色は「要確認」、緑は「OK」です。" },
    findings,
    { sel: ".row:has(#small)", ms: 5600,
      title: "会社の条件に合わせられます",
      text: "社内の提出期限（日数）や、少額特例の対象かどうかを入れると、その条件でも見直します。" },
    { sel: ".row:has(#run)", ms: 5200,
      title: "次は、あなたの明細で",
      text: "「消す」で見本を消して、明細を貼り、「判定する」を押すだけです。" }
  ]});
});
