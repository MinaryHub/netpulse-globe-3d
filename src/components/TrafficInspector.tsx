"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Cable,
  Globe,
  Timer,
  X,
} from "lucide-react";
import {
  CITIES_BY_COUNTRY,
  CITY_BY_CODE,
  CITY_HUBS,
} from "@/lib/network/countries";
import { STATUS_META, TRAFFIC_CLASS_META } from "@/lib/network/i18n";
import { formatTbps } from "@/lib/network/simulation";
import type {
  GlobalNetworkSnapshot,
  Language,
  TrafficClass,
} from "@/lib/network/types";

interface TrafficInspectorProps {
  snapshot: GlobalNetworkSnapshot;
  lang: Language;
  selectedCountryCode: string | null;
  selectedCorridorId: string | null;
  onSelectCountry: (code: string | null) => void;
  onSelectCorridor: (corridorId: string | null) => void;
  onClose: () => void;
}

const CLASSES: TrafficClass[] = ["video", "cloud", "ai", "realtime"];

export function TrafficInspector({
  snapshot,
  lang,
  selectedCountryCode,
  selectedCorridorId,
  onSelectCountry,
  onSelectCorridor,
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
        (cor) => cor.from === selectedCountryCode || cor.to === selectedCountryCode
      )
      .map((cor) => {
        const isFrom = cor.from === selectedCountryCode;
        const peerCode = isFrom ? cor.to : cor.from;
        const peer = CITY_BY_CODE.get(peerCode)!;
        const txTbps = isFrom ? cor.forwardTbps : cor.reverseTbps;
        const rxTbps = isFrom ? cor.reverseTbps : cor.forwardTbps;
        return { cor, peer, txTbps, rxTbps };
      });

    items.sort((a, b) => {
      if (peerSort === "rtt") {
        if (a.cor.status === "severed") return 1;
        if (b.cor.status === "severed") return -1;
        return b.cor.rttMs - a.cor.rttMs;
      }
      if (peerSort === "util") return b.cor.utilizationPct - a.cor.utilizationPct;
      return b.cor.totalTbps - a.cor.totalTbps;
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
                    ? "국제 백본"
                    : "International"}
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
                {lang === "ko" ? "양방향 총 대역폭" : "Total Throughput"}
              </span>
              <span className="stat-val mono accent-cyan">
                {formatTbps(selectedCorridor.totalTbps)}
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

          <section className="dock-section">
            <h3 className="section-heading">
              {lang === "ko" ? "양방향 트래픽 흐름 (TX / RX)" : "Directional Balance"}
            </h3>
            <div className="dir-labels mono">
              <span className="accent-cyan">
                {hubA.code} → {hubB.code}: {formatTbps(selectedCorridor.forwardTbps)}
              </span>
              <span className="accent-amber">
                {hubB.code} → {hubA.code}: {formatTbps(selectedCorridor.reverseTbps)}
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
              {formatTbps(selectedCorridor.capacityTbps)} (
              {lang === "ko" ? "직선 거리" : "Great-circle"}{" "}
              {selectedCorridor.distanceKm.toLocaleString()} km)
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

          <section className="dock-section">
            <h3 className="section-heading">
              <Cable size={12} />
              <span>
                {lang === "ko" ? "경유 해저·육상 광케이블" : "Underlying Cable Systems"}
              </span>
            </h3>
            <div className="cable-tag-list">
              {selectedCorridor.cableNames.map((name) => (
                <span key={name} className="cable-tag">
                  {name}
                </span>
              ))}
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
      cityStats.totalTbps > 0
        ? (cityStats.outboundTbps / cityStats.totalTbps) * 100
        : 50;
    const maxPeerBw = Math.max(
      1,
      ...connectedPeers.map((p) => p.cor.totalTbps)
    );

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
              {selectedCity.tier === "tier1" ? "Tier-1 Mega" : "Regional Hub"}
            </span>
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
                {lang === "ko" ? "총 트래픽 처리량" : "Total Throughput"}
              </span>
              <span className="stat-val mono accent-cyan">
                {formatTbps(cityStats.totalTbps)}
              </span>
            </div>
            <div className="stat-box">
              <span className="stat-label">
                {lang === "ko" ? "글로벌 비중" : "Global Share"}
              </span>
              <span className="stat-val mono">
                {cityStats.globalSharePct.toFixed(1)}%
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
                TX {formatTbps(cityStats.outboundTbps)} ({txRatio.toFixed(0)}%)
              </span>
              <span className="accent-amber">
                RX {formatTbps(cityStats.inboundTbps)} ({(100 - txRatio).toFixed(0)}%)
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
                    : Math.max(4, (cor.totalTbps / maxPeerBw) * 100);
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
    .sort((a, b) => b.st.totalTbps - a.st.totalTbps)
    .slice(0, 6);

  return (
    <aside className="side-dock dock-right dock-overview" id="traffic-inspector">
      <div className="dock-header">
        <div className="inspector-title-row">
          <Globe size={16} className="accent-cyan" />
          <h2 className="inspector-country-name">
            {lang === "ko" ? "글로벌 트래픽 구성" : "Global Traffic Mix"}
          </h2>
        </div>
        <button
          id="inspector-overview-close-btn"
          type="button"
          className="icon-btn mobile-only-btn"
          onClick={onClose}
          aria-label="Close overview"
        >
          <X size={16} />
        </button>
      </div>

      <div className="dock-body">
        <p className="overview-hint">
          {lang === "ko"
            ? "전 세계 63개 주요 IXP·해저케이블 육양 도시의 트래픽과 150개 도시간 백본을 클릭해 TX/RX 흐름과 지연시간을 분석할 수 있습니다."
            : "Click any of the 63 major IXP & submarine landing cities or 150 city-to-city arcs to inspect directional TX/RX flow and RTT latency."}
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
                  {formatTbps(st.totalTbps)}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </aside>
  );
}
