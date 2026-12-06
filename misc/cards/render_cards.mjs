#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSV_PATH = path.join(__dirname, 'cards.csv');
const TEMPLATE_PATH = path.join(__dirname, 'template.html');
const REMOTE_ASSETS_URL = 'https://assets.outercolonies.de/card_assets';
const REMOTE_ARTWORK_URL = 'https://assets.outercolonies.de/card_artworks';
const LOCAL_ASSETS_DIR = path.join(__dirname, 'assets');
const LOCAL_ARTWORK_DIR = path.join(__dirname, 'artwork');

const DEFAULT_ASSETS =
  process.env.OC_CARDS_ASSETS || (fs.existsSync(LOCAL_ASSETS_DIR) ? LOCAL_ASSETS_DIR : REMOTE_ASSETS_URL);
const DEFAULT_ARTWORK =
  process.env.OC_CARDS_ARTWORK || (fs.existsSync(LOCAL_ARTWORK_DIR) ? LOCAL_ARTWORK_DIR : REMOTE_ARTWORK_URL);
const DEFAULT_OUT_DIR = path.join(__dirname, 'out');

const CORNER_PATTERNS = {
  tactic: { top: 'red', right: 'blue', left: 'blue', bottom: 'blue' },
  equipment: { top: 'blue', right: 'red', left: 'blue', bottom: 'blue' },
  infrastructure: { top: 'blue', right: 'blue', left: 'blue', bottom: 'red' },
  hull: { top: 'blue', right: 'blue', left: 'red', bottom: 'blue' },
  orb: { top: 'red', right: 'red', left: 'red', bottom: 'red' }
};

const DISCIPLINE_BG = {
  Information: 'tactic_intelligence',
  Militär: 'tactic_military',
  Wissenschaft: 'tactic_science',
  Wirtschaft: 'tactic_trade'
};

const HULL_SCHEME_BY_TITLE = {
  Sternbasis: 'sternbasis',
  Raumstation: 'raumstation',
  'Kreuzer (Bug)': 'kreuzer_bug',
  'Kreuzer (Kern)': 'kreuzer_kern',
  'Kreuzer (Heck)': 'kreuzer_heck',
  'Fregatte (Bug)': 'fregatte_bug',
  'Fregatte (Heck)': 'fregatte_heck',
  'Zerstörer (Bug)': 'zerstoerer_bug',
  'Zerstörer (Heck)': 'zerstoerer_heck',
  'Schwerer Frachter (Bug)': 'schwerer_frachter_bug',
  'Schwerer Frachter (Heck)': 'schwerer_frachter_heck',
  'Schlachtschiff (Bug)': 'schlachtschiff_bug',
  'Schlachtschiff (Kern)': 'schlachtschiff_kern',
  'Schlachtschiff (Heck)': 'schlachtschiff_heck'
};

const BLUE_ORDER = [
  ['energy', 'energy'],
  ['hp', 'hull'],
  ['speed', 'speed'],
  ['damage', 'damage'],
  ['abm', 'abm'],
  ['shield', 'shield'],
  ['armour', 'armour'],
  ['socket_a', 'socket_a'],
  ['socket_b', 'socket_b'],
  ['socket_d', 'socket_d'],
  ['socket_e', 'socket_e'],
  ['socket_f', 'socket_f'],
  ['socket_g', 'socket_g'],
  ['control', 'control']
];

const YELLOW_ORDER = [
  ['damage_abm', 'abm'],
  ['damage_shield', 'shield'],
  ['damage_armour', 'armour']
];

const RED_ORDER = [
  ['energy', 'energy'],
  ['hp', 'hull'],
  ['speed', 'speed'],
  ['socket_a', 'socket_a'],
  ['socket_b', 'socket_b'],
  ['socket_d', 'socket_d'],
  ['socket_e', 'socket_e'],
  ['socket_f', 'socket_f'],
  ['socket_g', 'socket_g']
];

function isHttpUrl(val) {
  return /^https?:\/\//i.test(val);
}

function toBaseUrl(pathOrUrl) {
  const cleaned = pathOrUrl.replace(/\/+$/, '');
  return isHttpUrl(cleaned) ? cleaned : pathToFileURL(path.resolve(cleaned)).href;
}

/**
 * Parse a semicolon-delimited RFC-4180 CSV file into an array of row objects.
 * @param {string} content Raw CSV string
 * @returns {Array<Record<string, string>>} Parsed rows keyed by header name
 */
