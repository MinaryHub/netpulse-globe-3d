"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Cable,
  ChevronLeft,
  ChevronRight,
  Layers,
  ListOrdered,
  Sliders,
} from "lucide-react";
import { COUNTRY_BY_CODE, COUNTRY_HUBS } from "@/lib/network/countries";
import { SCENARIO_META, STATUS_META, TRAFFIC_CLASS_META } from "@/lib/network/i18n";
import { formatTbps } from "@/lib/network/simulation";
import type {
  GlobalNetworkSnapshot,
  Language,
  LayerVisibility,
  ScenarioId,
  TrafficFilter,
} from "@/lib/network/types";

interface ControlDockProps {
  snapshot: GlobalNetworkSnapshot;
  scenario: ScenarioId;
  trafficFilter: TrafficFilter;
  minBandwidthTbps: number;
  layers: LayerVisibility;
  lang: Language;
  selectedCountryCode: string | null;
  selectedCorridorId: string | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onChangeScenario: (s: ScenarioId) => void;
  onChangeTrafficFilter: (f: TrafficFilter) => void;
  onChangeMinBandwidth: (bw: number) => void;
  onToggleLayer: (key: keyof LayerVisibility) => void;
  onSelectCountry: (code: string) => void;
  onSelectCorridor: (id: string) => void;
}

const SCENARIO_LIST: ScenarioId[] = [
  "normal",
  "red_sea_cut",
  "transpacific_cut",
  "global_surge",
];

const FILTER_LIST: TrafficFilter[] = ["all", "video", "cloud", "ai", "realtime"];

