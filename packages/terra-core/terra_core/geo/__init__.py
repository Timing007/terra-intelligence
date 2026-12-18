"""Geospatial CRS, coordinate conversion, and overlap helpers."""

from .crs import (
    BoundingBox,
    CoordinatePoint,
    compute_overlap_ratio,
    dd_to_dms,
    dd_to_utm,
    local_grid_to_wgs84,
    parse_coordinate_query,
    utm_epsg_from_lon_lat,
    validate_crs,
)

__all__ = [
    "BoundingBox",
    "CoordinatePoint",
    "compute_overlap_ratio",
    "dd_to_dms",
    "dd_to_utm",
    "local_grid_to_wgs84",
    "parse_coordinate_query",
    "utm_epsg_from_lon_lat",
    "validate_crs",
]
