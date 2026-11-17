// Polly design lab, round 2: every style keeps the Lime Night shape
// (Urbanist, bold filled blocks, round rail) and changes color and finish.

const VARIANTS = [
  {
    id: "graphite",
    name: "Graphite",
    refs: "Apple, dark",
    line: "Near-black greys like macOS dark mode. One blue, white pills, thin hairlines.",
    type: "Urbanist",
    swatches: ["#0b0b0c", "#1c1c1e", "#2c2c2e", "#0a84ff", "#ffffff", "#30d158"],
    fits: "Long work sessions. Feels native on a Mac",
    risk: "Quiet. The fun has to come from the 3D world",
  },
  {
    id: "porcelain",
    name: "Porcelain",
    refs: "Apple, light",
    line: "White cards on soft grey. Apple Maps colors on the island. Very tidy.",
    type: "Urbanist",
    swatches: ["#f2f2f7", "#ffffff", "#1c1c1e", "#007aff", "#34c759", "#ff9500"],
    fits: "Light mode default, settings, the agent builder",
    risk: "Close to many other apps. Needs Polly touches",
  },
  {
    id: "puffy",
    name: "Puffy",
    pick: true,
    refs: "3D puffed, light",
    line: "Every card and button looks blown up like a soft toy. Glossy pins, gummy buttons.",
    type: "Urbanist",
    swatches: ["#ecebff", "#ffffff", "#5b4bff", "#ffcf4a", "#ff6a9a", "#4fd1a5"],
    fits: "Matches a toy 3D world. Fun but still clean",
    risk: "Many soft shadows. Keep it to big parts only",
  },
  {
    id: "candy",
    name: "Candy Night",
    refs: "3D puffed, dark",
    line: "Puffy shapes in the dark. Pink blocks, mint buttons, candy pins.",
    type: "Urbanist",
    swatches: ["#12131f", "#1d1f33", "#ff4f86", "#7ef0c4", "#ffd166", "#8f8cff"],
    fits: "Dark mode of Puffy. A start for Halloween too",
    risk: "Pink can read loud for alerts",
  },
  {
    id: "bricks",
    name: "Bricks",
    refs: "Roblox, bright",
    line: "Baseplate studs, chunky bevel edges, square block heads, primary colors.",
    type: "Urbanist 800",
    swatches: ["#dfe7ef", "#ffffff", "#1f6fff", "#00b06f", "#ffcc1d", "#ff3d3d"],
    fits: "Game room, rewards, avatars. Very playful",
    risk: "Kid-like for an office of coding agents",
  },
  {
    id: "obby",
    name: "Obby Dark",
    refs: "Roblox app",
    line: "Like the Roblox app: dark slate, blue main, green go buttons, square heads.",
    type: "Urbanist 800",
    swatches: ["#111214", "#1e2023", "#2a2d31", "#335fff", "#00b06f", "#ffffff"],
    fits: "Gamer feel without the noise",
    risk: "Looks like Roblox itself if we copy too much",
  },
  {
    id: "brand",
    name: "Polly Night",
    refs: "Lime Night + Polly colors",
    line: "Same Lime Night layout in your brand: purple blocks, yellow buttons, pink alerts.",
    type: "Urbanist",
    swatches: ["#0f0d16", "#1b1826", "#7717ef", "#feeb30", "#f01b79", "#4da7e2"],
    fits: "Uses the brand you already have",
    risk: "Purple and yellow is strong. Use yellow small",
  },
  {
    id: "ink",
    name: "Paper & Ink",
    refs: "Lime Night, light",
    line: "Warm off-white, black blocks, one orange pop. Like a good notebook.",
    type: "Urbanist",
    swatches: ["#efede8", "#ffffff", "#141414", "#ff5b2e", "#3a7bff", "#2bb673"],
    fits: "Clean and grown-up, still bold",
    risk: "Black blocks are heavy in a light world",
  },
];

// ---------- island map (same drawing for all styles, colored by CSS) ----------

function block(cx, cy, s, h, cls = "") {
  const bands = [];
  if (cls === "hq") {
    for (let y = cy - h + s / 2 + 12; y < cy + s / 2 - 8; y += 14) {
      bands.push(`<polygon class="win" points="${cx - s + 6},${y - s / 2} ${cx - 4},${y - 2} ${cx - 4},${y + 3} ${cx - s + 6},${y - s / 2 + 5}"/>`);
      bands.push(`<polygon class="win" points="${cx + 4},${y - 2} ${cx + s - 6},${y - s / 2} ${cx + s - 6},${y - s / 2 + 5} ${cx + 4},${y + 3}"/>`);
    }
  }
  return `<g class="bld ${cls}">
    <ellipse class="shadow" cx="${cx}" cy="${cy + s / 2 + 2}" rx="${s * 1.15}" ry="${s * 0.35}"/>
    <polygon class="bl" points="${cx - s},${cy - h} ${cx},${cy - h + s / 2} ${cx},${cy + s / 2} ${cx - s},${cy}"/>
    <polygon class="br" points="${cx},${cy - h + s / 2} ${cx + s},${cy - h} ${cx + s},${cy} ${cx},${cy + s / 2}"/>
    <polygon class="bt" points="${cx},${cy - h - s / 2} ${cx + s},${cy - h} ${cx},${cy - h + s / 2} ${cx - s},${cy - h}"/>
    ${bands.join("")}
  </g>`;
}

