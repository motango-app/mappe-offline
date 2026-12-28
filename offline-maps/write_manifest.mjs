// Lancio F · scrive manifest.json delle mappe offline dai file già ritagliati.
// Uso: node write_manifest.mjs <cartella-file> <AAAAMMGG> [base_url]
// Per ogni regione di regions.json serve <cartella>/<id>-<AAAAMMGG>.pmtiles; calcola dimensione
// e SHA-256 e controlla l'intestazione PMTiles v3. Le regioni senza file sono saltate (con avviso).
import {createHash} from 'node:crypto';
import {createReadStream, existsSync, openSync, readSync, closeSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ID = /^[a-z0-9][a-z0-9-]{1,39}$/;

export function loadRegions(file = path.join(here, 'regions.json')) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const seen = new Set();
  for (const r of data.regions) {
    if (!ID.test(r.id) || seen.has(r.id)) throw new Error('id non valido o doppio: ' + r.id);
    seen.add(r.id);
    const b = r.bbox;
    if (!Array.isArray(b) || b.length !== 4 || !(b[0] < b[2] && b[1] < b[3])
        || b[0] < -180 || b[2] > 180 || b[1] < -90 || b[3] > 90) throw new Error('riquadro non valido: ' + r.id);
    if (!['italia', 'confine'].includes(r.group)) throw new Error('gruppo non valido: ' + r.id);
    if (!r.name || r.name.length > 60) throw new Error('nome non valido: ' + r.id);
  }
  return data;
}

export function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file).on('data', d => hash.update(d)).on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

/** PMTiles v3: «PMTiles» + versione 3; restituisce min/max zoom. */
export function pmtilesHeader(file) {
  const fd = openSync(file, 'r');
  try {
    const header = Buffer.alloc(127);
    if (readSync(fd, header, 0, 127, 0) !== 127) throw new Error('file troppo corto');
    if (header.toString('ascii', 0, 7) !== 'PMTiles' || header[7] !== 3) throw new Error('non è PMTiles v3');
    return {minZoom: header[100], maxZoom: header[101], tileType: header[99]};
  } finally { closeSync(fd); }
}

export async function buildManifest({dir, date, baseUrl = '', regionsFile}) {
  if (!/^\d{8}$/.test(date)) throw new Error('data AAAAMMGG richiesta');
  if (baseUrl && !/^https:\/\/[^/@#]+\/.*\/$/.test(baseUrl)) throw new Error('base_url https che finisce con /');
  const data = loadRegions(regionsFile);
  const regions = [], missing = [];
  for (const r of data.regions) {
    const file = `${r.id}-${date}.pmtiles`;
    const full = path.join(dir, file);
    if (!existsSync(full)) { missing.push(r.id); continue; }
    const header = pmtilesHeader(full);
    if (header.tileType !== 1) throw new Error(file + ': tessere non vettoriali (MVT)');
    regions.push({id: r.id, name: r.name, group: r.group, bbox: r.bbox, file, version: date,
      size: statSync(full).size, sha256: await sha256(full), maxzoom: header.maxZoom});
  }
  if (!regions.length) throw new Error('nessun file trovato in ' + dir);
  const manifest = {format: 1, generated_at: new Date().toISOString(),
    data_date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
    source: `Protomaps basemap daily build ${date} (dati OpenStreetMap)`,
    attribution: '© OpenStreetMap', license: 'ODbL-1.0',
    license_url: 'https://www.openstreetmap.org/copyright'};
  if (baseUrl) manifest.base_url = baseUrl;
  manifest.regions = regions;
  return {manifest, missing};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, date, baseUrl] = process.argv.slice(2);
  if (!dir || !date) {
    console.error('Uso: node write_manifest.mjs <cartella-file> <AAAAMMGG> [base_url]');
    process.exit(2);
  }
  const {manifest, missing} = await buildManifest({dir, date, baseUrl});
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  if (missing.length) console.warn('Regioni senza file (saltate): ' + missing.join(', '));
  const total = manifest.regions.reduce((s, r) => s + r.size, 0);
  console.log(`manifest.json: ${manifest.regions.length} regioni, ${(total / 1024 ** 3).toFixed(2)} GB`);
}
