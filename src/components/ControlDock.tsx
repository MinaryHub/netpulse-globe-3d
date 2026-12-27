"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Cable,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  FlaskConical,
  Layers,
  ListOrdered,
  Play,
  Radar,
  RotateCcw,
  Satellite,
  ShieldCheck,
  Sliders,
  Zap,
} from "lucide-react";
import { CITY_BY_CODE, CITY_HUBS } from "@/lib/network/countries";
import {
  ISOCHRONE_BAND_META,
  SCENARIO_META,
  STATUS_META,
  TRAFFIC_CLASS_META,
} from "@/lib/network/i18n";
import { HYPERSCALER_META, STORY_TOURS } from "@/lib/network/metadata";
import { formatTbps } from "@/lib/network/simulation";
import type {
  GlobalNetworkSnapshot,
  IsochroneBand,
  IsochroneMapResult,
  Language,
  LayerVisibility,
  ProviderFilter,
  ScenarioId,
  ScopeFilter,
  TrafficFilter,
  TracerouteResult,
} from "@/lib/network/types";

export type DockTabId = "controls" | "lab" | "rankings";

interface ControlDockProps {
  snapshot: GlobalNetworkSnapshot;
  scenario: ScenarioId;
  trafficFilter: TrafficFilter;
  scopeFilter: ScopeFilter;
  providerFilter: ProviderFilter;
  minBandwidthTbps: number;
  layers: LayerVisibility;
  lang: Language;
  activeTab: DockTabId;
  selectedCountryCode: string | null;
  selectedCorridorId: string | null;
  customCutCount: number;
  ddosTargetCode: string;
  anycastMitigation: boolean;
  traceSource: string;
  traceDest: string;
  traceActive: boolean;
  tracerouteResult: TracerouteResult | null;
  isochroneEnabled: boolean;
  isochroneOrigin: string;
  isochroneMap: IsochroneMapResult | null;
  activeTourId: string | null;
  collapsed: boolean;
  onChangeTab: (tab: DockTabId) => void;
  onToggleCollapse: () => void;
  onChangeScenario: (s: ScenarioId) => void;
  onChangeTrafficFilter: (f: TrafficFilter) => void;
  onChangeScopeFilter: (s: ScopeFilter) => void;
  onChangeProviderFilter: (p: ProviderFilter) => void;
  onChangeMinBandwidth: (bw: number) => void;
  onToggleLayer: (key: keyof LayerVisibility) => void;
  onClearCustomCuts: () => void;
  onChangeDdosTarget: (code: string) => void;
  onToggleAnycast: () => void;
  onChangeTraceSource: (code: string) => void;
  onChangeTraceDest: (code: string) => void;
  onSwapTraceEndpoints: () => void;
  onLaunchTraceRace: (src?: string, dst?: string) => void;
  onClearTrace: () => void;
  onToggleIsochrone: () => void;
  onChangeIsochroneOrigin: (code: string) => void;
  onStartTour: (tourId: string) => void;
  onSelectCountry: (code: string) => void;
  onSelectCorridor: (id: string) => void;
}

const SCENARIO_LIST: ScenarioId[] = [
  "normal",
  "red_sea_cut",
  "transpacific_cut",
  "global_surge",
  "ddos_attack",
];

const FILTER_LIST: TrafficFilter[] = ["all", "video", "cloud", "ai", "realtime"];
const SCOPE_LIST: ScopeFilter[] = ["all", "international", "domestic"];
const PROVIDER_LIST: ProviderFilter[] = [
  "all",
  "google",
  "meta",
  "microsoft",
  "aws",
];
const ISO_BANDS: IsochroneBand[] = [
  "ultra",
  "regional",
  "intercontinental",
  "remote",
];

