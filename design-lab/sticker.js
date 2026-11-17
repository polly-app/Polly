// Polly design lab, round 3: the "sticker" style.
// Part 1 shows it on four Polly screens. Part 2 mixes it with Puffy.
// Agents are sticker portraits of the Rocketbox avatars; Polly stays an SVG parrot.

let uid = 0;

function shade(hex, amt) {
  // amt > 0 mixes toward white, amt < 0 toward black.
  const n = parseInt(hex.slice(1), 16);
  let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const t = amt > 0 ? 255 : 0, k = Math.abs(amt);
  r = Math.round(r + (t - r) * k); g = Math.round(g + (t - g) * k); b = Math.round(b + (t - b) * k);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function grad(id, c, light = 0.5, dark = -0.35) {
  return `<radialGradient id="${id}" cx="34%" cy="26%" r="80%">
    <stop offset="0" stop-color="${shade(c, light)}"/><stop offset=".5" stop-color="${c}"/><stop offset="1" stop-color="${shade(c, dark)}"/></radialGradient>`;
}

const INK = "#1b1b2a";

// ---------- toy mascot ----------
function mascot({ c, hat = "none", hatC = "#3d7bff", face = "shades", wave = false, beak = false, outline = 7 }) {
  const id = `m${uid++}`;
  const hats = {
    none: "",
    beanie: `<path d="M38 96 Q38 28 100 28 Q162 28 162 96 Z" fill="url(#${id}h)"/>
      <rect x="34" y="80" width="132" height="22" rx="11" fill="${shade(hatC, -0.2)}"/>
      <circle cx="100" cy="26" r="13" fill="url(#${id}h)"/>`,
    cap: `<path d="M44 82 Q48 30 100 30 Q152 30 156 82 Z" fill="url(#${id}h)"/>
      <ellipse cx="128" cy="82" rx="48" ry="11" fill="${shade(hatC, -0.25)}"/>
      <circle cx="100" cy="31" r="6" fill="${shade(hatC, -0.3)}"/>`,
    headset: `<path d="M42 108 Q42 34 100 34 Q158 34 158 108" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>
      <rect x="26" y="92" width="24" height="38" rx="11" fill="url(#${id}h)"/>
      <rect x="150" y="92" width="24" height="38" rx="11" fill="url(#${id}h)"/>
      <path d="M38 128 Q46 156 78 150" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
      <circle cx="80" cy="150" r="6" fill="${INK}"/>`,
    sprout: `<path d="M100 50 Q97 30 104 16" fill="none" stroke="#2f9a4a" stroke-width="6" stroke-linecap="round"/>
      <ellipse cx="88" cy="22" rx="16" ry="9" transform="rotate(-25 88 22)" fill="#52c46a"/>
      <ellipse cx="118" cy="14" rx="16" ry="9" transform="rotate(20 118 14)" fill="#6fdc7f"/>`,
    party: `<polygon points="78,52 100,0 122,52" fill="url(#${id}h)"/>
      <path d="M86 34 L114 34 M82 46 L118 46" stroke="#fff" stroke-width="5" opacity=".8"/>
      <circle cx="100" cy="2" r="9" fill="#ffd23f"/>`,
    crest: `<ellipse cx="84" cy="40" rx="11" ry="26" transform="rotate(-28 84 40)" fill="#f01b79"/>
      <ellipse cx="100" cy="30" rx="11" ry="30" fill="#feeb30"/>
      <ellipse cx="117" cy="40" rx="11" ry="26" transform="rotate(28 117 40)" fill="#4da7e2"/>`,
  };
  const faces = {
    shades: `<rect x="54" y="92" width="42" height="28" rx="13" fill="url(#${id}l)" stroke="${INK}" stroke-width="5"/>
      <rect x="104" y="92" width="42" height="28" rx="13" fill="url(#${id}l)" stroke="${INK}" stroke-width="5"/>
      <path d="M96 102 H104" stroke="${INK}" stroke-width="5"/>
      <path d="M62 100 l10 -4 M112 100 l10 -4" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".9"/>`,
    eyes: `<ellipse cx="80" cy="104" rx="11" ry="14" fill="${INK}"/><ellipse cx="120" cy="104" rx="11" ry="14" fill="${INK}"/>
      <circle cx="84" cy="98" r="4.5" fill="#fff"/><circle cx="124" cy="98" r="4.5" fill="#fff"/>`,
    happy: `<path d="M68 106 Q80 92 92 106 M108 106 Q120 92 132 106" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`,
  };
  const mouth = beak
    ? `<path d="M84 124 Q100 114 116 124 Q108 150 100 152 Q92 150 84 124 Z" fill="#ffc21e" stroke="#e08e00" stroke-width="3"/>`
    : `<path d="M82 134 Q100 154 118 134 Z" fill="#3a1020"/><ellipse cx="100" cy="144" rx="8" ry="4.5" fill="#ff7a9a"/>`;
  const armR = wave
    ? `<ellipse cx="164" cy="88" rx="15" ry="27" transform="rotate(32 164 88)" fill="url(#${id}b)"/>`
    : `<ellipse cx="160" cy="142" rx="15" ry="27" transform="rotate(22 160 142)" fill="url(#${id}b)"/>`;
  return `<svg class="mascot" viewBox="-20 -20 240 280" aria-hidden="true">
    <defs>${grad(`${id}b`, c)}${grad(`${id}h`, hatC, 0.45, -0.3)}
      <linearGradient id="${id}l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff4a8"/><stop offset="1" stop-color="#ff9f1c"/></linearGradient>
      <filter id="${id}s" x="-30%" y="-30%" width="160%" height="160%">
        <feMorphology in="SourceAlpha" operator="dilate" radius="${outline}" result="d"/>
        <feGaussianBlur in="d" stdDeviation="7" result="bl"/><feOffset in="bl" dy="9" result="sh"/>
        <feFlood flood-color="#0a2a66" flood-opacity=".28"/><feComposite in2="sh" operator="in" result="shadow"/>
        <feFlood flood-color="#fff"/><feComposite in2="d" operator="in" result="edge"/>
        <feMerge><feMergeNode in="shadow"/><feMergeNode in="edge"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter></defs>
    <g filter="url(#${id}s)">
      <rect x="70" y="178" width="22" height="42" rx="10" fill="#2b2d42"/><rect x="108" y="178" width="22" height="42" rx="10" fill="#2b2d42"/>
      <ellipse cx="78" cy="224" rx="22" ry="12" fill="#fff"/><ellipse cx="122" cy="224" rx="22" ry="12" fill="#fff"/>
      <path d="M56 228 H100 M100 228 H144" stroke="${shade(c, -0.1)}" stroke-width="5" stroke-linecap="round"/>
      <ellipse cx="40" cy="142" rx="15" ry="27" transform="rotate(-22 40 142)" fill="url(#${id}b)"/>
      ${armR}
      <ellipse cx="100" cy="118" rx="64" ry="76" fill="url(#${id}b)"/>
      <ellipse cx="76" cy="74" rx="24" ry="12" transform="rotate(-24 76 74)" fill="#fff" opacity=".32"/>
      <ellipse cx="64" cy="132" rx="9" ry="5" fill="#ff8fab" opacity=".55"/><ellipse cx="136" cy="132" rx="9" ry="5" fill="#ff8fab" opacity=".55"/>
      ${faces[face]}${mouth}${hats[hat]}
    </g></svg>`;
}

// ---------- 3D-ish badge ----------
function badge(c, icon, num) {
  const id = `b${uid++}`;
  return `<div class="badge"><svg viewBox="-10 -10 120 130" aria-hidden="true">
    <defs>${grad(`${id}g`, c, 0.45, -0.3)}${grad(`${id}i`, shade(c, 0.35), 0.5, -0.1)}
      <filter id="${id}f"><feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="#0a2a66" flood-opacity=".3"/></filter></defs>
    <g filter="url(#${id}f)">
      <polygon points="50,4 93,28 93,78 50,102 7,78 7,28" fill="url(#${id}g)" stroke="url(#${id}g)" stroke-width="10" stroke-linejoin="round"/>
      <polygon points="50,16 82,34 82,72 50,90 18,72 18,34" fill="url(#${id}i)" stroke="#fff" stroke-opacity=".6" stroke-width="3" stroke-linejoin="round"/>
      <ellipse cx="38" cy="30" rx="16" ry="7" transform="rotate(-25 38 30)" fill="#fff" opacity=".35"/>
    </g></svg>
    <span class="b-ic">${icon}</span><span class="b-num" style="--bc:${shade(c, -0.35)}">${num}</span></div>`;
}

// ---------- shared bits ----------
const AG = [
  { n: "Mia", f: "Female_Adult_05", job: "Support", h: "Claude Code", c: "#ff6aa2", hat: "headset", hatC: "#ffffff", face: "shades" },
  { n: "Otto", f: "Male_Adult_04", job: "Inbox", h: "Kiro", c: "#3d8bff", hat: "beanie", hatC: "#ffd23f", face: "eyes" },
  { n: "Rae", f: "Female_Adult_03", job: "Marketing", h: "Gemini", c: "#ffcc1d", hat: "cap", hatC: "#ff5a3c", face: "shades" },
  { n: "Juno", f: "Female_Adult_17", job: "Research", h: "Codex", c: "#43d17a", hat: "sprout", face: "eyes" },
  { n: "Pip", f: "Male_Adult_12", job: "Design", h: "Goose", c: "#9b6bff", hat: "party", hatC: "#ff8a1f", face: "happy" },
];
// Sticker portraits rendered from the office's Rocketbox avatars.
// "head" is a tight crop for small spots, "bust" shows shoulders.
const face = (f, crop = "bust") =>
  `<img class="mascot face" src="./faces/${f}${crop === "head" ? "-head" : ""}.png" alt="">`;
const ME = "Male_Adult_15";
const polly = (o = {}) => mascot({ c: "#7717ef", hat: "crest", face: "eyes", beak: true, wave: true, ...o });

const ICON = {
  home: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>',
  map: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 20h8"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  back: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-2"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  up: '<path d="m6 15 6-6 6 6M6 20l6-6 6 6"/>',
};
const ic = (k) => `<svg viewBox="0 0 24 24" class="i">${ICON[k]}</svg>`;
const round = (k, extra = "") => `<span class="rb">${ic(k)}${extra}</span>`;

const dock = `<nav class="dock">
  <span class="pair">${ic("home")}${ic("map")}</span>
  <span class="mid">${ic("grid")}</span>
  <span class="pair">${ic("chat")}${ic("trophy")}</span></nav>`;

// ---------- screens ----------
function home() {
  return `<div class="scr home">
    <div class="topbar">
      <span class="me">${face(ME, "head")}</span>
      <span class="brand">polly<b>.</b></span>
      <span class="sp"></span>
      <span class="search">${'<svg viewBox="0 0 24 24" class="i"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>'}Ask Chief or find an agent<kbd>⌘K</kbd></span>
      ${round("bell", '<i class="dot">3</i>')}${round("gear")}
    </div>
    <div class="h-left">
      <h1 class="mega">GOOD MORNING, ADI!</h1>
      <div class="stats">
        <span>🔥 <b>12</b> day streak</span><span>⭐ <b>1,240</b> XP</span>
        <span>✅ <b>48</b> tasks done</span><span>🏢 <b>Gold</b> office</span>
      </div>
      <h3 class="sec">Needs you <em>3</em></h3>
      <div class="needs">
        <div class="nd"><span class="nd-m">${face(AG[0].f, "head")}</span><div><b>Approve refund #4821</b><small>Mia · Support · 4 min</small></div><span class="go">Review</span></div>
        <div class="nd tilt"><span class="nd-m">${face(AG[4].f, "head")}</span><div><b>Pick a hero image</b><small>Pip · Design · 18 min</small></div><span class="go">Pick</span></div>
        <div class="nd"><span class="nd-m">${face(AG[2].f, "head")}</span><div><b>Post the launch thread?</b><small>Rae · Marketing · 1 h</small></div><span class="go">Read</span></div>
      </div>
    </div>
    <div class="h-right">
      <div class="crew">
        <div class="crew-head"><h2 class="mega sm">YOUR TEAM</h2><span class="live"><i></i>5 working</span></div>
        <div class="gang">
          ${AG.map((a, i) => `<div class="g g${i}">${face(a.f)}<span class="nm">${a.n}<small>${a.job}</small></span>${i === 2 ? '<span class="xp">+5 XP</span>' : ""}</div>`).join("")}
        </div>
        <div class="crew-foot">
          <div class="mini"><b>Standup</b><small>Meeting room · 4 agents</small><span class="pill">Join</span></div>
          <div class="mini add"><b>+ Hire</b><small>1 desk free</small></div>
        </div>
      </div>
    </div>
    ${dock}
  </div>`;
}

function profile() {
  const a = AG[0];
  return `<div class="scr profile">
    <div class="topbar center">${round("back")}<span class="ttl">Agent</span>${round("edit")}</div>
    <h1 class="mega huge">MIA</h1>
    <div class="hero-m">${face(a.f)}</div>
    <div class="side l"><b>128</b><small>tickets closed</small></div>
    <div class="side r"><b>4.9</b><small>happy score</small></div>
    <div class="facts">
      <span>🔥 <b>21 Days</b></span><span>⭐ <b>8,420 XP</b></span>
      <span>🎧 <b>Support</b></span><span>⚡ <b>Claude Code</b></span>
    </div>
    <div class="badges">${badge("#3d8bff", "🎧", "100")}${badge("#ffc21e", "⚡", "50")}${badge("#43d17a", "💬", "365")}</div>
    <div class="panel pl">
      <h3>Today</h3>
      <div class="tl"><i style="--c:#43d17a"></i><b>Closed #4817</b><small>9:12</small></div>
      <div class="tl"><i style="--c:#43d17a"></i><b>Replied to 6 emails</b><small>9:40</small></div>
      <div class="tl"><i style="--c:#ff6aa2"></i><b>Asked you about #4821</b><small>10:02</small></div>
      <div class="tl"><i style="--c:#cfd6e4"></i><b>Standup at 11</b><small>11:00</small></div>
    </div>
    <div class="panel pr">
      <h3>Chat with Mia</h3>
      <div class="bub them">Refund for #4821 is $42. Okay to send?</div>
      <div class="bub me">Yes, go ahead.</div>
      <div class="bub them">Done! ✅ +5 XP</div>
      <div class="inp">Message Mia<span>${ic("up")}</span></div>
    </div>
  </div>`;
}

function hire() {
  const brains = [
    { n: "Claude Code", d: "Writes and fixes code", c: "#ff8a5c" },
    { n: "Kiro", d: "Plans, then builds", c: "#9b6bff" },
    { n: "Codex", d: "Fast coding helper", c: "#3d8bff" },
  ];
  return `<div class="scr hire">
    <div class="topbar">${round("back")}<span class="sp"></span>${round("bell", '<i class="dot">2</i>')}</div>
    <div class="hire-hero">
      <div class="gang2">${face(AG[3].f)}${face(AG[1].f)}${face(AG[2].f)}</div>
      <h1 class="mega">BUILD YOUR TEAM</h1>
    </div>
    <h3 class="sec2">Pick a brain</h3>
    <div class="brains">
      ${brains.map((b, i) => `<div class="brain"><span class="big-n">${i + 1}</span>
        <span class="tile" style="--tc:${b.c}">${face(AG[i + 2].f, "head")}</span>
        <b>${b.n}</b><small>${b.d}</small></div>`).join("")}
    </div>
    <h3 class="sec2 right">Pick a job</h3>
    <div class="jobs">
      ${AG.map((a, i) => `<div class="job ${i === 2 ? "lift" : ""}">${face(a.f, "head")}<span class="up">${ic("up")}</span><b>${a.job}</b><small>${["Tickets, refunds", "Sort and reply", "Posts, launches", "Read and sum up", "Images, layouts"][i]}</small>${i === 2 ? '<span class="wave">👋</span>' : ""}</div>`).join("")}
    </div>
  </div>`;
}

function companion() {
  return `<div class="scr comp">
    <div class="mac-bar"><b></b><span>Polly</span><span>File</span><span>Edit</span><span>View</span><em>Tue 10:02</em></div>
    <div class="win">
      <div class="win-top"><i></i><i></i><i></i><span>checkout.test.ts</span></div>
      <div class="code">
        ${["describe('checkout', () => {", "  it('applies the coupon', async () => {", "    const cart = await makeCart();", "    cart.add(item('mug', 12));", "    await cart.applyCoupon('SPRING');", "    expect(cart.total).toBe(9.6);", "  });", "});"].map((l, i) => `<div class="${i === 5 ? "bad" : ""}"><em>${i + 1}</em>${l.replace(/</g, "&lt;")}</div>`).join("")}
        <div class="err">✕ expected 9.6, got 12 · 3rd fail today</div>
      </div>
    </div>
    <div class="toast">${badge("#ffc21e", "⚡", "+5")}<div><b>Mia closed #4821</b><small>Your office earned 5 XP</small></div></div>
    <div class="buddy">
      <div class="say"><b>Polly</b><span>That test keeps failing. Want Juno to fix it?</span>
        <div class="acts"><em>Send Juno</em><u>Not now</u></div></div>
      ${polly()}
    </div>
  </div>`;
}

// ---------- page ----------
const SHOW = [
  { id: "home", name: "Home", line: "Big hello, streaks, what needs you, and your team as toy characters.", el: home },
  { id: "profile", name: "Agent profile", line: "Same as the James card. Big name, the character, stats and badges.", el: profile },
  { id: "hire", name: "Hire an agent", line: "Like 'Build your team'. Pick a brain (harness), then pick a job.", el: hire },
  { id: "companion", name: "Desktop companion", line: "Polly the parrot sits on your desktop and speaks up.", el: companion },
];
const MIX = [
  { id: "m-sticker", mix: "sticker", name: "A · Pure sticker", line: "Flat white cards, black outline dock. Closest to your images." },
  { id: "m-puff", mix: "puff", pick: true, name: "B · Sticker + Puffy", line: "Same layout, but cards and buttons are blown up and glossy." },
  { id: "m-lilac", mix: "lilac", name: "C · Puffy lilac", line: "Puffy colors with the sticker type and characters." },
  { id: "m-lime", mix: "lime", name: "D · Lime pop", line: "The lime gradient from 'Build your team', puffy buttons." },
  { id: "m-night", mix: "night", name: "E · Sticker night", line: "Dark version. A start for the Halloween theme." },
];

const out = document.getElementById("out");
const nav = document.getElementById("nav");

function section(id, title, line, inner, pick) {
  const a = document.createElement("a");
  a.href = `#${id}`; a.textContent = title; if (pick) a.classList.add("pick");
  nav.append(a);
  const s = document.createElement("section");
  s.className = "variant"; s.id = id;
  s.innerHTML = `<div class="meta"><h2>${title}</h2>${pick ? '<span class="m-pick">My pick</span>' : ""}<p>${line}</p></div>
    <div class="stage"><div class="frame">${inner}</div></div>`;
  out.append(s);
}

const h1 = document.createElement("h2"); h1.className = "part"; h1.textContent = "1 · How it works for Polly"; out.append(h1);
SHOW.forEach((v) => section(v.id, v.name, v.line, v.el()));
const h2 = document.createElement("h2"); h2.className = "part"; h2.textContent = "2 · Mixed with Puffy"; out.append(h2);
MIX.forEach((v) => {
  section(v.id, v.name, v.line, home(), v.pick);
  document.querySelector(`#${v.id} .scr`).dataset.mix = v.mix;
});

function fit() {
  document.querySelectorAll(".stage").forEach((st) => {
    const k = Math.min(1, st.clientWidth / 1280);
    st.querySelector(".frame").style.transform = `scale(${k})`;
    st.style.height = `${800 * k}px`;
  });
}
new ResizeObserver(fit).observe(document.body);
fit();
