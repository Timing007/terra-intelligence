"""Coordinate reference systems, DD/DMS/UTM/MGRS parsing, and spatial overlap utilities."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Any

from pyproj import CRS, Transformer
from shapely.geometry import box


@dataclass(frozen=True)
class BoundingBox:
    """Geographic bounding box in EPSG:4326 (lon/lat)."""

    min_lon: float
    min_lat: float
    max_lon: float
    max_lat: float

    def to_geojson_polygon(self) -> dict[str, Any]:
        return {
            "type": "Polygon",
            "coordinates": [
                [
                    [self.min_lon, self.min_lat],
                    [self.max_lon, self.min_lat],
                    [self.max_lon, self.max_lat],
                    [self.min_lon, self.max_lat],
                    [self.min_lon, self.min_lat],
                ]
            ],
        }

    def to_dict(self) -> dict[str, float]:
        return {
            "min_lon": self.min_lon,
            "min_lat": self.min_lat,
            "max_lon": self.max_lon,
            "max_lat": self.max_lat,
        }


@dataclass(frozen=True)
class CoordinatePoint:
    lon: float
    lat: float
    elevation_m: float = 0.0
    crs: str = "EPSG:4326"


def validate_crs(crs_str: str) -> CRS:
    """Validate and return a pyproj CRS instance; raises ValueError on invalid CRS."""
    if not crs_str or not crs_str.strip():
        raise ValueError("CRS string cannot be empty")
    try:
        return CRS.from_user_input(crs_str.strip())
    except Exception as exc:
        raise ValueError(f"Unsupported or invalid CRS '{crs_str}': {exc}") from exc


def utm_epsg_from_lon_lat(lon: float, lat: float) -> str:
    """Compute the standard WGS84 UTM EPSG code for a given longitude/latitude."""
    zone = int(math.floor((lon + 180.0) / 6.0)) + 1
    zone = max(1, min(60, zone))
    base = 32600 if lat >= 0 else 32700
    return f"EPSG:{base + zone}"


def local_grid_to_wgs84(
    origin_lon: float,
    origin_lat: float,
    x_m: float,
    y_m: float,
) -> tuple[float, float]:
    """Convert local metric offsets (eastings x_m, northings y_m) to WGS84 (lon, lat)."""
    utm_code = utm_epsg_from_lon_lat(origin_lon, origin_lat)
    to_utm = Transformer.from_crs("EPSG:4326", utm_code, always_xy=True)
    to_wgs = Transformer.from_crs(utm_code, "EPSG:4326", always_xy=True)
    e0, n0 = to_utm.transform(origin_lon, origin_lat)
    lon, lat = to_wgs.transform(e0 + x_m, n0 + y_m)
    return float(lon), float(lat)


def dd_to_dms(value: float, is_lat: bool) -> str:
    """Format decimal degrees into Degrees Minutes Seconds with hemisphere."""
    hemi = ("N" if value >= 0 else "S") if is_lat else ("E" if value >= 0 else "W")
    abs_val = abs(value)
    deg = int(abs_val)
    rem = (abs_val - deg) * 60.0
    mins = int(rem)
    secs = (rem - mins) * 60.0
    return f"{deg}°{mins:02d}'{secs:05.2f}\"{hemi}"


def dd_to_utm(lon: float, lat: float) -> dict[str, Any]:
    """Convert WGS84 decimal degrees to UTM zone, easting, northing, and EPSG."""
    utm_code = utm_epsg_from_lon_lat(lon, lat)
    transformer = Transformer.from_crs("EPSG:4326", utm_code, always_xy=True)
    easting, northing = transformer.transform(lon, lat)
    zone = int(utm_code.split(":")[1][-2:])
    band = "N" if lat >= 0 else "S"
    return {
        "epsg": utm_code,
        "zone": f"{zone}{band}",
        "easting_m": round(float(easting), 3),
        "northing_m": round(float(northing), 3),
    }


def compute_overlap_ratio(a: BoundingBox, b: BoundingBox) -> dict[str, float]:
    """Compute spatial intersection area ratio (IoU and containment) in WGS84."""
    poly_a = box(a.min_lon, a.min_lat, a.max_lon, a.max_lat)
    poly_b = box(b.min_lon, b.min_lat, b.max_lon, b.max_lat)
    if poly_a.is_empty or poly_b.is_empty:
        return {"iou": 0.0, "overlap_a": 0.0, "overlap_b": 0.0}
    inter = poly_a.intersection(poly_b)
    if inter.is_empty or inter.area <= 0.0:
        return {"iou": 0.0, "overlap_a": 0.0, "overlap_b": 0.0}
    union_area = poly_a.union(poly_b).area
    return {
        "iou": float(inter.area / union_area) if union_area > 0 else 0.0,
        "overlap_a": float(inter.area / poly_a.area) if poly_a.area > 0 else 0.0,
        "overlap_b": float(inter.area / poly_b.area) if poly_b.area > 0 else 0.0,
    }


_DD_RE = re.compile(r"^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$")
_DMS_RE = re.compile(
    r"(\d+)[°\s]+(\d+)['\s]+(\d+(?:\.\d+)?)[\"'\s]*([NSEW])",
    re.IGNORECASE,
)
_UTM_RE = re.compile(
    r"^\s*(\d{1,2})\s*([NSns])\s+(\d+(?:\.\d+)?)\s*[,;\s]\s*(\d+(?:\.\d+)?)\s*$"
)


def parse_coordinate_query(query: str) -> CoordinatePoint:
    """
    Parse coordinate search strings in Decimal Degrees (lat, lon), DMS, or UTM.
    """
    text = query.strip()
    m_dd = _DD_RE.match(text)
    if m_dd:
        lat = float(m_dd.group(1))
        lon = float(m_dd.group(2))
        if -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0:
            return CoordinatePoint(lon=lon, lat=lat)

    dms_matches = _DMS_RE.findall(text)
    if len(dms_matches) == 2:
        vals: dict[str, float] = {}
        for deg_s, min_s, sec_s, hemi in dms_matches:
            val = float(deg_s) + float(min_s) / 60.0 + float(sec_s) / 3600.0
            h = hemi.upper()
            if h in ("S", "W"):
                val = -val
            if h in ("N", "S"):
                vals["lat"] = val
            else:
                vals["lon"] = val
        if "lat" in vals and "lon" in vals:
            return CoordinatePoint(lon=vals["lon"], lat=vals["lat"])

    m_utm = _UTM_RE.match(text)
    if m_utm:
        zone = int(m_utm.group(1))
        hemi = m_utm.group(2).upper()
        easting = float(m_utm.group(3))
        northing = float(m_utm.group(4))
        epsg = f"EPSG:{(32600 if hemi == 'N' else 32700) + zone}"
        transformer = Transformer.from_crs(epsg, "EPSG:4326", always_xy=True)
        lon, lat = transformer.transform(easting, northing)
        return CoordinatePoint(lon=float(lon), lat=float(lat), crs=epsg)

    raise ValueError(
        "Unable to parse coordinate. Supported formats: 'lat, lon' (DD), "
        "DMS (e.g. 51°30'26.0\"N 0°07'39.0\"W), or UTM (e.g. 30N 699342 5710164)."
    )
