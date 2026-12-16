// Generates PWA icons and Android legacy launcher icons from assets/icon.svg.
// Run with `bun run mobile:icons` or as part of `bun run mobile:assets`.
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = process.cwd();
const logoSvg = await fs.readFile(path.join(root, "assets/icon.svg"));
const pwaDir = path.join(root, "public/icons");
await fs.mkdir(pwaDir, { recursive: true });

async function renderIcon({ size, logoScale, file, shape = "square", radius = 0 }) {
  const logoSide = Math.round(size * logoScale);
  const logo = await sharp(logoSvg, { density: 384 })
    .resize(logoSide, logoSide, { fit: "contain" })
    .png()
    .toBuffer();
  const base = await sharp({
    create: { width: size, height: size, channels: 4, background: "#062e2f" },
  })
    .composite([{ input: logo, gravity: "center" }])
    .png()
    .toBuffer();
  let image = sharp(base);

  if (shape === "circle" || radius > 0) {
    const shapeSvg =
      shape === "circle"
        ? `<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`
        : `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#fff"/></svg>`;
    image = image.composite([{ input: Buffer.from(shapeSvg), blend: "dest-in" }]);
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  await image.png().toFile(file);
}

// PWA icons (full-bleed square; maskable has a larger safe margin).
await renderIcon({ size: 192, logoScale: 0.74, file: path.join(pwaDir, "icon-192.png") });
await renderIcon({ size: 512, logoScale: 0.74, file: path.join(pwaDir, "icon-512.png") });
await renderIcon({ size: 512, logoScale: 0.58, file: path.join(pwaDir, "icon-maskable-512.png") });
await renderIcon({ size: 180, logoScale: 0.74, file: path.join(pwaDir, "apple-touch-icon.png") });
await renderIcon({ size: 32, logoScale: 0.84, file: path.join(pwaDir, "favicon-32.png") });

// Android legacy launcher icons (API 26+ uses the adaptive icon instead).
const resDir = path.join(root, "android/app/src/main/res");
const densities = [
  ["ldpi", 36],
  ["mdpi", 48],
  ["hdpi", 72],
  ["xhdpi", 96],
  ["xxhdpi", 144],
  ["xxxhdpi", 192],
];
let androidWritten = 0;
for (const [density, size] of densities) {
  const dir = path.join(resDir, `mipmap-${density}`);
  try {
    await fs.access(dir);
  } catch {
    continue;
  }
  await renderIcon({
    size,
    logoScale: 0.66,
    file: path.join(dir, "ic_launcher.png"),
    radius: Math.round(size * 0.22),
  });
  await renderIcon({
    size,
    logoScale: 0.6,
    file: path.join(dir, "ic_launcher_round.png"),
    shape: "circle",
  });
  androidWritten += 2;
}

console.log(
  `Generated PWA icons in public/icons${androidWritten ? ` and ${androidWritten} Android launcher icons` : ""}`,
);
