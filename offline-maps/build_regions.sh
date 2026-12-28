#!/usr/bin/env bash
# Lancio F · ritaglia le mappe offline per regione dal build giornaliero di Protomaps.
#
# Uso:  tools/offline-maps/build_regions.sh [AAAAMMGG] [cartella-uscita]
# Env:  MAXZOOM (default 14: file grandi la metà, stesse strade e nomi; 15 aggiunge solo dettagli
#       di edifici. La mappa ingrandisce comunque fino a 19)
#       BASE_URL (es. https://github.com/<account>/<repo>/releases/download/<data>/ ; vuoto =
#       accanto al manifest)
#       PMTILES (percorso del comando pmtiles, https://github.com/protomaps/go-pmtiles)
# Richiede: pmtiles (go-pmtiles ≥ 1.20), node ≥ 18, ~15 GB liberi, rete verso build.protomaps.com.
# Non scarica il pianeta: prima estrae una volta l'area Italia + Alpi (Range HTTP), poi le regioni
# dal file locale. Alla fine: <cartella>/<id>-<data>.pmtiles + manifest.json da caricare (vedi README).
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
date=${1:-$(date -u -d 'yesterday' +%Y%m%d 2>/dev/null || date -u -v-1d +%Y%m%d)}
out=${2:-"$here/out/$date"}
maxzoom=${MAXZOOM:-14}
pmtiles=${PMTILES:-pmtiles}
source_url="https://build.protomaps.com/$date.pmtiles"

[[ "$date" =~ ^[0-9]{8}$ ]] || { echo "Data AAAAMMGG non valida: $date" >&2; exit 2; }
command -v "$pmtiles" >/dev/null || { echo "Comando pmtiles non trovato (go-pmtiles)" >&2; exit 2; }
command -v node >/dev/null || { echo "Node.js non trovato" >&2; exit 2; }
mkdir -p "$out"

regions_json="$here/regions.json"
area=$(node -e "const d=require('$regions_json');console.log(d.area.join(','))")
area_file="$out/_area-$date.pmtiles"

echo "1/3 Area Italia + Alpi ($area) da $source_url, zoom 0-$maxzoom"
if [[ ! -s "$area_file" ]]; then
    "$pmtiles" extract "$source_url" "$area_file" --bbox="$area" --maxzoom="$maxzoom" --download-threads=8
fi
"$pmtiles" show "$area_file" | head -20

echo "2/3 Regioni"
node -e "for (const r of require('$regions_json').regions) console.log(r.id + ' ' + r.bbox.join(','))" |
while read -r id bbox; do
    target="$out/$id-$date.pmtiles"
    [[ -s "$target" ]] && { echo "  $id: già fatto"; continue; }
    boundary="$here/boundaries/$id.geojson"
    if [[ -f "$boundary" ]]; then
        "$pmtiles" extract "$area_file" "$target.tmp" --region="$boundary" --maxzoom="$maxzoom"
    else
        "$pmtiles" extract "$area_file" "$target.tmp" --bbox="$bbox" --maxzoom="$maxzoom"
    fi
    mv "$target.tmp" "$target"
    echo "  $id: $(du -h "$target" | cut -f1)"
done

echo "3/3 Manifest (dimensioni e SHA-256)"
node "$here/write_manifest.mjs" "$out" "$date" "${BASE_URL:-}"
rm -f "$area_file"
echo "Fatto: $out (carica prima i .pmtiles, per ultimo manifest.json)"
