// Sublimation colour chart: named CMYK swatches used as the colour template.
// Hex values are the screen preview of each CMYK mix.

export function cmykToHex([c, m, y, k]) {
  const channel = (value) => Math.round(255 * (1 - value / 100) * (1 - k / 100));
  return `#${[channel(c), channel(m), channel(y)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export function hexToCmyk(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const k = 1 - Math.max(r, g, b);
  if (k >= 1) return [0, 0, 0, 100];
  const part = (value) => Math.round(((1 - value - k) / (1 - k)) * 100);
  return [part(r), part(g), part(b), Math.round(k * 100)];
}

export const formatCmyk = ([c, m, y, k]) => `C${c} M${m} Y${y} K${k}`;

export function parseCmyk(text) {
  const match = /^C(\d{1,3}) M(\d{1,3}) Y(\d{1,3}) K(\d{1,3})$/.exec(text || "");
  return match ? match.slice(1).map(Number) : null;
}

const chart = [
  // Neutrals
  ["White", [0, 0, 0, 0]],
  ["Silver", [0, 0, 0, 20]],
  ["Light Grey", [0, 0, 0, 35]],
  ["Grey", [0, 0, 0, 55]],
  ["Charcoal", [0, 0, 0, 80]],
  ["Black", [0, 0, 0, 100]],
  ["Rich Black", [60, 40, 40, 100]],
  // Reds & pinks
  ["Red", [0, 100, 100, 0]],
  ["Scarlet", [0, 90, 80, 0]],
  ["Crimson", [0, 100, 70, 15]],
  ["Maroon", [0, 100, 60, 50]],
  ["Burgundy", [0, 100, 40, 60]],
  ["Pink", [0, 50, 10, 0]],
  ["Hot Pink", [0, 85, 20, 0]],
  ["Magenta", [0, 100, 0, 0]],
  ["Coral", [0, 60, 55, 0]],
  // Oranges, yellows, browns
  ["Orange", [0, 60, 100, 0]],
  ["Blaze Orange", [0, 70, 100, 0]],
  ["Gold", [0, 25, 100, 5]],
  ["Old Gold", [0, 20, 70, 30]],
  ["Yellow", [0, 0, 100, 0]],
  ["Lemon", [0, 0, 70, 0]],
  ["Cream", [0, 3, 20, 0]],
  ["Tan", [0, 20, 45, 20]],
  ["Brown", [0, 50, 100, 60]],
  // Greens
  ["Neon Green", [25, 0, 100, 0]],
  ["Lime", [40, 0, 100, 0]],
  ["Kelly Green", [90, 0, 100, 10]],
  ["Green", [100, 0, 100, 0]],
  ["Forest Green", [90, 0, 90, 50]],
  ["Olive", [0, 0, 100, 50]],
  ["Army Green", [40, 20, 70, 40]],
  ["Mint", [40, 0, 30, 0]],
  ["Teal", [100, 0, 40, 20]],
  ["Turquoise", [70, 0, 25, 0]],
  // Blues & purples
  ["Cyan", [100, 0, 0, 0]],
  ["Sky Blue", [55, 5, 0, 0]],
  ["Light Blue", [35, 5, 0, 0]],
  ["Blue", [100, 50, 0, 0]],
  ["Royal Blue", [100, 75, 0, 0]],
  ["Cobalt", [100, 70, 0, 15]],
  ["Navy", [100, 80, 0, 50]],
  ["Midnight Navy", [100, 85, 0, 70]],
  ["Purple", [70, 100, 0, 0]],
  ["Violet", [55, 75, 0, 0]],
  ["Lavender", [25, 30, 0, 0]],
];

export const PALETTE = chart.map(([name, cmyk]) => ({ name, cmyk, hex: cmykToHex(cmyk), code: formatCmyk(cmyk) }));

// ---- Colour matching (CIE Lab distance) ----
function toLab(hex) {
  const rgb = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92;
  });
  const [x, y, z] = [
    (rgb[0] * 0.4124 + rgb[1] * 0.3576 + rgb[2] * 0.1805) / 0.95047,
    rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722,
    (rgb[0] * 0.0193 + rgb[1] * 0.1192 + rgb[2] * 0.9505) / 1.08883,
  ].map((v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116));
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const paletteLab = PALETTE.map((swatch) => ({ swatch, lab: toLab(swatch.hex) }));

export function nearestSwatch(hex) {
  const lab = toLab(hex);
  let best = null;
  let bestDistance = Infinity;
  for (const entry of paletteLab) {
    const distance = Math.hypot(lab[0] - entry.lab[0], lab[1] - entry.lab[1], lab[2] - entry.lab[2]);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = entry.swatch;
    }
  }
  return best;
}

const toHex = (r, g, b) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

// Finds the main colours of a jersey image and maps them to the CMYK chart.
// Transparent pixels and a flat backdrop colour (sampled from the corners) are ignored.
export async function detectJerseyColours(src, { max = 5, minShare = 0.04 } = {}) {
  const image = await new Promise((resolve, reject) => {
    const element = new Image();
    element.crossOrigin = "anonymous";
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error("Could not read the image for colour detection."));
    element.src = src;
  });
  const size = 120;
  const scale = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);

  // Background = average of opaque corner pixels, if the corners agree.
  const corners = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]
    .map(([x, y]) => (y * width + x) * 4)
    .filter((i) => data[i + 3] > 200)
    .map((i) => [data[i], data[i + 1], data[i + 2]]);
  let background = null;
  if (corners.length >= 3) {
    const spread = Math.max(...corners.map((c) => Math.hypot(c[0] - corners[0][0], c[1] - corners[0][1], c[2] - corners[0][2])));
    if (spread < 30) background = corners[0];
  }

  // Quantise into 4-bit-per-channel buckets.
  const buckets = new Map();
  let counted = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    const r = data[i]; const g = data[i + 1]; const b = data[i + 2];
    if (background && Math.hypot(r - background[0], g - background[1], b - background[2]) < 28) continue;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0 };
    bucket.r += r; bucket.g += g; bucket.b += b; bucket.n += 1;
    buckets.set(key, bucket);
    counted += 1;
  }
  if (!counted) return [];

  // Merge buckets by nearest chart colour, then rank by coverage.
  const bySwatch = new Map();
  for (const bucket of buckets.values()) {
    const swatch = nearestSwatch(toHex(bucket.r / bucket.n, bucket.g / bucket.n, bucket.b / bucket.n));
    bySwatch.set(swatch.name, { swatch, n: (bySwatch.get(swatch.name)?.n || 0) + bucket.n });
  }
  return [...bySwatch.values()]
    .filter((entry) => entry.n / counted >= minShare)
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((entry) => ({ ...entry.swatch, share: entry.n / counted }));
}
