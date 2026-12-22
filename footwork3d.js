/*
 * 3Dの攻撃の「受ける準備」と「止まり方」を、戦術データの steps から決める。
 * 練習メニューのサイト（basketball-menu-warehouse の src/three/footwork.ts）と同じ考え方。
 * 説明文は読まない。ブラウザ（board3d.js）と node（tests）の両方で使う。
 * k は表示しているSTEP（1から。0 は初期配置）。steps[k - 1] が今のSTEP、steps[k] が次のSTEP。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TBFootwork3D = api;
})(typeof window !== "undefined" ? window : this, function () {
  "use strict";

  // 今のSTEP（k）
  function current(steps, k) { return k >= 1 && k <= steps.length ? steps[k - 1] : null; }

  // 次のSTEP。今の場面から続くときだけ返す（別の展開に戻る reset_to のSTEPは、今の続きではない）
  function next(steps, k) {
    var s = k >= 0 && k < steps.length ? steps[k] : null;
    if (!s) return null;
    return s.reset_to === undefined || s.reset_to === k ? s : null;
  }

  function passesTo(s, p) { return !!s && (s.passes || []).some(function (x) { return x.to === p; }); }
  function passesFrom(s, p) { return !!s && (s.passes || []).some(function (x) { return x.from === p; }); }
  function shootsBy(s, p) { return !!s && s.shot === p; }
  function movesBy(s, p, type) { return !!s && (s.moves || []).some(function (m) { return m.p === p && (!type || m.type === type); }); }

  // p がパスを受けるのは、今のSTEP（"now"）か次のSTEP（"next"）か。受けないなら null。
  // 受ける前から、ひざを曲げて手を出して待つ（手を出す＝「ここにください」の合図）
  function receiving(steps, k, p) {
    if (passesTo(current(steps, k), p)) return "now";
    if (passesTo(next(steps, k), p)) return "next";
    return null;
  }

  // ドリブルで来て、そのあとすぐ（同じSTEP、または次のSTEP）にシュートかパスをするか、次のSTEPで動かないなら、止まる。
  // 止まるときは両足でそろえて着地し、腰を落とす（ジャンプストップ）
  function stopsAfterDribble(steps, k, p) {
    var now = current(steps, k);
    if (!movesBy(now, p, "dribble")) return false;
    var nx = next(steps, k);
    if (shootsBy(now, p) || passesFrom(now, p) || shootsBy(nx, p) || passesFrom(nx, p)) return true;
    return !movesBy(nx, p);
  }

  return { receiving: receiving, stopsAfterDribble: stopsAfterDribble };
});