function parseSemicolonCsv(content) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ';') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && content[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') {
        rows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const headers = rows[0];
  return rows.slice(1).map(cols => {
    const obj = {};
    for (let i = 0; i < headers.length; i++) {
      obj[headers[i]] = cols[i] ?? '';
    }
    return obj;
  });
}

/**
 * Derive the background variant key from card metadata in cards.csv.
 * @param {Record<string, string>} row Card row from cards.csv
 * @returns {string} Background image key under assets/backgrounds/
 */
function deriveBackground(row) {
  switch (row.type) {
    case 'hull':
      return 'hull';
    case 'orb':
      return 'orb';
    case 'tactic':
      return DISCIPLINE_BG[row.discipline] ?? 'tactic_military';
    case 'infrastructure': {
      if (row.tags.includes('Planetar')) return 'infrastructure_planetary';
      if (Number(row.energy) > 0) return 'infrastructure_energy';
      return 'infrastructure_others';
    }
    case 'equipment': {
      if (Number(row.damage) > 0) return 'equipment_weapon';
      if (
        Number(row.armour) > 0 ||
        Number(row.shield) > 0 ||
        Number(row.abm) > 0 ||
        // Card 425 (Reaktivpanzerung) carries its protective effect in the effect text instead of armour/shield/abm stats, but belongs on the defense background
        row.id === '425'
      ) {
        return 'equipment_defense';
      }
      return 'equipment_other';
    }
    default:
      return 'hull';
  }
}

/**
 * Build positioned module badges: blue left, yellow right of blue, red right-aligned.
 * @param {Record<string, string>} row Card row from cards.csv
 * @returns {Array<{ slot: number, color: 'blue'|'yellow'|'red', icon: string, value: string }>}
 */
function buildModules(row) {
  const blue = [];
  for (const [col, icon] of BLUE_ORDER) {
    const raw = row[col];
    if (raw === '') continue;
    const num = Number(raw);
    if (
      raw === 'X' ||
      (!Number.isNaN(num) && (num > 0 || (num === 0 && (col === 'energy' || col === 'speed' || col === 'hp'))))
    ) {
      blue.push({ color: 'blue', icon, value: raw });
    }
  }

  const yellow = [];
  for (const [col, icon] of YELLOW_ORDER) {
    const raw = row[col];
    if (raw !== '') {
      yellow.push({ color: 'yellow', icon, value: raw });
    }
  }

  const red = [];
  for (const [col, icon] of RED_ORDER) {
    const raw = row[col];
    if (raw === '') continue;
    const num = Number(raw);
    if (!Number.isNaN(num) && num < 0) {
      red.push({ color: 'red', icon, value: raw });
    }
  }

  if (blue.length + yellow.length > 7) {
    console.warn(`WARN: Card ${row.id} has more blue/yellow modules (${blue.length + yellow.length}) than the 7 available slots; excess modules are dropped`);
  }
  if (blue.length + yellow.length + red.length > 7) {
    console.warn(`WARN: Card ${row.id} has ${blue.length + yellow.length + red.length} modules in total, exceeding the 7 slots; red badges overlap the blue/yellow ones`);
  }

  const placed = [];
  let leftIdx = 0;
  for (const m of blue) {
    if (leftIdx < 7) placed.push({ slot: leftIdx++, ...m });
  }
  for (const m of yellow) {
    if (leftIdx < 7) placed.push({ slot: leftIdx++, ...m });
  }
  let rightIdx = 7 - red.length;
  for (const m of red) {
    if (rightIdx >= 0 && rightIdx < 7) placed.push({ slot: rightIdx++, ...m });
  }
  return placed;
}

/**
 * Derive 1-3 defense watermark symbols from card defense values.
 * @param {Record<string, string>} row Card row from cards.csv
 * @returns {{ icon: string, count: number } | null}
 */
function deriveDefenseSymbols(row) {
  for (const [col, icon] of [
    ['armour', 'armour'],
    ['shield', 'shield'],
    ['abm', 'abm']
  ]) {
    const n = Number(row[col]);
    if (Number.isInteger(n) && n >= 1 && n <= 3) {
      return { icon, count: n };
    }
  }
  return null;
}

/**
 * Format space-separated card tags onto separate lines matching the card layout.
 * @param {string} tags Raw tags string from cards.csv
 * @returns {string} Newline-separated tags
 */