function tree(x, y, r) {
  return `<g class="tr"><ellipse class="shadow" cx="${x}" cy="${y + r * 0.9}" rx="${r}" ry="${r * 0.35}"/>
    <circle class="canopy" cx="${x}" cy="${y}" r="${r}"/><circle class="shine" cx="${x - r * 0.35}" cy="${y - r * 0.35}" r="${r * 0.35}"/></g>`;
}

function cloud(x, y, k) {
  return `<g class="cl" transform="translate(${x} ${y}) scale(${k})">
    <circle cx="0" cy="0" r="26"/><circle cx="28" cy="-12" r="32"/><circle cx="62" cy="-2" r="26"/>
    <circle cx="36" cy="12" r="24"/><circle cx="10" cy="14" r="18"/></g>`;
}

const ISLAND =
  "M60 140 C 80 60, 250 40, 370 55 C 500 70, 670 60, 680 180 C 690 300, 590 375, 430 362 C 300 352, 160 385, 95 315 C 45 262, 45 195, 60 140 Z";

const MAP = `<svg viewBox="0 0 720 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <rect class="water" width="720" height="400"/>
  <g class="waves">
    <path d="M20 40 q 15 -8 30 0 t 30 0"/><path d="M640 30 q 15 -8 30 0 t 30 0"/>
    <path d="M30 370 q 15 -8 30 0 t 30 0"/><path d="M660 380 q 15 -8 30 0 t 30 0"/>
  </g>
  <path class="shore" d="${ISLAND}"/>
  <path class="island" d="${ISLAND}"/>
  <ellipse class="park" cx="200" cy="300" rx="62" ry="28"/>
  <ellipse class="park" cx="545" cy="118" rx="52" ry="22"/>
  <g class="roads">
    <path d="M100 250 C 220 230, 300 190, 380 205 S 560 255, 650 210"/>
    <path d="M330 70 C 345 160, 360 260, 345 355"/>
    <path d="M170 120 C 250 150, 300 175, 380 205"/>
  </g>
  <g class="roadlines">
    <path d="M100 250 C 220 230, 300 190, 380 205 S 560 255, 650 210"/>
    <path d="M330 70 C 345 160, 360 260, 345 355"/>
    <path d="M170 120 C 250 150, 300 175, 380 205"/>
  </g>
  ${tree(120, 170, 14)}${tree(145, 190, 10)}${tree(600, 300, 13)}${tree(625, 280, 9)}
  ${tree(260, 320, 12)}${tree(170, 300, 10)}${tree(450, 330, 11)}${tree(500, 80, 10)}
  ${tree(420, 95, 9)}${tree(640, 160, 11)}
  ${block(230, 175, 26, 32)}
  ${block(470, 112, 22, 26)}
  ${block(565, 185, 26, 46)}
  ${block(520, 290, 30, 36)}
  ${block(200, 285, 22, 20)}
  ${block(390, 215, 46, 112, "hq")}
  <g class="clouds">${cloud(30, 70, 1.2)}${cloud(610, 345, 1.4)}${cloud(590, 40, 0.8)}${cloud(250, 380, 0.9)}</g>
</svg>`;

// ---------- build page ----------

const tpl = document.getElementById("screen");
const host = document.getElementById("variants");
const nav = document.getElementById("nav");

VARIANTS.forEach((v, i) => {
  const n = String(i + 1).padStart(2, "0");

  const link = document.createElement("a");
  link.href = `#v-${v.id}`;
  link.textContent = `${n} ${v.name}`;
  if (v.pick) link.classList.add("pick");
  nav.append(link);

  const sec = document.createElement("section");
  sec.className = "variant";
  sec.id = `v-${v.id}`;
  sec.innerHTML = `
    <div class="meta">
      <div class="m-name"><span class="m-n">${n}</span><h2>${v.name}</h2>${v.pick ? '<span class="m-pick">My pick</span>' : ""}<span class="m-ref">${v.refs}</span></div>
      <p class="m-line">${v.line}</p>
      <div class="m-row">
        <div class="sw">${v.swatches.map((c) => `<i style="background:${c}" title="${c}"></i>`).join("")}</div>
        <span class="m-type">Type: ${v.type}</span>
      </div>
      <dl><dt>Good for</dt><dd>${v.fits}</dd><dt>Watch out</dt><dd>${v.risk}</dd></dl>
    </div>
    <div class="stage"><div class="frame"></div></div>`;

  const frame = sec.querySelector(".frame");
  frame.append(tpl.content.cloneNode(true));
  const app = frame.querySelector(".app");
  app.dataset.variant = v.id;
  app.querySelector(".map").innerHTML = MAP;
  host.append(sec);
});

// Scale each 1280x800 screen to the column width.
function fit() {
  document.querySelectorAll(".stage").forEach((stage) => {
    const k = Math.min(1, stage.clientWidth / 1280);
    const frame = stage.querySelector(".frame");
    frame.style.transform = `scale(${k})`;
    stage.style.height = `${800 * k}px`;
  });
}
new ResizeObserver(fit).observe(document.body);
fit();

// Highlight the nav item for the section on screen.
const io = new IntersectionObserver(
  (entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      nav.querySelectorAll("a").forEach((a) =>
        a.classList.toggle("on", a.getAttribute("href") === `#${e.target.id}`),
      );
    });
  },
  { rootMargin: "-45% 0px -50% 0px" },
);
document.querySelectorAll(".variant").forEach((s) => io.observe(s));
