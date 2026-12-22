/*
 * 3Dの守備の動きを、試合の状況（ボールを持つ人・詰める先・シュートの瞬間）から決める。
 * 練習メニューのサイト（basketball-menu-warehouse の src/three/defense.ts）と同じ考え方。
 * 説明文は読まない。ブラウザ（board3d.js）と node（tests）の両方で使う。
 * 距離はすべて m。座標は [x, z]。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TBDefense3D = api;
})(typeof window !== "undefined" ? window : this, function () {
  "use strict";

  var NEAR_PRESSURE = 2.0; // ボールを持つ人にこれより近い守備は、手を上げて詰める
  var NEAR_SHOOTER = 2.0;  // シューターにこれより近い守備は、手を上げて邪魔する
  var NEAR_BOXOUT = 2.4;   // 打たれたとき、これより近い相手にボックスアウトする
  var LANE = 1.0;          // パスコースにいるとみなす幅

  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }

  function nearest(from, ids, pos, skip) {
    var best = null, d = Infinity;
    ids.forEach(function (id) {
      if (id === skip) return;
      var e = dist(from, pos[id]);
      if (e < d) { d = e; best = id; }
    });
    return { id: best, d: d };
  }

  // 線分 a→b と点 p の距離と、線分上の位置（0 = a側、1 = b側）
  function onSegment(p, a, b) {
    var vx = b[0] - a[0], vz = b[1] - a[1], len2 = vx * vx + vz * vz;
    var s = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / len2));
    return { d: Math.hypot(p[0] - (a[0] + vx * s), p[1] - (a[1] + vz * s)), s: s };
  }

  // 人形の向き face（前は (sin, cos)）から見て、点 p が右側(-1)か左側(+1)か。腕は [右, 左] の順
  function side(face, from, p) {
    return (p[0] - from[0]) * Math.cos(face) - (p[1] - from[1]) * Math.sin(face) >= 0 ? 1 : -1;
  }
  function lead(a, b, s) { return s > 0 ? [b, a] : [a, b]; }

  /*
   * c = { id, pos: {id: [x, z]}, offense: [id], defenders: [id], focus: id|null（ボールを持つ人）,
   *       face, move: {len, um}|null, to: [x, z]|null, shooter: id|null,
   *       shot: {phase: "before"|"air"|"after", u}|null }
   * 戻り値 = { kind, run, phase, crouch, wide, arms: [名前, 名前], face?: "rim" }、当てはまらなければ null
   */
  function plan(c) {
    if (c.defenders.indexOf(c.id) < 0) return null;
    var me = c.pos[c.id];
    var holder = c.focus ? c.pos[c.focus] : null;
    var moving = !!c.move && c.move.len > 0.15;
    var far = !!c.move && c.move.len > 3;
    var stance = { run: 0.5, phase: 1, crouch: 0.4, wide: 0.18 };
    function make(kind, base, arms, face) {
      return { kind: kind, run: base.run, phase: base.phase, crouch: base.crouch, wide: base.wide, arms: arms, face: face };
    }

    // 1) シュート：いちばん近い守備は手を上げて邪魔する。ボールが上がりきったら近い守備はボックスアウト
    if (c.shot && c.shooter && c.id !== c.shooter) {
      var sh = c.pos[c.shooter];
      var closest = nearest(sh, c.defenders, c.pos, c.shooter);
      var rising = c.shot.phase === "before" || (c.shot.phase === "air" && c.shot.u < 0.6);
      if (closest.id === c.id && closest.d <= NEAR_SHOOTER && rising) return make("contest", stance, lead("high", "up", side(c.face, me, sh)));
      if (!rising && nearest(me, c.offense, c.pos).d <= NEAR_BOXOUT) {
        return make("boxout", { run: 0.3, phase: 1, crouch: 0.45, wide: 0.24 }, ["elbows", "elbows"], "rim");
      }
    }

    // 2) ボールを持つ人（パスの受け手）に詰める：走って、最後は小刻みなステップで止まり、手を上げる
    if (holder && c.focus !== c.id) {
      if (moving && far && c.to && dist(c.to, holder) <= NEAR_PRESSURE + 0.8) {
        if (c.move.um < 0.6) return make("closeout", { run: 1, phase: 1, crouch: 0.2, wide: 0 }, ["swing", "swing"]);
        return make("closeout", { run: 0.45, phase: 2.6, crouch: 0.4, wide: 0.15 }, lead("high", "up", side(c.face, me, holder)));
      }
      if (!far && dist(me, holder) <= NEAR_PRESSURE) return make("pressure", stance, lead("high", "up", side(c.face, me, holder)));
    }

    // 3) パスコースをふさぐ：ボールを持つ人と、その近くの攻撃の間に立ち、ボール側の腕を出す
    if (holder && !far) {
      for (var i = 0; i < c.offense.length; i++) {
        var o = c.offense[i];
        if (o === c.focus) continue;
        var seg = onSegment(me, holder, c.pos[o]);
        if (seg.d <= LANE && seg.s > 0.25 && seg.s < 0.95 && dist(me, c.pos[o]) <= 3) {
          return make("deny", stance, lead("lane", "guard", side(c.face, me, holder)));
        }
      }
    }

    // 4) ボールから離れた守備（ヘルプの位置）：ひざを曲げ、両手を広げてボールと自分の相手の両方を見る
    if (holder && !far && c.focus !== c.id) return make("help", stance, ["spread", "spread"]);
    return null;
  }

  return { plan: plan, NEAR_PRESSURE: NEAR_PRESSURE, NEAR_SHOOTER: NEAR_SHOOTER, NEAR_BOXOUT: NEAR_BOXOUT };
});
