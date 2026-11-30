/* tour.js — 依存なしの「使い方」ガイド（画面の部品を順に光らせて説明する）。通信・外部読み込みなし。
 * 使い方:
 *   Tour.init({ key: "modoranu", steps: [{ sel: "#run", title: "判定する", text: "…", onEnter: () => {} }, ...] });
 *   - 初めて開いたときに 1 回だけ自動で始まる（localStorage に記録。使えない環境では毎回出さない）
 *   - 右下の「？ 使い方」でいつでも見直せる
 *   - sel が見つからない手順は、画面の真ん中に出す
 */
(function (root) {
  "use strict";
  var Z = 2147483000;
  var state = null;

  function el(tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = text;
    return e;
  }
  function seen(key) { try { return localStorage.getItem("tour:" + key) === "done"; } catch (e) { return true; } }
  function mark(key) { try { localStorage.setItem("tour:" + key, "done"); } catch (e) { /* 保存できなくても動く */ } }

  function btn(label, primary) {
    var b = el("button", "font:inherit;font-size:14px;font-weight:700;border-radius:10px;padding:7px 14px;cursor:pointer;" +
      (primary ? "background:#1f2328;color:#fff;border:2px solid #1f2328;" : "background:#fff;color:#1f2328;border:2px solid #d0d4da;"), label);
    b.type = "button";
    return b;
  }

  function build() {
    var hole = el("div", "position:fixed;z-index:" + Z + ";border-radius:12px;box-shadow:0 0 0 9999px rgba(15,18,22,.62);pointer-events:none;transition:all .25s ease;");
    var card = el("div", "position:fixed;z-index:" + (Z + 1) + ";background:#fff;color:#1f2328;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.3);" +
      "padding:16px 16px 12px;width:min(360px, calc(100vw - 24px));box-sizing:border-box;font-family:'Noto Sans JP','Hiragino Sans','Yu Gothic UI',sans-serif;line-height:1.6;");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-live", "polite");
    var count = el("div", "font-size:12px;color:#5d6670;font-weight:700;");
    var title = el("div", "font-size:17px;font-weight:900;margin:2px 0 6px;");
    var text = el("div", "font-size:14px;white-space:pre-line;");
    var row = el("div", "display:flex;gap:8px;align-items:center;margin-top:12px;");
    var skip = el("button", "font:inherit;font-size:13px;background:none;border:0;color:#5d6670;cursor:pointer;padding:4px;margin-right:auto;text-decoration:underline;", "閉じる");
    skip.type = "button";
    var back = btn("戻る"), next = btn("次へ", true);
    row.appendChild(skip); row.appendChild(back); row.appendChild(next);
    card.appendChild(count); card.appendChild(title); card.appendChild(text); card.appendChild(row);
    skip.onclick = function () { stop(); };
    back.onclick = function () { go(state.i - 1); };
    next.onclick = function () { state.i >= state.steps.length - 1 ? stop() : go(state.i + 1); };
    return { hole: hole, card: card, count: count, title: title, text: text, back: back, next: next };
  }

  function place() {
    if (!state) return;
    var s = state.steps[state.i], ui = state.ui;
    var t = s.sel ? document.querySelector(s.sel) : null;
    var vw = window.innerWidth, vh = window.innerHeight, cw = ui.card.offsetWidth, ch = ui.card.offsetHeight;
    if (!t || !t.getClientRects().length) {
      ui.hole.style.cssText += ";left:50%;top:50%;width:0;height:0;";
      ui.card.style.left = Math.max(12, (vw - cw) / 2) + "px";
      ui.card.style.top = Math.max(12, (vh - ch) / 2) + "px";
      return;
    }
    var r = t.getBoundingClientRect(), pad = 6;
    ui.hole.style.left = (r.left - pad) + "px"; ui.hole.style.top = (r.top - pad) + "px";
    ui.hole.style.width = (r.width + pad * 2) + "px"; ui.hole.style.height = (r.height + pad * 2) + "px";
    var below = r.bottom + 14, above = r.top - 14 - ch;
    var top = below + ch <= vh - 8 ? below : above >= 8 ? above : Math.max(8, vh - ch - 8);
    var left = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), vw - cw - 12);
    ui.card.style.left = left + "px"; ui.card.style.top = top + "px";
  }

  function go(i) {
    if (!state || i < 0 || i >= state.steps.length) return;
    state.i = i;
    var s = state.steps[i], ui = state.ui;
    if (s.onEnter) { try { s.onEnter(); } catch (e) { /* 手順の準備に失敗しても説明は出す */ } }
    ui.count.textContent = (i + 1) + " / " + state.steps.length;
    ui.title.textContent = s.title || "";
    ui.text.textContent = s.text || "";
    ui.back.style.visibility = i === 0 ? "hidden" : "visible";
    ui.next.textContent = i === state.steps.length - 1 ? "はじめる" : "次へ";
    var t = s.sel ? document.querySelector(s.sel) : null;
    if (t && t.scrollIntoView) t.scrollIntoView({ block: "center", behavior: "smooth" });
    setTimeout(place, 320); place();
    ui.next.focus();
  }

  function key(e) {
    if (!state) return;
    if (e.key === "Escape") stop();
    else if (e.key === "ArrowRight") state.ui.next.click();
    else if (e.key === "ArrowLeft" && state.i > 0) go(state.i - 1);
  }

  function start(cfg) {
    stop();
    var ui = build();
    document.body.appendChild(ui.hole); document.body.appendChild(ui.card);
    state = { steps: cfg.steps, key: cfg.key, i: 0, ui: ui };
    window.addEventListener("resize", place); window.addEventListener("scroll", place, true);
    document.addEventListener("keydown", key);
    go(0);
  }

  function stop() {
    if (!state) return;
    mark(state.key);
    state.ui.hole.remove(); state.ui.card.remove();
    window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true);
    document.removeEventListener("keydown", key);
    state = null;
  }

  function init(cfg) {
    var b = el("button", "position:fixed;right:max(14px, env(safe-area-inset-right));bottom:max(14px, env(safe-area-inset-bottom));z-index:" + (Z - 1) + ";" +
      "font:inherit;font-size:14px;font-weight:800;background:#1f2328;color:#fff;border:0;border-radius:999px;padding:9px 15px;box-shadow:0 6px 18px rgba(0,0,0,.25);cursor:pointer;", cfg.buttonLabel || "？ 使い方");
    b.type = "button";
    b.setAttribute("aria-label", "使い方を見る");
    b.onclick = function () { start(cfg); };
    document.body.appendChild(b);
    if (cfg.autostart !== false && !seen(cfg.key)) setTimeout(function () { start(cfg); }, cfg.delay || 600);
  }

  root.Tour = { init: init, start: start, stop: stop };
})(this);
