const REPO = "https://github.com/clf13092/smash-tod-effort-ranking";
const AXES = [
  { k: "P", label: "入力精度" },
  { k: "D", label: "精密入力の密度" },
  { k: "A", label: "対応力" },
  { k: "T", label: "習得時間" },
  { k: "R", label: "実戦再現" },
];
let data, weights, defaults;

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function effort(c) {
  const total = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  return (100 * AXES.reduce((s, { k }) => s + weights[k] * c.axes[k], 0)) / total / 10;
}

function render() {
  const rows = data.combos.map((c) => ({ ...c, score: effort(c) })).sort((a, b) => b.score - a.score);
  $("#list").innerHTML = rows
    .map((c, i) => `
    <li class="item">
      <details>
        <summary>
          <span class="rank">${i + 1}</span>
          <span class="who"><span class="fighter">${esc(c.fighter)}</span><span class="name">${esc(c.name)}</span></span>
          <span class="bar"><span style="width:${c.score}%"></span></span>
          <span class="score">${c.score.toFixed(1)}</span>
          <span class="rel rel-${esc(c.reliability)}">${esc(c.reliability)}</span>
        </summary>
        <div class="body">
          <p>${esc(c.summary)}</p>
          <dl class="facts">
            <div><dt>始動</dt><dd>${esc(c.starter)}</dd></div>
            <div><dt>開始%</dt><dd>${c.start_percent}%〜</dd></div>
            <div><dt>最小猶予</dt><dd>${c.frame.min_window}F${c.frame.estimated ? "（推定）" : ""}</dd></div>
            <div><dt>精密入力</dt><dd>${c.frame.tight_inputs}回${c.frame.estimated ? "（推定）" : ""}</dd></div>
            <div><dt>習得時間</dt><dd>約${c.practice_hours}時間</dd></div>
            <div><dt>投票</dt><dd>${c.votes}人</dd></div>
          </dl>
          <div class="axes">
            ${AXES.map(({ k, label }) => `
              <div class="axis"><span class="ak">${k}</span><span class="al">${label}</span>
              <span class="ab"><span style="width:${c.axes[k] * 10}%"></span></span><span class="av">${c.axes[k].toFixed(1)}</span></div>`).join("")}
          </div>
          ${c.conditions?.length ? `<p class="cond">条件：${c.conditions.map(esc).join(" ／ ")}</p>` : ""}
          ${c.voters.filter((v) => v.note).map((v) => `<blockquote>${esc(v.note)}<cite>— ${esc(v.rater)}</cite></blockquote>`).join("")}
          <p class="actions">
            <a href="${REPO}/blob/main/data/combos/${esc(c.id)}.json">データを見る・直す</a>
            ${c.sources.map((s, j) => `<a href="${esc(s)}" rel="noopener">出典${j + 1}</a>`).join("")}
          </p>
        </div>
      </details>
    </li>`)
    .join("");
}

function sliders() {
  $("#sliders").innerHTML = AXES.map(({ k, label }) => `
    <label><span>${k} ${label}</span>
      <input type="range" min="0" max="50" step="5" value="${Math.round(weights[k] * 100)}" data-k="${k}">
      <output id="w-${k}">${Math.round(weights[k] * 100)}</output></label>`).join("");
  $("#sliders").querySelectorAll("input").forEach((el) =>
    el.addEventListener("input", () => {
      weights[el.dataset.k] = Number(el.value) / 100;
      $(`#w-${el.dataset.k}`).textContent = el.value;
      render();
    }),
  );
}

async function main() {
  $("#repo-link").href = REPO;
  $("#method-link").href = `${REPO}/blob/main/METHODOLOGY.md`;
  data = await (await fetch("ranking.json")).json();
  defaults = { ...data.weights };
  weights = { ...defaults };
  const voters = new Set(data.combos.flatMap((c) => c.voters.map((v) => v.rater)));
  $("#meta").textContent = `${data.combos.length}件 ／ 投票者${voters.size}人 ／ 更新 ${new Date(data.generated_at).toLocaleDateString("ja-JP")}`;
  $("#reset").addEventListener("click", () => { weights = { ...defaults }; sliders(); render(); });
  sliders();
  render();
}
main().catch((e) => { $("#list").innerHTML = `<li class="err">読み込みに失敗しました：${esc(e.message)}</li>`; });
