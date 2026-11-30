/* tour.js v2.1 — 依存なしの「動画のように見せる」使い方ガイド。通信・外部読み込みなし。
 *
 * 初めて開いた人には、本物の画面の上でカーソルが動き、クリックや入力をして見せる（自動で進む）。
 * 右下の「▶ 使い方」から、いつでも見直せる。自分のペースで進める手動モードにも切り替えられる。
 *
 * 使い方:
 *   Tour.init({ key: "modoranu", steps: [
 *     { title: "ようこそ", text: "…" },                                  // sel なし = 画面の真ん中
 *     { sel: "#bulk", title: "明細を貼る", text: "…" },                  // 部品を光らせる
 *     { sel: "#sample", title: "見本", text: "…", act: "click", real: true },  // カーソルが押す（real で本当に押す）
 *     { sel: "#q", title: "質問", text: "…", type: "PW忘れた", real: true },   // カーソルが入力する
 *     { sel: "#out", title: "結果", text: "…", ms: 6000, onEnter: () => {} },
 *   ]});
 * 設定: autostart（既定 true。初回だけ自動再生）, buttonLabel, store（既定 true。false なら端末に何も記録しない）,
 *       button（既定 true。false なら右下のボタンを出さない。Tour.start(cfg) を自分のボタンから呼ぶ）,
 *       onExit(reason)（閉じた・最後まで見た・別のガイドに替わったときに 1 回呼ぶ。後片付け用）
 *
 * 参考にした作り: 対象をくり抜いて光らせ、手順のあいだはくり抜きがなめらかに移る。動きを減らす設定（prefers-reduced-motion）を尊重。
 */