function formatTags(tags) {
  if (!tags) return '';
  const tagRegex =
    /(Einmalige Verwendung|Unerschöpflich|Paralysierend|Planetar|Tribut \d+|(?:\d+x )?Multiplikator \([^)]+\)|Aktion \([^)]+\)|Intervention \([^)]+\)|Haltbarkeit \([^)]+\)|Verheerend \([^)]+\)|Wirkungslos \([^)]+\)|Komponenten \([^)]+\))/g;
  const parts = [];
  let last = 0;
  for (const match of tags.matchAll(tagRegex)) {
    const gap = tags.slice(last, match.index).trim();
    if (gap) parts.push(gap);
    parts.push(match[0].trim());
    last = match.index + match[0].length;
  }
  const tail = tags.slice(last).trim();
  if (tail) parts.push(tail);
  return parts.join('\n');
}

/**
 * Insert a PNG pHYs chunk (300 DPI = 11811 px/m) right after the IHDR chunk.
 * @param {Buffer} pngBuffer Raw PNG buffer
 * @returns {Buffer} PNG buffer with 300 DPI pHYs metadata
 */
function inject300DpiPhys(pngBuffer) {
  const ihdrEnd = 8 + 4 + 4 + 13 + 4;
  const physData = Buffer.alloc(9);
  physData.writeUInt32BE(11811, 0);
  physData.writeUInt32BE(11811, 4);
  physData.writeUInt8(1, 8);

  const chunkType = Buffer.from('pHYs', 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(9, 0);
  const crcVal = zlib.crc32(Buffer.concat([chunkType, physData])) >>> 0;
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crcVal, 0);

  return Buffer.concat([
    pngBuffer.subarray(0, ihdrEnd),
    lenBuf,
    chunkType,
    physData,
    crcBuf,
    pngBuffer.subarray(ihdrEnd)
  ]);
}

