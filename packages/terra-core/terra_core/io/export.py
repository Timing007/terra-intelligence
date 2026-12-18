"""
Export helpers (GeoJSON, CSV, PDF) enforcing mandatory SYNTHETIC watermarks.
"""

from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timezone
from typing import Any, Sequence

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from terra_core.provenance import DataOrigin, ProvenanceRecord, any_synthetic

SYNTHETIC_WATERMARK_TEXT = (
    "SYNTHETIC DATA — DEMONSTRATION ONLY (NOT FIELD-MEASURED SENSOR DATA)"
)


def export_anomalies_geojson(
    anomalies: Sequence[dict[str, Any]],
    provenances: Sequence[ProvenanceRecord],
    report_title: str = "Terra Intelligence Anomaly Export",
) -> str:
    """Export anomalies as RFC 7946 GeoJSON with mandatory provenance & watermark metadata."""
    is_synth = any_synthetic(provenances) or any(
        a.get("origin") == DataOrigin.SYNTHETIC.value for a in anomalies
    )
    features = []
    for a in anomalies:
        geom = a.get("polygon_geojson") or {
            "type": "Point",
            "coordinates": [a.get("centroid_lon", 0.0), a.get("centroid_lat", 0.0)],
        }
        props = {
            "anomaly_code": a.get("anomaly_code"),
            "origin": DataOrigin.SYNTHETIC.value if is_synth else a.get("origin", "inferred"),
            "fusion_confidence": a.get("fusion_confidence"),
            "uncertainty": a.get("uncertainty"),
            "modality_agreement": a.get("modality_agreement"),
            "depth_min_m": a.get("depth_min_m"),
            "depth_max_m": a.get("depth_max_m"),
            "area_m2": a.get("area_m2"),
            "classification_hypothesis": a.get("classification_hypothesis"),
            "validation_status": a.get("validation_status", "unreviewed"),
            "scientific_disclaimer": "Probabilistic indicator requiring field validation.",
        }
        if is_synth:
            props["watermark"] = SYNTHETIC_WATERMARK_TEXT
        features.append({"type": "Feature", "geometry": geom, "properties": props})

    fc: dict[str, Any] = {
        "type": "FeatureCollection",
        "name": report_title,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "provenance": [p.to_dict() for p in provenances],
        "contains_synthetic": is_synth,
        "watermark": SYNTHETIC_WATERMARK_TEXT if is_synth else None,
        "features": features,
    }
    return json.dumps(fc, indent=2)


def export_anomalies_csv(
    anomalies: Sequence[dict[str, Any]],
    provenances: Sequence[ProvenanceRecord],
) -> str:
    """Export anomalies as CSV with explicit units and mandatory SYNTHETIC banner when applicable."""
    is_synth = any_synthetic(provenances) or any(
        a.get("origin") == DataOrigin.SYNTHETIC.value for a in anomalies
    )
    buf = io.StringIO()
    if is_synth:
        buf.write(f"# WATERMARK: {SYNTHETIC_WATERMARK_TEXT}\n")
    buf.write("# DISCLAIMER: All anomalies are probabilistic indicators requiring field validation.\n")

    fieldnames = [
        "anomaly_code",
        "origin",
        "centroid_lon",
        "centroid_lat",
        "area_m2",
        "depth_min_m",
        "depth_max_m",
        "fusion_confidence",
        "uncertainty",
        "modality_agreement",
        "classification_hypothesis",
        "validation_status",
        "watermark",
    ]
    writer = csv.DictWriter(buf, fieldnames=fieldnames)
    writer.writeheader()
    for a in anomalies:
        writer.writerow(
            {
                "anomaly_code": a.get("anomaly_code"),
                "origin": DataOrigin.SYNTHETIC.value if is_synth else a.get("origin", "inferred"),
                "centroid_lon": a.get("centroid_lon"),
                "centroid_lat": a.get("centroid_lat"),
                "area_m2": a.get("area_m2"),
                "depth_min_m": a.get("depth_min_m"),
                "depth_max_m": a.get("depth_max_m"),
                "fusion_confidence": a.get("fusion_confidence"),
                "uncertainty": a.get("uncertainty"),
                "modality_agreement": a.get("modality_agreement"),
                "classification_hypothesis": a.get("classification_hypothesis"),
                "validation_status": a.get("validation_status", "unreviewed"),
                "watermark": SYNTHETIC_WATERMARK_TEXT if is_synth else "NONE",
            }
        )
    return buf.getvalue()


