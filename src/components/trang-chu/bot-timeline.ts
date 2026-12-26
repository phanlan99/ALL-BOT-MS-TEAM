/**
 * KỊCH BẢN CHUYỂN ĐỘNG CỦA BOT ĐƯA TIN (trang chủ)
 * ------------------------------------------------------------
 * sceneAt(giây) trả về vị trí của mọi chi tiết tại thời điểm đó. Hàm thuần, không giữ trạng thái,
 * nên vòng lặp luôn khớp đầu cuối và không phụ thuộc tốc độ khung hình.
 *
 * Một vòng (LOOP giây):
 *   0.2 – 1.0  nhận thư từ máy        5.1 – 5.85  ném thư vào MS Teams
 *   1.8 – 4.4  chạy đến MS Teams      6.0 – 7.4   nhảy mừng
 *                                     8.0 – 10.6  chạy về
 */

export const LOOP = 11;
export const GROUND = 450;
export const PUFFS = 8;
export const HEARTS = 5;
export const ROWS = 4;
export const ROW_HEIGHT = 62;

/** Nội dung minh họa trên màn hình Teams, đổi sau mỗi vòng. Sửa chữ / màu ở đây. */
export const MESSAGES = [
  { text: "Báo cáo ngày đã xong", color: "#ff8a4c" },
  { text: "Máy 1 cần kiểm tra", color: "#f2637e" },
  { text: "Báo cáo tuần đã xong", color: "#35b8a6" },
  { text: "Máy 2 đã chạy lại", color: "#4c9bf0" },
  { text: "Báo cáo tháng đã xong", color: "#e0a81c" },
];

export type PartAttrs = {
  transform?: string;
  opacity?: string;
  d?: string;
  fill?: string;
  text?: string;
};
export type Scene = Record<string, PartAttrs>;

type Point = { x: number; y: number };
type Key = [time: number, value: number];

const START_X = 320;
const STOP_X = 790;
const STRIDE = 104; // quãng đường của 1 chu kỳ 2 bước
const STANCE = 0.4; // phần chu kỳ bàn chân chạm đất
const RUNS = [
  { start: 1.8, duration: 2.6, from: START_X, to: STOP_X },
  { start: 8.0, duration: 2.6, from: STOP_X, to: START_X },
];
const THROW_AT = 5.1;
const ARRIVE_AT = 5.85;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (k: number) => k * k * (3 - 2 * k);
const progress = (t: number, from: number, to: number) => clamp((t - from) / (to - from));
const wrap = (t: number) => ((t % LOOP) + LOOP) % LOOP;
const n = (v: number) => String(Math.round(v * 100) / 100);
const move = (x: number, y: number) => `translate(${n(x)} ${n(y)})`;

/** Nội suy mềm qua các mốc thời gian */
function track(t: number, keys: Key[]): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t < keys[i][0]) {
      return lerp(keys[i - 1][1], keys[i][1], smooth(progress(t, keys[i - 1][0], keys[i][0])));
    }
  }
  return keys[keys.length - 1][1];
}

/** Hướng nhìn: 1 = phải, -1 = trái, 0 = nhìn người xem */
const dirAt = (t: number) =>
  track(t, [[1.15, -1], [1.5, 1], [5.95, 1], [6.2, 0], [7.5, 0], [7.8, -1]]);

const crouchAt = (t: number) =>
  track(t, [
    [0.9, 0], [1.0, 6], [1.2, 0], [1.5, 0], [1.72, 8], [1.95, 0],
    [4.3, 0], [4.5, 6], [4.7, 3], [4.95, 10], [5.1, -4], [5.4, 0],
    [6.0, 0], [6.15, 9], [6.27, -2], [6.6, 0], [6.77, 8], [6.88, -2], [7.2, 0], [7.38, 7], [7.55, 0],
    [7.82, 0], [8.0, 7], [8.15, 0], [10.4, 0], [10.65, 5], [10.95, 0],
  ]);

