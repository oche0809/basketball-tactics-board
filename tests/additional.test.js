/* 追加戦術（data/additional_tactics.json）のテスト：node --test tests/ */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const V = require("../validate.js");
global.window = global.window || {};
window.TBValidate = V;
require("../board.js");

const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", f), "utf8"));
const src = read("basketball_tactics_with_u16_setplays.json");
const dg = read("diagrams.json");
const add = read("additional_tactics.json");
const merged = V.mergeAdditional(src, dg, add);
const byId = {};
merged.source.tactics.forEach((t) => { byId[t.id] = t; });
const ADDED = add.tactics.map((a) => a.id);
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---------- データ ----------
test("追加戦術15件がすべて読み込める（エラーなし）", () => {
  assert.strictEqual(add.tactics.length, 15);
  assert.deepStrictEqual(merged.errors, []);
  assert.strictEqual(merged.added.length, 15);
  assert.strictEqual(merged.source.tactics.length, src.tactics.length + 15);
});
test("IDは重複しない（既存とも追加どうしでも）", () => {
  const all = merged.source.tactics.map((t) => t.id);
  assert.strictEqual(new Set(all).size, all.length);
  ADDED.forEach((id) => assert.ok(!src.tactics.some((t) => t.id === id), id + " が既存IDと重複"));
});
test("出典（タイトル・https の URL・種類・確認した箇所・図）がある", () => {
  add.tactics.forEach((a) => {
    assert.ok(a.source_title, a.id);
    assert.match(a.source_url, /^https:\/\//, a.id);
    assert.ok(["web", "pdf", "video"].includes(a.source_type), a.id);
    assert.ok(a.source_section, a.id);
    assert.ok((a.source_figures || []).length, a.id);
    assert.ok(a.verification_note, a.id);
  });
});
// Phase 3（2026-10-01）で元図と STEP ごとに照合し、6項目すべてを確認できたもの。これ以外は false のまま。
const COORD_VERIFIED = ["BLOB-16", "SLOB-09", "SLOB-10", "SLOB-11", "HC-07", "HC-22", "HC-23"];
test("確認状態の整合性（動き確認済み・守備は未登録・座標は照合済みの7件だけ確認済み）", () => {
  add.tactics.forEach((a) => {
    assert.deepStrictEqual(V.validateAdditional(a, src.tactics.map((t) => t.id)), [], a.id);
    assert.strictEqual(a.movement_verified, true, a.id);
    assert.strictEqual(a.animation_status, "animatable", a.id);
    assert.strictEqual(a.defense_model_status, "not_registered", a.id);
    assert.ok(!a.diagram.defense, a.id + " に守備の動作が登録されている");
    if (COORD_VERIFIED.includes(a.id)) {
      assert.strictEqual(a.coordinate_verified, true, a.id);
      assert.strictEqual(a.coordinate_status, "checked_against_source_diagram", a.id);
      assert.strictEqual(a.diagram.layout_status, "source_diagram", a.id);
      assert.strictEqual(a.coordinate_audit.result, "verified", a.id);
      V.COORD_CHECKS.forEach((c) => assert.strictEqual(a.coordinate_audit.checks[c], true, a.id + " " + c));
      assert.ok(a.coordinate_audit.note, a.id);
    } else {
      assert.strictEqual(a.coordinate_verified, false, a.id);
      assert.strictEqual(a.coordinate_status, "approx_from_source_diagram", a.id);
      assert.strictEqual(a.diagram.layout_status, "approx_source_diagram", a.id);
      assert.strictEqual(a.coordinate_audit.result, "not_verified", a.id);
      assert.ok(a.coordinate_audit.unverified.length > 0, a.id + " に確認できなかった理由がない");
    }
  });
  assert.strictEqual(add.tactics.filter((a) => a.coordinate_verified).length, COORD_VERIFIED.length);
});
test("coordinate_verified: true は照合記録がないと通らない（一括 true の防止）", () => {
  const ids = src.tactics.map((t) => t.id);
  const e = (a, s) => V.validateAdditional(a, ids).some((x) => x.includes(s));
  const unv = clone(add.tactics.find((a) => a.id === "BLOB-07"));
  unv.coordinate_verified = true; unv.coordinate_status = "checked_against_source_diagram"; unv.diagram.layout_status = "source_diagram";
  assert.ok(e(unv, "照合記録"));
  const ver = clone(add.tactics.find((a) => a.id === "HC-07"));
  ver.coordinate_audit.checks.cut_directions = false; assert.ok(e(ver, "cut_directions"));
  const ver2 = clone(add.tactics.find((a) => a.id === "HC-07"));
  ver2.coordinate_verified = false; assert.ok(e(ver2, "照合記録が verified なのに"));
  const nv = clone(add.tactics.find((a) => a.id === "HC-13"));
  nv.coordinate_audit.unverified = []; assert.ok(e(nv, "理由"));
  nv.diagram.layout_status = "source_diagram"; assert.ok(e(nv, "source_diagram（確認済み）"));
});

// ---------- 既存データへの影響なし ----------
test("原本・作図のファイル内容は合流で変わらない（既存28件はそのまま）", () => {
  const src0 = read("basketball_tactics_with_u16_setplays.json");
  const dg0 = read("diagrams.json");
  V.mergeAdditional(src, dg, add);
  assert.deepStrictEqual(src, src0);
  assert.deepStrictEqual(dg, dg0);
  src0.tactics.forEach((t, i) => assert.deepStrictEqual(merged.source.tactics[i], t));
  Object.keys(dg0.diagrams).forEach((id) => assert.deepStrictEqual(merged.diagrams.diagrams[id], dg0.diagrams[id]));
  assert.ok(!src0.meta.categories.SPECIAL, "原本に SPECIAL を書き込んでいない");
  assert.ok(merged.source.meta.categories.SPECIAL);
});
test("既存カテゴリのスローイン判定は変わらない", () => {
  assert.strictEqual(V.isThrowIn("BLOB"), true);
  assert.strictEqual(V.isThrowIn("SLOB"), true);
  assert.strictEqual(V.isThrowIn("HALFCOURT"), false);
  assert.strictEqual(V.isThrowIn("SET_U16_PLUS"), false);
});

// ---------- 人数 ----------
test("BLOB/SLOB：コート4人＋スローイン担当1人（コート外）・守備5人", () => {
  ADDED.filter((id) => ["BLOB", "SLOB"].includes(byId[id].category)).forEach((id) => {
    const d = merged.diagrams.diagrams[id];
    assert.strictEqual(d.on_court_players.length, 4, id);
    assert.ok(d.inbounder && !d.on_court_players.includes(d.inbounder), id);
    assert.ok(!V.insideCourt(d.inbound), id + " のスローイン位置がコート内");
    const r = V.validate(d, byId[id]);
    assert.ok(r.ok, id + "：" + r.errors.join(" / "));
    assert.strictEqual(r.defense.players.length, 5, id);
  });
});
test("HALFCOURT：攻撃5人・スローイン担当なし・守備5人", () => {
  ADDED.filter((id) => byId[id].category === "HALFCOURT").forEach((id) => {
    const d = merged.diagrams.diagrams[id];
    assert.strictEqual(d.on_court_players.length, 5, id);
    assert.strictEqual(d.inbounder, null, id);
    const r = V.validate(d, byId[id]);
    assert.ok(r.ok, id + "：" + r.errors.join(" / "));
    assert.strictEqual(r.defense.players.length, 5, id);
  });
});
test("SPECIAL-01：資料どおりサイドスローイン（コート4人＋スローイン担当1人）・守備5人", () => {
  const t = byId["SPECIAL-01"], d = merged.diagrams.diagrams["SPECIAL-01"];
  assert.strictEqual(t.inbound_type, "sideline");
  assert.strictEqual(V.isThrowIn("SPECIAL", d), true);
  assert.strictEqual(d.on_court_players.length, 4);
  assert.strictEqual(d.inbounder, "2");
  const r = V.validate(d, t);
  assert.ok(r.ok, r.errors.join(" / "));
  assert.strictEqual(r.defense.players.length, 5);
});
test("SPECIAL：スローインなし（none）は5人、inbound_type とスローイン担当の食い違いは不可", () => {
  const hc = clone(merged.diagrams.diagrams["HC-07"]);
  assert.ok(V.validate(hc, { category: "SPECIAL", inbound_type: "none", steps: byId["HC-07"].steps }).ok);
  const r1 = V.validate(hc, { category: "SPECIAL", inbound_type: "sideline", steps: byId["HC-07"].steps });
  assert.ok(r1.errors.some((e) => e.includes("スローイン担当が設定されていません")));
  const sp = clone(merged.diagrams.diagrams["SPECIAL-01"]);
  sp.on_court_players.push("2"); sp.players["2"] = [75, 90]; // 5人＋I
  const r2 = V.validate(sp, byId["SPECIAL-01"]);
  assert.ok(r2.errors.some((e) => e.includes("コート上の選手は4人")));
  const r3 = V.validate(merged.diagrams.diagrams["SPECIAL-01"], Object.assign({}, byId["SPECIAL-01"], { inbound_type: undefined }));
  assert.ok(r3.errors.some((e) => e.includes("inbound_type")));
});

// ---------- アニメーション（位置の計算） ----------
test("15件とも最後のSTEPまで計算でき、攻撃は常に5人・守備は5人・6人にならない", () => {
  ADDED.forEach((id) => {
    const d = merged.diagrams.diagrams[id];
    const withDef = Object.assign({}, d, { defense: V.validate(d, byId[id]).defense });
    const st = window.TBBoard.computeStates(withDef);
    assert.strictEqual(st.length, d.steps.length + 1, id);
    st.forEach((s, k) => {
      const offense = Object.keys(s.pos).filter((p) => s.pos[p]);
      assert.strictEqual(offense.length, 5, id + " STEP " + k + " の攻撃が " + offense.length + " 人");
      assert.ok(Object.keys(s.dpos).length <= 5, id + " の守備が6人以上");
      assert.ok(offense.includes(String(s.holder)), id + " STEP " + k + " のボール保持者がいない");
    });
  });
});
test("パス・スクリーン・シュートの選手は攻撃の5人（スクリーンの相手・シュートする選手が存在する）", () => {
  ADDED.forEach((id) => {
    const d = merged.diagrams.diagrams[id];
    const off = V.offenseIds(d);
    let passes = 0, screens = 0;
    d.steps.forEach((s, i) => {
      (s.passes || []).forEach((p) => { passes++; assert.ok(off.includes(p.from) && off.includes(p.to), id + " STEP " + (i + 1)); });
      (s.moves || []).forEach((m) => { if (m.type === "screen") { screens++; assert.ok(off.includes(m.for), id); } });
      if (s.shot) assert.ok(off.includes(s.shot), id + " STEP " + (i + 1) + " のシュート");
    });
    assert.ok(passes + d.steps.filter((s) => s.options).length > 0, id + " にパス（または選択肢）がない");
    assert.ok(screens > 0 || id === "BLOB-07", id + " にスクリーンがない");
  });
});
test("「自分を見る」用に、攻撃5人全員の役割がある", () => {
  ADDED.forEach((id) => {
    const d = merged.diagrams.diagrams[id];
    V.offenseIds(d).forEach((p) => assert.ok(d.roles_ja[p], id + " O" + p + " の役割がない"));
  });
});

// ---------- 不正データの検出 ----------
const base = () => clone(add.tactics.find((a) => a.id === "HC-07"));
test("不正な追加データを検出する", () => {
  const ids = src.tactics.map((t) => t.id);
  const e = (a, s) => V.validateAdditional(a, ids).some((x) => x.includes(s));
  let a = base(); a.id = "HC-01"; assert.ok(e(a, "重複"));
  a = base(); delete a.source_url; assert.ok(e(a, "source_url"));
  a = base(); a.diagram.players = {}; assert.ok(e(a, "初期配置"));
  a = base(); a.animation_status = "motion_rule_only"; assert.ok(e(a, "固定の5人 STEP"));
  // 概算座標（approx_from_source_diagram）のままの戦術を true にしたら検出する（HC-07 は Phase 3 で照合済みのため HC-13 を使う）
  a = clone(add.tactics.find((x) => x.id === "HC-13")); a.coordinate_verified = true; assert.ok(e(a, "coordinate_verified は false"));
  a = base(); a.steps = []; assert.ok(e(a, "steps"));
  a = base(); a.movement_verified = false; a.verified = false; assert.ok(e(a, "animatable には movement_verified"));
  a = base(); a.animation_status = "done"; assert.ok(e(a, "animation_status"));
  const dup = V.mergeAdditional(src, dg, { tactics: [base(), base()] });
  assert.strictEqual(dup.added.length, 1);
  assert.ok(dup.errors.some((x) => x.includes("重複")));
});
// ---------- Phase 3 で追加 ----------
test("統合後の戦術数＝原本の件数＋追加15件（原本は28件・合計43件）", () => {
  assert.strictEqual(src.tactics.length, 28);
  assert.strictEqual(merged.source.tactics.length, 43);
  const cats = {};
  merged.source.tactics.forEach((t) => { cats[t.category] = (cats[t.category] || 0) + 1; });
  assert.deepStrictEqual(cats, { BLOB: 12, SLOB: 11, HALFCOURT: 11, SET_U16_PLUS: 8, SPECIAL: 1 });
});
test("真偽値・許可値の型（movement_verified / coordinate_verified / animation_status）", () => {
  add.tactics.forEach((a) => {
    assert.strictEqual(typeof a.movement_verified, "boolean", a.id);
    assert.strictEqual(typeof a.coordinate_verified, "boolean", a.id);
    assert.ok(V.ANIM_STATUS.includes(a.animation_status), a.id);
  });
});
test("STEP の参照（src・reset_to・選手番号）が正しい", () => {
  ADDED.forEach((id) => {
    const t = byId[id], d = merged.diagrams.diagrams[id], off = V.offenseIds(d);
    d.steps.forEach((s, i) => {
      assert.ok(s.src.length && s.src.every((k) => k >= 0 && k < t.steps.length), id + " STEP " + (i + 1) + " の src");
      if (s.reset_to !== undefined) assert.ok(s.reset_to >= 0 && s.reset_to <= i, id + " STEP " + (i + 1) + " の reset_to");
      (s.moves || []).forEach((m) => assert.ok(off.includes(m.p), id));
      (s.options || []).forEach((o) => assert.ok(off.includes(o.from) && off.includes(o.to), id));
    });
    assert.strictEqual(d.source_steps_ja.length, t.steps.length, id + " の日本語訳の数");
  });
});
test("シュート・ロブは資料の文に書かれた STEP だけ（シュートする選手はボールを持っている）", () => {
  const SHOT_WORDS = /shot|shoot|lay-up|lay-in|layup|dunk/i;
  let shots = 0, lobs = 0;
  ADDED.forEach((id) => {
    const t = byId[id], d = merged.diagrams.diagrams[id];
    const st = window.TBBoard.computeStates(d);
    d.steps.forEach((s, i) => {
      const text = s.src.map((k) => t.steps[k]).join(" ");
      if (s.shot) {
        shots++;
        assert.match(text, SHOT_WORDS, id + " STEP " + (i + 1) + "：資料の文にシュートの記載がない");
        assert.strictEqual(String(st[i + 1].holder), String(s.shot), id + " STEP " + (i + 1) + "：シュートする選手がボールを持っていない");
      }
      (s.passes || []).filter((p) => p.type === "lob").forEach(() => {
        lobs++;
        assert.match(text, /lob/i, id + " STEP " + (i + 1) + "：資料の文にロブの記載がない");
      });
    });
  });
  // 資料にシュートが「選手を決めて」書かれていない戦術には shot を付けない（選択肢の線で示す）
  ["BLOB-17", "SLOB-09", "SPECIAL-01", "HC-22", "HC-23"].forEach((id) =>
    assert.ok(!merged.diagrams.diagrams[id].steps.some((s) => s.shot), id + " に shot がある"));
  // ロブは資料に書かれた SLOB-10（Fran）・SLOB-11（Pistons）だけ
  ADDED.filter((id) => !["SLOB-10", "SLOB-11"].includes(id)).forEach((id) =>
    assert.ok(!merged.diagrams.diagrams[id].steps.some((s) => (s.passes || []).some((p) => p.type === "lob")), id + " にロブがある"));
  assert.strictEqual(shots, 12);
  assert.strictEqual(lobs, 2);
});
test("資料に書かれた守備（source_specific_defense）は HC-23 だけ・アニメーションには使わない", () => {
  add.tactics.forEach((a) => {
    if (a.id === "HC-23") {
      assert.ok(a.source_specific_defense.described_in_source.includes("x3"));
      assert.strictEqual(a.source_specific_defense.registered_as_animation, false);
    } else assert.ok(!a.source_specific_defense, a.id);
    assert.ok(!a.diagram.defense, a.id);
  });
});
test("左右反転しても人数と STEP 数は変わらない（反転は表示だけ）", () => {
  ADDED.forEach((id) => {
    const d = merged.diagrams.diagrams[id];
    const st = window.TBBoard.computeStates(d);
    st.forEach((s) => Object.values(s.pos).forEach((p) => { if (p) { const m = 150 - p[0]; assert.ok(m >= -20 && m <= 170, id); } }));
    assert.strictEqual(st.length, d.steps.length + 1, id);
  });
});
test("追加データがなくても既存の一覧はそのまま", () => {
  const r = V.mergeAdditional(src, dg, { tactics: [] });
  assert.strictEqual(r.source, src);
  assert.strictEqual(r.diagrams, dg);
});
