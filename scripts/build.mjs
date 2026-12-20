// データを検証し、site/ranking.json を作る。依存パッケージなし。
// 使い方: node scripts/build.mjs        （検証して書き出す）
//         node scripts/build.mjs --check（検証だけ）
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const COMBOS = join(ROOT, "data/combos");
const RATINGS = join(ROOT, "data/ratings");
const PRIOR_WEIGHT = 2; // 初期推定を何票ぶんとして扱うか
export const WEIGHTS = { P: 0.25, D: 0.2, A: 0.2, T: 0.2, R: 0.15 };

const errors = [];
const fail = (file, msg) => errors.push(`${file}: ${msg}`);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round1 = (x) => Math.round(x * 10) / 10;
const isNum = (x) => typeof x === "number" && Number.isFinite(x);

export const scoreP = (w) => clamp(10 * (1 - Math.log2(w) / 4), 0, 10);
export const scoreD = (n) => 10 * (1 - Math.exp(-n / 5));
export const scoreT = (h) => clamp((10 * Math.log10(1 + h)) / Math.log10(301), 0, 10);

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function readJson(dir, f) {
  try {
    return JSON.parse(readFileSync(join(dir, f), "utf8"));
  } catch (e) {
    fail(f, `JSONとして読めません (${e.message})`);
    return null;
  }
}

// ---- コンボ ----
const combos = [];
for (const f of readdirSync(COMBOS).filter((f) => f.endsWith(".json")).sort()) {
  const c = readJson(COMBOS, f);
  if (!c) continue;
  if (c.id !== f.replace(/\.json$/, "")) fail(f, `id はファイル名と同じにしてください (${c.id})`);
  if (!/^[a-z0-9-]+$/.test(c.id ?? "")) fail(f, "id は英小文字・数字・ハイフンのみ");
  for (const k of ["game", "fighter", "name", "starter", "summary"])
    if (typeof c[k] !== "string" || !c[k]) fail(f, `${k} が必要です`);
  if (!isNum(c.start_percent) || c.start_percent < 0 || c.start_percent > 40)
    fail(f, "start_percent は 0〜40 の数値（対象は即死・準即死のみ）");
  const fr = c.frame ?? {};
  if (!isNum(fr.min_window) || fr.min_window < 1) fail(f, "frame.min_window は1以上の数値（フレーム）");
  if (!Number.isInteger(fr.tight_inputs) || fr.tight_inputs < 0) fail(f, "frame.tight_inputs は0以上の整数");
  if (typeof fr.estimated !== "boolean") fail(f, "frame.estimated は true/false");
  if (!Array.isArray(c.sources)) fail(f, "sources は配列（URLや動画のリスト）");
  else if (fr.estimated === false && c.sources.length === 0)
    fail(f, "frame.estimated を false にするなら sources に出典が必要です");
  if (!["high", "medium", "low"].includes(c.confidence)) fail(f, "confidence は high / medium / low");
  combos.push(c);
}
const comboIds = new Set(combos.map((c) => c.id));

// ---- 投票 ----
let baseline = null;
const votes = {}; // id -> {adaptation:[], practice_hours:[], pressure:[], raters:[]}
const raterNames = new Set();
for (const f of readdirSync(RATINGS).filter((f) => f.endsWith(".json")).sort()) {
  const r = readJson(RATINGS, f);
  if (!r) continue;
  const expected = f.replace(/\.json$/, "");
  if (r.rater !== expected) fail(f, `rater はファイル名と同じにしてください (${r.rater})`);
  if (raterNames.has(r.rater)) fail(f, "同じ rater が重複しています");
  raterNames.add(r.rater);
  if (typeof r.ratings !== "object" || !r.ratings) { fail(f, "ratings が必要です"); continue; }
  for (const [id, v] of Object.entries(r.ratings)) {
    if (!comboIds.has(id)) { fail(f, `存在しないコンボ id: ${id}`); continue; }
    for (const k of ["adaptation", "pressure"])
      if (!isNum(v[k]) || v[k] < 0 || v[k] > 10) fail(f, `${id}.${k} は 0〜10`);
    if (!isNum(v.practice_hours) || v.practice_hours < 0 || v.practice_hours > 5000)
      fail(f, `${id}.practice_hours は 0〜5000 の時間`);
  }
  if (expected === "_baseline") { baseline = r.ratings; continue; }
  for (const [id, v] of Object.entries(r.ratings)) {
    const b = (votes[id] ??= { adaptation: [], practice_hours: [], pressure: [], raters: [] });
    b.adaptation.push(v.adaptation);
    b.practice_hours.push(v.practice_hours);
    b.pressure.push(v.pressure);
    b.raters.push({ rater: r.rater, note: v.note ?? "" });
  }
}
if (!baseline) fail("_baseline.json", "初期推定ファイルがありません");
else for (const id of comboIds) if (!baseline[id]) fail("_baseline.json", `${id} の初期推定がありません（新しいコンボには初期推定も追加してください）`);

if (errors.length) {
  console.error("検証エラー:\n" + errors.map((e) => "  - " + e).join("\n"));
  process.exit(1);
}

// ---- 集計 ----
const blend = (prior, xs) =>
  xs.length ? (PRIOR_WEIGHT * prior + xs.length * median(xs)) / (PRIOR_WEIGHT + xs.length) : prior;

const rows = combos.map((c) => {
  const b = baseline[c.id];
  const v = votes[c.id] ?? { adaptation: [], practice_hours: [], pressure: [], raters: [] };
  const n = v.raters.length;
  const hours = blend(b.practice_hours, v.practice_hours);
  const axes = {
    P: scoreP(c.frame.min_window),
    D: scoreD(c.frame.tight_inputs),
    A: blend(b.adaptation, v.adaptation),
    T: scoreT(hours),
    R: blend(b.pressure, v.pressure),
  };
  for (const k of Object.keys(axes)) axes[k] = round1(axes[k]); // サイト側と同じ丸め値で計算する
  const effort = (100 * Object.entries(WEIGHTS).reduce((s, [k, w]) => s + w * axes[k], 0)) / 10;
  const reliability = n === 0 || c.frame.estimated ? "推定" : n < 5 ? "暫定" : "確定";
  return {
    ...c,
    votes: n,
    voters: v.raters,
    practice_hours: Math.round(hours),
    axes,
    effort: round1(effort),
    reliability,
  };
});
rows.sort((a, b) => b.effort - a.effort);

const out = { generated_at: new Date().toISOString(), weights: WEIGHTS, prior_weight: PRIOR_WEIGHT, combos: rows };
if (!process.argv.includes("--check")) {
  writeFileSync(join(ROOT, "site/ranking.json"), JSON.stringify(out, null, 2) + "\n");
}
console.log(`OK: コンボ ${rows.length} 件 / 投票者 ${raterNames.size - (baseline ? 1 : 0)} 人`);
for (const [i, r] of rows.entries())
  console.log(`${String(i + 1).padStart(2)}. ${r.effort.toFixed(1).padStart(5)}  ${r.fighter} — ${r.name}`);