const leanAt = (t: number) =>
  track(t, [
    [1.5, 0], [1.72, -9], [2.1, 8], [4.1, 8], [4.45, -9], [4.7, 0], [4.95, -10], [5.1, 12], [5.5, 0],
    [7.82, 0], [8.0, -9], [8.35, 8], [10.3, 8], [10.6, -7], [10.9, 0],
  ]);

function jumpAt(t: number): number {
  const hop = (from: number, to: number, height: number) => {
    const k = progress(t, from, to);
    return 4 * height * k * (1 - k);
  };
  return hop(6.25, 6.7, 46) + hop(6.85, 7.3, 36);
}

/** Tăng tốc – chạy đều – giảm tốc, k và kết quả trong 0..1 */
const EASE = 0.2;
function runProgress(k: number): number {
  if (k < EASE) return (k * k) / (2 * EASE * (1 - EASE));
  if (k > 1 - EASE) return 1 - runProgress(1 - k);
  return (k - EASE / 2) / (1 - EASE);
}

function motionAt(t: number) {
  let x = START_X;
  for (const run of RUNS) {
    if (t < run.start) break;
    const k = progress(t, run.start, run.start + run.duration);
    const done = runProgress(k);
    x = lerp(run.from, run.to, done);
    if (k < 1) {
      const speed = clamp(Math.min(k, 1 - k) / EASE);
      return { x, phase: (Math.abs(run.to - run.from) * done) / STRIDE, amp: smooth(clamp(speed / 0.5)) };
    }
  }
  return { x, phase: 0, amp: 0 };
}

const bounceAt = (phase: number, amp: number) =>
  5 * amp * (1 - Math.cos(4 * Math.PI * (phase - STANCE / 2)));

/** Bàn chân khi chạy: chạm đất thì đứng yên so với mặt đường, nhấc lên thì vung tới trước */
function footAt(phase: number) {
  const p = phase - Math.floor(phase);
  const reach = (STRIDE * STANCE) / 2;
  if (p < STANCE) return { x: lerp(reach, -reach, p / STANCE), lift: 0, pitch: 0 };
  const k = (p - STANCE) / (1 - STANCE);
  return {
    x: lerp(-reach, reach, smooth(k)),
    lift: 24 * Math.sin(Math.PI * k),
    pitch: 42 * Math.sin(Math.PI * Math.min(1, k * 1.25)),
  };
}

/** Tay / chân 2 khớp; bend > 0 là gập về phía phải khi chi hướng xuống */
function limb(from: Point, to: Point, half: number, bend: number) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy) || 0.001;
  const reach = Math.min(distance, half * 2);
  const ux = dx / distance;
  const uy = dy / distance;
  const end = { x: from.x + ux * reach, y: from.y + uy * reach };
  // Làm mềm lúc duỗi gần thẳng để khớp gối không giật
  const slack = Math.max(0, half * half - (reach * reach) / 4);
  const height = (slack / Math.sqrt(slack + 40)) * bend * 2;
  const control = {
    x: (from.x + end.x) / 2 + uy * height,
    y: (from.y + end.y) / 2 - ux * height,
  };
  return {
    d: `M${n(from.x)} ${n(from.y)}Q${n(control.x)} ${n(control.y)} ${n(end.x)} ${n(end.y)}`,
    end,
  };
}

function rotate(p: Point, degrees: number): Point {
  const a = (degrees * Math.PI) / 180;
  return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) };
}

function bezier(a: Point, b: Point, c: Point, k: number): Point {
  const q = 1 - k;
  return {
    x: q * q * a.x + 2 * q * k * b.x + k * k * c.x,
    y: q * q * a.y + 2 * q * k * b.y + k * k * c.y,
  };
}

/** Bụi dưới chân: mỗi nửa chu kỳ chạy một cụm */
const puffSpawns = RUNS.flatMap((run) => {
  const spawns: { time: number; x: number; dir: number }[] = [];
  let next = STRIDE / 2;
  for (let k = 0; k <= 1; k += 0.002) {
    const travelled = Math.abs(run.to - run.from) * runProgress(k);
    if (travelled >= next) {
      const dir = Math.sign(run.to - run.from);
      spawns.push({ time: run.start + k * run.duration, x: run.from + dir * (travelled - 12), dir });
      next += STRIDE / 2;
    }
  }
  return spawns;
});

