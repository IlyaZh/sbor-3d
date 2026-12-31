#!/usr/bin/env python3
"""
Fetch OpenStreetMap data + Copernicus DEM elevation grid for Sosnovy Bor
(including LAES cooling towers, Kalishche station, Kovashi River, and Gulf of Finland)
and export compact local-metric JSON for the Three.js 3D viewer.
"""

import json
import math
import re
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from pathlib import Path

# Geographic parameters (expanded south for LAES & west/north for Ustinsky/GOI Cape + Lipovo)
CENTER_LAT = 59.8950
CENTER_LON = 29.0850

BBOX = {
    "south": 59.8240,
    "west": 28.9750,
    "north": 59.9300,
    "east": 29.1350,
}

METERS_PER_DEG_LAT = 111320.0
METERS_PER_DEG_LON = 111320.0 * math.cos(math.radians(CENTER_LAT))

OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]

ELEVATION_API_URL = "https://api.open-meteo.com/v1/elevation"
OPEN_ELEVATION_URL = "https://api.open-elevation.com/api/v1/lookup"
OUTPUT_PATH = Path(__file__).resolve().parent / "public" / "data" / "sosnovy_bor.json"

ROAD_WIDTHS = {
    "motorway": 14.0,
    "trunk": 13.0,
    "primary": 11.0,
    "secondary": 9.0,
    "tertiary": 7.5,
    "residential": 6.0,
    "unclassified": 5.5,
    "service": 3.8,
}

DEFAULT_LANES = {
    "motorway": 4,
    "trunk": 4,
    "primary": 3,
    "secondary": 2,
    "tertiary": 2,
    "residential": 2,
    "unclassified": 2,
    "service": 1,
}

FOOTWAY_TYPES = {"footway", "cycleway", "path", "pedestrian"}

SMALL_BUILDING_TYPES = {
    "garage",
    "garages",
    "shed",
    "hut",
    "kiosk",
    "house",
    "detached",
    "cabin",
    "greenhouse",
    "roof",
    "outbuilding",
    "barn",
    "bungalow",
    "boathouse",
    "carport",
    "toilets",
    "transformer_tower",
}


def project(lat: float, lon: float) -> tuple[float, float]:
    """Equidistant projection from WGS84 to local metric (x=East, z=South)."""
    x = (lon - CENTER_LON) * METERS_PER_DEG_LON
    z = -(lat - CENTER_LAT) * METERS_PER_DEG_LAT
    return (round(x, 2), round(z, 2))


def unproject(x: float, z: float) -> tuple[float, float]:
    """Inverse projection from local metric (x, z) back to (lat, lon)."""
    lat = CENTER_LAT - z / METERS_PER_DEG_LAT
    lon = CENTER_LON + x / METERS_PER_DEG_LON
    return (lat, lon)


def bbox_metric_bounds(pad_m: float = 150.0) -> tuple[float, float, float, float]:
    x_west, z_south = project(BBOX["south"], BBOX["west"])
    x_east, z_north = project(BBOX["north"], BBOX["east"])
    return (
        min(x_west, x_east) - pad_m,
        max(x_west, x_east) + pad_m,
        min(z_north, z_south) - pad_m,
        max(z_north, z_south) + pad_m,
    )


def polygon_area(points: list[list[float]]) -> float:
    n = len(points)
    if n < 3:
        return 0.0
    area = 0.0
    for i in range(n):
        x1, z1 = points[i]
        x2, z2 = points[(i + 1) % n]
        area += x1 * z2 - x2 * z1
    return abs(area) * 0.5


def polygon_centroid(points: list[list[float]]) -> list[float]:
    n = len(points)
    if n == 0:
        return [0.0, 0.0]
    cx = sum(p[0] for p in points) / n
    cz = sum(p[1] for p in points) / n
    return [round(cx, 1), round(cz, 1)]


def parse_number(value: str) -> float | None:
    if not value:
        return None
    cleaned = str(value).strip().replace(",", ".")
    match = re.search(r"(\d+(?:\.\d+)?)", cleaned)
    if not match:
        return None
    try:
        return float(match.group(1))
    except ValueError:
        return None


def compute_building_height(tags: dict, area_m2: float) -> float:
    for key in ("height", "building:height"):
        if key in tags:
            val = parse_number(tags[key])
            if val is not None and val > 0:
                return round(max(2.5, min(val, 180.0)), 2)

    levels_raw = tags.get("building:levels")
    if levels_raw is not None:
        levels = parse_number(levels_raw)
        if levels is not None and levels > 0:
            return round(max(3.0, min(levels * 3.0, 150.0)), 2)

    btype = tags.get("building", "yes")
    if btype in ("church", "cathedral", "chapel"):
        return 22.0
    if "блок лаэс" in tags.get("name", "").lower():
        return 38.0
    # Default buildings with unknown floor count to 1 story (~3.2 m) instead of 3 or 5 stories
    return 3.2


def compute_road_meta(tags: dict, hw: str) -> tuple[float, int]:
    """Compute (width_m, lanes) using OSM lanes tag when available, else sensible class default."""
    lanes_raw = tags.get("lanes")
    lanes = DEFAULT_LANES.get(hw, 2)
    if lanes_raw is not None:
        parsed = parse_number(lanes_raw)
        if parsed is not None and 1 <= parsed <= 8:
            lanes = max(1, int(round(parsed)))

    if lanes_raw is not None:
        lane_w = 3.0 if hw == "service" else 3.4
        width = round(max(3.5, min(lanes * lane_w, 24.0)), 1)
    else:
        width = ROAD_WIDTHS.get(hw, 5.5)

    return width, lanes