export function ControlDock({
  snapshot,
  scenario,
  trafficFilter,
  scopeFilter,
  providerFilter,
  minBandwidthTbps,
  layers,
  lang,
  activeTab,
  selectedCountryCode,
  selectedCorridorId,
  customCutCount,
  ddosTargetCode,
  anycastMitigation,
  traceSource,
  traceDest,
  traceActive,
  tracerouteResult,
  isochroneEnabled,
  isochroneOrigin,
  isochroneMap,
  activeTourId,
  collapsed,
  onChangeTab,
  onToggleCollapse,
  onChangeScenario,
  onChangeTrafficFilter,
  onChangeScopeFilter,
  onChangeProviderFilter,
  onChangeMinBandwidth,
  onToggleLayer,
  onClearCustomCuts,
  onChangeDdosTarget,
  onToggleAnycast,
  onChangeTraceSource,
  onChangeTraceDest,
  onSwapTraceEndpoints,
  onLaunchTraceRace,
  onClearTrace,
  onToggleIsochrone,
  onChangeIsochroneOrigin,
  onStartTour,
  onSelectCountry,
  onSelectCorridor,
}: ControlDockProps) {
  const [rankMode, setRankMode] = useState<"corridors" | "cities" | "countries">(
    "corridors"
  );
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);

  const activeAdvancedFilterCount =
    (scopeFilter !== "all" ? 1 : 0) +
    (providerFilter !== "all" ? 1 : 0) +
    (minBandwidthTbps > 0 ? 1 : 0);

  const enabledLayerCount = useMemo(
    () => Object.values(layers).filter(Boolean).length,
    [layers]
  );

  const sortedCityOptions = useMemo(() => {
    return [...CITY_HUBS].sort((a, b) =>
      (lang === "ko" ? a.cityKo : a.cityEn).localeCompare(
        lang === "ko" ? b.cityKo : b.cityEn
      )
    );
  }, [lang]);

  const topCorridors = useMemo(() => {
    return [...snapshot.corridors]
      .filter(
        (c) =>
          c.isEraActive &&
          c.passesProviderFilter &&
          (scopeFilter === "all" || c.scope === scopeFilter)
      )
      .sort((a, b) => b.filteredTbps - a.filteredTbps)
      .slice(0, 15);
  }, [snapshot.corridors, scopeFilter]);

  const topCities = useMemo(() => {
    return [...CITY_HUBS]
      .map((hub) => ({ hub, st: snapshot.cityStats.get(hub.code)! }))
      .filter((x) => Boolean(x.st) && x.st.filteredTbps > 0)
      .sort((a, b) => b.st.filteredTbps - a.st.filteredTbps)
      .slice(0, 15);
  }, [snapshot.cityStats]);

  const topCountries = useMemo(() => {
    return snapshot.countryTotals.filter((c) => c.filteredTbps > 0).slice(0, 15);
  }, [snapshot.countryTotals]);

  const maxCorridorBw = topCorridors[0]?.filteredTbps || 1;
  const maxCityBw = topCities[0]?.st.filteredTbps || 1;
  const maxCountryBw = topCountries[0]?.filteredTbps || 1;
  const activeScenarioMeta = SCENARIO_META[scenario];

  const fastestTraceRtt = useMemo(() => {
    if (!tracerouteResult || tracerouteResult.paths.length === 0) return 0;
    return Math.min(...tracerouteResult.paths.map((p) => p.totalRttMs));
  }, [tracerouteResult]);

  if (collapsed) {
    return (
      <button
        id="expand-controls-btn"
        type="button"
        className="dock-collapsed-handle dock-left"
        onClick={onToggleCollapse}
        aria-label="Open controls panel"
      >
        <Sliders size={15} />
        <span>{lang === "ko" ? "제어 · 분석랩 · 순위" : "Controls & Lab"}</span>
        <ChevronRight size={14} />
      </button>
    );
  }

  return (
    <aside className="side-dock dock-left" id="control-dock">
      <div className="dock-header">
        <div className="dock-tabs" role="tablist">
          <button
            id="dock-tab-controls"
            type="button"
            role="tab"
            aria-selected={activeTab === "controls"}
            className={`dock-tab ${activeTab === "controls" ? "is-active" : ""}`}
            onClick={() => onChangeTab("controls")}
          >
            <Sliders size={12} />
            <span>{lang === "ko" ? "제어" : "Control"}</span>
          </button>
          <button
            id="dock-tab-lab"
            type="button"
            role="tab"
            aria-selected={activeTab === "lab"}
            className={`dock-tab ${activeTab === "lab" ? "is-active" : ""}`}
            onClick={() => onChangeTab("lab")}
          >
            <FlaskConical size={12} />
            <span>{lang === "ko" ? "분석랩" : "Lab"}</span>
          </button>
          <button
            id="dock-tab-rankings"
            type="button"
            role="tab"
            aria-selected={activeTab === "rankings"}
            className={`dock-tab ${activeTab === "rankings" ? "is-active" : ""}`}
            onClick={() => onChangeTab("rankings")}
          >
            <ListOrdered size={12} />
            <span>{lang === "ko" ? "순위" : "Ranks"}</span>
          </button>
        </div>
        <button
          id="collapse-controls-btn"
          type="button"
          className="icon-btn"
          onClick={onToggleCollapse}
          aria-label="Collapse controls panel"
        >
          <ChevronLeft size={16} />
        </button>
      </div>

      {customCutCount > 0 && (
        <div className="chaos-banner chaos-banner-top" id="chaos-active-banner">
          <div className="chaos-banner-text">
            <AlertTriangle size={13} className="accent-coral" />
            <span>
              {lang === "ko"
                ? `수동 단선 ${customCutCount}개 적용 중`
                : `${customCutCount} Manual Cut(s) Active`}
            </span>
          </div>
          <button
            id="chaos-reset-all-btn"
            type="button"
            className="mini-action-btn"
            onClick={onClearCustomCuts}
          >
            <RotateCcw size={11} />
            <span>{lang === "ko" ? "복구" : "Restore"}</span>
          </button>
        </div>
      )}

      {activeTab === "controls" && (
        <div className="dock-body">

          {/* Scenario Simulation */}
          <section className="dock-section">
            <h2 className="section-heading">
              <AlertTriangle size={12} />
              <span>
                {lang === "ko" ? "백본 장애 · 위협 시나리오" : "Backbone Scenarios"}
              </span>
            </h2>
            <div className="scenario-grid">
              {SCENARIO_LIST.map((sid) => {
                const meta = SCENARIO_META[sid];
                const active = scenario === sid;
                return (
                  <button
                    key={sid}
                    id={meta.btnId}
                    type="button"
                    className={`scenario-card ${active ? "is-active" : ""} sev-${meta.severity} ${
                      sid === "ddos_attack" ? "span-2" : ""
                    }`}
                    onClick={() => onChangeScenario(sid)}
                  >
                    <div className="scenario-card-title">
                      <span>{lang === "ko" ? meta.labelKo : meta.labelEn}</span>
                      {active && <span className="scenario-dot" />}
                    </div>
                    <div className="scenario-card-desc">
                      {lang === "ko" ? meta.descKo : meta.descEn}
                    </div>
                  </button>
                );
              })}
            </div>

            {scenario === "ddos_attack" && (
              <div className="ddos-control-box" id="ddos-control-panel">
                <div className="ddos-row">
                  <label htmlFor="ddos-target-select" className="ddos-label">
                    {lang === "ko" ? "공격 타깃 도시" : "Attack Target"}
                  </label>
                  <select
                    id="ddos-target-select"
                    className="compact-select"
                    value={ddosTargetCode}
                    onChange={(e) => onChangeDdosTarget(e.target.value)}
                  >
                    {sortedCityOptions.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {lang === "ko" ? c.cityKo : c.cityEn} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  id="anycast-scrubbing-toggle"
                  type="button"
                  role="switch"
                  aria-checked={anycastMitigation}
                  className={`anycast-btn ${anycastMitigation ? "is-on" : ""}`}
                  onClick={onToggleAnycast}
                >
                  <span className="anycast-btn-left">
                    <ShieldCheck size={14} />
                    <span>
                      {lang === "ko"
                        ? "분산 방어 (Anycast)"
                        : "Anycast Shield"}
                    </span>
                  </span>
                  <span className="mono anycast-state">
                    {anycastMitigation ? "ON" : "OFF"}
                  </span>
                </button>
                {anycastMitigation && snapshot.scrubbedGlobalTbps > 0 && (
                  <div className="ddos-scrub-readout mono">
                    {lang === "ko" ? "전방 16개 거점 흡수 차단량:" : "Mitigated Upstream:"}{" "}
                    <strong className="accent-emerald">
                      {formatTbps(snapshot.scrubbedGlobalTbps)}
                    </strong>
                  </div>
                )}
              </div>
            )}

            {activeScenarioMeta.alertKo && (
              <div
                className={`scenario-alert sev-${activeScenarioMeta.severity}`}
                role="status"
                id="scenario-impact-banner"
              >
                <AlertTriangle size={14} className="alert-icon" />
                <p>
                  {lang === "ko"
                    ? activeScenarioMeta.alertKo
                    : activeScenarioMeta.alertEn}
                </p>
              </div>
            )}
          </section>

          {/* Traffic Class Filter */}
          <section className="dock-section">
            <h2 className="section-heading">
              <span>{lang === "ko" ? "트래픽 유형" : "Traffic Class"}</span>
            </h2>
            <div className="filter-pills">
              {FILTER_LIST.map((f) => {
                const active = trafficFilter === f;
                const dotColor =
                  f === "all" ? "#e2e8f0" : TRAFFIC_CLASS_META[f].color;
                return (
                  <button
                    key={f}
                    id={`filter-class-${f}`}
                    type="button"
                    className={`filter-pill ${active ? "is-active" : ""}`}
                    onClick={() => onChangeTrafficFilter(f)}
                  >
                    <span
                      className="pill-color-dot"
                      style={{ backgroundColor: dotColor }}
                    />
                    <span>
                      {f === "all"
                        ? lang === "ko"
                          ? "전체"
                          : "All"
                        : lang === "ko"
                          ? TRAFFIC_CLASS_META[f].labelKo
                          : TRAFFIC_CLASS_META[f].labelEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Accordion 1: Advanced Filters (Scope, Hyperscaler, Min Bandwidth) */}
          <section className="dock-section dock-accordion">
            <button
              id="accordion-advanced-filters"
              type="button"
              className="dock-accordion-btn"
              aria-expanded={advancedFiltersOpen}
              onClick={() => setAdvancedFiltersOpen((v) => !v)}
            >
              <span className="dock-accordion-title">
                <Sliders size={12} />
                <span>{lang === "ko" ? "세부 필터" : "Advanced Filters"}</span>
                {activeAdvancedFilterCount > 0 && (
                  <span className="dock-accordion-badge mono">
                    {activeAdvancedFilterCount}
                  </span>
                )}
              </span>
              <ChevronDown
                size={14}
                className={`dock-accordion-chevron ${advancedFiltersOpen ? "is-open" : ""}`}
              />
            </button>

            {advancedFiltersOpen && (
              <div className="dock-accordion-body">
                {/* Corridor Scope Filter */}
                <div className="dock-sub-block">
                  <h3 className="section-heading">
                    <span>{lang === "ko" ? "노선 범위" : "Corridor Scope"}</span>
                  </h3>
                  <div className="filter-pills">
                    {SCOPE_LIST.map((s) => {
                      const active = scopeFilter === s;
                      const label =
                        s === "all"
                          ? lang === "ko"
                            ? "전체 (150)"
                            : "All (150)"
                          : s === "international"
                            ? lang === "ko"
                              ? "국제 해저·장거리"
                              : "International"
                            : lang === "ko"
                              ? "국내 도시간"
                              : "Domestic";
                      return (
                        <button
                          key={s}
                          id={`scope-filter-${s}`}
                          type="button"
                          className={`filter-pill ${active ? "is-active" : ""}`}
                          onClick={() => onChangeScopeFilter(s)}
                        >
                          {s !== "all" && (
                            <span
                              className="pill-color-dot"
                              style={{
                                backgroundColor:
                                  s === "domestic" ? "#14b8a6" : "#0ea5e9",
                              }}
                            />
                          )}
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Hyperscaler Cloud & Subsea Consortium Filter */}
                <div className="dock-sub-block">
                  <h3 className="section-heading">
                    <span>
                      {lang === "ko"
                        ? "빅테크 · 클라우드 해저망"
                        : "Hyperscaler Subsea Mesh"}
                    </span>
                  </h3>
                  <div className="filter-pills">
                    {PROVIDER_LIST.map((p) => {
                      const active = providerFilter === p;
                      const dotColor =
                        p === "all" ? "#e2e8f0" : HYPERSCALER_META[p].color;
                      const label =
                        p === "all"
                          ? lang === "ko"
                            ? "전체 사업자"
                            : "All Owners"
                          : HYPERSCALER_META[p].short;
                      return (
                        <button
                          key={p}
                          id={`provider-filter-${p}`}
                          type="button"
                          className={`filter-pill ${active ? "is-active" : ""}`}
                          onClick={() => onChangeProviderFilter(p)}
                        >
                          <span
                            className="pill-color-dot"
                            style={{ backgroundColor: dotColor }}
                          />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Min Bandwidth Threshold */}
                <div className="dock-sub-block">
                  <div className="slider-label-row">
                    <label htmlFor="min-bw-slider" className="section-heading">
                      {lang === "ko" ? "최소 표시 대역폭" : "Min Corridor Volume"}
                    </label>
                    <span className="mono slider-readout">
                      {minBandwidthTbps === 0
                        ? lang === "ko"
                          ? "전체"
                          : "All"
                        : `${minBandwidthTbps} Tbps+`}
                    </span>
                  </div>
                  <input
                    id="min-bw-slider"
                    type="range"
                    className="range-input"
                    min={0}
                    max={60}
                    step={2}
                    value={minBandwidthTbps}
                    onChange={(e) => onChangeMinBandwidth(Number(e.target.value))}
                  />
                </div>
              </div>
            )}
          </section>

          {/* Accordion 2: 3D Globe Layers */}
          <section className="dock-section dock-accordion">
            <button
              id="accordion-layers"
              type="button"
              className="dock-accordion-btn"
              aria-expanded={layersOpen}
              onClick={() => setLayersOpen((v) => !v)}
            >
              <span className="dock-accordion-title">
                <Layers size={12} />
                <span>{lang === "ko" ? "3D 표시 레이어" : "3D Globe Layers"}</span>
                <span className="dock-accordion-badge is-subtle mono">
                  {enabledLayerCount}/8
                </span>
              </span>
              <ChevronDown
                size={14}
                className={`dock-accordion-chevron ${layersOpen ? "is-open" : ""}`}
              />
            </button>

            {layersOpen && (
              <div className="dock-accordion-body">
                <div className="layer-toggle-list">
                  {(
                    [
                      {
                        key: "arcs",
                        id: "layer-arcs-toggle",
                        ko: "트래픽 연결선 · 패킷",
                        en: "Traffic Arcs & Packets",
                      },
                      {
                        key: "pillars",
                        id: "layer-pillars-toggle",
                        ko: "도시 총량 기둥",
                        en: "City Volume Pillars",
                      },
                      {
                        key: "cables",
                        id: "layer-cables-toggle",
                        ko: "해저 광케이블 (735)",
                        en: "Submarine Cables (735)",
                        icon: "cable",
                      },
                      {
                        key: "leo",
                        id: "layer-leo-toggle",
                        ko: "저궤도 위성망 (48기)",
                        en: "LEO Satellite Mesh (48)",
                        icon: "leo",
                      },
                      {
                        key: "heatmap",
                        id: "layer-heatmap-toggle",
                        ko: "국가/등시선 히트맵",
                        en: "Surface Heatmap",
                      },
                      {
                        key: "dayNight",
                        id: "layer-daynight-toggle",
                        ko: "태양 주·야간 경계",
                        en: "Solar Day / Night",
                      },
                      {
                        key: "bloom",
                        id: "layer-bloom-toggle",
                        ko: "발광 효과 (Bloom)",
                        en: "Glow Effect (Bloom)",
                      },
                      {
                        key: "autoRotate",
                        id: "layer-autorotate-toggle",
                        ko: "지구본 자동 회전",
                        en: "Auto-Rotate Globe",
                      },
                    ] as const
                  ).map((item) => {
                    const checked = layers[item.key];
                    return (
                      <button
                        key={item.key}
                        id={item.id}
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        className={`layer-row ${checked ? "is-on" : ""}`}
                        onClick={() => onToggleLayer(item.key)}
                      >
                        <span className="layer-row-label">
                          {"icon" in item && item.icon === "cable" ? (
                            <Cable size={13} />
                          ) : "icon" in item && item.icon === "leo" ? (
                            <Satellite size={13} />
                          ) : null}
                          {lang === "ko" ? item.ko : item.en}
                        </span>
                        <span className="toggle-switch">
                          <span className="toggle-knob" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === "lab" && (
        <div className="dock-body">
          {/* F1: 3D Multi-Hop Virtual Traceroute & Packet Race */}
          <section className="dock-section lab-card">
            <div className="lab-card-header">
              <h2 className="section-heading">
                <Compass size={13} className="accent-cyan" />
                <span>
                  {lang === "ko"
                    ? "3D 경로 추적 · 패킷 레이스"
                    : "3D Traceroute & Packet Race"}
                </span>
              </h2>
              {traceActive && (
                <button
                  id="trace-clear-btn"
                  type="button"
                  className="mini-action-btn"
                  onClick={onClearTrace}
                >
                  {lang === "ko" ? "해제" : "Clear"}
                </button>
              )}
            </div>

            <div className="trace-selector-row">
              <select
                id="trace-source-select"
                className="compact-select"
                value={traceSource}
                onChange={(e) => onChangeTraceSource(e.target.value)}
                aria-label="Source city"
              >
                {sortedCityOptions.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {lang === "ko" ? c.cityKo : c.code}
                  </option>
                ))}
              </select>

              <button
                id="trace-swap-btn"
                type="button"
                className="icon-btn"
                onClick={onSwapTraceEndpoints}
                title={lang === "ko" ? "출발·도착 교체" : "Swap endpoints"}
              >
                <ArrowLeftRight size={13} />
              </button>

              <select
                id="trace-dest-select"
                className="compact-select"
                value={traceDest}
                onChange={(e) => onChangeTraceDest(e.target.value)}
                aria-label="Destination city"
              >
                {sortedCityOptions.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {lang === "ko" ? c.cityKo : c.code}
                  </option>
                ))}
              </select>
            </div>

            <div className="trace-presets">
              {(
                [
                  ["SEL", "LON", "서울→런던"],
                  ["SEL", "SAO", "서울→상파울루"],
                  ["TYO", "FRA", "도쿄→독일"],
                  ["MRS", "SIN", "마르세유→SG"],
                ] as const
              ).map(([s, d, labelKo]) => (
                <button
                  key={`${s}-${d}`}
                  type="button"
                  className="preset-chip"
                  onClick={() => onLaunchTraceRace(s, d)}
                >
                  {lang === "ko" ? labelKo : `${s}→${d}`}
                </button>
              ))}
            </div>

            <button
              id="launch-packet-race-btn"
              type="button"
              className="primary-glow-btn"
              onClick={() => onLaunchTraceRace()}
            >
              <Zap size={13} />
              <span>
                {traceActive
                  ? lang === "ko"
                    ? "광속 패킷 레이스 재발사"
                    : "Re-launch Photon Race"
                  : lang === "ko"
                    ? "경로 추적 & 패킷 레이스 시작"
                    : "Launch 3D Traceroute Race"}
              </span>
            </button>

            {tracerouteResult && (
              <div className="trace-results-list" id="traceroute-results">
                {tracerouteResult.paths.map((p) => {
                  const isFastest = p.totalRttMs === fastestTraceRtt;
                  return (
                    <div key={p.kind} className="trace-path-card">
                      <div className="trace-path-top">
                        <span className="trace-path-title">
                          <span
                            className="pill-color-dot"
                            style={{ backgroundColor: p.color }}
                          />
                          {lang === "ko" ? p.labelKo : p.labelEn}
                        </span>
                        <span className="mono trace-rtt" style={{ color: p.color }}>
                          {p.totalRttMs} ms
                          {isFastest && (
                            <span className="fastest-pill">
                              {lang === "ko" ? "최단" : "WIN"}
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="trace-hops mono">
                        {p.isOrbital
                          ? lang === "ko"
                            ? `${tracerouteResult.sourceCode} ⇢ 550km 위성 레이저 ⇢ ${tracerouteResult.destCode}`
                            : `${tracerouteResult.sourceCode} ⇢ 550km LEO Laser ⇢ ${tracerouteResult.destCode}`
                          : p.cityCodes.join(" → ")}
                      </div>
                      <div className="trace-meta mono">
                        <span>{p.totalDistanceKm.toLocaleString()} km</span>
                        <span>
                          {p.isOrbital
                            ? lang === "ko"
                              ? "우주 광속 직결"
                              : "Vacuum laser speed"
                            : lang === "ko"
                              ? `최대 혼잡 ${p.bottleneckUtilPct}%`
                              : `Peak ${p.bottleneckUtilPct}% load`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Ping Isochrone Reachability Radar */}
          <section className="dock-section lab-card">
            <div className="lab-card-header">
              <h2 className="section-heading">
                <Radar size={13} className="accent-emerald" />
                <span>
                  {lang === "ko"
                    ? "지연시간 등시선 레이더"
                    : "Ping Isochrone Radar"}
                </span>
              </h2>
              <button
                id="isochrone-toggle-btn"
                type="button"
                role="switch"
                aria-checked={isochroneEnabled}
                className={`mini-toggle-pill ${isochroneEnabled ? "is-on" : ""}`}
                onClick={onToggleIsochrone}
              >
                {isochroneEnabled ? "ON" : "OFF"}
              </button>
            </div>

            <div className="ddos-row">
              <label htmlFor="isochrone-origin-select" className="ddos-label">
                {lang === "ko" ? "출발 기준 도시" : "Origin Hub"}
              </label>
              <select
                id="isochrone-origin-select"
                className="compact-select"
                value={isochroneOrigin}
                onChange={(e) => onChangeIsochroneOrigin(e.target.value)}
              >
                {sortedCityOptions.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {lang === "ko" ? c.cityKo : c.cityEn} ({c.code})
                  </option>
                ))}
              </select>
            </div>

            {isochroneMap && (
              <div className="isochrone-bands" id="isochrone-band-summary">
                {ISO_BANDS.map((band) => {
                  const bm = ISOCHRONE_BAND_META[band];
                  const count = isochroneMap.bandCounts[band];
                  return (
                    <div key={band} className="iso-band-row">
                      <span className="mix-name">
                        <span
                          className="pill-color-dot"
                          style={{ backgroundColor: bm.color }}
                        />
                        {lang === "ko" ? bm.labelKo : bm.labelEn}
                        <span className="muted-pct mono">{bm.rangeText}</span>
                      </span>
                      <span className="mono mix-val">
                        {count}
                        {lang === "ko" ? "개 도시" : " hubs"}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Guided Story Briefing Tours */}
          <section className="dock-section lab-card">
            <h2 className="section-heading">
              <Play size={12} className="accent-amber" />
              <span>
                {lang === "ko"
                  ? "가이드 브리핑 투어"
                  : "Guided Story Tours"}
              </span>
            </h2>
            <div className="tour-list">
              {STORY_TOURS.map((tour) => {
                const isRunning = activeTourId === tour.id;
                return (
                  <button
                    key={tour.id}
                    id={`tour-start-${tour.id}`}
                    type="button"
                    className={`tour-item-btn ${isRunning ? "is-active" : ""}`}
                    onClick={() => onStartTour(tour.id)}
                  >
                    <div className="tour-item-title">
                      <span>{lang === "ko" ? tour.titleKo : tour.titleEn}</span>
                      <span className="tour-badge mono">
                        {lang === "ko" ? tour.badgeKo : tour.badgeEn}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {activeTab === "rankings" && (
        <div className="dock-body">
          <div className="rank-subtabs-3">
            <button
              id="rank-tab-corridors"
              type="button"
              className={`rank-subtab ${rankMode === "corridors" ? "is-active" : ""}`}
              onClick={() => setRankMode("corridors")}
            >
              {lang === "ko" ? "도시 간" : "Trunks"}
            </button>
            <button
              id="rank-tab-cities"
              type="button"
              className={`rank-subtab ${rankMode === "cities" ? "is-active" : ""}`}
              onClick={() => setRankMode("cities")}
            >
              {lang === "ko" ? "주요 도시" : "Cities"}
            </button>
            <button
              id="rank-tab-countries"
              type="button"
              className={`rank-subtab ${rankMode === "countries" ? "is-active" : ""}`}
              onClick={() => setRankMode("countries")}
            >
              {lang === "ko" ? "국가 합산" : "Countries"}
            </button>
          </div>

          {rankMode === "corridors" && (
            <div className="rank-list">
              {topCorridors.map((cor, idx) => {
                const a = CITY_BY_CODE.get(cor.from);
                const b = CITY_BY_CODE.get(cor.to);
                if (!a || !b) return null;
                const stMeta = STATUS_META[cor.status];
                const barColor =
                  cor.scope === "domestic" && cor.status === "normal"
                    ? "#14b8a6"
                    : stMeta.color;
                const pct = Math.max(4, (cor.filteredTbps / maxCorridorBw) * 100);
                const isSelected = selectedCorridorId === cor.id;
                return (
                  <button
                    key={cor.id}
                    type="button"
                    className={`rank-item ${isSelected ? "is-selected" : ""}`}
                    onClick={() => onSelectCorridor(cor.id)}
                  >
                    <div className="rank-item-top">
                      <span className="rank-idx mono">{idx + 1}</span>
                      <span className="rank-name">
                        {a.flag} {lang === "ko" ? a.cityKo : a.code}
                        <span className="rank-arrow">↔</span>
                        {b.flag} {lang === "ko" ? b.cityKo : b.code}
                      </span>
                      <span className="rank-val mono">
                        {formatTbps(cor.filteredTbps)}
                      </span>
                    </div>
                    <div className="rank-bar-track">
                      <div
                        className="rank-bar-fill"
                        style={{ width: `${pct}%`, backgroundColor: barColor }}
                      />
                    </div>
                    <div className="rank-item-meta mono">
                      <span>
                        <span
                          className={`scope-mini ${cor.scope === "domestic" ? "is-dom" : "is-intl"}`}
                        >
                          {cor.scope === "domestic"
                            ? lang === "ko"
                              ? "국내"
                              : "DOM"
                            : lang === "ko"
                              ? "국제"
                              : "INTL"}
                        </span>{" "}
                        {Math.round(cor.utilizationPct)}% ·{" "}
                        {lang === "ko"
                          ? `${cor.rfsYear}년 개통`
                          : `Est. ${cor.rfsYear}`}
                      </span>
                      <span>
                        {cor.status === "severed"
                          ? lang === "ko"
                            ? "단선"
                            : "CUT"
                          : `${cor.rttMs} ms`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {rankMode === "cities" && (
            <div className="rank-list">
              {topCities.map(({ hub, st }, idx) => {
                const stMeta = STATUS_META[st.status];
                const pct = Math.max(4, (st.filteredTbps / maxCityBw) * 100);
                const isSelected = selectedCountryCode === hub.code;
                return (
                  <button
                    key={hub.code}
                    type="button"
                    className={`rank-item ${isSelected ? "is-selected" : ""}`}
                    onClick={() => onSelectCountry(hub.code)}
                  >
                    <div className="rank-item-top">
                      <span className="rank-idx mono">{idx + 1}</span>
                      <span className="rank-name">
                        {hub.flag} {lang === "ko" ? hub.cityKo : hub.cityEn}
                        <span className="rank-country-sub">
                          {" "}
                          {lang === "ko" ? hub.countryKo : hub.code}
                        </span>
                      </span>
                      <span className="rank-val mono">
                        {formatTbps(st.filteredTbps)}
                      </span>
                    </div>
                    <div className="rank-bar-track">
                      <div
                        className="rank-bar-fill"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: stMeta.color,
                        }}
                      />
                    </div>
                    <div className="rank-item-meta mono">
                      <span>{st.filteredSharePct.toFixed(1)}% share</span>
                      <span>{st.activePeers} peers</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {rankMode === "countries" && (
            <div className="rank-list">
              {topCountries.map((country, idx) => {
                const stMeta = STATUS_META[country.status];
                const pct = Math.max(4, (country.filteredTbps / maxCountryBw) * 100);
                return (
                  <button
                    key={country.countryCode}
                    type="button"
                    className="rank-item"
                    onClick={() => onSelectCountry(country.topCityCode)}
                  >
                    <div className="rank-item-top">
                      <span className="rank-idx mono">{idx + 1}</span>
                      <span className="rank-name">
                        {country.flag}{" "}
                        {lang === "ko" ? country.countryKo : country.countryEn}
                        <span className="rank-country-sub">
                          {" "}
                          ({country.cityCodes.length})
                        </span>
                      </span>
                      <span className="rank-val mono">
                        {formatTbps(country.filteredTbps)}
                      </span>
                    </div>
                    <div className="rank-bar-track">
                      <div
                        className="rank-bar-fill"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: stMeta.color,
                        }}
                      />
                    </div>
                    <div className="rank-item-meta mono">
                      <span>{country.filteredSharePct.toFixed(1)}% share</span>
                      <span>{country.cityCodes.join(" · ")}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