export function sceneAt(seconds: number): Scene {
  const t = wrap(seconds);
  const cycle = Math.floor(seconds / LOOP);
  const scene: Scene = {};

  const dir = dirAt(t);
  const front = 1 - Math.abs(dir);
  const { x, phase, amp } = motionAt(t);
  const jump = jumpAt(t);
  const crouch = crouchAt(t);
  const bounce = bounceAt(phase, amp);
  const breathe = Math.sin((seconds * 2 * Math.PI) / 2.2) * 1.2 * (1 - amp);
  const lean = leanAt(t) * dir;
  const pelvis = { x: 0, y: -40 - bounce - jump + crouch };

  // Giá trị trễ một chút để tạo quán tính cho đầu, ăng-ten, khăn
  const late = motionAt(wrap(t - 0.07));
  const lateLean = leanAt(wrap(t - 0.12)) * dirAt(wrap(t - 0.12));
  const headLag = (bounce - bounceAt(late.phase, late.amp)) * 0.35;

  // ===== Thân & đầu =====
  scene.bot = scene.botFront = { transform: move(x, GROUND) };
  const height = bounce + jump;
  scene.shadow = {
    transform: `${move(x, GROUND + 4)} scale(${n(1 - height * 0.006)} 1)`,
    opacity: n(0.34 - height * 0.003),
  };
  scene.body = {
    transform: `${move(pelvis.x, pelvis.y)} rotate(${n(lean)}) scale(${n(1 + crouch * 0.008)} ${n(1 - crouch * 0.01)})`,
  };
  scene.bag = { transform: move(-18 * dir + 20 * front, -20) };
  scene.strap = { d: `M${n(20 * dir - 20 * front)} -50L${n(-20 * dir + 20 * front)} -16` };
  const joySway = Math.sin((t - 6) * 9) * 5 * track(t, [[6, 0], [6.3, 1], [7.2, 1], [7.5, 0]]);
  scene.head = {
    transform: `${move(dir * 4, -94 + headLag + breathe)} rotate(${n(-lean * 0.55 + joySway)})`,
  };
  scene.antenna = {
    transform: `translate(0 -40) rotate(${n((lean - lateLean) * 1.6 - dir * late.amp * 14 + Math.sin(seconds * 13) * 4 * amp - joySway * 1.5)})`,
  };
  scene.face = { transform: move(dir * 9, 0) };
  const reading = track(t, [[0.9, 0], [1.05, 1], [1.4, 1], [1.6, 0]]);
  const blinkTime = seconds % 3.7;
  const blink = blinkTime < 0.16 ? 1 - Math.sin((blinkTime / 0.16) * Math.PI) * 0.92 : 1;
  const happy = track(t, [[5.9, 0], [5.98, 1], [7.5, 1], [7.58, 0]]);
  scene.eyes = {
    transform: `${move(dir * 7, -4 + reading * 6)} scale(1 ${n(blink)})`,
    opacity: n(1 - happy),
  };
  scene.eyesHappy = { transform: move(dir * 7, -4), opacity: n(happy) };
  scene.mouth = { transform: move(dir * 7, 13), opacity: n(1 - happy) };
  scene.mouthHappy = { transform: move(dir * 7, 11), opacity: n(happy) };
  scene.cheeks = { transform: move(dir * 7, 10) };

  // ===== Khăn bay phía sau =====
  const neck = rotate({ x: -dir * 14, y: -53 }, lean);
  let link: Point = { x: neck.x, y: pelvis.y + neck.y };
  const scarf = [link];
  for (let i = 1; i <= 5; i++) {
    const at = wrap(t - i * 0.045);
    const flow = motionAt(at).amp;
    const angle = lerp(1.45, 0.12, flow) + Math.sin(seconds * 11 - i * 1.1) * (0.08 + 0.3 * flow);
    link = { x: link.x - dirAt(at) * Math.cos(angle) * 11, y: link.y + Math.sin(angle) * 11 };
    scarf.push(link);
  }
  let scarfPath = `M${n(scarf[0].x)} ${n(scarf[0].y)}`;
  for (let i = 1; i < scarf.length - 1; i++) {
    const mid = { x: (scarf[i].x + scarf[i + 1].x) / 2, y: (scarf[i].y + scarf[i + 1].y) / 2 };
    scarfPath += `Q${n(scarf[i].x)} ${n(scarf[i].y)} ${n(mid.x)} ${n(mid.y)}`;
  }
  scene.scarf = { d: scarfPath };

  // ===== Chân =====
  for (const [name, offset, rest] of [["Near", 0, -12], ["Far", 0.5, 12]] as const) {
    const step = footAt(phase + offset);
    const tuck = jump * 0.16;
    const foot = {
      x: lerp(rest, step.x * dir, amp),
      y: -8 - step.lift * amp - jump - tuck,
    };
    const hip = { x: lerp(rest, rest * 0.4, amp), y: pelvis.y + 2 };
    const leg = limb(hip, foot, 19, lerp(0.5, 1, amp) * dir);
    scene[`leg${name}`] = { d: leg.d };
    scene[`foot${name}`] = {
      transform: `${move(leg.end.x + dir * 4, leg.end.y)} rotate(${n(step.pitch * amp * dir)})`,
    };
  }

  // ===== Thư =====
  const hold: Point = {
    x: dir * track(t, [[4.7, 46], [4.95, 26], [5.1, 60]]),
    y:
      pelvis.y +
      headLag +
      track(t, [[0.95, -30], [1.03, -20], [1.25, -30], [4.7, -30], [4.95, -18], [5.1, -62]]),
  };
  const held = { x: x + hold.x, y: GROUND + hold.y };
  let letter = held;
  let spin = lean * 0.6 + Math.sin(phase * 4 * Math.PI) * 4 * amp;
  let size = 1;
  let letterOpacity = 1;
  if (t < 0.95) {
    const k = progress(t, 0.2, 0.95);
    letter = bezier({ x: 196, y: 352 }, { x: 236, y: 215 }, held, k);
    spin = lerp(-200, 0, smooth(k));
    size = lerp(0.35, 1, smooth(k));
    letterOpacity = progress(t, 0.2, 0.27);
  } else if (t > THROW_AT) {
    const k = progress(t, THROW_AT, ARRIVE_AT);
    const release = { x: STOP_X + 60, y: GROUND - 106 }; // đúng vị trí tay lúc buông
    letter = bezier(release, { x: 925, y: 120 }, { x: 1015, y: 352 }, k);
    spin = lerp(7, 367, smooth(k));
    size = lerp(1, 0.45, k * k);
    letterOpacity = 1 - progress(t, ARRIVE_AT - 0.06, ARRIVE_AT);
  }
  const current = MESSAGES[cycle % MESSAGES.length];
  scene.letter = {
    transform: `${move(letter.x, letter.y)} rotate(${n(spin)}) scale(${n(size)})`,
    opacity: n(letterOpacity),
  };
  scene.letterSeal = { fill: current.color };

  // ===== Tay =====
  const holding = track(t, [[0.25, 0], [0.6, 1], [5.1, 1], [5.32, 0]]);
  const joy = track(t, [[6.0, 0], [6.25, 1], [7.3, 1], [7.6, 0]]);
  for (const [name, side] of [["Near", -1], ["Far", 1]] as const) {
    const local = { x: side * 27 * front + dir * (side < 0 ? -4 : 14), y: -40 };
    const turned = rotate(local, lean);
    const shoulder = { x: turned.x, y: pelvis.y + turned.y };
    const swing = side * Math.cos(phase * 2 * Math.PI) * amp;
    let hand: Point = {
      x: shoulder.x + dir * (swing * 24 + 5) + side * 9 * front,
      y: shoulder.y + 36 - 12 * amp,
    };
    const grip = { x: hold.x + dir * (side < 0 ? -12 : 16), y: hold.y + 13 };
    hand = { x: lerp(hand.x, grip.x, holding), y: lerp(hand.y, grip.y, holding) };
    const cheer = {
      x: side * (68 + Math.sin((t - 6) * 18) * 5),
      y: pelvis.y - 70 + Math.cos((t - 6) * 18) * 4,
    };
    hand = { x: lerp(hand.x, cheer.x, joy), y: lerp(hand.y, cheer.y, joy) };
    const arm = limb(shoulder, hand, 27, -0.8 * dir);
    scene[`arm${name}`] = { d: arm.d };
    scene[`hand${name}`] = { transform: move(arm.end.x, arm.end.y) };
  }

  // ===== Bụi & tim =====
  for (let i = 0; i < PUFFS; i++) scene[`puff${i}`] = { opacity: "0" };
  puffSpawns.forEach((spawn, i) => {
    const age = (t - spawn.time) / 0.6;
    if (age < 0 || age > 1) return;
    const out = 1 - (1 - age) * (1 - age);
    scene[`puff${i % PUFFS}`] = {
      transform: `${move(spawn.x - spawn.dir * out * 24, GROUND - 5 - out * 13)} scale(${n(0.4 + out * 0.9)})`,
      opacity: n(0.42 * (1 - age)),
    };
  });
  for (let i = 0; i < HEARTS; i++) {
    const age = (t - 6.1 - i * 0.2) / 1.3;
    const alive = age > 0 && age < 1;
    const k = clamp(age);
    const spread = (i - (HEARTS - 1) / 2) * 36;
    scene[`heart${i}`] = {
      transform: `${move(STOP_X + spread + Math.sin(k * 6 + i) * 9, GROUND - 225 - k * 95)} scale(${n(0.5 + Math.sin(Math.min(1, k * 3) * Math.PI * 0.5) * (0.6 + (i % 3) * 0.15))})`,
      opacity: alive ? n(Math.min(1, (1 - k) * 2)) : "0",
    };
  }

  // ===== Máy gửi tin & màn hình Teams =====
  const puffUp = track(t, [[0.05, 0], [0.18, 1], [0.32, -0.5], [0.5, 0]]);
  scene.machine = {
    transform: `translate(130 ${GROUND}) scale(${n(1 + puffUp * 0.025)} ${n(1 - puffUp * 0.035)})`,
  };
  scene.beacon = {
    opacity: n(0.35 + 0.65 * track(t, [[0, 1], [0.8, 1], [1.4, 0], [10.2, 0], [10.7, 1]])),
  };
  scene.spindle = { transform: `translate(0 ${n(Math.sin((seconds * 2 * Math.PI) / 2.2) * 5)})` };

  const hit = clamp(t - ARRIVE_AT, 0, 2);
  const shake = t > ARRIVE_AT ? Math.exp(-hit * 6) * Math.sin(hit * 22) : 0;
  scene.monitor = { transform: `translate(1015 ${GROUND}) rotate(${n(shake * 1.6)})` };
  scene.glow = {
    opacity: n(track(t, [[ARRIVE_AT - 0.1, 0], [ARRIVE_AT + 0.12, 0.85], [7.6, 0]])),
  };
  const k = progress(t, ARRIVE_AT - 0.02, ARRIVE_AT + 0.5);
  const slide = 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2; // trượt lên, hơi quá đà rồi về chỗ
  for (let i = 0; i < ROWS; i++) {
    const count = MESSAGES.length;
    const message = MESSAGES[(((cycle + i - (ROWS - 1)) % count) + count) % count];
    scene[`row${i}`] = { transform: move(0, (i - slide) * ROW_HEIGHT) };
    scene[`rowText${i}`] = { text: message.text };
    scene[`rowColor${i}`] = { fill: message.color };
  }

  // ===== Bầu trời =====
  scene.cloudA = { transform: move(((seconds * 9 + 250) % 1500) - 150, 116) };
  scene.cloudB = { transform: `${move(((seconds * 6 + 960) % 1500) - 150, 178)} scale(0.7)` };
  for (let i = 0; i < 3; i++) {
    scene[`stars${i}`] = { opacity: n(0.6 + 0.35 * Math.sin(seconds * 1.3 + i * 2.1)) };
  }
  return scene;
}