def clip_polygon_to_rect(
    poly: list[list[float]],
    min_x: float,
    max_x: float,
    min_z: float,
    max_z: float,
) -> list[list[float]]:
    def clip_edge(pts, inside_fn, intersect_fn):
        if not pts:
            return []
        out = []
        prev = pts[-1]
        prev_in = inside_fn(prev)
        for curr in pts:
            curr_in = inside_fn(curr)
            if curr_in:
                if not prev_in:
                    out.append(intersect_fn(prev, curr))
                out.append(curr)
            elif prev_in:
                out.append(intersect_fn(prev, curr))
            prev = curr
            prev_in = curr_in
        return out

    def intersect_x(p1, p2, x_val):
        dx = p2[0] - p1[0]
        if abs(dx) < 1e-9:
            return [round(x_val, 2), round(p1[1], 2)]
        t = (x_val - p1[0]) / dx
        return [round(x_val, 2), round(p1[1] + t * (p2[1] - p1[1]), 2)]

    def intersect_z(p1, p2, z_val):
        dz = p2[1] - p1[1]
        if abs(dz) < 1e-9:
            return [round(p1[0], 2), round(z_val, 2)]
        t = (z_val - p1[1]) / dz
        return [round(p1[0] + t * (p2[0] - p1[0]), 2), round(z_val, 2)]

    pts = poly
    pts = clip_edge(pts, lambda p: p[0] >= min_x, lambda a, b: intersect_x(a, b, min_x))
    pts = clip_edge(pts, lambda p: p[0] <= max_x, lambda a, b: intersect_x(a, b, max_x))
    pts = clip_edge(pts, lambda p: p[1] >= min_z, lambda a, b: intersect_z(a, b, min_z))
    pts = clip_edge(pts, lambda p: p[1] <= max_z, lambda a, b: intersect_z(a, b, max_z))
    return pts


def clip_segment_to_rect(
    p0: list[float],
    p1: list[float],
    min_x: float,
    max_x: float,
    min_z: float,
    max_z: float,
) -> tuple[list[float], list[float]] | None:
    """Liang-Barsky 2D segment clipping against an axis-aligned rectangle."""
    x0, z0 = p0
    x1, z1 = p1
    dx = x1 - x0
    dz = z1 - z0
    t0 = 0.0
    t1 = 1.0

    checks = (
        (-dx, x0 - min_x),
        (dx, max_x - x0),
        (-dz, z0 - min_z),
        (dz, max_z - z0),
    )
    for p, q in checks:
        if abs(p) < 1e-12:
            if q < 0:
                return None
        else:
            r = q / p
            if p < 0:
                if r > t1:
                    return None
                if r > t0:
                    t0 = r
            else:
                if r < t0:
                    return None
                if r < t1:
                    t1 = r

    return (
        [round(x0 + t0 * dx, 2), round(z0 + t0 * dz, 2)],
        [round(x0 + t1 * dx, 2), round(z0 + t1 * dz, 2)],
    )


def clip_polyline_to_rect(
    pts: list[list[float]],
    min_x: float,
    max_x: float,
    min_z: float,
    max_z: float,
) -> list[list[list[float]]]:
    """Clip an open polyline to a rectangle, splitting into contiguous in-bounds chains."""
    if len(pts) < 2:
        return []
    chains: list[list[list[float]]] = []
    current: list[list[float]] = []

    for i in range(len(pts) - 1):
        clipped = clip_segment_to_rect(pts[i], pts[i + 1], min_x, max_x, min_z, max_z)
        if clipped is None:
            if len(current) >= 2:
                chains.append(current)
            current = []
            continue

        a, b = clipped
        if not current:
            current = [a, b]
        else:
            last = current[-1]
            if abs(last[0] - a[0]) < 0.05 and abs(last[1] - a[1]) < 0.05:
                if abs(last[0] - b[0]) > 0.05 or abs(last[1] - b[1]) > 0.05:
                    current.append(b)
            else:
                if len(current) >= 2:
                    chains.append(current)
                current = [a, b]

    if len(current) >= 2:
        chains.append(current)
    return chains


def dedupe_consecutive(points: list[list[float]], close_ring: bool = True) -> list[list[float]]:
    cleaned: list[list[float]] = []
    for pt in points:
        if not cleaned or abs(pt[0] - cleaned[-1][0]) > 1e-3 or abs(pt[1] - cleaned[-1][1]) > 1e-3:
            cleaned.append([round(pt[0], 2), round(pt[1], 2)])
    if close_ring and len(cleaned) > 1:
        if abs(cleaned[0][0] - cleaned[-1][0]) < 1e-3 and abs(cleaned[0][1] - cleaned[-1][1]) < 1e-3:
            cleaned.pop()
    return cleaned


def stitch_node_chains(ways_nodes: list[list[int]], preserve_direction: bool = False) -> list[list[int]]:
    segments = [list(w) for w in ways_nodes if len(w) >= 2]
    if not segments:
        return []

    chains: list[list[int]] = []
    while segments:
        chain = segments.pop(0)
        changed = True
        while changed and chain[0] != chain[-1]:
            changed = False
            for idx, seg in enumerate(segments):
                if chain[-1] == seg[0]:
                    chain.extend(seg[1:])
                    segments.pop(idx)
                    changed = True
                    break
                if not preserve_direction and chain[-1] == seg[-1]:
                    chain.extend(reversed(seg[:-1]))
                    segments.pop(idx)
                    changed = True
                    break
                if seg[-1] == chain[0]:
                    chain = seg[:-1] + chain
                    segments.pop(idx)
                    changed = True
                    break
                if not preserve_direction and seg[0] == chain[0]:
                    chain = list(reversed(seg[1:])) + chain
                    segments.pop(idx)
                    changed = True
                    break
        chains.append(chain)
    return chains


def nodes_to_points(node_ids: list[int], nodes_map: dict[int, tuple[float, float]]) -> list[list[float]]:
    pts = []
    for nid in node_ids:
        coord = nodes_map.get(nid)
        if coord is not None:
            pts.append([coord[0], coord[1]])
    return pts


