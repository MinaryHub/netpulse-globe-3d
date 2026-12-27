"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Cable,
  Cloud,
  Compass,
  Globe,
  Radar,
  Radio,
  Scissors,
  ShieldCheck,
  Timer,
  Wrench,
  X,
} from "lucide-react";
import {
  CITIES_BY_COUNTRY,
  CITY_BY_CODE,
  CITY_HUBS,
} from "@/lib/network/countries";
import { STATUS_META, TRAFFIC_CLASS_META } from "@/lib/network/i18n";
import { getCityCloudMeta, HYPERSCALER_META } from "@/lib/network/metadata";
import { formatTbps } from "@/lib/network/simulation";
import type {
  GlobalNetworkSnapshot,
  Language,
  LiveTelemetryPayload,
  TrafficClass,
} from "@/lib/network/types";

interface TrafficInspectorProps {
  snapshot: GlobalNetworkSnapshot;
  lang: Language;
  selectedCountryCode: string | null;
  selectedCorridorId: string | null;
  highlightedCableName: string | null;
  liveFeedEnabled: boolean;
  liveTelemetry: LiveTelemetryPayload | null;
  onSelectCountry: (code: string | null) => void;
  onSelectCorridor: (corridorId: string | null) => void;
  onToggleChaosCut: (corridorId: string) => void;
  onHighlightCable: (cableName: string | null) => void;
  onTraceFromCity: (code: string) => void;
  onIsochroneFromCity: (code: string) => void;
  onClose: () => void;
}

const CLASSES: TrafficClass[] = ["video", "cloud", "ai", "realtime"];

