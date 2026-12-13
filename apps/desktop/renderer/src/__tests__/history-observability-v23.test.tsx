import { installDialogTestShim } from './r21-dialog-setup';
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ObservabilityOverview, ScanPerformance } from "@etd/contracts";
import { HistoryPage } from "../modules/history/HistoryPage";
import { ObservabilityPage } from "../modules/observability/ObservabilityPage";
import { formatDurationMs } from "../shared/utils/formatters";
import { historicalScanRows } from "../modules/history/historyColumns";
import {
  analysisDistribution,
  eligibilityDistribution,
  validCounts,
  performanceRows,
} from "../modules/observability/observabilityData";
const overview: ObservabilityOverview = {
  scan_count: 2,
  observation_count: 20,
  analysis_count: 10,
  eligible_count: 4,
  suspicious_count: 2,
  inconclusive_count: 6,
  alert_count: 1,
  unread_alerts: 1,
  instrumented_scans: 2,
  mean_end_to_end_ms: 10,
  mean_inference_ms: null,
  coverage_ratio: 0.4,
  historical_import_jobs: null,
  limitations: [],
};
const emptyPage = { items: [], total: 0, offset: 0, limit: 10 };
function bridge(value: Record<string, unknown>) {
  Object.defineProperty(window, "etd", { configurable: true, value });
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
installDialogTestShim();
describe("History and observability v23", () => {
  it("keeps result and eligibility distributions separate and rejects inconsistent counts", () => {
    expect(analysisDistribution(overview).map((d) => d.value)).toEqual([
      2, 6, 2,
    ]);
    expect(analysisDistribution(overview)[2].label).toBe("Outros resultados");
    expect(eligibilityDistribution(overview).map((d) => d.value)).toEqual([
      4, 6,
    ]);
    expect(
      validCounts(analysisDistribution({ ...overview, analysis_count: 1 })),
    ).toBe(false);
  });
  it("preserves unavailable timing and memory independently of actual zero values", () => {
    const p: ScanPerformance = {
      scan_id: "s1",
      platform: "WINDOWS",
      requested_at_utc: "2026-11-24T01:00:00Z",
      scan_duration_ms: 0,
      normalize_duration_ms: null,
      persistence_duration_ms: null,
      analysis_duration_ms: null,
      end_to_end_ms: null,
      process_cpu_delta_ms: null,
      memory_rss_bytes: null,
      memory_reason_code: null,
      observation_count: 0,
      eligible_count: null,
    };
    expect(performanceRows([p])[0]).toMatchObject({
      scan: "0.00 ms",
      normalize: "Não medido",
      memory: "Não medido",
      eligible: "—",
    });
  });
  it("applies history filters on the backend and resets them when switching type", async () => {
    const uiAnalyses = vi.fn().mockResolvedValue(emptyPage);
    const uiScans = vi.fn().mockResolvedValue(emptyPage);
    bridge({
      uiAnalyses,
      uiScans,
      wifiInterfaces: vi.fn().mockResolvedValue([]),
    });
    render(
      <HistoryPage
        administrative={true}
        refreshSeconds={120}
        openNetwork={vi.fn()}
        openScan={vi.fn()}
      />,
    );
    await screen.findByText("Nenhum registro para os filtros.");
    fireEvent.click(screen.getByRole("button", {name:"Filtrar"}));
    fireEvent.change(screen.getByLabelText("SSID ou BSSID"), {
      target: { value: "Lab" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ver resultados" }));
    await waitFor(() =>
      expect(uiAnalyses).toHaveBeenLastCalledWith({
        limit: 10,
        offset: 0,
        query: "Lab",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Varreduras$/ }));
    await waitFor(() =>
      expect(uiScans).toHaveBeenLastCalledWith({ limit: 10, offset: 0 }),
    );
    fireEvent.click(screen.getByRole("button",{name:"Filtrar"}));
    expect(screen.queryByLabelText("SSID ou BSSID")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Fechar diálogo"}));
  });
  it("requires explicit confirmation before exporting unmasked identifiers", async () => {
    const exportReport = vi
      .fn()
      .mockResolvedValue({ saved: true, total_records: 2 });
    bridge({
      exportReport,
      observabilityOverview: vi.fn().mockResolvedValue(overview),
      observabilityAlerts: vi
        .fn()
        .mockResolvedValue({ ...emptyPage, unread: 0 }),
      observabilityPerformance: vi.fn().mockResolvedValue(emptyPage),
      alertPolicy: vi.fn().mockResolvedValue({
        enabled: true,
        cooldown_seconds: 1800,
        channel: "IN_APP",
      }),
    });
    render(<ObservabilityPage administrative={true} refreshSeconds={120} />);
    await screen.findByText("Nenhum alerta para este filtro.");
    fireEvent.click(screen.getByLabelText("Mascarar SSID e BSSID"));
    fireEvent.click(screen.getByRole("button", { name: "Salvar CSV/PDF" }));
    expect(
      await screen.findByText(
        "Confirme a exportação de SSID e BSSID sem máscara.",
      ),
    ).toBeTruthy();
    expect(exportReport).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByLabelText(
        "Confirmo a exportação de SSID e BSSID sem máscara para uso autorizado",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Salvar CSV/PDF" }));
    await waitFor(() =>
      expect(exportReport).toHaveBeenCalledWith(
        expect.objectContaining({
          mask_identifiers: false,
          confirm_unmasked: true,
        }),
      ),
    );
  });
  describe("F07 historical scan presentation", () => {
    const scan = {
      scan_id: "scan-test",
      requested_at_utc: "2026-11-29T19:54:04Z",
      interface_id: "adapter-test",
      source: "MANUAL",
      status: "COMPLETED",
      duration_ms: 4140.00000001397,
    } as const;

    const adapter = {
      interface_id: "adapter-test",
      description: "Intel(R) Wi-Fi 6 AX203",
      state: "CONNECTED",
      radio_enabled: true,
    };

    it("formats durations without changing their original precision", () => {
      expect(formatDurationMs(4140.00000001397)).toBe("4.140,00");

      expect(formatDurationMs(3531.999999992433)).toBe("3.532,00");

      expect(formatDurationMs(3625)).toBe("3.625,00");

      expect(formatDurationMs(0)).toBe("0,00");

      expect(formatDurationMs(null)).toBe("—");

      expect(formatDurationMs(undefined)).toBe("—");

      expect(formatDurationMs(NaN)).toBe("—");

      expect(formatDurationMs(Infinity)).toBe("—");

      expect(formatDurationMs(-1)).toBe("—");
    });

    it("resolves the adapter name using its identifier", () => {
      const rows = historicalScanRows([scan], [adapter]);

      expect(rows[0]).toMatchObject({
        adapter: "Intel(R) Wi-Fi 6 AX203",
        duration: "4.140,00",
      });

      expect(scan.duration_ms).toBe(4140.00000001397);
    });

    it("preserves the identifier when the adapter is unavailable", () => {
      expect(historicalScanRows([scan], [])[0].adapter).toBe("adapter-test");

      expect(
        historicalScanRows(
          [scan],
          [
            {
              ...adapter,
              interface_id: "another-adapter",
            },
          ],
        )[0].adapter,
      ).toBe("adapter-test");
    });

    it("renders adapter names and formatted durations in administrative history", async () => {
      const wifiInterfaces = vi.fn().mockResolvedValue([adapter]);

      bridge({
        wifiInterfaces,
        uiAnalyses: vi.fn().mockResolvedValue(emptyPage),
        uiScans: vi.fn().mockResolvedValue({
          ...emptyPage,
          items: [scan],
          total: 1,
        }),
      });

      render(
        <HistoryPage
          administrative={true}
          refreshSeconds={120}
          openNetwork={vi.fn()}
          openScan={vi.fn()}
        />,
      );

      fireEvent.click(
        screen.getByRole("button", {
          name: /^Varreduras$/,
        }),
      );

      expect(await screen.findByText("Intel(R) Wi-Fi 6 AX203")).toBeTruthy();

      expect(screen.getByText("4.140,00")).toBeTruthy();

      expect(wifiInterfaces).toHaveBeenCalled();
    });

    it("does not query or expose technical adapters in public history", async () => {
      const wifiInterfaces = vi.fn().mockResolvedValue([adapter]);

      bridge({
        wifiInterfaces,
        uiAnalyses: vi.fn().mockResolvedValue(emptyPage),
        uiScans: vi.fn().mockResolvedValue({
          ...emptyPage,
          items: [scan],
          total: 1,
        }),
      });

      render(
        <HistoryPage
          administrative={false}
          refreshSeconds={120}
          openNetwork={vi.fn()}
          openScan={vi.fn()}
        />,
      );

      fireEvent.click(
        screen.getByRole("button", {
          name: /^Varreduras$/,
        }),
      );

      await screen.findByRole("button", {
        name: "Mais ações: Ver observações",
      });

      expect(wifiInterfaces).not.toHaveBeenCalled();

      expect(screen.queryByText("Intel(R) Wi-Fi 6 AX203")).toBeNull();

      expect(screen.queryByText("adapter-test")).toBeNull();

      expect(screen.queryByText("4.140,00")).toBeNull();
    });
  });
});