def build_coastline_water_polygons(
    coastline_ways: list[list[int]],
    nodes_map: dict[int, tuple[float, float]],
    bounds: tuple[float, float, float, float],
) -> list[dict]:
    if not coastline_ways:
        return []

    min_x, max_x, min_z, max_z = bounds
    chains = stitch_node_chains(coastline_ways, preserve_direction=True)
    water_polys = []

    def project_to_bbox_edge(pt: list[float]) -> tuple[int, list[float]]:
        x = max(min_x, min(max_x, pt[0]))
        z = max(min_z, min(max_z, pt[1]))
        dists = [
            (abs(z - min_z), 0, [round(x, 2), round(min_z, 2)]),
            (abs(x - max_x), 1, [round(max_x, 2), round(z, 2)]),
            (abs(z - max_z), 2, [round(x, 2), round(max_z, 2)]),
            (abs(x - min_x), 3, [round(min_x, 2), round(z, 2)]),
        ]
        _, edge_idx, snapped = min(dists, key=lambda item: item[0])
        return edge_idx, snapped

    corners = [
        [round(max_x, 2), round(min_z, 2)],
        [round(max_x, 2), round(max_z, 2)],
        [round(min_x, 2), round(max_z, 2)],
        [round(min_x, 2), round(min_z, 2)],
    ]

    def edge_param(edge_idx: int, pt: list[float]) -> float:
        if edge_idx == 0:
            return pt[0] - min_x
        if edge_idx == 1:
            return pt[1] - min_z
        if edge_idx == 2:
            return max_x - pt[0]
        return max_z - pt[1]

    # Convert open chains to point lists and bridge small internal gaps (e.g. LAES intake channel)
    open_chains: list[list[list[float]]] = []
    for chain in chains:
        pts = nodes_to_points(chain, nodes_map)
        if len(pts) >= 3 and chain[0] != chain[-1]:
            open_chains.append(pts)

    merged = True
    while merged and len(open_chains) > 1:
        merged = False
        best_pair = None
        best_dist = 800.0
        for i in range(len(open_chains)):
            end_pt = open_chains[i][-1]
            # Only bridge endpoints clearly inside the bbox (not on bbox edge)
            if (
                abs(end_pt[0] - min_x) < 120
                or abs(end_pt[0] - max_x) < 120
                or abs(end_pt[1] - min_z) < 120
                or abs(end_pt[1] - max_z) < 120
            ):
                continue
            for j in range(len(open_chains)):
                if i == j:
                    continue
                start_pt = open_chains[j][0]
                d = math.hypot(end_pt[0] - start_pt[0], end_pt[1] - start_pt[1])
                if d < best_dist:
                    best_dist = d
                    best_pair = (i, j)
        if best_pair is not None:
            i, j = best_pair
            open_chains[i] = open_chains[i] + open_chains[j]
            open_chains.pop(j)
            merged = True

    for pts in open_chains:
        end_edge, end_snap = project_to_bbox_edge(pts[-1])
        start_edge, start_snap = project_to_bbox_edge(pts[0])

        poly = list(pts)
        poly.append(end_snap)

        curr_edge = end_edge
        if curr_edge == start_edge and edge_param(curr_edge, start_snap) < edge_param(curr_edge, end_snap):
            for _ in range(4):
                poly.append(corners[curr_edge])
                curr_edge = (curr_edge + 1) % 4
        else:
            steps = 0
            while curr_edge != start_edge and steps < 4:
                poly.append(corners[curr_edge])
                curr_edge = (curr_edge + 1) % 4
                steps += 1

        poly.append(start_snap)
        clipped = clip_polygon_to_rect(poly, min_x, max_x, min_z, max_z)
        clipped = dedupe_consecutive(clipped, close_ring=True)
        # Sanity guard: Sosnovy Bor city center (0, 0) is dry land — never emit an inverted sea polygon!
        if len(clipped) >= 3 and polygon_area(clipped) > 1000.0 and not point_in_polygon([0.0, 0.0], clipped):
            water_polys.append({"points": clipped, "is_sea": True})

    return water_polys


def build_overpass_query() -> str:
    b = f"{BBOX['south']},{BBOX['west']},{BBOX['north']},{BBOX['east']}"
    return f"""
[out:json][timeout:120];
(
  way["building"]({b});
  relation["building"]({b});

  way["man_made"~"^(cooling_tower|chimney|tower)$"]({b});
  node["man_made"~"^(cooling_tower|chimney|tower)$"]({b});

  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|footway|cycleway|path|pedestrian)$"]({b});
  node["highway"="traffic_signals"]({b});
  node["crossing"="traffic_signals"]({b});

  way["railway"~"^(rail|platform)$"]({b});
  node["railway"~"^(station|halt)$"]({b});

  way["amenity"="parking"]({b});
  relation["amenity"="parking"]({b});

  way["power"="line"]({b});
  node["power"="tower"]({b});

  way["natural"="water"]({b});
  way["waterway"="riverbank"]({b});
  relation["natural"="water"]({b});
  way["natural"="coastline"]({b});

  way["natural"~"^(beach|sand)$"]({b});
  relation["natural"~"^(beach|sand)$"]({b});
  way["natural"~"^(wetland|scrub|heath|marsh)$"]({b});
  way["landuse"~"^(meadow|grass|recreation_ground)$"]({b});
  way["leisure"~"^(pitch|stadium|track|playground)$"]({b});

  way["landuse"="forest"]({b});
  way["natural"="wood"]({b});
  way["leisure"="park"]({b});
  relation["landuse"="forest"]({b});
  relation["natural"="wood"]({b});
  relation["leisure"="park"]({b});

  node["place"~"^(suburb|neighbourhood|quarter|locality|village)$"]({b});
  node["tourism"~"^(attraction|theme_park)$"]({b});
  way["tourism"~"^(attraction|theme_park)$"]({b});
);
out body;
>;
out skel qt;
""".strip()


