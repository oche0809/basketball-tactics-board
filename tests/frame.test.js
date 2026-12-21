// 2Dと3Dが共通で使う「あるSTEPの途中の位置」の計算
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "board.js"), "utf8"), { window });
const { computeStates, frameAt } = window.TBBoard;

const d = {
  inbounder: null, ball: "1",
  players: { 1: [0, 0], 2: [100, 0], 3: [10, 10], 4: [20, 20], 5: [30, 30] },
  steps: [{ moves: [{ p: "1", to: [0, 100], type: "cut" }], passes: [{ from: "1", to: "2" }] }]
};
const states = computeStates(d);
const at = (k, t) => JSON.parse(JSON.stringify(frameAt(d, states, k, t)));

test("STEP 0 は初期配置", () => {
  const f = at(0, 0.3);
  assert.deepStrictEqual(f.pos["1"], [0, 0]);
  assert.strictEqual(f.holder, "1");
  assert.strictEqual(f.flight, null);
});
test("前半は移動し、ボールは持ったまま", () => {
  const f = at(1, 0.275);
  assert.deepStrictEqual(f.pos["1"], [0, 50]);
  assert.strictEqual(f.holder, "1");
  assert.strictEqual(f.flight, null);
});
test("後半はパスが飛ぶ", () => {
  const f = at(1, 0.775);
  assert.deepStrictEqual(f.pos["1"], [0, 100]);
  assert.ok(Math.abs(f.flight.at[0] - 50) < 1e-6 && Math.abs(f.flight.at[1] - 50) < 1e-6);
  assert.strictEqual(f.flight.pass.to, "2");
});
test("終わりは受け手が持つ", () => {
  const f = at(1, 1);
  assert.strictEqual(f.holder, "2");
  assert.strictEqual(f.flight, null);
});

// 守備の位置も同じ関数で返す（2Dと3Dで二重に計算しない）
const dstates = [
  Object.assign({}, states[0], { dpos: { D1: [10, 0] } }),
  Object.assign({}, states[1], { base: Object.assign({}, states[0], { dpos: { D1: [10, 0] } }), dpos: { D1: [10, 40] }, dmoves: [{ id: "D1", from: [10, 0], via: [], to: [10, 40] }] })
];
const dat = (k, t, mode) => JSON.parse(JSON.stringify(frameAt(d, dstates, k, t, mode).dpos));
test("守備：動きモードは攻撃と同じ時間で移動する", () => assert.deepStrictEqual(dat(1, 0.275, "move"), { D1: [10, 20] }));
test("守備：位置モードは初期位置のまま", () => assert.deepStrictEqual(dat(1, 1, "pos"), { D1: [10, 0] }));
test("守備：OFF は空", () => assert.deepStrictEqual(dat(1, 1, "off"), {}));

// スクリーンをかけた選手は、次に動くまで構えたまま
const sd = {
  inbounder: null, ball: "1",
  players: { 1: [0, 0], 2: [100, 0], 3: [10, 10], 4: [20, 20], 5: [30, 30] },
  steps: [
    { moves: [{ p: "3", to: [50, 50], type: "screen", for: "2" }] },
    { moves: [{ p: "2", to: [60, 60], type: "cut" }] },
    { moves: [{ p: "3", to: [70, 70], type: "cut" }] }
  ]
};
const ss = computeStates(sd);
const scr = (k) => JSON.parse(JSON.stringify(frameAt(sd, ss, k, 1).screening));
test("構え：スクリーンをかけた場面と、その次の場面", () => {
  assert.deepStrictEqual(scr(1), { 3: [100, 0] });
  assert.deepStrictEqual(scr(2), { 3: [100, 0] });
});
test("構え：自分が動いたら解く／初期配置はなし", () => {
  assert.deepStrictEqual(scr(3), {});
  assert.deepStrictEqual(scr(0), {});
});