(function (root) {
  "use strict";
  var Z = 2147483000;
  var EASE = "cubic-bezier(.2,.8,.2,1)";
  var st = null;
  var reduced = !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var FONT = "'Noto Sans JP','Hiragino Sans','Yu Gothic UI',sans-serif";

  function el(tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = text;
    return e;
  }
  function seenGet(cfg) { if (cfg.store === false) return false; try { return localStorage.getItem("tour:" + cfg.key) === "done"; } catch { return true; } }
  function seenSet(cfg) { if (cfg.store === false) return; try { localStorage.setItem("tour:" + cfg.key, "done"); } catch { /* 記録できなくても動く */ } }

  function css() {
    if (document.getElementById("tour-css")) return;
    var s = el("style");
    s.id = "tour-css";
    s.textContent =
      "@keyframes tourRipple{0%{transform:translate(-50%,-50%) scale(.3);opacity:.7}100%{transform:translate(-50%,-50%) scale(2.4);opacity:0}}" +
      "@keyframes tourIn{0%{opacity:0;transform:translateY(6px)}100%{opacity:1;transform:none}}" +
      ".tour-btn{font:inherit;font-size:14px;font-weight:800;border-radius:10px;padding:7px 12px;cursor:pointer;border:2px solid #d0d4da;background:#fff;color:#1f2328;line-height:1.2}" +
      ".tour-btn.p{background:#1f2328;color:#fff;border-color:#1f2328}" +
      ".tour-btn:focus-visible{outline:3px solid #f59e0b;outline-offset:2px}";
    document.head.appendChild(s);
  }

  function dur(s) { return s.ms || Math.min(9000, 2600 + (s.text || "").length * 45 + (s.type ? s.type.length * 70 : 0) + (s.act ? 900 : 0)); }

  function build() {
    var t = reduced ? "none" : "left .38s " + EASE + ",top .38s " + EASE + ",width .38s " + EASE + ",height .38s " + EASE;
    var hole = el("div", "position:fixed;z-index:" + Z + ";border-radius:14px;box-shadow:0 0 0 9999px rgba(10,14,28,.6);pointer-events:none;transition:" + t + ";left:50%;top:50%;width:0;height:0;");
    var cursor = el("div", "position:fixed;z-index:" + (Z + 2) + ";width:26px;height:26px;pointer-events:none;left:50%;top:60%;transition:" + (reduced ? "none" : "left .7s " + EASE + ",top .7s " + EASE) + ";display:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45));");
    cursor.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2 L4 19 L8.6 15.2 L11.6 21.6 L14.4 20.3 L11.4 14 L17.6 14 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    var card = el("div", "position:fixed;z-index:" + (Z + 1) + ";background:#fff;color:#1f2328;border-radius:16px;box-shadow:0 14px 44px rgba(0,0,0,.32);" +
      "padding:14px 16px 12px;width:min(360px, calc(100vw - 24px));box-sizing:border-box;font-family:" + FONT + ";line-height:1.6;");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-live", "polite");
    var head = el("div", "display:flex;align-items:center;gap:8px;font-size:12px;color:#5d6670;font-weight:800;");
    var count = el("span");
    var mode = el("span", "margin-left:auto;");
    head.appendChild(count); head.appendChild(mode);
    var title = el("div", "font-size:17px;font-weight:900;margin:2px 0 4px;");
    var text = el("div", "font-size:14px;white-space:pre-line;");
    var bar = el("div", "height:4px;background:#e8ebef;border-radius:4px;margin-top:12px;overflow:hidden;");
    var fill = el("div", "height:4px;width:0;background:#ea580c;border-radius:4px;");
    bar.appendChild(fill);
    var row = el("div", "display:flex;gap:6px;align-items:center;margin-top:10px;flex-wrap:wrap;");
    var close = el("button", "", "閉じる"); close.className = "tour-btn"; close.type = "button";
    var play = el("button", "", "⏸"); play.className = "tour-btn"; play.type = "button"; play.setAttribute("aria-label", "一時停止");
    var back = el("button", "", "戻る"); back.className = "tour-btn"; back.type = "button";
    var next = el("button", "", "次へ"); next.className = "tour-btn p"; next.type = "button";
    var spacer = el("span", "margin-left:auto;");
    row.appendChild(close); row.appendChild(spacer); row.appendChild(play); row.appendChild(back); row.appendChild(next);
    card.appendChild(head); card.appendChild(title); card.appendChild(text); card.appendChild(bar); card.appendChild(row);
    close.onclick = function () { stop("closed"); };
    back.onclick = function () { pause(); go(st.i - 1); };
    next.onclick = function () { if (st.i >= st.steps.length - 1) stop("finished"); else { if (st.auto) restartClock(); go(st.i + 1); } };
    play.onclick = function () { st.auto ? pause() : resume(); };
    return { hole: hole, cursor: cursor, card: card, count: count, mode: mode, title: title, text: text, fill: fill, back: back, next: next, play: play };
  }

  function target(s) { var t = s && s.sel ? document.querySelector(s.sel) : null; return t && t.getClientRects().length ? t : null; }

  function place() {
    if (!st) return;
    var s = st.steps[st.i], ui = st.ui, t = target(s);
    var vw = root.innerWidth, vh = root.innerHeight, cw = ui.card.offsetWidth, ch = ui.card.offsetHeight;
    if (!t) {
      ui.hole.style.left = vw / 2 + "px"; ui.hole.style.top = vh / 2 + "px"; ui.hole.style.width = "0px"; ui.hole.style.height = "0px";
      ui.card.style.left = Math.max(12, (vw - cw) / 2) + "px"; ui.card.style.top = Math.max(12, (vh - ch) / 2) + "px";
      return;
    }
    var r = t.getBoundingClientRect(), pad = 8;
    ui.hole.style.left = (r.left - pad) + "px"; ui.hole.style.top = (r.top - pad) + "px";
    ui.hole.style.width = (r.width + pad * 2) + "px"; ui.hole.style.height = (r.height + pad * 2) + "px";
    var below = r.bottom + pad + 12, above = r.top - pad - 12 - ch;
    var top = below + ch <= vh - 8 ? below : above >= 8 ? above : Math.max(8, vh - ch - 8);
    top = Math.max(8, Math.min(top, vh - ch - 8));   // 対象が画面の外にあっても、カードは必ず画面の中に出す
    var left = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), vw - cw - 12);
    ui.card.style.left = left + "px"; ui.card.style.top = top + "px";
  }

  function moveCursorTo(t, cb) {
    var ui = st.ui;
    var r = t.getBoundingClientRect();
    ui.cursor.style.display = "block";
    ui.cursor.style.left = (r.left + Math.min(r.width * 0.5, 60)) + "px";
    ui.cursor.style.top = (r.top + Math.min(r.height * 0.5, 22)) + "px";
    later(cb, reduced ? 80 : 760);
  }
  function ripple() {
    var c = st.ui.cursor, r = el("div", "position:fixed;z-index:" + (Z + 2) + ";left:" + c.style.left + ";top:" + c.style.top + ";width:34px;height:34px;border-radius:50%;background:rgba(234,88,12,.55);pointer-events:none;animation:tourRipple .6s ease-out forwards;");
    document.body.appendChild(r);
    setTimeout(function () { r.remove(); }, 700);
  }
  function later(fn, ms) { var id = setTimeout(function () { if (st) fn(); }, ms); st.timers.push(id); }

  function setValue(input, v) {
    var proto = input.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var d = Object.getOwnPropertyDescriptor(proto, "value");
    d && d.set ? d.set.call(input, v) : (input.value = v);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function perform(s) {
    var t = target(s);
    if (!t || (!s.act && !s.type)) { st.ui.cursor.style.display = "none"; return; }
    moveCursorTo(t, function () {
      if (s.type) {
        var chars = Array.from(s.type), i = 0;
        if (s.real) setValue(t, "");
        var tick = function () {
          if (!st) return;
          if (i < chars.length) {
            i++;
            if (s.real) setValue(t, chars.slice(0, i).join(""));
            later(tick, reduced ? 0 : 70);
          } else if (s.real && s.enter) {
            t.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          }
        };
        tick();
      } else if (s.act === "click") {
        ripple();
        // 押した後は画面が書き換わる（React など）ので、少し待ってから何度か測り直す
        if (s.real) later(function () { t.click(); place(); later(place, 250); later(place, 700); }, 220);
      }
    });
  }

  function go(i) {
    if (!st || i < 0 || i >= st.steps.length) return;
    st.timers.forEach(clearTimeout); st.timers = [];
    st.i = i;
    var s = st.steps[i], ui = st.ui;
    if (s.onEnter) { try { s.onEnter(); } catch { /* 準備に失敗しても説明は出す */ } }
    ui.count.textContent = (i + 1) + " / " + st.steps.length;
    ui.title.textContent = s.title || "";
    ui.text.textContent = s.text || "";
    ui.back.style.visibility = i === 0 ? "hidden" : "visible";
    ui.next.textContent = i === st.steps.length - 1 ? "はじめる" : "次へ";
    if (!reduced) { ui.card.style.animation = "none"; void ui.card.offsetWidth; ui.card.style.animation = "tourIn .22s ease-out"; }
    var t = target(s);
    if (t && t.scrollIntoView) t.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    place(); later(place, 360);
    later(function () { perform(s); }, reduced ? 50 : 420);
    st.stepStart = Date.now(); st.stepDur = dur(s);
  }

  function restartClock() { st.stepStart = Date.now(); }
  function pause() { if (!st || !st.auto) return; st.auto = false; st.ui.play.textContent = "▶"; st.ui.play.setAttribute("aria-label", "再生"); st.ui.mode.textContent = "自分で進める"; }
  function resume() { if (!st) return; st.auto = true; st.stepStart = Date.now(); st.ui.play.textContent = "⏸"; st.ui.play.setAttribute("aria-label", "一時停止"); st.ui.mode.textContent = "自動で再生中"; }

  function loop() {
    if (!st) return;
    var p = Math.min(1, (Date.now() - st.stepStart) / st.stepDur);
    var total = (st.i + (st.auto ? p : 0)) / st.steps.length;
    st.ui.fill.style.width = (total * 100).toFixed(1) + "%";
    if (st.auto && p >= 1) {
      if (st.i >= st.steps.length - 1) { stop("finished"); return; }
      go(st.i + 1);
    }
    st.raf = root.requestAnimationFrame(loop);
  }

  function key(e) {
    if (!st) return;
    if (e.key === "Escape") { e.preventDefault(); stop("closed"); return; }
    if (!st.ui.card.contains(document.activeElement)) return;
    if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); st.ui.next.click(); }
    else if (e.key === "ArrowLeft" && st.i > 0) { e.preventDefault(); e.stopPropagation(); st.ui.back.click(); }
  }

  function start(cfg, auto) {
    stop("replaced");
    css();
    var ui = build();
    document.body.appendChild(ui.hole); document.body.appendChild(ui.card); document.body.appendChild(ui.cursor);
    st = { cfg: cfg, steps: cfg.steps, i: 0, ui: ui, timers: [], auto: auto !== false, stepStart: Date.now(), stepDur: 4000 };
    if (st.auto) resume(); else pause();
    root.addEventListener("resize", place); root.addEventListener("scroll", place, true);
    document.addEventListener("keydown", key, true);
    if (cfg._btn) cfg._btn.style.display = "none";
    go(0);
    st.raf = root.requestAnimationFrame(loop);
    ui.next.focus();
  }

  function stop(reason) {
    if (!st) return;
    var cfg = st.cfg;
    seenSet(cfg);
    st.timers.forEach(clearTimeout);
    root.cancelAnimationFrame(st.raf);
    st.ui.hole.remove(); st.ui.card.remove(); st.ui.cursor.remove();
    root.removeEventListener("resize", place); root.removeEventListener("scroll", place, true);
    document.removeEventListener("keydown", key, true);
    st = null;
    if (cfg._btn) cfg._btn.style.display = "";
    if (cfg.onExit) { try { cfg.onExit(reason || "closed"); } catch { /* 後片付けの失敗でガイドは止めない */ } }
  }

  function init(cfg) {
    css();
    var total = Math.round(cfg.steps.reduce(function (a, s) { return a + dur(s); }, 0) / 1000);
    var b = el("button", "position:fixed;right:max(14px, env(safe-area-inset-right));bottom:max(14px, env(safe-area-inset-bottom));z-index:" + (Z - 1) + ";" +
      "font:inherit;font-family:" + FONT + ";font-size:14px;font-weight:800;background:#1f2328;color:#fff;border:0;border-radius:999px;padding:10px 16px;box-shadow:0 6px 18px rgba(0,0,0,.25);cursor:pointer;",
      cfg.buttonLabel || ("▶ 使い方（約 " + total + " 秒）"));
    b.type = "button";
    b.setAttribute("aria-label", "使い方を動画のように見る");
    b.onclick = function () { start(cfg, true); };
    if (cfg.button !== false) { document.body.appendChild(b); cfg._btn = b; }
    var first = !seenGet(cfg);
    if (cfg.store === false) {
      // 何も記録しない道具では「初めてかどうか」が分からないので、勝手には始めず、ボタンを数秒だけ大きく目立たせる
      b.textContent = "▶ はじめての方へ：約 " + total + " 秒で使い方を見る";
      setTimeout(function () { b.textContent = cfg.buttonLabel || ("▶ 使い方（約 " + total + " 秒）"); }, 12000);
    } else if (cfg.autostart !== false && first) {
      setTimeout(function () { start(cfg, true); }, cfg.delay || 700);
    }
  }

  root.Tour = { init: init, start: start, stop: stop };
})(this);
