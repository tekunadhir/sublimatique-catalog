// Generates original SVG jersey mockups (front and back) used by the optional
// demo seed. These are illustrative placeholders, not customer designs.

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const BODY_FRONT =
  "M228 64 L300 134 L372 64 L452 92 Q502 112 550 190 L488 264 Q464 242 442 228 L448 642 Q300 664 152 642 L158 228 Q136 242 112 264 L50 190 Q98 112 148 92 Z";
const BODY_BACK =
  "M228 64 Q300 88 372 64 L452 92 Q502 112 550 190 L488 264 Q464 242 442 228 L448 642 Q300 664 152 642 L158 228 Q136 242 112 264 L50 190 Q98 112 148 92 Z";

function patternLayer(kind, colours, random) {
  const [base, primary, secondary] = colours;
  switch (kind) {
    case "stripes": {
      let out = "";
      for (let x = 0; x < 640; x += 64) out += `<rect x="${x}" y="0" width="30" height="720" fill="${primary}"/>`;
      out += `<rect x="0" y="380" width="640" height="18" fill="${secondary}" opacity=".9"/>`;
      return out;
    }
    case "chevron": {
      let out = "";
      for (let i = 0; i < 4; i += 1) {
        const y = 170 + i * 120;
        out += `<path d="M0 ${y} L300 ${y + 150} L640 ${y} L640 ${y + 46} L300 ${y + 196} L0 ${y + 46} Z" fill="${i % 2 ? secondary : primary}" opacity="${1 - i * 0.18}"/>`;
      }
      return out;
    }
    case "shards": {
      let out = "";
      for (let i = 0; i < 26; i += 1) {
        const cx = random() * 640;
        const cy = random() * 720;
        const size = 40 + random() * 150;
        const points = [0, 1, 2].map(() => `${(cx + (random() - 0.5) * size).toFixed(1)},${(cy + (random() - 0.5) * size * 1.6).toFixed(1)}`).join(" ");
        out += `<polygon points="${points}" fill="${random() > 0.4 ? primary : secondary}" opacity="${(0.35 + random() * 0.6).toFixed(2)}"/>`;
      }
      return out;
    }
    case "sweep": {
      let out = `<path d="M-40 520 L640 120 L640 260 L-40 660 Z" fill="${primary}"/>`;
      out += `<path d="M-40 600 L640 200 L640 228 L-40 628 Z" fill="${secondary}"/>`;
      for (let i = 0; i < 14; i += 1) {
        const y = 80 + random() * 520;
        const x = random() * 400;
        out += `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${(80 + random() * 200).toFixed(0)}" height="${(2 + random() * 5).toFixed(1)}" fill="${secondary}" opacity=".55" transform="rotate(-30 ${x.toFixed(0)} ${y.toFixed(0)})"/>`;
      }
      return out;
    }
    case "halftone": {
      let out = `<rect x="0" y="420" width="640" height="300" fill="${primary}"/>`;
      for (let y = 140; y < 460; y += 22) {
        for (let x = (y / 22) % 2 ? 11 : 0; x < 640; x += 22) {
          const r = Math.max(0.5, ((y - 140) / 320) * 10);
          out += `<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="${primary}"/>`;
        }
      }
      out += `<rect x="0" y="414" width="640" height="10" fill="${secondary}"/>`;
      return out;
    }
    case "wave":
    default: {
      let out = "";
      for (let i = 0; i < 6; i += 1) {
        const y = 150 + i * 90;
        out += `<path d="M-20 ${y} C 120 ${y - 70}, 220 ${y + 70}, 320 ${y} S 520 ${y - 70}, 660 ${y} L 660 ${y + 38} C 520 ${y - 32}, 420 ${y + 108}, 320 ${y + 38} S 120 ${y - 32}, -20 ${y + 38} Z" fill="${i % 2 ? secondary : primary}" opacity="${0.95 - i * 0.08}"/>`;
      }
      void base;
      return out;
    }
  }
}

