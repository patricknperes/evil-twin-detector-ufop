#!/usr/bin/env python3
"""Export/inspect the documented loopback HTTP response contracts (no API startup)."""

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "packages" / "contracts" / "python"))
sys.path.insert(0, str(ROOT / "services" / "local-api" / "app"))
from etd_local_api.api import (  # noqa: E402
    ApiError, ErrorEnvelope, HealthResponse, IngestResult,
    ObservationPage, RuntimeStatus, ScanPage,
)

from etd_local_api.inference import AnalysisPage, AnalysisRunSummary, ModelState
from etd_local_api.ui import (DashboardSummary, NetworkItem, NetworkPage, NetworkDetails,
    ScanResults, AnalysisResults, DesktopPreferences, PurgeRequest, PurgeResult)

from etd_local_api.imports import (HistoricalImportJobView, HistoricalImportUploadView,
    HistoricalImportResultView, HistoricalImportPageView, HistoricalImportResultPageView,
    HistoricalImportReportView, StartImport)

from etd_local_api.observability import (AlertPolicy, AlertView, AlertPage,
    ScanPerformanceView, PerformancePage, Overview)
from etd_local_api.reports import ReportQuery, ReportPayload

from etd_local_api.scanner import (  # noqa: E402
    PeriodicSettings, ScannerState, StartScanRequest, WifiInterfaceResponse,
)

RESPONSES = (
    ApiError, ErrorEnvelope, HealthResponse, RuntimeStatus, ScanPage, ObservationPage,
    IngestResult, PeriodicSettings, ScannerState, StartScanRequest, WifiInterfaceResponse,
    ModelState, AnalysisPage, AnalysisRunSummary, DashboardSummary, NetworkItem,
    NetworkPage, NetworkDetails, ScanResults, AnalysisResults,
    DesktopPreferences, PurgeRequest, PurgeResult,
    HistoricalImportJobView, HistoricalImportUploadView, HistoricalImportResultView,
    HistoricalImportPageView, HistoricalImportResultPageView, HistoricalImportReportView, StartImport,
    AlertPolicy, AlertView, AlertPage, ScanPerformanceView, PerformancePage, Overview,
    ReportQuery, ReportPayload,
)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    directory = ROOT / "packages" / "contracts" / "schemas" / "api"
    if not args.check:
        directory.mkdir(parents=True, exist_ok=True)
    stale = []
    for model in RESPONSES:
        expected = json.dumps(model.model_json_schema(), indent=2, ensure_ascii=False) + "\n"
        filename = directory / f"{model.__name__}.schema.json"
        if args.check:
            if not filename.exists() or filename.read_text(encoding="utf-8") != expected:
                stale.append(filename.name)
        else:
            filename.write_text(expected, encoding="utf-8")
    if stale:
        raise SystemExit(f"Outdated local API schemas: {stale}")
    print(f"Local API JSON Schema contracts: OK ({len(RESPONSES)} models)")


if __name__ == "__main__":
    main()
