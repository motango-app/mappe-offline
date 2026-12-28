"""Ritagli delle regioni italiane per build_regions.sh: confine ISTAT + 8 km di margine.

Uso: python3 make_boundaries.py limits_IT_regions.geojson
Sorgente: ISTAT (CC BY 4.0) tramite openpolis/geojson-italy, geojson/limits_IT_regions.geojson.
Richiede shapely. Scrive boundaries/<id>.geojson e controlla che ogni riquadro di regions.json
contenga la regione (l'app sceglie la regione dal riquadro).
"""
import json
import sys
from math import cos, radians
from pathlib import Path

from shapely.affinity import scale
from shapely.geometry import mapping, shape

HERE = Path(__file__).resolve().parent
MARGIN_KM = 8
IDS = {"Piemonte":"piemonte",
       "Valle d'Aosta/Vallée d'Aoste":"valle-d-aosta",
       "Liguria":"liguria",
       "Lombardia":"lombardia",
       "Trentino-Alto Adige/Südtirol":"trentino-alto-adige",
       "Veneto":"veneto",
       "Friuli-Venezia Giulia":"friuli-venezia-giulia",
       "Emilia-Romagna":"emilia-romagna",
       "Marche":"marche",
       "Toscana":"toscana",
       "Umbria":"umbria",
       "Lazio":"lazio",
       "Campania":"campania",
       "Abruzzo":"abruzzo",
       "Molise":"molise",
       "Puglia":"puglia",
       "Basilicata":"basilicata",
       "Calabria":"calabria",
       "Sicilia":"sicilia",
       "Sardegna":"sardegna"}


def main(source):
    boxes = {r["id"]: r["bbox"] for r in json.loads((HERE / "regions.json").read_text("utf-8"))["regions"]}
    out = HERE / "boundaries"
    out.mkdir(exist_ok=True)
    for feature in json.loads(Path(source).read_text("utf-8"))["features"]:
        region = IDS[feature["properties"]["reg_name"]]
        geometry = shape(feature["geometry"]).buffer(0)
        west, south, east, north = geometry.bounds
        box = boxes[region]
        if box[0] > west or box[1] > south or box[2] < east or box[3] < north:
            raise SystemExit(f"{region}: riquadro {box} più piccolo della regione {geometry.bounds}")
        # Margine in km uguale nelle due direzioni: longitudine ristretta alla latitudine media.
        k = cos(radians(geometry.centroid.y))
        wide = scale(geometry, k, 1, origin=(0, 0)).simplify(.005).buffer(MARGIN_KM / 111, quad_segs=3).simplify(.008)
        clip = mapping(scale(wide, 1 / k, 1, origin=(0, 0)))
        text = json.dumps({"type": "Feature", "properties": {}, "geometry": clip})
        rounded = json.loads(text, parse_float=lambda v: round(float(v), 4))
        (out / f"{region}.geojson").write_text(json.dumps(rounded, separators=(",", ":")) + "\n", "utf-8")
        print(region)


main(sys.argv[1])