export function jerseySvg({ view = "front", pattern = "wave", colours, number = "10", name = "SUBLIMATIQUE", seed = 1 }) {
  const [base, primary, secondary, trim] = colours;
  const random = rng(seed);
  const body = view === "back" ? BODY_BACK : BODY_FRONT;
  const id = `${view}${seed}`;
  const front = `
    <g transform="translate(372 200)">
      <path d="M0 0 h34 v30 q0 18 -17 26 q-17 -8 -17 -26 z" fill="${trim}" opacity=".95"/>
      <text x="17" y="31" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-size="16" fill="${base}">S</text>
    </g>
    <text x="300" y="330" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="34" letter-spacing="2" fill="${trim}" opacity=".95">SUBLIMATIQUE</text>`;
  const back = `
    <text x="300" y="196" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="30" letter-spacing="6" fill="${trim}">${name}</text>
    <text x="300" y="420" text-anchor="middle" font-family="Arial Black, Impact, Arial, sans-serif" font-weight="900" font-size="200" fill="${trim}" stroke="${base}" stroke-width="6" paint-order="stroke">${number}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 700" width="1200" height="1400">
  <defs>
    <clipPath id="body-${id}"><path d="${body}"/></clipPath>
    <pattern id="mesh-${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="3" height="6" fill="#fff" opacity=".07"/>
    </pattern>
    <linearGradient id="shade-${id}" x1="0" x2="1">
      <stop offset="0" stop-color="#000" stop-opacity=".42"/>
      <stop offset=".24" stop-color="#000" stop-opacity="0"/>
      <stop offset=".5" stop-color="#fff" stop-opacity=".10"/>
      <stop offset=".76" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity=".42"/>
    </linearGradient>
    <linearGradient id="drop-${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity=".25"/>
    </linearGradient>
  </defs>
  <g clip-path="url(#body-${id})">
    <rect width="600" height="700" fill="${base}"/>
    ${patternLayer(pattern, colours, random)}
    <rect width="600" height="700" fill="url(#mesh-${id})"/>
    <path d="M50 190 L112 264 L120 255 L58 181 Z" fill="${trim}"/>
    <path d="M550 190 L488 264 L480 255 L542 181 Z" fill="${trim}"/>
    <path d="M158 228 Q170 400 166 642" stroke="#000" stroke-opacity=".18" stroke-width="3" fill="none"/>
    <path d="M442 228 Q430 400 434 642" stroke="#000" stroke-opacity=".18" stroke-width="3" fill="none"/>
    ${view === "back" ? back : front}
    <rect width="600" height="700" fill="url(#shade-${id})"/>
    <rect width="600" height="700" fill="url(#drop-${id})"/>
  </g>
  ${view === "back"
    ? `<path d="M228 64 Q300 88 372 64" stroke="${trim}" stroke-width="12" fill="none" stroke-linecap="round"/>`
    : `<path d="M228 64 L300 134 L372 64" stroke="${trim}" stroke-width="12" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`}
  <path d="${body}" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="2"/>
</svg>`;
}

export const demoDesigns = [
  { code: "DEMO-FB-001", name: "Volt Surge", type: "Football", category: "Club & Team", pattern: "sweep", fabric: "Microfiber interlock 160gsm", colours: ["#0b0b0c", "#d4ff3f", "#ffffff", "#d4ff3f"], palette: [["Volt", "#d4ff3f"], ["Ice White", "#f4f4f4"], ["Royal", "#2747ff"]], description: "Aggressive diagonal sweep with speed lines, built for clubs that play on the front foot. Full-panel sublimation with a contrast V-neck collar." },
  { code: "DEMO-FS-002", name: "Night Shard", type: "Futsal", category: "Tournament", pattern: "shards", fabric: "Cool-dry mesh 140gsm", colours: ["#101014", "#7b5cff", "#ff3d7f", "#ffffff"], palette: [["Violet", "#7b5cff"], ["Magenta", "#ff3d7f"]], description: "Fractured geometric shards in violet and magenta — loud on court, sharp under arena lights." },
  { code: "DEMO-BB-003", name: "Halftone Heat", type: "Basketball", category: "School & University", pattern: "halftone", fabric: "Dri-fit eyelet 150gsm", colours: ["#f4f1ea", "#ff5a1f", "#111111", "#111111"], palette: [["Blaze", "#ff5a1f"], ["Court Black", "#111111"]], description: "A halftone fade that drops into a solid blaze hem. Clean school-team identity with a retro print feel." },
  { code: "DEMO-ES-004", name: "Signal Wave", type: "Esports", category: "Premium Signature", pattern: "wave", fabric: "Soft-touch interlock 170gsm", colours: ["#06070a", "#00e0c6", "#1b3cff", "#00e0c6"], palette: [["Cyan", "#00e0c6"], ["Electric Blue", "#1b3cff"]], description: "Layered signal waves for esports rosters and streamer merch. Designed to read well on camera." },
  { code: "DEMO-RN-005", name: "Pace Stripe", type: "Running", category: "Corporate & Event", pattern: "stripes", fabric: "Ultralight bird-eye 120gsm", colours: ["#ffffff", "#e8e8e8", "#ff2d2d", "#111111"], palette: [["Race Red", "#ff2d2d"], ["White", "#ffffff"]], description: "Breathable pinstripe body with a race-red chest band. A favourite for fun runs and corporate marathons." },
  { code: "DEMO-CP-006", name: "Executive Chevron", type: "Corporate", category: "Corporate & Event", pattern: "chevron", fabric: "Premium honeycomb 180gsm", colours: ["#121722", "#c9a24b", "#3c4a66", "#c9a24b"], palette: [["Navy", "#121722"], ["Gold", "#c9a24b"]], description: "Stacked chevrons in navy and gold for corporate sports days, family days and company tournaments." },
];