def fetch_overpass(query: str) -> dict:
    payload = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err = None

    for url in OVERPASS_URLS:
        print(f"Fetching OSM data from {url} ...")
        req = urllib.request.Request(
            url,
            data=payload,
            headers={
                "User-Agent": "SosnovyBor3DViewer/2.0 (local Three.js diorama)",
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=130) as resp:
                raw = resp.read().decode("utf-8")
                data = json.loads(raw)
                if "elements" in data:
                    return data
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            last_err = exc
            print(f"  Request failed ({exc}), trying next endpoint...", file=sys.stderr)
            time.sleep(1.5)

    raise RuntimeError(f"All Overpass API endpoints failed. Last error: {last_err}")


def _decode_png_rgb(raw: bytes) -> tuple[int, int, int, bytearray]:
    """Minimal stdlib PNG decoder for AWS Terrarium 8-bit RGB elevation tiles."""
    pos = 8
    idat = bytearray()
    w = h = color_type = 0
    while pos < len(raw):
        length = struct.unpack(">I", raw[pos : pos + 4])[0]
        ctype = raw[pos + 4 : pos + 8]
        cdata = raw[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            w, h, _bd, color_type = struct.unpack(">IIBB", cdata[:10])
        elif ctype == b"IDAT":
            idat.extend(cdata)
        elif ctype == b"IEND":
            break
    raw_scan = zlib.decompress(bytes(idat))
    bpp = 3 if color_type == 2 else 4
    stride = w * bpp
    out = bytearray(h * stride)
    for y in range(h):
        ftype = raw_scan[y * (stride + 1)]
        rs = y * (stride + 1) + 1
        os = y * stride
        for i in range(stride):
            xv = raw_scan[rs + i]
            a = out[os + i - bpp] if i >= bpp else 0
            b = out[os - stride + i] if y > 0 else 0
            c = out[os - stride + i - bpp] if (y > 0 and i >= bpp) else 0
            if ftype == 0:
                val = xv
            elif ftype == 1:
                val = (xv + a) & 0xFF
            elif ftype == 2:
                val = (xv + b) & 0xFF
            elif ftype == 3:
                val = (xv + ((a + b) >> 1)) & 0xFF
            else:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                val = (xv + pr) & 0xFF
            out[os + i] = val
    return w, h, bpp, out


def fetch_elevation_grid(bounds: tuple[float, float, float, float], cols: int = 180, rows: int = 240) -> dict | None:
    """
    Fetch high-resolution real DEM elevation grid via AWS Terrarium zoom-12 PNG tiles (~19m/px, no key/rate-limit).
    Falls back to Open-Elevation if Terrarium fails.
    """
    min_x, max_x, min_z, max_z = bounds
    print(f"Fetching high-res Terrarium z=12 DEM grid ({cols}x{rows} = {cols * rows} points) ...")

    try:
        z_tile = 12
        n_tiles = 2**z_tile
        tile_cache: dict[tuple[int, int], tuple[int, int, int, bytearray]] = {}

        def sample_terrarium(lat: float, lon: float) -> float:
            xf = (lon + 180.0) / 360.0 * n_tiles
            yf = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n_tiles
            xt, yt = int(xf), int(yf)
            if (xt, yt) not in tile_cache:
                url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z_tile}/{xt}/{yt}.png"
                req = urllib.request.Request(url, headers={"User-Agent": "SosnovyBor3DViewer/2.0"})
                with urllib.request.urlopen(req, timeout=25) as resp:
                    tile_cache[(xt, yt)] = _decode_png_rgb(resp.read())
            w, h, bpp, buf = tile_cache[(xt, yt)]
            pxf = (xf - xt) * w - 0.5
            pyf = (yf - yt) * h - 0.5
            x0 = max(0, min(w - 1, int(math.floor(pxf))))
            y0 = max(0, min(h - 1, int(math.floor(pyf))))
            x1 = min(w - 1, x0 + 1)
            y1 = min(h - 1, y0 + 1)
            tx = max(0.0, min(1.0, pxf - x0))
            ty = max(0.0, min(1.0, pyf - y0))

            def pix(px: int, py: int) -> float:
                idx = (py * w + px) * bpp
                return (buf[idx] * 256.0 + buf[idx + 1] + buf[idx + 2] / 256.0) - 32768.0

            v0 = pix(x0, y0) * (1.0 - tx) + pix(x1, y0) * tx
            v1 = pix(x0, y1) * (1.0 - tx) + pix(x1, y1) * tx
            return v0 * (1.0 - ty) + v1 * ty

        elevations: list[float] = []
        for r in range(rows):
            z = min_z + (max_z - min_z) * (r / (rows - 1))
            lat = CENTER_LAT - z / METERS_PER_DEG_LAT
            for c in range(cols):
                x = min_x + (max_x - min_x) * (c / (cols - 1))
                lon = CENTER_LON + x / METERS_PER_DEG_LON
                elevations.append(round(max(0.0, sample_terrarium(lat, lon)), 1))

        print(
            f"  Terrarium z={z_tile} ({len(tile_cache)} tiles) DEM range: "
            f"{min(elevations):.1f} m .. {max(elevations):.1f} m"
        )
        return {
            "cols": cols,
            "rows": rows,
            "minX": round(min_x, 1),
            "maxX": round(max_x, 1),
            "minZ": round(min_z, 1),
            "maxZ": round(max_z, 1),
            "values": elevations,
        }
    except Exception as exc:
        print(f"  Terrarium DEM failed ({exc}), falling back to Open-Elevation ...", file=sys.stderr)

    # Fallback: coarse Open-Elevation batch
    f_cols, f_rows = 28, 38
    coords = []
    for r in range(f_rows):
        z = min_z + (max_z - min_z) * (r / (f_rows - 1))
        for c in range(f_cols):
            x = min_x + (max_x - min_x) * (c / (f_cols - 1))
            lat, lon = unproject(x, z)
            coords.append((round(lat, 5), round(lon, 5)))
    try:
        payload = json.dumps({
            "locations": [{"latitude": lat, "longitude": lon} for lat, lon in coords]
        }).encode("utf-8")
        req = urllib.request.Request(
            OPEN_ELEVATION_URL,
            data=payload,
            headers={"User-Agent": "SosnovyBor3DViewer/2.0", "Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=45) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            results = data.get("results", [])
            if len(results) == len(coords):
                elevations = [round(max(0.0, float(r.get("elevation", 0.0))), 1) for r in results]
                return {
                    "cols": f_cols,
                    "rows": f_rows,
                    "minX": round(min_x, 1),
                    "maxX": round(max_x, 1),
                    "minZ": round(min_z, 1),
                    "maxZ": round(max_z, 1),
                    "values": elevations,
                }
    except Exception as exc:
        print(f"  Warning: DEM elevation fetch failed ({exc}); falling back to flat terrain.", file=sys.stderr)
    return None


def extract_relation_rings(
    rel: dict,
    ways_map: dict[int, dict],
    nodes_map: dict[int, tuple[float, float]],
) -> tuple[list[list[list[float]]], list[list[list[float]]]]:
    outer_ways = []
    inner_ways = []
    for member in rel.get("members", []):
        if member.get("type") != "way":
            continue
        way = ways_map.get(member.get("ref"))
        if not way or len(way.get("nodes", [])) < 2:
            continue
        if member.get("role") == "inner":
            inner_ways.append(way["nodes"])
        else:
            outer_ways.append(way["nodes"])

    outer_rings = []
    for chain in stitch_node_chains(outer_ways):
        if len(chain) >= 4 and chain[0] == chain[-1]:
            pts = dedupe_consecutive(nodes_to_points(chain, nodes_map), close_ring=True)
            if len(pts) >= 3:
                outer_rings.append(pts)

    inner_rings = []
    for chain in stitch_node_chains(inner_ways):
        if len(chain) >= 4 and chain[0] == chain[-1]:
            pts = dedupe_consecutive(nodes_to_points(chain, nodes_map), close_ring=True)
            if len(pts) >= 3:
                inner_rings.append(pts)

    return outer_rings, inner_rings


def point_in_polygon(pt: list[float], poly: list[list[float]]) -> bool:
    x, y = pt
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def build_building_record(tags: dict, points: list[list[float]], area: float, holes: list | None = None) -> dict:
    item: dict = {
        "points": points,
        "height": compute_building_height(tags, area),
        "type": tags.get("building", "yes"),
    }
    if holes:
        item["holes"] = holes

    b_col = tags.get("building:colour")
    if b_col:
        item["colour"] = b_col.strip().lower()

    r_col = tags.get("roof:colour")
    if r_col:
        item["roof_colour"] = r_col.strip().lower()

    r_shape = tags.get("roof:shape")
    if r_shape:
        item["roof_shape"] = r_shape.strip().lower()

    r_height = parse_number(tags.get("roof:height", ""))
    if r_height is not None and 0.5 <= r_height <= 30.0:
        item["roof_height"] = round(r_height, 1)

    if tags.get("amenity") == "place_of_worship" or item["type"] in ("church", "cathedral", "chapel"):
        item["landmark"] = "church"
    if tags.get("building") == "train_station" or tags.get("railway") == "station":
        item["landmark"] = "station"

    mat = tags.get("building:material")
    if mat:
        item["material"] = mat.strip().lower()

    street = tags.get("addr:street", "").strip()
    housenumber = tags.get("addr:housenumber", "").strip()
    if street:
        item["street"] = street
    if housenumber:
        item["housenumber"] = housenumber

    name = tags.get("name")
    if name:
        item["name"] = name.strip()
        lower = name.lower()
        if "андерсенград" in lower:
            item["landmark"] = "andersengrad"
        elif "неопалимая купина" in lower:
            item["landmark"] = "kupina_cathedral"
        elif any(k in lower for k in ("собор", "храм", "церков", "часовн")):
            item["landmark"] = "church"
        elif "калище" in lower or "вокзал" in lower:
            item["landmark"] = "station"

    return item


def process_osm_data(raw: dict) -> tuple[dict, tuple[float, float, float, float]]:
    elements = raw.get("elements", [])
    nodes_map: dict[int, tuple[float, float]] = {}
    node_tags_map: dict[int, dict] = {}
    ways_map: dict[int, dict] = {}
    relations: list[dict] = []

    for el in elements:
        etype = el.get("type")
        if etype == "node" and "lat" in el and "lon" in el:
            nodes_map[el["id"]] = project(el["lat"], el["lon"])
            if el.get("tags"):
                node_tags_map[el["id"]] = el["tags"]
        elif etype == "way":
            ways_map[el["id"]] = el
        elif etype == "relation":
            relations.append(el)

    bounds = bbox_metric_bounds(pad_m=150.0)
    min_x, max_x, min_z, max_z = bounds
    # Clipping rectangle inset slightly inside DEM terrain edge so nothing protrudes beyond the edge
    c_min_x = min_x + 12.0
    c_max_x = max_x - 12.0
    c_min_z = min_z + 12.0
    c_max_z = max_z - 12.0

    buildings: list[dict] = []
    roads: list[dict] = []
    footways: list[list[list[float]]] = []
    railways: list[dict] = []
    platforms: list[dict] = []
    parkings: list[dict] = []
    power_lines: list[list[list[float]]] = []
    power_towers: list[list[float]] = []
    traffic_signals: list[list[float]] = []
    towers: list[dict] = []  # cooling towers, chimneys, towers
    water: list[dict] = []
    forests: list[dict] = []
    beaches: list[dict] = []
    sand: list[dict] = []
    wetlands: list[dict] = []
    meadows: list[dict] = []
    pitches: list[dict] = []
    labels: list[dict] = []
    seen_labels: set[str] = set()
    andersengrad_polys: list[list[list[float]]] = []

    def add_label(text: str, x: float, z: float, kind: str, priority: int = 2) -> None:
        key = f"{kind}:{text.strip().lower()}"
        if key in seen_labels:
            return
        if not (min_x <= x <= max_x and min_z <= z <= max_z):
            return
        seen_labels.add(key)
        labels.append({
            "text": text.strip(),
            "x": round(x, 1),
            "z": round(z, 1),
            "kind": kind,
            "priority": priority,
        })

    relation_member_ways: set[int] = set()

    # 1. Process relations
    for rel in relations:
        tags = rel.get("tags", {})
        if not tags:
            continue

        is_building = "building" in tags
        is_water = tags.get("natural") == "water"
        is_beach = tags.get("natural") in ("beach", "sand")
        is_parking = tags.get("amenity") == "parking"
        is_park = tags.get("leisure") == "park"
        is_forest = (
            tags.get("landuse") == "forest"
            or tags.get("natural") == "wood"
            or is_park
        )
        if not (is_building or is_water or is_forest or is_beach or is_parking):
            continue

        outer_rings, inner_rings = extract_relation_rings(rel, ways_map, nodes_map)
        if not outer_rings:
            continue

        for m in rel.get("members", []):
            if m.get("type") == "way":
                relation_member_ways.add(m["ref"])

        for outer in outer_rings:
            clipped_outer = clip_polygon_to_rect(outer, min_x, max_x, min_z, max_z)
            clipped_outer = dedupe_consecutive(clipped_outer, close_ring=True)
            area = polygon_area(clipped_outer)
            if len(clipped_outer) < 3 or area < 4.0:
                continue

            holes = []
            for hole in inner_rings:
                if point_in_polygon(hole[0], outer):
                    clipped_hole = clip_polygon_to_rect(hole, min_x, max_x, min_z, max_z)
                    clipped_hole = dedupe_consecutive(clipped_hole, close_ring=True)
                    if len(clipped_hole) >= 3 and polygon_area(clipped_hole) > 4.0:
                        holes.append(clipped_hole)

            if is_building:
                buildings.append(build_building_record(tags, clipped_outer, area, holes or None))
            elif is_water:
                item = {"points": clipped_outer}
                if holes:
                    item["holes"] = holes
                water.append(item)
            elif is_beach:
                item = {"points": clipped_outer}
                if holes:
                    item["holes"] = holes
                beaches.append(item)
            elif is_parking:
                parkings.append({"points": clipped_outer})
            elif is_forest:
                item = {
                    "points": clipped_outer,
                    "kind": "park" if is_park and tags.get("landuse") != "forest" and tags.get("natural") != "wood" else "forest",
                }
                if holes:
                    item["holes"] = holes
                forests.append(item)

    # 2. Process tagged nodes (stations, power towers, cooling towers, landmarks, places)
    for nid, tags in node_tags_map.items():
        coord = nodes_map.get(nid)
        if not coord:
            continue
        x, z = coord
        if not (c_min_x <= x <= c_max_x and c_min_z <= z <= c_max_z):
            continue

        if tags.get("power") == "tower":
            power_towers.append([round(x, 1), round(z, 1)])

        if tags.get("highway") == "traffic_signals" or tags.get("crossing") == "traffic_signals":
            pt = [round(x, 1), round(z, 1)]
            if not any(math.hypot(pt[0] - s[0], pt[1] - s[1]) < 7.0 for s in traffic_signals):
                traffic_signals.append(pt)

        mm = tags.get("man_made")
        if mm in ("cooling_tower", "chimney"):
            h = parse_number(tags.get("height", "")) or (150.0 if mm == "cooling_tower" else 90.0)
            towers.append({
                "x": round(x, 1),
                "z": round(z, 1),
                "radius": 52.0 if mm == "cooling_tower" else 4.5,
                "height": round(h, 1),
                "kind": mm,
            })

        rw = tags.get("railway")
        if rw in ("station", "halt") and tags.get("name"):
            add_label(f"ст. {tags['name']}", x, z, "station", priority=1)

        if tags.get("tourism") in ("attraction", "theme_park") and tags.get("name"):
            if "андерсенград" in tags["name"].lower():
                add_label("Андерсенград", x, z, "landmark", priority=1)

        place = tags.get("place")
        if place in ("suburb", "neighbourhood", "quarter", "village") and tags.get("name"):
            add_label(tags["name"], x, z, "place", priority=2)

    # 3. Process ways
    coastline_ways: list[list[int]] = []
    street_label_buckets: dict[str, list[list[float]]] = {}

    for way_id, way in ways_map.items():
        tags = way.get("tags", {})
        node_ids = way.get("nodes", [])
        if not tags or len(node_ids) < 2:
            continue

        is_closed = len(node_ids) >= 4 and node_ids[0] == node_ids[-1]

        # Coastline
        if tags.get("natural") == "coastline":
            coastline_ways.append(node_ids)

        # Roads (strictly clipped to terrain bounds)
        hw = tags.get("highway")
        if hw in ROAD_WIDTHS:
            raw_pts = dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=False)
            for pts in clip_polyline_to_rect(raw_pts, c_min_x, c_max_x, c_min_z, c_max_z):
                width, lanes = compute_road_meta(tags, hw)
                is_bridge = tags.get("bridge") not in (None, "no", "false")
                rec: dict = {
                    "points": pts,
                    "width": width,
                    "lanes": lanes,
                    "type": hw,
                }
                if is_bridge:
                    rec["bridge"] = True
                roads.append(rec)

                rname = tags.get("name")
                if rname and hw in ("trunk", "primary", "secondary"):
                    mid = pts[len(pts) // 2]
                    street_label_buckets.setdefault(rname, []).append(mid)

        # Footways & cycleways (strictly clipped)
        elif hw in FOOTWAY_TYPES:
            raw_pts = dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=False)
            for pts in clip_polyline_to_rect(raw_pts, c_min_x, c_max_x, c_min_z, c_max_z):
                footways.append(pts)

        # Railways (strictly clipped — prevents tracks from sticking out beyond map edge!)
        rw = tags.get("railway")
        if rw == "rail":
            raw_pts = dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=False)
            is_bridge = tags.get("bridge") not in (None, "no", "false")
            for pts in clip_polyline_to_rect(raw_pts, c_min_x, c_max_x, c_min_z, c_max_z):
                rec = {"points": pts}
                if is_bridge:
                    rec["bridge"] = True
                railways.append(rec)
        elif rw == "platform":
            raw_pts = dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=is_closed)
            if is_closed and len(raw_pts) >= 3:
                clipped_p = clip_polygon_to_rect(raw_pts, c_min_x, c_max_x, c_min_z, c_max_z)
                clipped_p = dedupe_consecutive(clipped_p, close_ring=True)
                if len(clipped_p) >= 3 and polygon_area(clipped_p) >= 15.0:
                    platforms.append({"points": clipped_p, "is_poly": True})
            else:
                for pts in clip_polyline_to_rect(raw_pts, c_min_x, c_max_x, c_min_z, c_max_z):
                    platforms.append({"points": pts, "is_poly": False})

        # High-voltage power lines (strictly clipped)
        if tags.get("power") == "line":
            raw_pts = dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=False)
            for pts in clip_polyline_to_rect(raw_pts, c_min_x, c_max_x, c_min_z, c_max_z):
                power_lines.append(pts)

        if not is_closed:
            continue

        # Cooling towers & chimneys mapped as closed circular ways (LAES-2 cooling towers!)
        mm = tags.get("man_made")
        if mm in ("cooling_tower", "chimney"):
            pts = dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=True)
            if len(pts) >= 3:
                cx, cz = polygon_centroid(pts)
                if c_min_x <= cx <= c_max_x and c_min_z <= cz <= c_max_z:
                    area = polygon_area(pts)
                    radius = max(3.5, math.sqrt(area / math.pi))
                    default_h = 150.0 if mm == "cooling_tower" else 100.0
                    h = parse_number(tags.get("height", "")) or default_h
                    towers.append({
                        "x": cx,
                        "z": cz,
                        "radius": round(radius, 1),
                        "height": round(h, 1),
                        "kind": mm,
                    })
                continue

        # Landmarks mapped as polygons (Andersengrad, churches, etc.)
        name = tags.get("name", "")
        if name:
            lower = name.lower()
            if "андерсенград" in lower:
                pts = dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=True)
                if pts:
                    andersengrad_polys.append(pts)
                    cx, cz = polygon_centroid(pts)
                    add_label("Андерсенград", cx, cz, "landmark", priority=1)
            elif tags.get("amenity") == "place_of_worship" or any(k in lower for k in ("собор", "храм")):
                pts = dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=True)
                if pts and polygon_area(pts) > 80:
                    cx, cz = polygon_centroid(pts)
                    add_label(name, cx, cz, "landmark", priority=2)

        # Buildings (strictly clipped to terrain bounds)
        if "building" in tags and way_id not in relation_member_ways:
            raw_pts = dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=True)
            pts = clip_polygon_to_rect(raw_pts, c_min_x, c_max_x, c_min_z, c_max_z)
            pts = dedupe_consecutive(pts, close_ring=True)
            area = polygon_area(pts)
            if len(pts) >= 3 and area >= 4.0:
                buildings.append(build_building_record(tags, pts, area))

        # Parking lots
        if tags.get("amenity") == "parking" and way_id not in relation_member_ways:
            pts = clip_polygon_to_rect(
                dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=True),
                min_x, max_x, min_z, max_z,
            )
            pts = dedupe_consecutive(pts, close_ring=True)
            if len(pts) >= 3 and polygon_area(pts) >= 40.0:
                parkings.append({"points": pts})

        # Water
        if (tags.get("natural") == "water" or tags.get("waterway") == "riverbank") and way_id not in relation_member_ways:
            pts = clip_polygon_to_rect(
                dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=True),
                min_x, max_x, min_z, max_z,
            )
            pts = dedupe_consecutive(pts, close_ring=True)
            if len(pts) >= 3 and polygon_area(pts) >= 10.0:
                water.append({"points": pts})

        # Beaches & sand dunes
        if tags.get("natural") == "beach" and way_id not in relation_member_ways:
            pts = clip_polygon_to_rect(
                dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=True),
                min_x, max_x, min_z, max_z,
            )
            pts = dedupe_consecutive(pts, close_ring=True)
            if len(pts) >= 3 and polygon_area(pts) >= 20.0:
                beaches.append({"points": pts})
        elif tags.get("natural") == "sand" and way_id not in relation_member_ways:
            pts = clip_polygon_to_rect(
                dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=True),
                min_x, max_x, min_z, max_z,
            )
            pts = dedupe_consecutive(pts, close_ring=True)
            if len(pts) >= 3 and polygon_area(pts) >= 20.0:
                sand.append({"points": pts})

        # Wetlands, marshes & coastal scrub
        if tags.get("natural") in ("wetland", "scrub", "heath", "marsh") and way_id not in relation_member_ways:
            pts = clip_polygon_to_rect(
                dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=True),
                min_x, max_x, min_z, max_z,
            )
            pts = dedupe_consecutive(pts, close_ring=True)
            if len(pts) >= 3 and polygon_area(pts) >= 25.0:
                wetlands.append({"points": pts, "kind": tags.get("natural")})

        # Meadows, lawns & recreation grounds
        if tags.get("landuse") in ("meadow", "grass", "recreation_ground") and way_id not in relation_member_ways:
            pts = clip_polygon_to_rect(
                dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=True),
                min_x, max_x, min_z, max_z,
            )
            pts = dedupe_consecutive(pts, close_ring=True)
            if len(pts) >= 3 and polygon_area(pts) >= 25.0:
                meadows.append({"points": pts, "kind": tags.get("landuse")})

        # Sports stadiums, tracks, pitches & playgrounds
        if tags.get("leisure") in ("pitch", "stadium", "track", "playground") and way_id not in relation_member_ways:
            pts = clip_polygon_to_rect(
                dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=True),
                min_x, max_x, min_z, max_z,
            )
            pts = dedupe_consecutive(pts, close_ring=True)
            if len(pts) >= 3 and polygon_area(pts) >= 20.0:
                pitches.append({"points": pts, "kind": tags.get("leisure"), "sport": tags.get("sport", "")})

        # Forests & parks
        is_park_way = tags.get("leisure") == "park"
        if (
            tags.get("landuse") == "forest"
            or tags.get("natural") == "wood"
            or is_park_way
        ) and way_id not in relation_member_ways:
            pts = clip_polygon_to_rect(
                dedupe_consecutive(nodes_to_points(node_ids, nodes_map), close_ring=True),
                min_x, max_x, min_z, max_z,
            )
            pts = dedupe_consecutive(pts, close_ring=True)
            if len(pts) >= 3 and polygon_area(pts) >= 25.0:
                kind = "park" if is_park_way and tags.get("landuse") != "forest" and tags.get("natural") != "wood" else "forest"
                forests.append({"points": pts, "kind": kind})

    # Tag any buildings located inside Andersengrad polygon(s)
    if andersengrad_polys:
        for b in buildings:
            cx, cz = polygon_centroid(b["points"])
            for ap in andersengrad_polys:
                if point_in_polygon([cx, cz], ap):
                    b["landmark"] = "andersengrad"
                    break

    # Fix Zarechye high-rises on Pionerskaya St (2, 4, 8, 10 -> 24 floors / 72m)
    # and historic 2-story houses on Sovetskaya St (2 floors / 6.2m)
    for b in buildings:
        st_low = b.get("street", "").lower()
        hn_low = b.get("housenumber", "").lower()
        cx, cz = polygon_centroid(b["points"])
        if ("пионерская" in st_low and hn_low in ("2", "4", "8", "10")) or (
            b.get("type") == "residential" and 700.0 <= cx <= 930.0 and 240.0 <= cz <= 430.0
        ):
            b["height"] = 72.0
            b["type"] = "apartments"
            if not b.get("street"):
                b["street"] = "Пионерская улица"
                b["housenumber"] = "8" if cx < 795.0 else "10"
        elif "пионерская" in st_low and hn_low == "6":
            b["height"] = 15.0
            b["type"] = "public"
            b["name"] = "Городской суд и прокуратура"
        elif "советская" in st_low:
            if b["height"] < 5.5:
                b["height"] = 6.2
            if not b.get("roof_shape"):
                b["roof_shape"] = "hipped"

    add_label("ЖК «Заречье»", 815.0, 365.0, "landmark", priority=2)

    # Highlight Geroev 29 & 74 and add labels for them
    for b in buildings:
        st = b.get("street", "").lower()
        hn = b.get("housenumber", "").lower()
        if "героев" in st:
            cx, cz = polygon_centroid(b["points"])
            if hn in ("29", "29а", "29/1"):
                b["landmark"] = "geroev_29"
                if hn == "29":
                    add_label("пр. Героев, 29", cx, cz, "landmark", priority=1)
            elif hn in ("74", "74а"):
                b["landmark"] = "geroev_74"
                if hn == "74":
                    add_label("пр. Героев, 74", cx, cz, "landmark", priority=1)
            else:
                b["district"] = "geroev"

    # Add top major street labels (placed at median midpoint)
    for sname, pts_list in sorted(street_label_buckets.items(), key=lambda kv: -len(kv[1]))[:10]:
        if len(pts_list) >= 2:
            mid = pts_list[len(pts_list) // 2]
            add_label(sname, mid[0], mid[1], "street", priority=3)

    # Add iconic fixed geographic labels (Gulf of Finland, Kovashi River, LAES, GOI Cape)
    laes_x, laes_z = project(59.8390, 29.0480)
    add_label("ЛАЭС", laes_x, laes_z, "landmark", priority=1)
    bay_x, bay_z = project(59.9040, 29.0380)
    add_label("Финский залив", bay_x, bay_z, "water", priority=1)
    kov_x, kov_z = project(59.9060, 29.1050)
    add_label("р. Коваши", kov_x, kov_z, "water", priority=2)
    cape_x, cape_z = project(59.9111, 28.9935)
    add_label("Устинский мыс (ГОИ)", cape_x, cape_z, "landmark", priority=1)

    # Coastline -> Gulf of Finland water polygon + strictly clipped shoreline polylines
    coast_water = build_coastline_water_polygons(coastline_ways, nodes_map, bounds)
    water.extend(coast_water)

    coastlines: list[list[list[float]]] = []
    for chain in stitch_node_chains(coastline_ways, preserve_direction=True):
        raw_pts = dedupe_consecutive(nodes_to_points(chain, nodes_map), close_ring=False)
        for pts in clip_polyline_to_rect(raw_pts, c_min_x, c_max_x, c_min_z, c_max_z):
            coastlines.append(pts)

    result = {
        "bounds": {
            "minX": round(min_x, 1),
            "maxX": round(max_x, 1),
            "minZ": round(min_z, 1),
            "maxZ": round(max_z, 1),
        },
        "buildings": buildings,
        "towers": towers,
        "roads": roads,
        "footways": footways,
        "railways": railways,
        "platforms": platforms,
        "parkings": parkings,
        "power_lines": power_lines,
        "power_towers": power_towers,
        "traffic_signals": traffic_signals,
        "water": water,
        "forests": forests,
        "beaches": beaches,
        "sand": sand,
        "wetlands": wetlands,
        "meadows": meadows,
        "pitches": pitches,
        "coastlines": coastlines,
        "labels": labels,
    }
    return result, bounds


def main() -> None:
    force = "--force" in sys.argv
    elevation_only = "--elevation-only" in sys.argv

    if elevation_only and OUTPUT_PATH.exists():
        with OUTPUT_PATH.open("r", encoding="utf-8") as f:
            cached = json.load(f)
        b = cached.get("bounds")
        bounds = (b["minX"], b["maxX"], b["minZ"], b["maxZ"]) if b else bbox_metric_bounds(pad_m=150.0)
        elevation = fetch_elevation_grid(bounds, cols=180, rows=240)
        if elevation:
            cached["elevation"] = elevation
            with OUTPUT_PATH.open("w", encoding="utf-8") as f:
                json.dump(cached, f, ensure_ascii=False, separators=(",", ":"))
            print(f"Updated DEM elevation in {OUTPUT_PATH} ({OUTPUT_PATH.stat().st_size / 1024.0:.1f} KB)")
        return

    if OUTPUT_PATH.exists() and not force:
        try:
            with OUTPUT_PATH.open("r", encoding="utf-8") as f:
                cached = json.load(f)
            print(f"Using cached data from {OUTPUT_PATH} (pass --force to re-download):")
            print(f"  Buildings: {len(cached.get('buildings', []))}")
            print(f"  Roads:     {len(cached.get('roads', []))}")
            print(f"  Water:     {len(cached.get('water', []))}")
            print(f"  Forests:   {len(cached.get('forests', []))}")
            return
        except Exception:
            pass

    query = build_overpass_query()
    raw = fetch_overpass(query)
    result, bounds = process_osm_data(raw)

    # Reuse cached DEM elevation if bounds match, else fetch fresh DEM
    existing_elev = None
    if OUTPUT_PATH.exists():
        try:
            with OUTPUT_PATH.open("r", encoding="utf-8") as f:
                old = json.load(f)
            if old.get("elevation") and old.get("bounds") == result["bounds"]:
                existing_elev = old["elevation"]
        except Exception:
            pass

    elevation = existing_elev or fetch_elevation_grid(bounds, cols=180, rows=240)
    if elevation:
        result["elevation"] = elevation

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT_PATH.open("w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, separators=(",", ":"))

    size_kb = OUTPUT_PATH.stat().st_size / 1024.0
    print(f"\nSaved {OUTPUT_PATH} ({size_kb:.1f} KB)")
    print(f"  Buildings:    {len(result['buildings'])}")
    print(f"  Towers/LAES:  {len(result['towers'])}")
    print(f"  Roads:        {len(result['roads'])}")
    print(f"  Footways:     {len(result['footways'])}")
    print(f"  Railways:     {len(result['railways'])}")
    print(f"  Parkings:     {len(result['parkings'])}")
    print(f"  Power lines:  {len(result['power_lines'])} ({len(result['power_towers'])} pylons)")
    print(f"  Water:        {len(result['water'])}")
    print(f"  Forests:      {len(result['forests'])}")
    print(f"  Beaches:      {len(result['beaches'])}")
    print(f"  Labels:       {len(result['labels'])}")
    print(f"  DEM grid:     {'yes' if 'elevation' in result else 'no'}")


if __name__ == "__main__":
    main()