def export_intelligence_pdf(
    report_title: str,
    project_name: str,
    analyst_name: str,
    anomalies: Sequence[dict[str, Any]],
    provenances: Sequence[ProvenanceRecord],
    summary_notes: str = "",
    evaluation_metrics: dict[str, Any] | None = None,
) -> bytes:
    """
    Render an intelligence report PDF using ReportLab with Terra Intelligence styling
    and an unremovable diagonal/header SYNTHETIC watermark whenever synthetic data is included.
    """
    is_synth = any_synthetic(provenances) or any(
        a.get("origin") == DataOrigin.SYNTHETIC.value for a in anomalies
    )

    buf = io.BytesIO()

    def _draw_page_chrome(canvas: Any, doc: Any) -> None:
        canvas.saveState()
        # Top rule & header
        canvas.setStrokeColor(colors.HexColor("#554638"))
        canvas.setLineWidth(0.75)
        canvas.line(18 * mm, A4[1] - 16 * mm, A4[0] - 18 * mm, A4[1] - 16 * mm)
        canvas.setFont("Helvetica-Bold", 8)
        canvas.setFillColor(colors.HexColor("#142A24"))
        canvas.drawString(18 * mm, A4[1] - 13 * mm, "TERRA INTELLIGENCE // SUBSURFACE ANOMALY BRIEF")
        canvas.setFont("Helvetica", 8)
        canvas.drawRightString(A4[0] - 18 * mm, A4[1] - 13 * mm, f"Page {doc.page}")

        if is_synth:
            # Diagonal translucent watermark across page + top warning banner
            canvas.saveState()
            canvas.setFillColor(colors.Color(0.658, 0.471, 0.314, alpha=0.18))
            canvas.setFont("Helvetica-Bold", 28)
            canvas.translate(A4[0] / 2.0, A4[1] / 2.0)
            canvas.rotate(35)
            canvas.drawCentredString(0, 0, "SYNTHETIC — DEMO ONLY")
            canvas.restoreState()

            canvas.setFillColor(colors.HexColor("#7B5232"))
            canvas.rect(18 * mm, A4[1] - 24 * mm, A4[0] - 36 * mm, 6.5 * mm, fill=1, stroke=0)
            canvas.setFillColor(colors.HexColor("#EAE7DC"))
            canvas.setFont("Helvetica-Bold", 7.5)
            canvas.drawCentredString(A4[0] / 2.0, A4[1] - 22.0 * mm, SYNTHETIC_WATERMARK_TEXT)

        canvas.restoreState()

    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=28 * mm,
        bottomMargin=18 * mm,
        title=report_title,
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "TerraTitle",
        parent=styles["Heading1"],
        fontName="Times-Bold",
        fontSize=18,
        textColor=colors.HexColor("#142A24"),
        spaceAfter=6,
    )
    h2_style = ParagraphStyle(
        "TerraH2",
        parent=styles["Heading2"],
        fontName="Times-Bold",
        fontSize=12,
        textColor=colors.HexColor("#202522"),
        spaceBefore=10,
        spaceAfter=4,
    )
    body_style = ParagraphStyle(
        "TerraBody",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#202522"),
    )

    story: list[Any] = [
        Paragraph(report_title, title_style),
        Paragraph(
            f"<b>Project:</b> {project_name} &nbsp;|&nbsp; <b>Prepared by:</b> {analyst_name} "
            f"&nbsp;|&nbsp; <b>Generated:</b> {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}",
            body_style,
        ),
        Spacer(1, 4 * mm),
        Paragraph(
            "<b>Scientific Notice:</b> All anomaly detections reported herein are probabilistic "
            "surface/subsurface indicators derived from hyperspectral and/or GPR signals. They do "
            "not constitute certified identification of buried objects and require field validation.",
            body_style,
        ),
    ]

    if summary_notes:
        story.append(Paragraph("Analyst Executive Summary", h2_style))
        story.append(Paragraph(summary_notes, body_style))

    if evaluation_metrics and evaluation_metrics.get("available"):
        story.append(Paragraph("Evaluation Summary (Labelled Reference)", h2_style))
        story.append(
            Paragraph(
                f"Dataset: {evaluation_metrics.get('dataset_name')} "
                f"(Origin: {str(evaluation_metrics.get('origin', '')).upper()}) — "
                f"Precision: {evaluation_metrics.get('precision')}, "
                f"Recall: {evaluation_metrics.get('recall')}, "
                f"F1: {evaluation_metrics.get('f1_score')}, "
                f"ROC-AUC: {evaluation_metrics.get('roc_auc')}",
                body_style,
            )
        )

    story.append(Paragraph(f"Detected Anomaly Indicators ({len(anomalies)})", h2_style))
    table_data = [
        ["ID", "Origin", "Coords (Lon, Lat)", "Depth (m)", "Conf.", "Unc.", "Status", "Hypothesis"]
    ]
    for a in anomalies:
        table_data.append(
            [
                str(a.get("anomaly_code", "")),
                str(DataOrigin.SYNTHETIC.value if is_synth else a.get("origin", "inferred")).upper(),
                f"{a.get('centroid_lon', 0):.5f}, {a.get('centroid_lat', 0):.5f}",
                f"{a.get('depth_min_m', 0):.2f}–{a.get('depth_max_m', 0):.2f}",
                f"{float(a.get('fusion_confidence', 0)):.2f}",
                f"{float(a.get('uncertainty', 0)):.2f}",
                str(a.get("validation_status", "unreviewed")).upper(),
                str(a.get("classification_hypothesis", ""))[:46],
            ]
        )

    tbl = Table(
        table_data,
        colWidths=[20 * mm, 18 * mm, 32 * mm, 18 * mm, 12 * mm, 12 * mm, 20 * mm, 42 * mm],
    )
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#142A24")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#EAE7DC")),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.HexColor("#EAE7DC"), colors.white]),
                ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#554638")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )
    story.append(tbl)

    story.append(Paragraph("Provenance & Lineage Records", h2_style))
    for p in provenances:
        story.append(
            Paragraph(
                f"• <b>{p.artefact_id}</b> [{p.origin.value.upper()}] — "
                f"checksum={p.checksum[:16]}… pipeline={p.pipeline_version}",
                body_style,
            )
        )

    doc.build(story, onFirstPage=_draw_page_chrome, onLaterPages=_draw_page_chrome)
    return buf.getvalue()
