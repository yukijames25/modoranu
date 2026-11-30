/* 使い方ガイドの手順（modoranu） */
window.addEventListener("load", function () {
  var click = function (id) { var b = document.getElementById(id); if (b) b.click(); };
  Tour.init({ key: "modoranu", steps: [
    { title: "modoranu へようこそ", text: "経費精算の明細を貼ると、経理から差し戻される点を提出前に見つけます。\nデータはこの端末の中だけで扱い、どこにも送りません。" },
    { sel: "#bulk", title: "1. 明細を貼る", text: "Excel の範囲をコピーして貼るか、CSV を開きます。1 行目の列名（取引先・取引日・支払額 など）で読むので、列の順番は自由です。" },
    { sel: "#sample", title: "見本で試せます", text: "まずは「見本を入れる」で、どんな指摘が出るかを見てみましょう。" },
    { sel: "#small", title: "2. 会社の条件", text: "少額特例の対象の会社か、社内の提出期限（日数）を入れると、その条件でも点検します。" },
    { sel: "#out", title: "3. 結果", text: "1 行ずつ「差し戻し／要確認／OK」と理由、根拠（国税庁 Q&A の問番号）が出ます。結果は CSV で保存できます。", onEnter: function () { if (document.getElementById("out").hidden) click("sample"); } }
  ]});
});
