/*
 * 3Dコート（three.js）
 * 位置の計算は board.js の TBBoard.frameAt を使う（2Dとずれない）。
 * 描くのは「呼ばれたとき」と「視点を動かしたとき」だけ（iPadの電池のため）。
 */
(function () {
  "use strict";
  var T = window.THREE;
  var view = null; // 画面を移っても1つを使い回す（WebGLの作りすぎを防ぐ）

  // 2Dの座標（1 = 10cm）→ 3D（m）。エンドラインが z=0、ゴールは画面の奥
  function wx(x) { return (x - 75) / 10; }
  function wz(y) { return y / 10; }

  function canvasTexture(w, h, paint) {
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    paint(c.getContext("2d"), w, h);
    var tex = new T.CanvasTexture(c);
    tex.encoding = T.sRGBEncoding;
    tex.anisotropy = 4;
    return tex;
  }
  function mat(color) { return new T.MeshLambertMaterial({ color: color }); }
  function mesh(geo, material, parent, x, y, z) {
    var m = new T.Mesh(geo, material);
    m.position.set(x || 0, y || 0, z || 0);
    parent.add(m);
    return m;
  }

  /* ---------- コートとゴール ---------- */
  function courtTexture() {
    var S = 10; // 1単位 = 10px
    return canvasTexture(194 * S, 162 * S, function (g) {
      g.scale(S, S);
      g.translate(22, 20);
      g.fillStyle = "#1a1210"; g.fillRect(-22, -20, 194, 162);
      g.fillStyle = "#2e1e14"; g.fillRect(0, 0, 150, 140);
      g.fillStyle = "#3b2618"; g.fillRect(50.5, 0, 49, 58);
      g.strokeStyle = "#c4c6cc"; g.lineWidth = 0.8;
      g.strokeRect(0, 0, 150, 140);
      [
        "M50.5 0 L50.5 58 L99.5 58 L99.5 0",
        "M57 58 A18 18 0 0 0 93 58",
        "M9 0 L9 29.9 A67.5 67.5 0 0 0 141 29.9 L141 0",
        "M62.5 12 L62.5 15.75 A12.5 12.5 0 0 0 87.5 15.75 L87.5 12",
        "M57 140 A18 18 0 0 1 93 140"
      ].forEach(function (p) { g.stroke(new Path2D(p)); });
      g.setLineDash([3, 3]);
      g.stroke(new Path2D("M57 58 A18 18 0 0 1 93 58"));
    });
  }

  function addCourt(scene) {
    var floor = mesh(new T.PlaneGeometry(19.4, 16.2), new T.MeshLambertMaterial({ map: courtTexture() }), scene, 0, 0, 6.1);
    floor.rotation.x = -Math.PI / 2;
    // ゴール（リム 3.05m、エンドラインから 1.575m）
    mesh(new T.BoxGeometry(1.8, 1.05, 0.04), new T.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }), scene, 0, 3.425, 1.2);
    var frame = mat(0x555a66);
    mesh(new T.BoxGeometry(0.59, 0.03, 0.02), frame, scene, 0, 3.5, 1.23);
    mesh(new T.BoxGeometry(0.03, 0.45, 0.02), frame, scene, -0.295, 3.28, 1.23);
    mesh(new T.BoxGeometry(0.03, 0.45, 0.02), frame, scene, 0.295, 3.28, 1.23);
    var rim = mesh(new T.TorusGeometry(0.225, 0.015, 8, 32), mat(0xea580c), scene, 0, 3.05, 1.575);
    rim.rotation.x = Math.PI / 2;
    var net = mesh(new T.CylinderGeometry(0.22, 0.15, 0.42, 16, 3, true), new T.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.6 }), scene, 0, 2.84, 1.575);
    net.renderOrder = 1;
    mesh(new T.CylinderGeometry(0.08, 0.08, 3.4, 12), frame, scene, 0, 1.7, -2.0);
    mesh(new T.BoxGeometry(0.1, 0.1, 3.2), frame, scene, 0, 3.3, -0.42);
  }

  /* ---------- 人形：丸い端の棒をつないだ一色のデッサン人形（身長 約170cm） ----------
   * 関節ごとに分けて、あとで動かせるようにする。色は画面で指定どおりに見えるよう変換する。
   */
  var HIP = 0.84, WAIST = 0.9, THIGH = 0.38, SHIN = 0.36, ANKLE = 0.1;
  var geoCache = {};
  function geo(key, make) { return geoCache[key] || (geoCache[key] = make()); } // 形は全員で使い回す
  function capsule(r, len) { return geo("c" + r + "/" + len, function () { return new T.CapsuleGeometry(r, len, 6, 14); }); }
  function sphere(r) { return geo("s" + r, function () { return new T.SphereGeometry(r, 20, 14); }); }
  function solid(color) { return mat(new T.Color(color).convertSRGBToLinear()); }

  function limb(parent, x, y, upperLen, lowerLen, r1, r2, material) {
    var root = new T.Group(); root.position.set(x, y, 0); parent.add(root);
    mesh(capsule(r1, upperLen - 0.02), material, root, 0, -upperLen / 2, 0);
    var joint = new T.Group(); joint.position.y = -upperLen; root.add(joint);
    mesh(capsule(r2, lowerLen - 0.01), material, joint, 0, -lowerLen / 2, 0);
    return { root: root, joint: joint, end: -lowerLen };
  }

  function hand(arm, side, material) {
    var h = new T.Group(); h.position.y = arm.end - 0.045; arm.joint.add(h);
    mesh(sphere(0.05), material, h).scale.set(0.55, 1.1, 0.95);
    for (var i = 0; i < 4; i++) mesh(capsule(0.014, 0.055), material, h, 0, -0.07, (i - 1.5) * 0.026);
    var thumb = mesh(capsule(0.016, 0.035), material, h, -side * 0.012, -0.025, 0.055);
    thumb.rotation.x = -0.7;
    return h;
  }

  var shadowTex = null;
  function contactShadow(root) {
    shadowTex = shadowTex || canvasTexture(128, 128, function (c) {
      var g = c.createRadialGradient(64, 64, 6, 64, 64, 64);
      g.addColorStop(0, "rgba(0,0,0,0.85)"); g.addColorStop(0.65, "rgba(0,0,0,0.5)"); g.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    });
    var m = mesh(geo("shadow", function () { return new T.PlaneGeometry(1.0, 0.9); }),
      new T.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }), root, 0, 0.006, 0);
    m.rotation.x = -Math.PI / 2;
    return m;
  }

  function numberPlate(text, color, w, h) {
    return new T.MeshBasicMaterial({
      transparent: true,
      map: canvasTexture(128, 128, function (g) {
        g.fillStyle = color; g.font = "bold " + (text.length > 1 ? 74 : 96) + "px sans-serif";
        g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 64, 68);
      })
    });
  }

  var TAG_W = 0.8;
  function nameTagTexture(text, color) {
    return canvasTexture(160, 80, function (c) {
      c.font = "bold 46px sans-serif";
      var w = Math.min(156, c.measureText(text).width + 30), x = (160 - w) / 2, r = 12;
      c.beginPath();
      c.moveTo(x + r, 6);
      c.arcTo(x + w, 6, x + w, 74, r); c.arcTo(x + w, 74, x, 74, r);
      c.arcTo(x, 74, x, 6, r); c.arcTo(x, 6, x + w, 6, r);
      c.fillStyle = color; c.fill();
      c.fillStyle = "#fff"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, 80, 42);
    });
  }

  function makePlayer(label, defense) {
    var body = solid(defense ? 0x39425a : 0xe6e8ee); // 守備は濃紺、攻撃は白
    var root = new T.Group();
    var g = new T.Group(); root.add(g); // 体（札と足元の輪は root に置く）

    mesh(capsule(0.115, 0.1), body, g, 0, HIP, 0).rotation.z = Math.PI / 2;
    // 腰から上は別のまとまりにして、脚を動かさずに上体だけ倒せるようにする
    var upper = new T.Group(); upper.position.y = WAIST; g.add(upper);
    mesh(capsule(0.112, 0.09), body, upper, 0, 0.08, 0);
    mesh(capsule(0.15, 0.13), body, upper, 0, 0.27, 0).scale.set(1.08, 1, 0.74);
    mesh(capsule(0.042, 0.06), body, upper, 0, 0.5, 0.005);
    var head = new T.Group(); head.position.y = 0.65; upper.add(head);
    mesh(sphere(0.12), body, head).scale.set(0.95, 1.05, 1);

    var parts = { head: head, upper: upper, arms: [], legs: [], feet: [], hands: [] };
    [-1, 1].forEach(function (s) {
      mesh(sphere(0.072), body, upper, s * 0.2, 0.42, 0);
      var arm = limb(upper, s * 0.215, 0.42, 0.29, 0.27, 0.058, 0.05, body);
      arm.root.rotation.z = s * 0.12;
      arm.joint.rotation.x = -0.25;
      parts.hands.push(hand(arm, s, body));
      parts.arms.push(arm);
      var leg = limb(g, s * 0.11, HIP - 0.02, THIGH, SHIN, 0.08, 0.064, body);
      var ankle = new T.Group(); ankle.position.y = leg.end; leg.joint.add(ankle);
      mesh(capsule(0.06, 0.13), body, ankle, 0, -0.038, 0.05).rotation.x = Math.PI / 2;
      parts.legs.push(leg);
      parts.feet.push(ankle);
    });
    var shadow = contactShadow(root);

    // 頭の上の名札。選んだ選手は緑の「自分」に差し替える
    var names = {
      normal: nameTagTexture(defense ? label : "O" + label, defense ? "#dc2626" : "#1d4ed8"),
      mine: nameTagTexture("自分", "#15803d")
    };
    var tag = new T.Sprite(new T.SpriteMaterial({ depthTest: false, map: names.normal }));
    tag.scale.set(TAG_W, TAG_W / 2, 1);
    tag.position.y = 1.93;
    tag.renderOrder = 2;
    root.add(tag);

    var ring = mesh(new T.RingGeometry(0.34, 0.45, 32), new T.MeshBasicMaterial({ color: 0x22c55e }), root, 0, 0.012, 0);
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;

    // スローイン担当の「I」
    var ib = new T.Sprite(new T.SpriteMaterial({
      depthTest: false,
      map: canvasTexture(128, 128, function (c) {
        c.beginPath(); c.arc(64, 64, 56, 0, Math.PI * 2);
        c.fillStyle = "#fff"; c.fill(); c.lineWidth = 12; c.strokeStyle = "#1d4ed8"; c.stroke();
        c.fillStyle = "#1d4ed8"; c.font = "bold 80px sans-serif";
        c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("I", 64, 68);
      })
    }));
    ib.scale.set(0.3, 0.3, 1);
    ib.position.y = 2.3;
    ib.renderOrder = 2;
    ib.visible = false;
    root.add(ib);

    root.userData = { parts: parts, body: g, ring: ring, shadow: shadow, ib: ib, tag: tag, names: names };
    return root;
  }

  /* ---------- 姿勢 ----------
   * p = { run: 走りの強さ0〜1, phase: 足の周期, crouch: ひざの曲げ,
   *       arms: [右, 左] それぞれ { x: 前に上げる, z: 横に開く, e: ひじ } }
   */
  function pose(g, p) {
    var u = g.userData, run = p.run || 0, ph = p.phase || 0, c = p.crouch || 0;
    u.parts.legs.forEach(function (leg, i) {
      var s = i ? -1 : 1, swing = Math.sin(ph) * s;
      var bend = Math.max(0, Math.cos(ph) * s) * 1.3 * run;
      leg.root.rotation.x = -c - swing * 0.7 * run;
      leg.joint.rotation.x = c * 2 + bend;
      leg.root.rotation.z = (i ? 1 : -1) * (p.wide || 0);
    });
    var lean = c * 0.8 + run * 0.14;
        var low = Math.min.apply(null, u.parts.legs.map(function (leg) {
      var th = leg.root.rotation.x, kn = th + leg.joint.rotation.x;
      return HIP - 0.02 - (THIGH * Math.cos(th) + SHIN * Math.cos(kn)) * Math.cos(leg.root.rotation.z);
    }));
    u.drop = ANKLE - low;
    u.body.position.y = u.drop + Math.abs(Math.cos(ph)) * 0.03 * run;
    u.parts.upper.rotation.x = lean;
    u.parts.head.rotation.x = -lean * 0.7; // 顔は前を向く
    u.parts.legs.forEach(function (leg, i) {
      u.parts.feet[i].rotation.set(-(leg.root.rotation.x + leg.joint.rotation.x), 0, -leg.root.rotation.z);
    });
    u.parts.arms.forEach(function (arm, i) {
      var side = i ? 1 : -1, swing = Math.sin(ph) * (i ? 1 : -1);
      var a = (p.arms && p.arms[i]) || { x: -swing * 0.8 * run, z: 0.12, e: -0.25 - 0.9 * run };
      arm.root.rotation.x = a.x - lean; // 上体を倒しても腕の向きは変えない
      arm.root.rotation.z = side * a.z;
      arm.joint.rotation.x = a.e;
      u.parts.hands[i].rotation.y = a.turn ? (i ? -1 : 1) * a.turn : 0;
    });
  }

  var ARMS_HOLD = { x: -0.5, z: -0.08, e: -1.2 };   // 胸の前でボールを持つ
  var ARMS_PUSH = { x: -1.35, z: 0.02, e: -0.15 };  // パスを出した直後
  var ARMS_CATCH = { x: -1.1, z: 0.05, e: -0.6 };   // 受ける
  var ARMS_SHOOT = { x: -2.7, z: 0.05, e: -0.35, turn: Math.PI / 2 };  // シュート
  var ARMS_SCREEN = { x: -0.4, z: -0.24, e: -0.6 }; // スクリーン（体の前で組む）
  var ARMS_GUARD = { x: -0.35, z: 0.95, e: -0.5 };  // 守備の構え
  var ARMS_READY = { x: -1.05, z: 0.35, e: -0.45 }; // 受ける準備（両手を少し開いて胸の前に出す）
  function ease3(u) { return u * u * (3 - 2 * u); }
  // 守備の腕の形（defense3d.js の名前 → 角度）。swing は走るときの振り（基本の動きにまかせる）
  var DEF_ARMS = {
    swing: null,
    guard: ARMS_GUARD,
    up: { x: -1.6, z: 0.45, e: -0.8 },     // 両手を肩の上に上げる
    high: { x: -2.9, z: 0.15, e: -0.1 },   // 片手をまっすぐ高く
    lane: { x: -1.5, z: 0.9, e: -0.12 },   // パスコースへ腕を伸ばす
    spread: { x: -0.7, z: 1.1, e: -0.5 },  // 両手を広げる
    elbows: { x: -0.9, z: 0.95, e: -1.25 } // ひじを張る
  };

  function fade(g, on) {
    if (!!g.userData.faded === on) return;
    g.userData.faded = on;
    g.traverse(function (c) {
      var m = c.material;
      if (!m || c === g.userData.ring || c === g.userData.shadow) return;
      if (m.userData.base === undefined) m.userData.base = m.transparent;
      m.transparent = on || m.userData.base;
      m.opacity = on ? 0.25 : 1;
      m.depthWrite = !on;
      m.needsUpdate = true;
    });
  }

  function pathLength(pts) {
    var s = 0;
    for (var i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return s;
  }
  // 角度 a から b へ、近い回り方で w（0〜1）だけ寄せる
  function turn(a, b, w) { return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * w; }
  function yaw(from, to, fallback) {
    var dx = to[0] - from[0], dz = to[1] - from[1];
    return dx * dx + dz * dz > 0.01 ? Math.atan2(dx, dz) : fallback;
  }

  // 星（毎回同じ場所）
  function addStars(scene) {
    var pts = [], seed = 7;
    function rand() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var i = 0; i < 320; i++) {
      var a = rand() * Math.PI * 2;
      pts.push(Math.cos(a) * 32, rand() * 18, Math.sin(a) * 32 + 6);
    }
    var g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
    scene.add(new T.Points(g, new T.PointsMaterial({ color: 0x8b93a3, size: 0.12 })));
  }

  /* ---------- 画面 ---------- */
  function View() {
    var self = this;
    this.renderer = new T.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputEncoding = T.sRGBEncoding;
    this.scene = new T.Scene();
    this.scene.background = canvasTexture(4, 256, function (g) {
      var grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, "#07080c"); grad.addColorStop(0.55, "#1b1310"); grad.addColorStop(1, "#2c1c12");
      g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
    });
    addStars(this.scene);
    this.scene.add(new T.HemisphereLight(0xffffff, 0x6a5a4e, 0.8));
    var sun = new T.DirectionalLight(0xffffff, 0.5);
    sun.position.set(-4, 10, 12);
    this.scene.add(sun);
    this.camera = new T.PerspectiveCamera(40, 1.2, 0.1, 200);
    addCourt(this.scene);

    this.players = {}; // "O1"〜"O5"・"D1"〜"D5"
    this.ball = mesh(new T.SphereGeometry(0.123, 20, 16), mat(0xf97316), this.scene);
    var seam = new T.MeshBasicMaterial({ color: 0x5b2a0c });
    mesh(new T.TorusGeometry(0.123, 0.004, 4, 32), seam, this.ball);
    mesh(new T.TorusGeometry(0.123, 0.004, 4, 32), seam, this.ball).rotation.y = Math.PI / 2;

    // 全体を見る視点：初期はセンターライン側の斜め上（2Dと同じ向き）
    this.orbit = { theta: 0, phi: 0.82, zoom: 1 };
    this.target = new T.Vector3(0, 0.3, 5.2);
    this.turned = { yaw: 0, pitch: 0 }; // 指で見回した分
    this.eye = null;
    this.paths = new T.Group(); this.scene.add(this.paths);
    this.label = document.createElement("div"); this.label.className = "view3d-label"; this.label.hidden = true;
    this.caption = document.createElement("div"); this.caption.className = "view3d-caption";
    this.renderer.domElement.addEventListener("webglcontextrestored", function () { setTimeout(function () { self.render(); }, 0); });
    this.bindPointer(this.renderer.domElement);
    this.resizer = window.ResizeObserver ? new ResizeObserver(function () { self.render(); }) : null;
  }

  View.prototype.bindPointer = function (el) {
    var self = this, pts = {};
    function spread() {
      var k = Object.keys(pts);
      return k.length < 2 ? 0 : Math.hypot(pts[k[0]][0] - pts[k[1]][0], pts[k[0]][1] - pts[k[1]][1]);
    }
    el.addEventListener("pointerdown", function (e) { pts[e.pointerId] = [e.clientX, e.clientY]; el.setPointerCapture(e.pointerId); });
    el.addEventListener("pointermove", function (e) {
      var prev = pts[e.pointerId];
      if (!prev) return;
      var before = spread();
      pts[e.pointerId] = [e.clientX, e.clientY];
      if (Object.keys(pts).length > 1) {
        var after = spread();
        if (before && after) self.zoom(before / after);
      } else if (self.eye) {
        self.turned.yaw += (e.clientX - prev[0]) * 0.006;
        self.turned.pitch = Math.max(-1, Math.min(1, self.turned.pitch + (e.clientY - prev[1]) * 0.004));
      } else {
        self.orbit.theta -= (e.clientX - prev[0]) * 0.008;
        self.orbit.phi = Math.max(0.05, Math.min(1.45, self.orbit.phi - (e.clientY - prev[1]) * 0.006));
      }
      self.render();
    });
    function up(e) { delete pts[e.pointerId]; }
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", function (e) { e.preventDefault(); self.zoom(Math.exp(e.deltaY * 0.001)); self.render(); }, { passive: false });
  };
  View.prototype.faceFront = function () { this.turned = { yaw: 0, pitch: 0 }; };
  View.prototype.zoom = function (f) { if (this.eye) return; this.orbit.zoom = Math.max(0.35, Math.min(1.8, this.orbit.zoom * f)); };

  View.prototype.attach = function (container) {
    this.container = container;
    container.appendChild(this.renderer.domElement);
    container.appendChild(this.label);
    container.appendChild(this.caption);
    if (this.resizer) { this.resizer.disconnect(); this.resizer.observe(container); }
  };

  View.prototype.player = function (key) {
    if (!this.players[key]) {
      var defense = key.charAt(0) === "D";
      this.players[key] = makePlayer(defense ? key : key.slice(1), defense);
      this.scene.add(this.players[key]);
    }
    return this.players[key];
  };

  // k, t は2Dの作戦盤と同じ。シュートは動きが終わったあと（t が 1 になった瞬間）に飛ばす
  View.prototype.draw = function (board, k, t) {
    var self = this;
    var played = this.last && this.last.board === board && this.last.k === k;
    var justEnded = played && this.last.t < 1 && t >= 1;
    var keep = played && this.last.t >= 1 && t >= 1; // 同じ場面の描き直し
    // 別の戦術を開いたら、視点を最初に戻す
    if (this.last && this.last.board !== board) { this.orbit = { theta: 0, phi: 0.82, zoom: 1 }; this.turned = { yaw: 0, pitch: 0 }; this.eye = null; }
    this.last = { board: board, k: k, t: t };
    if (!keep) {
      cancelAnimationFrame(this.shotRaf);
      // 場面を直接開いたとき（動きを再生していないとき）は、打ち終わった状態にする
      this.shot = t >= 1 && !justEnded ? 1 : 0;
    }
    var step = k > 0 ? board.d.steps[k - 1] : null;
    // 字幕は右の欄の見出しと同じ文
    this.caption.textContent = step ? step.label : "まず5人の位置とボールを確認しよう";
    if (justEnded && step && step.shot) {
      var t0 = null;
      var frame = function (now) {
        if (t0 === null) t0 = now;
        self.shot = Math.max(0.001, Math.min(1, (now - t0) / self.shotTime(board)));
        self.busy = self.shot < 1;
        self.pose(board, k, 1);
        if (self.shot < 1) self.shotRaf = requestAnimationFrame(frame);
      };
      this.shotRaf = requestAnimationFrame(frame);
    }
    this.busy = t < 1; // 動きの再生中
    this.pose(board, k, t);
  };

  // シュートにかける時間（再生の速さに合わせる）
  View.prototype.shotTime = function (board) { return 1100 / (board.opts.speed || 1); };

  View.prototype.pose = function (board, k, t) {
    var self = this, o = board.opts, d = board.d;
    var f = window.TBBoard.frameAt(d, board.states, k, t, o.defenseMode || "off");
    // 次のSTEPに進む瞬間の向きを覚える（止まったまま向きを変えるとき、なめらかに回すため）。戻る・最初からのときは覚えない
    if (this.poseBoard !== board || this.poseK !== k) {
      this.startFace = {};
      if (this.poseBoard === board && t < 0.05) Object.keys(this.players).forEach(function (key) { self.startFace[key] = self.players[key].rotation.y; });
      this.poseBoard = board;
      this.poseK = k;
    }
    var FW = window.TBFootwork3D, steps = d.steps || [];
    // 止まったまま向きを変える（ピボット）：前のSTEPの向きから、足を踏みかえながらなめらかに回る
    function pivot(key, face, ps, still) {
      var s0 = self.startFace && self.startFace[key];
      if (!still || s0 === undefined || f.t >= 1) return face;
      var g = Math.atan2(Math.sin(face - s0), Math.cos(face - s0)), u = ease3(Math.min(1, f.t / 0.45));
      if (Math.abs(g) > 0.5 && u < 1) {
        ps.run = Math.max(ps.run || 0, 0.3 * Math.sin(Math.PI * u));
        ps.phase = (ps.phase || 0) + u * Math.abs(g) * 2.5;
        ps.wide = Math.max(ps.wide || 0, 0.16);
      }
      return s0 + g * u;
    }
    Object.keys(this.players).forEach(function (key) { self.players[key].visible = false; });
    function X(p) { var q = board.X(p); return [wx(q[0]), wz(q[1])]; }
    var rim = [0, 1.575];
    var holderPos = f.holder && f.pos[f.holder] ? X(f.pos[f.holder]) : null;
    var flight = f.flight, ballGround = flight ? X(flight.at) : holderPos || rim;
    var shooter = this.shot && f.step && f.pos[f.step.shot] ? f.step.shot : null;

    // 走っている強さ（動き始めと終わりはなめらかに）
    function runAmp(um) { return um >= 1 || um <= 0 ? 0 : Math.min(1, um * 7, (1 - um) * 7); }
    // 道のりから「足の周期」と進む向きを出す
    function motion(pts) {
      var len = pathLength(pts.map(X));
      if (len < 0.15) return null;
      var u = Math.max(0, Math.min(1, f.um));
      var P = window.TBBoard.pointAt;
      var a = X(P(pts, Math.max(0, u - 0.03))), b = X(P(pts, Math.min(1, u + 0.03)));
      return { run: runAmp(f.um), dist: len * u, dir: yaw(a, b, 0) };
    }
    function place(key, q) {
      var g = self.player(key);
      g.visible = true;
      g.position.set(q[0], 0, q[1]);
      return g;
    }

    var dribble = null;
    window.TBBoard.PIDS.forEach(function (p) {
      if (!f.pos[p]) return; // 位置が不明な選手は出さない
      var raw = f.pos[p], q = X(raw), g = place("O" + p, q);
      var outside = raw[1] < 0 || raw[0] < 0 || raw[0] > 150;
      var mv = null;
      f.moves.forEach(function (m) { if (m.p === p) mv = m; });
      var mo = mv ? motion(f.paths[p]) : null;
      var holds = p === f.holder && !flight;

      // ボールを持つ人はゴールを、コート外の人はコートの中を、ほかはボールを向く
      var face = yaw(q, holds ? (outside ? [0, 6] : rim) : ballGround, g.rotation.y);
      var ps = { run: 0, phase: 0, crouch: holds ? 0.45 : 0.25 };
      if (mo) {
        ps.run = mo.run;
        ps.crouch += (0.2 - ps.crouch) * mo.run;
        ps.phase = mo.dist * 3.6;
        face = turn(face, mo.dir, mo.run);
      }
      if (holds) ps.arms = [ARMS_HOLD, ARMS_HOLD];
      if (mv && mv.type === "dribble" && holds && mo && mo.run > 0) {
        var beat = Math.abs(Math.cos(mo.dist * 2.6));
        ps.arms = [{ x: -0.35 - 0.25 * beat, z: 0.3, e: -0.6 - 0.35 * beat, turn: Math.PI / 2 }, null];
        dribble = { beat: beat };
      }
      // スクリーン：着いたら足を開いて止まり、味方が来る方を向く
      var setting = mv ? mv.type === "screen" && !(mo && mo.run > 0.5) && f.um > 0.5 : !!f.screening[p] && p !== f.holder && p !== shooter;
      if (setting) {
        var mate = f.screening[p];
        if (mate) face = yaw(q, X(mate), face);
        ps.wide = 0.22; ps.crouch = 0.22; ps.arms = [ARMS_SCREEN, ARMS_SCREEN];
      }
      // 受ける準備：パスを受ける前から、ひざを曲げて手を出して待つ（動いている間は走りを優先、着いたら構える）
      var rcv = !holds && !setting ? FW.receiving(steps, k, p) : null;
      if (rcv && (!mv || f.um >= 0.85)) { ps.run = 0; ps.phase = 0; ps.crouch = 0.38; ps.wide = 0.12; ps.arms = [ARMS_READY, ARMS_READY]; }
      // ジャンプストップ：ドリブルの終わりに、小さく跳んで両足でそろえて着地し、腰を落とす
      var hop = 0;
      if (mv && mv.type === "dribble" && f.um > 0.85 && FW.stopsAfterDribble(steps, k, p)) {
        ps.run = 0; ps.phase = 0; ps.crouch = 0.55; ps.wide = 0.26; ps.arms = [ARMS_HOLD, ARMS_HOLD];
        if (f.um < 1) hop = Math.sin(Math.PI * (f.um - 0.85) / 0.15) * 0.07;
        if (holds) dribble = null;
      }
      if (flight) {
        if (flight.pass.from === p) { face = yaw(q, X(f.pos[flight.pass.to]), face); if (flight.u < 0.5) ps.arms = [ARMS_PUSH, ARMS_PUSH]; }
        if (flight.pass.to === p) { face = yaw(q, X(f.pos[flight.pass.from]), face); if (flight.u > 0.25) ps.arms = [ARMS_CATCH, ARMS_CATCH]; }
      }
      if (p === shooter) {
        face = yaw(q, rim, face);
        ps.crouch = 0; ps.run = 0; ps.arms = [ARMS_SHOOT, ARMS_SHOOT];
      }
      face = pivot("O" + p, face, ps, !mv);
      g.rotation.y = face;
      pose(g, ps);
      g.userData.body.position.y += hop;
      // シュートは小さく跳ぶ
      var jump = p === shooter ? Math.sin(Math.PI * Math.min(1, self.shot / 0.6)) * 0.22 : 0;
      g.userData.body.position.y += jump;
      g.userData.jump = jump;
      g.userData.ring.visible = o.mode === "me" && o.focus === p;
      g.userData.tag.material.map = g.userData.ring.visible ? g.userData.names.mine : g.userData.names.normal;
      g.userData.ib.visible = p === board.states.inbounder;
    });

    // 守備：状況（ボールを持つ人・詰める先・シュート）から、詰める・手を上げる・パスコースをふさぐ・ボックスアウトを決める
    var D3 = window.TBDefense3D;
    var scene = {};
    var offenseIds = window.TBBoard.PIDS.filter(function (p) { return !!f.pos[p]; });
    offenseIds.forEach(function (p) { scene[p] = X(f.pos[p]); });
    var defenderIds = Object.keys(f.dpos);
    defenderIds.forEach(function (id) { scene[id] = X(f.dpos[id]); });
    var shotBy = f.step && f.step.shot && f.pos[f.step.shot] ? f.step.shot : null;
    // 詰める先は、STEPが終わったときにボールを持つ人。シュートのSTEPは、ボールが離れるので誰も持たない
    var focus = shotBy ? null : (f.st && f.st.holder && f.pos[f.st.holder] ? f.st.holder : null);
    var shotState = !shotBy ? null : this.shot >= 1 ? { phase: "after", u: 1 } : this.shot > 0 ? { phase: "air", u: this.shot } : { phase: "before", u: 0 };
    var moveEnd = f.moves.length && f.passes.length ? 0.55 : 1;
    var rawU = Math.max(0, Math.min(1, f.t / moveEnd));
    Object.keys(f.dpos).forEach(function (id) {
      var q = X(f.dpos[id]), g = place(id, q), mo = null, mpts = null, mto = null;
      f.dmoves.forEach(function (m) {
        if (m.id !== id) return;
        mpts = [m.from].concat(m.via || []).concat([m.to]);
        mto = X(m.to);
        mo = motion(mpts);
      });
      var face = yaw(q, ballGround, g.rotation.y);
      var run = mo ? mo.run : 0, mlen = mpts ? pathLength(mpts.map(X)) : 0;
      var far = mo && run > 0 && mlen > 3;
      if (far) face = turn(face, mo.dir, run * 0.8);
      var ps = { run: run * (far ? 1 : 0.5), phase: mo ? mo.dist * (far ? 3.6 : 6) : 0, crouch: far ? 0.15 : 0.4, wide: far ? 0 : 0.18, arms: far ? null : [ARMS_GUARD, ARMS_GUARD] };
      var plan = D3.plan({
        id: id, pos: scene, offense: offenseIds, defenders: defenderIds, focus: focus, face: face,
        move: mpts && mlen > 0.15 ? { len: mlen, um: rawU } : null, to: mto, shooter: shotBy, shot: shotState
      });
      if (plan) {
        ps = {
          run: run * plan.run,
          phase: mo ? mo.dist * (far || plan.kind === "closeout" ? 6 : 3.6) * plan.phase : 0,
          crouch: plan.crouch, wide: plan.wide,
          arms: plan.arms.map(function (n) { return DEF_ARMS[n]; })
        };
        if (plan.face === "rim") face = yaw(q, rim, face);
      }
      face = pivot(id, face, ps, !mo);
      g.rotation.y = face;
      pose(g, ps);
      g.userData.ring.visible = o.dfocus === id;
      g.userData.tag.material.map = o.dfocus === id ? g.userData.names.mine : g.userData.names.normal;
    });
    this.placeBall(f, X, shooter, dribble);
    this.drawPaths(board, f, k, X);
    this.setEye(board, f, X, shooter);
    this.render();
  };

  /* ---------- 床の矢印 ----------
   * 全体：今の場面の動き。選手の目線：再生中は今の動き、止まっているときは「次に動くコース」。
   */
  View.prototype.drawPaths = function (board, f, k, X) {
    var o = board.opts, pov = o.pov || null, d = board.d;
    var list = [], note = "";
    function add(pts, screen, color, width) {
      var w = pts.filter(Boolean).map(X);
      if (w.length > 1) list.push({ pts: w, screen: screen, color: color, width: width });
    }
    var moving = f.step && f.t < 1;
    var me = pov && pov.charAt(0) === "O" ? pov.slice(1) : null;
    var myD = pov && pov.charAt(0) === "D" ? pov : null;
    if (!pov || moving) {
      f.moves.forEach(function (m) {
        var mine = m.p === me;
        add(f.paths[m.p], m.type === "screen", mine ? 0xea580c : 0x94a3b8, mine ? 0.16 : 0.07);
        if (mine) note = "橙の矢印：今の自分の動き";
      });
      f.dmoves.forEach(function (m) {
        var mine = m.id === myD;
        add([m.from].concat(m.via || []).concat([m.to]), false, mine ? 0xea580c : 0xef4444, mine ? 0.16 : 0.05);
        if (mine) note = "橙の矢印：今の自分の動き";
      });
    } else if (k < d.steps.length && !o.noPreview) {
      // 次の場面の自分の動き（別の展開で今の位置とつながらないときは出さない）
      var next = board.states[k + 1];
      var joins = function (a, b) { return a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1; };
      if (me && joins(next.base.pos[me], f.pos[me])) {
        (d.steps[k].moves || []).forEach(function (m) {
          if (m.p !== me) return;
          add([f.pos[me]].concat(m.via || []).concat([m.to]), m.type === "screen", 0xea580c, 0.16);
          note = "橙の矢印：次に動くコース";
        });
      }
      if (myD && o.defenseMode === "move") {
        (next.dmoves || []).forEach(function (m) {
          if (m.id !== myD || !joins(m.from, f.dpos[myD])) return;
          add([m.from].concat(m.via || []).concat([m.to]), false, 0xea580c, 0.16);
          note = "橙の矢印：次に動くコース";
        });
      }
    }
    // パスの選択肢（緑の点線）と、打ったあとのシュートの線（赤の点線）。2Dと同じ
    ((f.step && f.step.options) || []).forEach(function (op) {
      if (!f.pos[op.from] || !f.pos[op.to]) return;
      var mine = op.from === me || op.to === me;
      list.push({ pts: [X(f.pos[op.from]), X(f.pos[op.to])], color: 0x22c55e, width: mine ? 0.11 : 0.06, dashed: true, faint: f.t < 1 });
      if (mine) note = (note ? note + "／" : "") + "緑の点線：パスの選択肢";
    });
    if (f.step && f.step.shot && f.pos[f.step.shot] && f.t >= 1)
      list.push({ pts: [X(f.pos[f.step.shot]), [0, 1.575]], color: 0xef4444, width: 0.07, dashed: true });
    this.note = note;

    var key = JSON.stringify(list);
    if (key === this.pathKey) return;
    this.pathKey = key;
    var group = this.paths;
    while (group.children.length) {
      var c = group.children[0];
      group.remove(c);
      c.geometry.dispose(); c.material.dispose();
    }
    list.forEach(function (item) {
      var color = item.color, width = item.width, pts = item.pts;
      function paint() { return new T.MeshBasicMaterial({ color: color, transparent: !!item.faint, opacity: item.faint ? 0.3 : 1 }); }
      function strip(x, z, len, angle, w) {
        var m = mesh(new T.PlaneGeometry(w, len), paint(), group, x, 0.02, z);
        m.rotation.set(-Math.PI / 2, 0, angle);
      }
      var last = null;
      for (var i = 1; i < pts.length; i++) {
        var a = pts[i - 1], b = pts[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 0.05) continue;
        var ang = Math.atan2(b[0] - a[0], b[1] - a[1]);
        if (item.dashed) { // 30cm描いて20cm空ける
          for (var d = 0.3; d < len - 0.3; d += 0.5) {
            var mid = Math.min(d + 0.15, len - 0.3);
            strip(a[0] + (b[0] - a[0]) * mid / len, a[1] + (b[1] - a[1]) * mid / len, 0.3, ang, width);
          }
        } else strip((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, len + width * 0.5, ang, width);
        last = { at: b, ang: ang };
      }
      if (!last) return;
      if (item.screen) strip(last.at[0], last.at[1], width, last.ang, 0.8); // T の横棒
      else {
        var head = mesh(new T.CircleGeometry(width * 1.8, 3), paint(), group, last.at[0], 0.022, last.at[1]);
        head.rotation.set(-Math.PI / 2, 0, last.ang - Math.PI / 2);
      }
    });
  };

  /* ---------- 選手の目線 ---------- */
  // 目の位置と、向きたい方向（基本はボール、自分が持っているときはリング）を決める
  View.prototype.setEye = function (board, f, X, shooter) {
    var pov = board.opts.pov || null, players = this.players;
    var me = pov && players[pov] && players[pov].visible ? players[pov] : null;
    Object.keys(players).forEach(function (key) {
      var u = players[key].userData, self = players[key] === me;
      u.body.visible = !self; u.tag.visible = !self;
      var tw = me ? TAG_W * 0.7 : TAG_W;
      u.tag.scale.set(tw, tw / 2, 1);
      if (self) { u.ring.visible = false; u.ib.visible = false; }
    });
    Object.keys(players).forEach(function (key) {
      var g = players[key];
      fade(g, !!me && g !== me && g.visible && Math.hypot(g.position.x - me.position.x, g.position.z - me.position.z) < 1.0);
    });
    var label = me ? (pov.charAt(0) === "D" ? pov : pov.slice(1) === board.states.inbounder ? "I（O" + pov.slice(1) + "）" : pov) + " の目線" : "";
    this.label.textContent = label + (this.note ? (label ? "　" : "") + this.note : "");
    this.label.hidden = !this.label.textContent;
    if (!me) { this.eye = null; return; }

    var at = new T.Vector3(me.position.x, 1.55 + me.userData.drop, me.position.z);
    var look = this.ball.position.clone();
    var p = pov.slice(1), rim = new T.Vector3(0, 3.05, 1.575);
    if (pov.charAt(0) === "O" && p === f.holder && !f.flight && !shooter) {
      var raw = f.pos[p], outside = raw[1] < 0 || raw[0] < 0 || raw[0] > 150;
      look = outside ? new T.Vector3(0, 1.2, 6) : rim;
    }
    if (pov.charAt(0) === "O" && p === shooter && this.shot < 0.55) look = rim;
    var dx = look.x - at.x, dz = look.z - at.z, flat = Math.hypot(dx, dz);
    var yawTo = flat > 0.25 ? Math.atan2(dx, dz) : me.rotation.y;
    var pitchTo = Math.max(-0.45, Math.min(0.6, Math.atan2(look.y - at.y, Math.max(flat, 0.8))));
    if (!this.eye || this.eye.key !== pov) this.eye = { key: pov, yaw: yawTo, pitch: pitchTo, time: 0 };
    this.eye.at = at; this.eye.yawTo = yawTo; this.eye.pitchTo = pitchTo;
  };

  View.prototype.placeBall = function (f, X, shooter, dribble) {
    var ball = this.ball, players = this.players;
    // 手のひらの位置（i：0=右、1=左）
    function palm(p, i) {
      var g = players["O" + p];
      g.updateMatrixWorld(true);
      return g.userData.parts.hands[i].getWorldPosition(new T.Vector3());
    }
    function hands(p) { return palm(p, 0).add(palm(p, 1)).multiplyScalar(0.5); }
    ball.visible = true;
    if (shooter) { // 両手の上からリングへ弧を描き、ネットを通って落ちる
      var from = hands(shooter), to = new T.Vector3(0, 3.05, 1.575);
      from.y += 0.32 - players["O" + shooter].userData.jump; // 一番高い所から放す
      // 前半でリングへ、そのあとネットを通って床に落ち、少し弾んで止まる
      var u = this.shot;
      if (u < 0.55) {
        var v = u / 0.55;
        ball.position.lerpVectors(from, to, v);
        ball.position.y += Math.sin(Math.PI * v) * 1.1;
      } else if (u < 0.85) {
        var w = (u - 0.55) / 0.3;
        ball.position.set(0, 3.05 - (3.05 - 0.123) * w * w, 1.575);
      } else ball.position.set(0, 0.123 + Math.sin(Math.PI * (u - 0.85) / 0.15) * 0.35, 1.575);
      return;
    }
    if (f.flight) {
      var pa = f.flight.pass, u2 = f.flight.u;
      var a = X(f.pos[pa.from]), b = X(f.pos[pa.to]), q = X(f.flight.at);
      var lift = pa.type === "lob" ? 2.2 : pa.type === "handoff" ? 0 : Math.min(0.6, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.07);
      // 出した手から受ける手へ、高さと体の中心からのずれを少しずつ移す
      var h0 = players["O" + pa.from] ? hands(pa.from) : new T.Vector3(a[0], 1.1, a[1]);
      var h1 = players["O" + pa.to] ? hands(pa.to) : new T.Vector3(b[0], 1.1, b[1]);
      ball.position.set(
        q[0] + (h0.x - a[0]) * (1 - u2) + (h1.x - b[0]) * u2,
        h0.y + (h1.y - h0.y) * u2 + Math.sin(Math.PI * u2) * lift,
        q[1] + (h0.z - a[1]) * (1 - u2) + (h1.z - b[1]) * u2);
      return;
    }
    if (!f.holder || !players["O" + f.holder] || !players["O" + f.holder].visible) { ball.visible = false; return; }
    if (dribble) { // 右手の下で床まで弾む
      var hand = palm(f.holder, 0);
      ball.position.set(hand.x, 0.123 + Math.max(0, hand.y - 0.143 - 0.123) * dribble.beat, hand.z);
    } else ball.position.copy(hands(f.holder));
  };

  // 目線はゆっくり向きを変える（急に回ると酔うため）
  View.prototype.aimEye = function () {
    var self = this, e = this.eye, now = performance.now();
    var dt = e.time ? Math.min(0.05, (now - e.time) / 1000) : 0.016;
    e.time = now;
    var w = 1 - Math.exp(-dt * 7);
    e.yaw = turn(e.yaw, e.yawTo, w);
    e.pitch += (e.pitchTo - e.pitch) * w;
    var rest = Math.abs(Math.atan2(Math.sin(e.yawTo - e.yaw), Math.cos(e.yawTo - e.yaw))) + Math.abs(e.pitchTo - e.pitch);
    cancelAnimationFrame(this.eyeRaf);
    if (this.busy) return;
    if (rest > 0.01) this.eyeRaf = requestAnimationFrame(function () { self.render(); });
    else e.time = 0;
  };

  View.prototype.render = function () {
    var c = this.container;
    if (!c || !c.clientWidth || !c.clientHeight) return;
    var w = c.clientWidth, h = c.clientHeight;
    if (w !== this.w || h !== this.h) {
      this.w = w; this.h = h;
      this.renderer.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    var fov = 40;
    if (this.eye) { // 横がおよそ90度見えるように
      fov = Math.max(55, Math.min(78, 2 * Math.atan(1 / this.camera.aspect) * 180 / Math.PI));
    }
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    if (this.eye) {
      this.aimEye();
      var yw = this.eye.yaw + this.turned.yaw, pt = Math.max(-1.2, Math.min(1.2, this.eye.pitch + this.turned.pitch));
      var at = this.eye.at;
      this.camera.position.copy(at);
      this.camera.lookAt(at.x + Math.sin(yw) * Math.cos(pt), at.y + Math.sin(pt), at.z + Math.cos(yw) * Math.cos(pt));
    } else {
      // 画面の形に合わせて、コート全体が入る距離を決める
      var half = Math.tan(this.camera.fov * Math.PI / 360);
      var dist = Math.max(7.4 / (half * this.camera.aspect), 6 / half) * this.orbit.zoom;
      var th = this.orbit.theta, ph = this.orbit.phi;
      this.camera.position.set(this.target.x + dist * Math.sin(ph) * Math.sin(th), this.target.y + dist * Math.cos(ph), this.target.z + dist * Math.sin(ph) * Math.cos(th));
      this.camera.lookAt(this.target);
    }
    this.renderer.render(this.scene, this.camera);
  };

  window.TBBoard3D = {
    // 使えない端末では null
    open: function (container) {
      try {
        if (!view) view = new View();
      } catch (e) {
        console.error(e);
        return null;
      }
      container.hidden = false;
      view.attach(container);
      return view;
    }
  };
})();