export function TrafficInspector({
  snapshot,
  lang,
  selectedCountryCode,
  selectedCorridorId,
  highlightedCableName,
  liveFeedEnabled,
  liveTelemetry,
  onSelectCountry,
  onSelectCorridor,
  onToggleChaosCut,
  onHighlightCable,
  onTraceFromCity,
  onIsochroneFromCity,
  onClose,
}: TrafficInspectorProps) {
  const [peerSort, setPeerSort] = useState<"volume" | "rtt" | "util">("volume");

  const selectedCorridor = selectedCorridorId
    ? snapshot.corridorById.get(selectedCorridorId) ?? null
    : null;

  const selectedCity = selectedCountryCode
    ? CITY_BY_CODE.get(selectedCountryCode) ?? null
    : null;

  const cityStats = selectedCity
    ? snapshot.cityStats.get(selectedCity.code) ?? null
    : null;

  const sisterCities = selectedCity
    ? CITIES_BY_COUNTRY.get(selectedCity.countryCode) ?? []
    : [];

  const connectedPeers = useMemo(() => {
    if (!selectedCountryCode) return [];
    const items = snapshot.corridors
      .filter(
        (cor) =>
          cor.isEraActive &&
          (cor.from === selectedCountryCode || cor.to === selectedCountryCode)
      )
      .map((cor) => {
        const isFrom = cor.from === selectedCountryCode;
        const peerCode = isFrom ? cor.to : cor.from;
        const peer = CITY_BY_CODE.get(peerCode)!;
        const txTbps = isFrom ? cor.filteredForwardTbps : cor.filteredReverseTbps;
        const rxTbps = isFrom ? cor.filteredReverseTbps : cor.filteredForwardTbps;
        return { cor, peer, txTbps, rxTbps };
      });

    items.sort((a, b) => {
      if (peerSort === "rtt") {
        if (a.cor.status === "severed") return 1;
        if (b.cor.status === "severed") return -1;
        return b.cor.rttMs - a.cor.rttMs;
      }
      if (peerSort === "util") return b.cor.utilizationPct - a.cor.utilizationPct;
      return b.cor.filteredTbps - a.cor.filteredTbps;
    });
    return items;
  }, [selectedCountryCode, snapshot.corridors, peerSort]);

  // Bilateral City-to-City Corridor Inspection View
  if (selectedCorridor) {
    const hubA = CITY_BY_CODE.get(selectedCorridor.from)!;
    const hubB = CITY_BY_CODE.get(selectedCorridor.to)!;
    const stMeta = STATUS_META[selectedCorridor.status];
    const totalDir = Math.max(
      0.001,
      selectedCorridor.forwardTbps + selectedCorridor.reverseTbps
    );
    const aToBPct = (selectedCorridor.forwardTbps / totalDir) * 100;
    const bToAPct = 100 - aToBPct;

    return (
      <aside className="side-dock dock-right" id="traffic-inspector">
        <div className="dock-header">
          <button
            id="inspector-back-btn"
            type="button"
            className="back-link-btn"
            onClick={() => onSelectCorridor(null)}
          >
            <ArrowLeft size={14} />
            <span>
              {selectedCountryCode
                ? lang === "ko"
                  ? `${CITY_BY_CODE.get(selectedCountryCode)?.cityKo} 상세`
                  : `Back to ${selectedCountryCode}`
                : lang === "ko"
                  ? "글로벌 개요"
                  : "Global Overview"}
            </span>
          </button>
          <button
            id="inspector-close-btn"
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close inspector"
          >
            <X size={16} />
          </button>
        </div>

        <div className="dock-body">
          <div className="corridor-hero">
            <button
              type="button"
              className="endpoint-btn"
              onClick={() => {
                onSelectCorridor(null);
                onSelectCountry(hubA.code);
              }}
            >
              <span className="endpoint-flag">{hubA.flag}</span>
              <span className="endpoint-name">
                {lang === "ko" ? hubA.cityKo : hubA.cityEn}
              </span>
              <span className="endpoint-city">
                {lang === "ko" ? hubA.countryKo : hubA.countryEn} ({hubA.code})
              </span>
            </button>

            <div className="corridor-bridge">
              <ArrowLeftRight size={16} className="accent-cyan" />
              <span
                className="status-badge"
                style={{ color: stMeta.color, backgroundColor: stMeta.bg }}
              >
                {lang === "ko" ? stMeta.labelKo : stMeta.labelEn}
              </span>
              <span
                className={`scope-mini ${selectedCorridor.scope === "domestic" ? "is-dom" : "is-intl"}`}
              >
                {selectedCorridor.scope === "domestic"
                  ? lang === "ko"
                    ? "국내 백본"
                    : "Domestic"
                  : lang === "ko"
                    ? `${selectedCorridor.rfsYear}년 개통`
                    : `Est. ${selectedCorridor.rfsYear}`}
              </span>
            </div>

            <button
              type="button"
              className="endpoint-btn"
              onClick={() => {
                onSelectCorridor(null);
                onSelectCountry(hubB.code);
              }}
            >
              <span className="endpoint-flag">{hubB.flag}</span>
              <span className="endpoint-name">
                {lang === "ko" ? hubB.cityKo : hubB.cityEn}
              </span>
              <span className="endpoint-city">
                {lang === "ko" ? hubB.countryKo : hubB.countryEn} ({hubB.code})
              </span>
            </button>
          </div>

          {/* P2-1 Interactive Chaos Trunk Cut Button */}
          <button
            id="chaos-cut-btn"
            type="button"
            className={`chaos-cut-action-btn ${selectedCorridor.isCustomCut ? "is-cut" : ""}`}
            onClick={() => onToggleChaosCut(selectedCorridor.id)}
          >
            {selectedCorridor.isCustomCut ? (
              <>
                <Wrench size={14} />
                <span>
                  {lang === "ko"
                    ? "수동 단선 복구"
                    : "Restore Severed Trunk"}
                </span>
              </>
            ) : (
              <>
                <Scissors size={14} />
                <span>
                  {lang === "ko"
                    ? "이 구간 단선 실험"
                    : "Simulate Outage"}
                </span>
              </>
            )}
          </button>

          {selectedCorridor.rerouteNoteKo && (
            <div className="scenario-alert sev-critical">
              <AlertTriangle size={14} className="alert-icon" />
              <p>
                {lang === "ko"
                  ? selectedCorridor.rerouteNoteKo
                  : selectedCorridor.rerouteNoteEn}
              </p>
            </div>
          )}

          <div className="stat-grid-2">
            <div className="stat-box">
              <span className="stat-label">
                {lang === "ko" ? "표시 대역폭" : "Filtered Throughput"}
              </span>
              <span className="stat-val mono accent-cyan">
                {formatTbps(selectedCorridor.filteredTbps)}
              </span>
            </div>
            <div className="stat-box">
              <span className="stat-label">
                {lang === "ko" ? "설비 가동률" : "Utilization"}
              </span>
              <span className="stat-val mono" style={{ color: stMeta.color }}>
                {selectedCorridor.utilizationPct.toFixed(1)}%
              </span>
            </div>
            <div className="stat-box">
              <span className="stat-label">
                <Timer size={11} />
                {lang === "ko" ? "광섬유 RTT 지연" : "Optical RTT"}
              </span>
              <span className="stat-val mono">
                {selectedCorridor.status === "severed"
                  ? lang === "ko"
                    ? "단선"
                    : "CUT"
                  : `${selectedCorridor.rttMs} ms`}
              </span>
            </div>
            <div className="stat-box">
              <span className="stat-label">
                {lang === "ko" ? "광케이블 경로 길이" : "Optical Path"}
              </span>
              <span className="stat-val mono">
                {selectedCorridor.opticalDistanceKm.toLocaleString()} km
              </span>
            </div>
          </div>

          {selectedCorridor.providers.length > 0 && (
            <div className="country-meta-badges">
              {selectedCorridor.providers.map((p) => (
                <span
                  key={p}
                  className="meta-pill mono"
                  style={{ borderColor: HYPERSCALER_META[p].color }}
                >
                  <Cloud size={11} style={{ color: HYPERSCALER_META[p].color }} />
                  {HYPERSCALER_META[p].short}
                </span>
              ))}
            </div>
          )}

          <section className="dock-section">
            <h3 className="section-heading">
              {lang === "ko" ? "양방향 트래픽 흐름 (TX / RX)" : "Directional Balance"}
            </h3>
            <div className="dir-labels mono">
              <span className="accent-cyan">
                {hubA.code} → {hubB.code}:{" "}
                {formatTbps(selectedCorridor.filteredForwardTbps)}
              </span>
              <span className="accent-amber">
                {hubB.code} → {hubA.code}:{" "}
                {formatTbps(selectedCorridor.filteredReverseTbps)}
              </span>
            </div>
            <div className="split-bar">
              <div
                className="split-bar-a"
                style={{
                  width: `${selectedCorridor.status === "severed" ? 50 : aToBPct}%`,
                }}
              />
              <div
                className="split-bar-b"
                style={{
                  width: `${selectedCorridor.status === "severed" ? 50 : bToAPct}%`,
                }}
              />
            </div>
            <div className="capacity-note mono">
              {lang === "ko" ? "설계 최대 용량" : "Trunk Capacity"}:{" "}
              {formatTbps(selectedCorridor.capacityTbps)} ·{" "}
              {lang === "ko"
                ? `${selectedCorridor.rfsYear}년 개통`
                : `Est. ${selectedCorridor.rfsYear}`}
            </div>
          </section>

          <section className="dock-section">
            <h3 className="section-heading">
              {lang === "ko" ? "트래픽 유형 구성비" : "Traffic Class Mix"}
            </h3>
            <div className="mix-stack-bar">
              {CLASSES.map((k) => (
                <div
                  key={k}
                  style={{
                    width: `${selectedCorridor.mixShare[k] * 100}%`,
                    backgroundColor: TRAFFIC_CLASS_META[k].color,
                  }}
                />
              ))}
            </div>
            <div className="mix-list">
              {CLASSES.map((k) => (
                <div key={k} className="mix-row">
                  <span className="mix-name">
                    <span
                      className="pill-color-dot"
                      style={{ backgroundColor: TRAFFIC_CLASS_META[k].color }}
                    />
                    {lang === "ko"
                      ? TRAFFIC_CLASS_META[k].labelKo
                      : TRAFFIC_CLASS_META[k].labelEn}
                  </span>
                  <span className="mono mix-val">
                    {formatTbps(selectedCorridor.mixTbps[k])}{" "}
                    <span className="muted-pct">
                      ({Math.round(selectedCorridor.mixShare[k] * 100)}%)
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* P1-2 Interactive Subsea Cable Tags (hover or click illuminates 3D ocean path) */}
          <section className="dock-section">
            <h3 className="section-heading">
              <Cable size={12} />
              <span>
                {lang === "ko"
                  ? "경유 광케이블 (클릭 시 해저경로 발광)"
                  : "Cable Systems (Click to Glow on Globe)"}
              </span>
            </h3>
            <div className="cable-tag-list">
              {selectedCorridor.cableNames.map((name) => {
                const isPinned = highlightedCableName === name;
                return (
                  <button
                    key={name}
                    type="button"
                    className={`cable-tag interactive-cable-tag ${isPinned ? "is-pinned" : ""}`}
                    onMouseEnter={() => onHighlightCable(name)}
                    onMouseLeave={() => {
                      if (!isPinned) onHighlightCable(null);
                    }}
                    onClick={() => onHighlightCable(isPinned ? null : name)}
                  >
                    🌊 {name}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </aside>
    );
  }

  // City Hub Inspection View
  if (selectedCity && cityStats) {
    const stMeta = STATUS_META[cityStats.status];
    const txRatio =
      cityStats.filteredTbps > 0
        ? (cityStats.filteredOutboundTbps / cityStats.filteredTbps) * 100
        : 50;
    const maxPeerBw = Math.max(
      1,
      ...connectedPeers.map((p) => p.cor.filteredTbps)
    );
    const cloudMeta = getCityCloudMeta(selectedCity);
    const livePdb = liveTelemetry?.peeringDbByCountry[selectedCity.countryCode];

    return (
      <aside className="side-dock dock-right" id="traffic-inspector">
        <div className="dock-header">
          <div className="inspector-title-row">
            <span className="country-hero-flag">{selectedCity.flag}</span>
            <div>
              <h2 className="inspector-country-name">
                {lang === "ko" ? selectedCity.cityKo : selectedCity.cityEn}
                <span className="inspector-code-tag mono">{selectedCity.code}</span>
              </h2>
              <p className="inspector-country-sub">
                {lang === "ko" ? selectedCity.countryKo : selectedCity.countryEn} ·{" "}
                {selectedCity.ixpName}
              </p>
            </div>
          </div>
          <button
            id="inspector-close-btn"
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close inspector"
          >
            <X size={16} />
          </button>
        </div>

        <div className="dock-body">
          <div className="country-meta-badges">
            <span
              className="status-badge"
              style={{ color: stMeta.color, backgroundColor: stMeta.bg }}
            >
              {lang === "ko" ? stMeta.labelKo : stMeta.labelEn}
            </span>
            <span className="meta-pill mono">
              {cloudMeta.aiTier === "supercluster"
                ? "AI Supercluster"
                : selectedCity.tier === "tier1"
                  ? "Tier-1 Mega"
                  : "Regional Hub"}
            </span>
            {cityStats.isAnycastScrubber && (
              <span className="meta-pill mono accent-emerald">
                <ShieldCheck size={11} />
                Anycast PoP
              </span>
            )}
            <span className="meta-pill mono">
              <Cable size={11} />
              {selectedCity.submarineLandings}{" "}
              {lang === "ko" ? "육양" : "landings"}
            </span>
            <span className="meta-pill mono">
              UTC
              {selectedCity.utcOffset >= 0
                ? `+${selectedCity.utcOffset}`
                : selectedCity.utcOffset}
            </span>
          </div>

          {/* Quick Lab Action Buttons (F1 Traceroute & F3 Isochrone) */}
          <div className="city-quick-lab-row">
            <button
              id="city-trace-from-here-btn"
              type="button"
              className="city-lab-btn"
              onClick={() => onTraceFromCity(selectedCity.code)}
            >
              <Compass size={13} className="accent-cyan" />
              <span>{lang === "ko" ? "여기서 경로 추적" : "Trace from Hub"}</span>
            </button>
            <button
              id="city-isochrone-here-btn"
              type="button"
              className="city-lab-btn"
              onClick={() => onIsochroneFromCity(selectedCity.code)}
            >
              <Radar size={13} className="accent-emerald" />
              <span>{lang === "ko" ? "등시선 기준점" : "Isochrone Origin"}</span>
            </button>
          </div>

          {/* F4 Cloud Regions & P2-2 Live PeeringDB Telemetry */}
          <div className="cloud-region-strip">
            {cloudMeta.clouds.map((c) => (
              <span
                key={c}
                className="cloud-chip mono"
                style={{ borderColor: `${HYPERSCALER_META[c].color}55` }}
              >
                <span
                  className="pill-color-dot"
                  style={{ backgroundColor: HYPERSCALER_META[c].color }}
                />
                {HYPERSCALER_META[c].short}
              </span>
            ))}
            {liveFeedEnabled && livePdb && (
              <span className="cloud-chip mono accent-emerald">
                <Radio size={10} />
                PeeringDB {livePdb.ixpCount} IXPs
              </span>
            )}
          </div>

          {sisterCities.length > 1 && (
            <section className="dock-section">
              <h3 className="section-heading">
                {lang === "ko"
                  ? `${selectedCity.countryKo} 내 거점 도시 (${sisterCities.length})`
                  : `Hubs in ${selectedCity.countryEn} (${sisterCities.length})`}
              </h3>
              <div className="sister-city-strip">
                {sisterCities.map((sc) => {
                  const active = sc.code === selectedCity.code;
                  return (
                    <button
                      key={sc.code}
                      id={`sister-city-${sc.code.toLowerCase()}`}
                      type="button"
                      className={`sister-chip ${active ? "is-active" : ""}`}
                      onClick={() => onSelectCountry(sc.code)}
                    >
                      <span>{lang === "ko" ? sc.cityKo : sc.cityEn}</span>
                      <span className="sister-code mono">{sc.code}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <div className="stat-grid-2">
            <div className="stat-box">
              <span className="stat-label">
                {lang === "ko" ? "트래픽 처리량" : "Throughput"}
              </span>
              <span className="stat-val mono accent-cyan">
                {formatTbps(cityStats.filteredTbps)}
              </span>
            </div>
            <div className="stat-box">
              <span className="stat-label">
                {lang === "ko" ? "글로벌 비중" : "Global Share"}
              </span>
              <span className="stat-val mono">
                {cityStats.filteredSharePct.toFixed(1)}%
              </span>
            </div>
            <div className="stat-box">
              <span className="stat-label">
                {lang === "ko" ? "허브 가동률" : "Utilization"}
              </span>
              <span className="stat-val mono" style={{ color: stMeta.color }}>
                {cityStats.utilizationPct.toFixed(1)}%
              </span>
            </div>
            <div className="stat-box">
              <span className="stat-label">
                <Timer size={11} />
                {lang === "ko" ? "평균 왕복 지연" : "Weighted RTT"}
              </span>
              <span className="stat-val mono">{cityStats.avgRttMs} ms</span>
            </div>
          </div>

          <section className="dock-section">
            <h3 className="section-heading">
              {lang === "ko"
                ? "송신 (TX · 시안) / 수신 (RX · 골드) 밸런스"
                : "Outbound (TX Cyan) / Inbound (RX Gold)"}
            </h3>
            <div className="dir-labels mono">
              <span className="accent-cyan">
                TX {formatTbps(cityStats.filteredOutboundTbps)} ({txRatio.toFixed(0)}%)
              </span>
              <span className="accent-amber">
                RX {formatTbps(cityStats.filteredInboundTbps)} (
                {(100 - txRatio).toFixed(0)}%)
              </span>
            </div>
            <div className="split-bar">
              <div className="split-bar-a" style={{ width: `${txRatio}%` }} />
              <div className="split-bar-b" style={{ width: `${100 - txRatio}%` }} />
            </div>
          </section>

          <section className="dock-section">
            <h3 className="section-heading">
              {lang === "ko" ? "트래픽 유형 비중" : "Traffic Class Breakdown"}
            </h3>
            <div className="mix-stack-bar">
              {CLASSES.map((k) => {
                const pct =
                  cityStats.totalTbps > 0
                    ? (cityStats.mixTbps[k] / cityStats.totalTbps) * 100
                    : 25;
                return (
                  <div
                    key={k}
                    style={{
                      width: `${pct}%`,
                      backgroundColor: TRAFFIC_CLASS_META[k].color,
                    }}
                  />
                );
              })}
            </div>
            <div className="mix-list">
              {CLASSES.map((k) => {
                const pct =
                  cityStats.totalTbps > 0
                    ? (cityStats.mixTbps[k] / cityStats.totalTbps) * 100
                    : 0;
                return (
                  <div key={k} className="mix-row">
                    <span className="mix-name">
                      <span
                        className="pill-color-dot"
                        style={{ backgroundColor: TRAFFIC_CLASS_META[k].color }}
                      />
                      {lang === "ko"
                        ? TRAFFIC_CLASS_META[k].labelKo
                        : TRAFFIC_CLASS_META[k].labelEn}
                    </span>
                    <span className="mono mix-val">
                      {formatTbps(cityStats.mixTbps[k])}{" "}
                      <span className="muted-pct">({Math.round(pct)}%)</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="dock-section">
            <div className="peer-header-row">
              <h3 className="section-heading">
                {lang === "ko"
                  ? `연결 도시별 트래픽 (${connectedPeers.length})`
                  : `Connected Cities (${connectedPeers.length})`}
              </h3>
              <select
                id="peer-sort-select"
                className="sort-select"
                value={peerSort}
                onChange={(e) =>
                  setPeerSort(e.target.value as "volume" | "rtt" | "util")
                }
                aria-label="Sort connected cities"
              >
                <option value="volume">
                  {lang === "ko" ? "트래픽순" : "Volume"}
                </option>
                <option value="rtt">{lang === "ko" ? "지연순" : "RTT"}</option>
                <option value="util">{lang === "ko" ? "가동률순" : "Load %"}</option>
              </select>
            </div>

            <div className="peer-list">
              {connectedPeers.map(({ cor, peer, txTbps, rxTbps }) => {
                const pMeta = STATUS_META[cor.status];
                const barColor =
                  cor.scope === "domestic" && cor.status === "normal"
                    ? "#14b8a6"
                    : pMeta.color;
                const pct =
                  cor.status === "severed"
                    ? 0
                    : Math.max(4, (cor.filteredTbps / maxPeerBw) * 100);
                return (
                  <button
                    key={cor.id}
                    type="button"
                    className={`peer-row ${cor.status === "severed" ? "is-severed" : ""}`}
                    onClick={() => onSelectCorridor(cor.id)}
                  >
                    <div className="peer-row-top">
                      <span className="peer-name">
                        {peer.flag} {lang === "ko" ? peer.cityKo : peer.cityEn}{" "}
                        <span
                          className={`scope-mini ${cor.scope === "domestic" ? "is-dom" : "is-intl"}`}
                        >
                          {cor.scope === "domestic"
                            ? lang === "ko"
                              ? "국내"
                              : "DOM"
                            : peer.code}
                        </span>
                      </span>
                      <span
                        className="peer-status-mini"
                        style={{ color: pMeta.color }}
                      >
                        {cor.status === "severed"
                          ? lang === "ko"
                            ? "단선"
                            : "CUT"
                          : `${cor.rttMs} ms`}
                      </span>
                    </div>
                    <div className="rank-bar-track">
                      <div
                        className="rank-bar-fill"
                        style={{ width: `${pct}%`, backgroundColor: barColor }}
                      />
                    </div>
                    <div className="peer-row-bottom mono">
                      <span className="accent-cyan">TX {formatTbps(txTbps)}</span>
                      <span className="accent-amber">RX {formatTbps(rxTbps)}</span>
                      <span>{Math.round(cor.utilizationPct)}%</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </aside>
    );
  }

  // Default Global Overview Summary Panel
  const topGlobalCities = [...CITY_HUBS]
    .map((hub) => ({ hub, st: snapshot.cityStats.get(hub.code)! }))
    .filter((x) => Boolean(x.st))
    .sort((a, b) => b.st.filteredTbps - a.st.filteredTbps)
    .slice(0, 6);

  return (
    <aside className="side-dock dock-right dock-overview" id="traffic-inspector">
      <div className="dock-header">
        <div className="inspector-title-row">
          <Globe size={16} className="accent-cyan" />
          <h2 className="inspector-country-name">
            {lang === "ko" ? "글로벌 트래픽 인텔리전스" : "Global Traffic Mix"}
          </h2>
        </div>
        <button
          id="inspector-overview-close-btn"
          type="button"
          className="icon-btn"
          onClick={onClose}
          aria-label="Close overview"
        >
          <X size={16} />
        </button>
      </div>

      <div className="dock-body">
        {liveFeedEnabled && liveTelemetry && (
          <div className="live-feed-box" id="live-telemetry-summary">
            <div className="live-feed-head">
              <span className="accent-emerald">
                <Radio size={12} />{" "}
                {lang === "ko"
                  ? "실시간 인터넷 관측 피드 활성"
                  : "Live Telemetry Active"}
              </span>
              <span className="mono muted-pct">
                {liveTelemetry.globalIxpCount} IXPs
              </span>
            </div>
            {liveTelemetry.outageAlerts.length > 0 ? (
              <div className="live-alert-items">
                {liveTelemetry.outageAlerts.slice(0, 2).map((al) => (
                  <div key={al.id} className="live-alert-line">
                    • [{al.countryCode}] {al.summary}
                  </div>
                ))}
              </div>
            ) : (
              <div className="live-alert-line">
                {lang === "ko"
                  ? "PeeringDB & IODA 기준 대규모 BGP 이상 징후 없음"
                  : "PeeringDB & IODA nominal — no major BGP blackouts"}
              </div>
            )}
          </div>
        )}

        <p className="overview-hint">
          {lang === "ko"
            ? "지도에서 도시나 연결선을 클릭하면 상세 트래픽, 단선 실험, 경로 추적을 바로 확인할 수 있습니다."
            : "Click any city hub or trunk on the globe to inspect traffic, test outages, or trace routes."}
        </p>

        <section className="dock-section">
          <div className="mix-stack-bar">
            {CLASSES.map((k) => {
              const pct =
                snapshot.totalGlobalTbps > 0
                  ? (snapshot.classTotalsTbps[k] / snapshot.totalGlobalTbps) * 100
                  : 25;
              return (
                <div
                  key={k}
                  style={{
                    width: `${pct}%`,
                    backgroundColor: TRAFFIC_CLASS_META[k].color,
                  }}
                />
              );
            })}
          </div>
          <div className="mix-list">
            {CLASSES.map((k) => {
              const val = snapshot.classTotalsTbps[k];
              const pct =
                snapshot.totalGlobalTbps > 0
                  ? (val / snapshot.totalGlobalTbps) * 100
                  : 0;
              return (
                <div key={k} className="mix-row">
                  <span className="mix-name">
                    <span
                      className="pill-color-dot"
                      style={{ backgroundColor: TRAFFIC_CLASS_META[k].color }}
                    />
                    {lang === "ko"
                      ? TRAFFIC_CLASS_META[k].labelKo
                      : TRAFFIC_CLASS_META[k].labelEn}
                  </span>
                  <span className="mono mix-val">
                    {formatTbps(val)}{" "}
                    <span className="muted-pct">({Math.round(pct)}%)</span>
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="dock-section">
          <h3 className="section-heading">
            {lang === "ko" ? "핵심 메가 허브 도시 Top 6" : "Top 6 Mega-Hub Cities"}
          </h3>
          <div className="overview-hub-list">
            {topGlobalCities.map(({ hub, st }) => (
              <button
                key={hub.code}
                type="button"
                className="overview-hub-btn"
                onClick={() => onSelectCountry(hub.code)}
              >
                <span>
                  {hub.flag} {lang === "ko" ? hub.cityKo : hub.cityEn}
                  <span className="rank-country-sub">
                    {" "}
                    {lang === "ko" ? hub.countryKo : hub.code}
                  </span>
                </span>
                <span className="mono accent-cyan">
                  {formatTbps(st.filteredTbps)}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </aside>
  );
}
