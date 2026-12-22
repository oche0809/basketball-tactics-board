/* 3Dの攻撃の受ける準備・止まり方（footwork3d.js）のテスト：node --test tests/ */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const F = require("../footwork3d.js");

// STEP1：1 が 2 へパス。STEP2：2 がドリブルして 3 へパス。STEP3：4 がドリブルしてシュート
const steps = [
  { moves: [], passes: [{ from: "1", to: "2" }] },
  { moves: [{ p: "2", to: [10, 10], type: "dribble" }], passes: [{ from: "2", to: "3" }] },
  { moves: [{ p: "4", to: [20, 20], type: "dribble" }], passes: [], shot: "4" }
];

test("パスを受ける人は、受けるSTEP（now）と、その前のSTEP（next）で手を出して待つ", () => {
  assert.strictEqual(F.receiving(steps, 1, "2"), "now");
  assert.strictEqual(F.receiving(steps, 0, "2"), "next"); // 初期配置のうちから
  assert.strictEqual(F.receiving(steps, 1, "3"), "next");
  assert.strictEqual(F.receiving(steps, 1, "1"), null); // パスを出す人は待たない
  assert.strictEqual(F.receiving(steps, 3, "2"), null);
});

test("別の展開に戻る STEP（reset_to）は、今の続きではないので「次」で待たない", () => {
  const s = [{ moves: [], passes: [] }, { reset_to: 0, moves: [], passes: [{ from: "1", to: "5" }] }];
  assert.strictEqual(F.receiving(s, 1, "5"), null);
  assert.strictEqual(F.receiving(s, 0, "5"), null);
  const cont = [{ moves: [], passes: [] }, { reset_to: 1, moves: [], passes: [{ from: "1", to: "5" }] }];
  assert.strictEqual(F.receiving(cont, 1, "5"), "next");
});

test("ドリブルのあとにパス・シュートする人、次に動かない人は止まる（ジャンプストップ）", () => {
  assert.strictEqual(F.stopsAfterDribble(steps, 2, "2"), true); // ドリブルのあと同じSTEPでパス
  assert.strictEqual(F.stopsAfterDribble(steps, 3, "4"), true); // ドリブルのあとシュート
  assert.strictEqual(F.stopsAfterDribble(steps, 2, "3"), false); // ドリブルしていない
  assert.strictEqual(F.stopsAfterDribble(steps, 1, "2"), false);
});

test("次のSTEPでも動き続けるドリブルは、まだ止まらない", () => {
  const s = [
    { moves: [{ p: "1", to: [1, 1], type: "dribble" }], passes: [] },
    { moves: [{ p: "1", to: [2, 2], type: "dribble" }], passes: [] },
    { moves: [], passes: [] }
  ];
  assert.strictEqual(F.stopsAfterDribble(s, 1, "1"), false);
  assert.strictEqual(F.stopsAfterDribble(s, 2, "1"), true); // 次は動かない
});

test("実データの全戦術：どのSTEPでも落ちず、手を出して待つ人が出る", () => {
  const dg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "diagrams.json"), "utf8")).diagrams;
  let ready = 0, stops = 0;
  Object.keys(dg).forEach((id) => {
    const st = dg[id].steps || [];
    for (let k = 0; k <= st.length; k++) {
      ["1", "2", "3", "4", "5"].forEach((p) => {
        const r = F.receiving(st, k, p);
        assert.ok(r === null || r === "now" || r === "next");
        if (r) ready++;
        if (k >= 1 && F.stopsAfterDribble(st, k, p)) stops++;
      });
    }
  });
  assert.ok(ready > 0, "手を出して待つ人が一人も出ない");
  console.log("# 手を出して待つ:", ready, "／止まる:", stops);
});