export function ControlDock({
  snapshot,
  scenario,
  trafficFilter,
  minBandwidthTbps,
  layers,
  lang,
  selectedCountryCode,
  selectedCorridorId,
  collapsed,
  onToggleCollapse,
  onChangeScenario,
  onChangeTrafficFilter,
  onChangeMinBandwidth,
  onToggleLayer,
  onSelectCountry,
  onSelectCorridor,
}: ControlDockProps) {
  const [tab, setTab] = useState<"controls" | "rankings">("controls");
  const [rankMode, setRankMode] = useState<"corridors" | "countries">("corridors");

  const topCorridors = useMemo(() => {
    return [...snapshot.corridors]
      .sort((a, b) => b.filteredTbps - a.filteredTbps)
      .slice(0, 12);
  }, [snapshot.corridors]);

  const topCountries = useMemo(() => {
    return [...COUNTRY_HUBS]
      .map((hub) => ({ hub, st: snapshot.countryStats.get(hub.code)! }))
      .filter((x) => Boolean(x.st))
      .sort((a, b) => b.st.totalTbps - a.st.totalTbps)
      .slice(0, 12);
  }, [snapshot.countryStats]);

  const maxCorridorBw = topCorridors[0]?.filteredTbps || 1;
  const maxCountryBw = topCountries[0]?.st.totalTbps || 1;
  const activeScenarioMeta = SCENARIO_META[scenario];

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
        <span>{lang === "ko" ? "제어 · 순위" : "Controls"}</span>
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
            aria-selected={tab === "controls"}
            className={`dock-tab ${tab === "controls" ? "is-active" : ""}`}
            onClick={() => setTab("controls")}
          >
            <Sliders size={13} />
            <span>{lang === "ko" ? "제어 · 시나리오" : "Controls"}</span>
          </button>
          <button
            id="dock-tab-rankings"
            type="button"
            role="tab"
            aria-selected={tab === "rankings"}
            className={`dock-tab ${tab === "rankings" ? "is-active" : ""}`}
            onClick={() => setTab("rankings")}
          >
            <ListOrdered size={13} />
            <span>{lang === "ko" ? "Top 순위" : "Rankings"}</span>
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

      {tab === "controls" ? (
        <div className="dock-body">
          {/* Scenario Simulation */}
          <section className="dock-section">
            <h2 className="section-heading">
              <AlertTriangle size={12} />
              <span>
                {lang === "ko" ? "백본 장애 · 트래픽 시나리오" : "Backbone Scenarios"}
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
                    className={`scenario-card ${active ? "is-active" : ""} sev-${meta.severity}`}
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
              <span>{lang === "ko" ? "트래픽 유형 필터" : "Traffic Class Filter"}</span>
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

          {/* Min Bandwidth Threshold */}
          <section className="dock-section">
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
          </section>

          {/* 3D Layers */}
          <section className="dock-section">
            <h2 className="section-heading">
              <Layers size={12} />
              <span>{lang === "ko" ? "3D 시각화 레이어" : "3D Globe Layers"}</span>
            </h2>
            <div className="layer-toggle-list">
              {(
                [
                  {
                    key: "arcs",
                    id: "layer-arcs-toggle",
                    ko: "3D 트래픽 아크 · 패킷",
                    en: "3D Traffic Arcs & Packets",
                  },
                  {
                    key: "pillars",
                    id: "layer-pillars-toggle",
                    ko: "국가 총량 3D 볼륨 기둥",
                    en: "Country Volume Pillars",
                  },
                  {
                    key: "cables",
                    id: "layer-cables-toggle",
                    ko: "실제 해저 광케이블 (735)",
                    en: "Submarine Fiber Cables (735)",
                    icon: true,
                  },
                  {
                    key: "heatmap",
                    id: "layer-heatmap-toggle",
                    ko: "국가 표면 트래픽 히트맵",
                    en: "Country Surface Heatmap",
                  },
                  {
                    key: "dayNight",
                    id: "layer-daynight-toggle",
                    ko: "실시간 태양 주·야간 경계",
                    en: "Solar Day / Night Shading",
                  },
                  {
                    key: "bloom",
                    id: "layer-bloom-toggle",
                    ko: "시네마틱 글로우 (Bloom)",
                    en: "Cinematic Glow (Bloom)",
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
                      {"icon" in item && item.icon ? <Cable size={13} /> : null}
                      {lang === "ko" ? item.ko : item.en}
                    </span>
                    <span className="toggle-switch">
                      <span className="toggle-knob" />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        <div className="dock-body">
          <div className="rank-subtabs">
            <button
              id="rank-tab-corridors"
              type="button"
              className={`rank-subtab ${rankMode === "corridors" ? "is-active" : ""}`}
              onClick={() => setRankMode("corridors")}
            >
              {lang === "ko" ? "국가 간 백본 Top 12" : "Top 12 Corridors"}
            </button>
            <button
              id="rank-tab-countries"
              type="button"
              className={`rank-subtab ${rankMode === "countries" ? "is-active" : ""}`}
              onClick={() => setRankMode("countries")}
            >
              {lang === "ko" ? "거점 국가 Top 12" : "Top 12 Hubs"}
            </button>
          </div>

          {rankMode === "corridors" ? (
            <div className="rank-list">
              {topCorridors.map((cor, idx) => {
                const a = COUNTRY_BY_CODE.get(cor.from);
                const b = COUNTRY_BY_CODE.get(cor.to);
                if (!a || !b) return null;
                const stMeta = STATUS_META[cor.status];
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
                        {a.flag} {lang === "ko" ? a.nameKo.replace("대한민국", "한국") : a.code}
                        <span className="rank-arrow">↔</span>
                        {b.flag} {lang === "ko" ? b.nameKo.replace("대한민국", "한국") : b.code}
                      </span>
                      <span className="rank-val mono">{formatTbps(cor.filteredTbps)}</span>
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
                      <span>{Math.round(cor.utilizationPct)}% load</span>
                      <span>{cor.status === "severed" ? (lang === "ko" ? "단선" : "CUT") : `${cor.rttMs} ms`}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rank-list">
              {topCountries.map(({ hub, st }, idx) => {
                const stMeta = STATUS_META[st.status];
                const pct = Math.max(4, (st.totalTbps / maxCountryBw) * 100);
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
                        {hub.flag} {lang === "ko" ? hub.nameKo : hub.nameEn}
                      </span>
                      <span className="rank-val mono">{formatTbps(st.totalTbps)}</span>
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
                      <span>{st.globalSharePct.toFixed(1)}% share</span>
                      <span>{st.activePeers} peers</span>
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
