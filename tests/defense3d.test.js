/* 3Dの守備の動き（defense3d.js）のテスト：node --test tests/ */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const D = require("../defense3d.js");

const ARM_NAMES = ["swing", "guard", "up", "high", "lane", "spread", "elbows"];
// 位置は [x, z]（m）。ゴールは (0, 1.6)。前（z が大きい方）を向いている人形から見て、x が大きい方が左
const base = (over) =>
  Object.assign({ id: "D1", pos: { 1: [3, 6], 2: [-3, 6], D1: [3.5, 5], D2: [-3, 5] }, offense: ["1", "2"], defenders: ["D1", "D2"], focus: "1", face: 0, move: null, to: null, shooter: null, shot: null }, over);

test("守備の役でない人には、守備の動きをつけない", () => {
  assert.strictEqual(D.plan(base({ id: "1" })), null);
});

test("クローズアウト：走る間は腕を振り、最後は小刻みなステップで片手を高く上げる", () => {
  const run = D.plan(base({ pos: { 1: [3, 6], 2: [-3, 6], D1: [0, 1] }, move: { len: 6, um: 0.3 }, to: [3, 5], defenders: ["D1"] }));
  assert.strictEqual(run.kind, "closeout");
  assert.deepStrictEqual(run.arms, ["swing", "swing"]);
  assert.strictEqual(run.run, 1);
  const stop = D.plan(base({ pos: { 1: [3, 6], 2: [-3, 6], D1: [3, 4] }, move: { len: 6, um: 0.9 }, to: [3, 5], defenders: ["D1"] }));
  assert.strictEqual(stop.kind, "closeout");
  assert.ok(stop.phase > 2 && stop.run < 0.6);
  assert.ok(stop.arms.indexOf("high") >= 0);
});

test("ボールを持つ人のすぐ近くの守備は、手を上げて詰める", () => {
  const p = D.plan(base());
  assert.strictEqual(p.kind, "pressure");
  assert.ok(p.arms.indexOf("high") >= 0);
});

test("手を上げる腕は、ボールのある側（左右）の腕", () => {
  // 前（z+）を向いて、ボールが左（x+）にあるとき、左腕 [1] が高く上がる
  const left = D.plan(base({ pos: { 1: [3, 6], 2: [-3, 6], D1: [2, 5], D2: [-3, 5] } }));
  assert.strictEqual(left.arms[1], "high");
  const right = D.plan(base({ pos: { 1: [-1, 6], 2: [-3, 6], D1: [0, 5], D2: [-3, 5] } }));
  assert.strictEqual(right.arms[0], "high");
});

test("シュート：いちばん近い守備は手を上げて邪魔し、ボールが上がったら近い守備はボックスアウト", () => {
  const ctx = { focus: null, shooter: "1", pos: { 1: [3, 6], 2: [-3, 6], D1: [3.2, 5], D2: [-3, 5] } };
  assert.strictEqual(D.plan(base(Object.assign({ shot: { phase: "before", u: 0 } }, ctx))).kind, "contest");
  assert.strictEqual(D.plan(base(Object.assign({ shot: { phase: "air", u: 0.3 } }, ctx))).kind, "contest");
  const late = D.plan(base(Object.assign({ shot: { phase: "air", u: 0.8 } }, ctx)));
  assert.strictEqual(late.kind, "boxout");
  assert.strictEqual(late.face, "rim");
  // シューターから遠い守備（D2）も、自分の相手（2）の近くならボックスアウトする
  const other = D.plan(base(Object.assign({ id: "D2", shot: { phase: "after", u: 1 } }, ctx)));
  assert.strictEqual(other.kind, "boxout");
});

test("パスコース：ボールを持つ人と、その近くの攻撃の間に立つとディナイ", () => {
  const p = D.plan(base({ id: "D2", pos: { 1: [0, 8], 2: [4, 4], D1: [0, 7], D2: [2.1, 6.05] }, focus: "1", offense: ["1", "2"], defenders: ["D1", "D2"] }));
  assert.strictEqual(p.kind, "deny");
  assert.ok(p.arms.indexOf("lane") >= 0);
});

test("ボールから離れた守備は、両手を広げて待つ（ヘルプ）", () => {
  const p = D.plan(base({ id: "D2", pos: { 1: [3, 6], 2: [-6, 3], D1: [3.5, 5], D2: [-3, 5] }, focus: "1" }));
  assert.strictEqual(p.kind, "help");
  assert.deepStrictEqual(p.arms, ["spread", "spread"]);
});

test("どんな位置でも、腕の名前・数値が正しい（乱数で1000通り）", () => {
  let seed = 12345;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pt = () => [(rand() - 0.5) * 12, rand() * 12];
  const kinds = {};
  for (let i = 0; i < 1000; i++) {
    const pos = { 1: pt(), 2: pt(), 3: pt(), D1: pt(), D2: pt(), D3: pt() };
    const shot = rand() < 0.3 ? { phase: ["before", "air", "after"][Math.floor(rand() * 3)], u: rand() } : null;
    const p = D.plan({
      id: "D" + (1 + Math.floor(rand() * 3)), pos, offense: ["1", "2", "3"], defenders: ["D1", "D2", "D3"],
      focus: shot ? null : "1", face: rand() * 6.28, move: rand() < 0.5 ? { len: rand() * 8, um: rand() } : null,
      to: pt(), shooter: shot ? "2" : null, shot
    });
    if (!p) continue;
    kinds[p.kind] = (kinds[p.kind] || 0) + 1;
    assert.ok(p.arms.every((a) => ARM_NAMES.indexOf(a) >= 0));
    assert.ok([p.run, p.phase, p.crouch, p.wide].every(Number.isFinite));
  }
  ["closeout", "pressure", "contest", "deny", "help", "boxout"].forEach((k) => assert.ok(kinds[k] > 0, k + " が一度も出ない"));
});
