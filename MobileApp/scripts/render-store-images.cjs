// Maakt de Play Store-beelden uit echte schermafdrukken van de app (store/shots, 1080x2400, verzonnen clubs).
// Gebruik vanuit de hoofdmap van de repo: node MobileApp/scripts/render-store-images.cjs
// Google wil PNG zonder transparantie: schermafdrukken 9:16, de brede banner 1024x500.
const path = require("node:path");
const sharp = require("sharp");

const store = path.join(__dirname, "..", "store");
const shotFile = (name) => path.join(store, "shots", `${name}.png`);
const SHOTS = [
  ["1-wedstrijd", "wedstrijd", "Klok, score en kaarten", "bedien je vanaf de zijlijn"],
  ["2-doelpunt", "doelpunt", "Doelpunt?", "Kies de speler en bevestig"],
  ["3-scherm", "scherm", "Kies wat het", "stadionscherm toont"],
  ["4-ongedaan", "ongedaan", "Vergist?", "Maak het meteen ongedaan"],
  ["5-koppelen", "koppelen", "Koppel met", "één QR-code"],
];
const font = "font-family='Segoe UI, Arial, sans-serif'";
const gradient = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0d2a36"/><stop offset=".55" stop-color="#060b13"/><stop offset="1" stop-color="#05070f"/></linearGradient></defs>`;

/** Afgeronde telefoon van `width` breed; de statusbalk met toestelpictogrammen valt eraf. */
async function phone(name, width) {
  const image = sharp(shotFile(name)).extract({ left: 0, top: 64, width: 1080, height: 2336 }).resize({ width });
  const { data, info } = await image.png().toBuffer({ resolveWithObject: true });
  const radius = Math.round(width * 0.06), edge = Math.max(4, Math.round(width * 0.012));
  const mask = Buffer.from(`<svg width="${info.width}" height="${info.height}"><rect width="100%" height="100%" rx="${radius}"/></svg>`);
  const screen = await sharp(data).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
  const w = info.width + edge * 2, h = info.height + edge * 2;
  const frame = Buffer.from(`<svg width="${w}" height="${h}"><rect width="100%" height="100%" rx="${radius + edge}" fill="#33475a"/></svg>`);
  return { input: await sharp(frame).composite([{ input: screen, left: edge, top: edge }]).png().toBuffer(), w, h };
}

async function screenshot([out, name, line1, line2]) {
  const W = 1080, H = 1920, p = await phone(name, 700);
  const background = Buffer.from(`<svg width="${W}" height="${H}">${gradient}<rect width="100%" height="100%" fill="url(#g)"/>
    <text x="540" y="142" text-anchor="middle" ${font} font-size="68" font-weight="700" fill="#ffffff">${line1}</text>
    <text x="540" y="226" text-anchor="middle" ${font} font-size="68" font-weight="700" fill="#48dcf4">${line2}</text></svg>`);
  await sharp(background).composite([{ input: p.input, left: Math.round((W - p.w) / 2), top: 312 }])
    .flatten({ background: "#05070f" }).removeAlpha().png().toFile(path.join(store, `${out}.png`));
}

async function banner() {
  const W = 1024, H = 500, p = await phone("wedstrijd", 330);
  const visible = await sharp(p.input).extract({ left: 0, top: 0, width: p.w, height: H - 48 }).png().toBuffer();
  const background = Buffer.from(`<svg width="${W}" height="${H}">${gradient}<rect width="100%" height="100%" fill="url(#g)"/>
    <text x="64" y="222" ${font} font-size="66" font-weight="700" fill="#ffffff">ArenaCue <tspan fill="#48dcf4">Control</tspan></text>
    <text x="66" y="284" ${font} font-size="31" fill="#c9d6e2">Bedien je scorebord en stadionscherm</text>
    <text x="66" y="326" ${font} font-size="31" fill="#c9d6e2">met je telefoon</text></svg>`);
  await sharp(background).composite([{ input: visible, left: 634, top: 48 }])
    .flatten({ background: "#05070f" }).removeAlpha().png().toFile(path.join(store, "banner-1024x500.png"));
}

Promise.all([...SHOTS.map(screenshot), banner()]).then(() => console.log("klaar:", store), (error) => { console.error(error); process.exitCode = 1; });