function parseArgs(argv) {
  const opts = {
    editions: new Set(['1', '2', '3', '4']),
    ids: null,
    outDir: DEFAULT_OUT_DIR,
    assets: DEFAULT_ASSETS,
    artwork: DEFAULT_ARTWORK,
    thumbnails: true,
    withSchemes: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--edition' && argv[i + 1]) {
      opts.editions = new Set(argv[++i].split(',').map(s => s.trim()));
    } else if (arg === '--id' && argv[i + 1]) {
      opts.ids = new Set(argv[++i].split(',').map(s => s.trim()));
    } else if (arg === '--out' && argv[i + 1]) {
      opts.outDir = path.resolve(argv[++i]);
    } else if (arg === '--assets' && argv[i + 1]) {
      opts.assets = argv[++i];
    } else if (arg === '--artwork' && argv[i + 1]) {
      opts.artwork = argv[++i];
    } else if (arg === '--no-thumbs') {
      opts.thumbnails = false;
    } else if (arg === '--with-schemes') {
      opts.withSchemes = true;
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const csvContent = fs.readFileSync(CSV_PATH, 'utf-8');
  const allRows = parseSemicolonCsv(csvContent);

  const editionTotals = {};
  for (const r of allRows) {
    editionTotals[r.edition] = (editionTotals[r.edition] ?? 0) + 1;
  }

  const targetRows = allRows.filter(r => {
    if (opts.ids) return opts.ids.has(r.id);
    return opts.editions.has(r.edition);
  });

  if (targetRows.length === 0) {
    console.error('No matching cards found.');
    process.exit(1);
  }

  const fullOutDir = path.join(opts.outDir, 'cards_full');
  const thumbOutDir = path.join(opts.outDir, 'cards');
  fs.mkdirSync(fullOutDir, { recursive: true });
  if (opts.thumbnails) {
    fs.mkdirSync(thumbOutDir, { recursive: true });
  }

  const executablePath = fs.existsSync('/usr/bin/chromium')
    ? '/usr/bin/chromium'
    : fs.existsSync('/usr/bin/google-chrome')
      ? '/usr/bin/google-chrome'
      : undefined;

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });

  try {
    const context = await browser.newContext({ viewport: { width: 822, height: 1122 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(pathToFileURL(TEMPLATE_PATH).href, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);

    // One spec per @font-face declaration in template.html; fonts.load() also
    // forces unloaded faces to fetch, so check() cannot false-negative on them
    const requiredFonts = [
      '50px "LM Mono Caps 10"',
      '50px "LM Mono Light 10"',
      'bold 50px "LM Mono Light 10"',
      '50px "LM Sans 10"',
      'bold 50px "LM Sans 10"',
      'italic 50px "LM Sans 10"',
      'bold italic 50px "LM Sans 10"',
      'italic 50px "LM Roman 10"',
      'bold italic 50px "LM Roman 10"'
    ];
    const missingFonts = await page.evaluate(async specs => {
      await Promise.allSettled(specs.map(spec => document.fonts.load(spec)));
      return specs.filter(spec => !document.fonts.check(spec));
    }, requiredFonts);
    if (missingFonts.length > 0) {
      console.error(
        `ERROR: Required fonts not available (TeX Live fonts expected under /usr/share/texmf): ${missingFonts.join(', ')}`
      );
      process.exit(1);
    }

    const assetsBase = toBaseUrl(opts.assets);
    const artworkIsRemote = isHttpUrl(opts.artwork);
    const artworkBase = toBaseUrl(opts.artwork);
    let rendered = 0;
    const failedCards = [];

    for (const row of targetRows) {
      if (!artworkIsRemote) {
        const artPath = path.join(opts.artwork, `${row.id}.png`);
        if (!fs.existsSync(artPath)) {
          console.warn(`WARN: Missing artwork for card ${row.id} (${row.title}), skipping`);
          continue;
        }
      }

      const cardNum = String(Number(row.id) % 100).padStart(2, '0');
      const totalNum = String(editionTotals[row.edition]).padStart(2, '0');

      const cardData = {
        id: row.id,
        edition: row.edition,
        type: row.type,
        title: row.title,
        tagsHtml: formatTags(row.tags),
        effect: row.effect,
        conditionalTags: formatTags(row.conditional_tags),
        lore: row.lore,
        discipline: row.discipline,
        rarity: Number(row.rarity) || 0,
        author: row.author,
        range: row.range,
        showRange: row.type === 'equipment' && row.range !== '',
        footerCardId: `${cardNum}/${totalNum}`,
        background: deriveBackground(row),
        corners: CORNER_PATTERNS[row.type] ?? CORNER_PATTERNS.hull,
        modules: buildModules(row),
        defenseSymbols: deriveDefenseSymbols(row),
        scheme: opts.withSchemes && row.tags.startsWith('Komponenten') ? (HULL_SCHEME_BY_TITLE[row.title] ?? null) : null,
        assetsBase,
        artworkSrc: `${artworkBase}/${row.id}.png`
      };

      const loadErrors = await page.evaluate(async data => {
        window.renderCard(data);
        const imgs = Array.from(document.querySelectorAll('img'));
        const errors = [];
        await Promise.all(
          imgs.map(img =>
            img.complete
              ? Promise.resolve()
              : new Promise(res => {
                  img.onload = res;
                  img.onerror = () => {
                    errors.push(img.src);
                    res();
                  };
                })
          )
        );
        await document.fonts.ready;
        return errors;
      }, cardData);

      if (loadErrors.length > 0) {
        console.warn(`WARN: Card ${row.id} failed to load image(s): ${loadErrors.join(', ')}, skipping`);
        failedCards.push(row.id);
        continue;
      }

      const rawFullPng = await page.screenshot({ type: 'png' });
      fs.writeFileSync(path.join(fullOutDir, `${row.id}.png`), inject300DpiPhys(rawFullPng));

      if (opts.thumbnails) {
        const thumbDataUrl = await page.evaluate(async dataUrl => {
          const img = new Image();
          img.src = dataUrl;
          await new Promise(res => {
            img.onload = res;
            img.onerror = res;
          });
          const canvas = document.createElement('canvas');
          canvas.width = 411;
          canvas.height = 561;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, 411, 561);
          return canvas.toDataURL('image/png');
        }, `data:image/png;base64,${rawFullPng.toString('base64')}`);

        const thumbBuf = Buffer.from(thumbDataUrl.split(',')[1], 'base64');
        fs.writeFileSync(path.join(thumbOutDir, `${row.id}.png`), thumbBuf);
      }

      rendered++;
      if (rendered % 50 === 0) {
        console.log(`Rendered ${rendered}/${targetRows.length} cards...`);
      }
    }

    console.log(`Done: rendered ${rendered} cards to ${opts.outDir} (cards_full${opts.thumbnails ? ' + cards' : ''})`);
    if (failedCards.length > 0) {
      console.error(`ERROR: Skipped ${failedCards.length} card(s) with image load failures: ${failedCards.join(', ')}`);
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
