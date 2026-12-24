"use client";

import React, { useMemo, useState } from "react";
import { Activity, AlertTriangle, Globe2, Search, Timer, X } from "lucide-react";
import { CITY_BY_CODE, CITY_HUBS, QUICK_JUMP_CODES } from "@/lib/network/countries";
import { formatTbps } from "@/lib/network/simulation";
import type {
  GlobalNetworkSnapshot,
  Language,
  ScopeFilter,
} from "@/lib/network/types";

interface TopTelemetryBarProps {
  snapshot: GlobalNetworkSnapshot;
  scopeFilter: ScopeFilter;
  lang: Language;
  selectedCountryCode: string | null;
  onSelectCountry: (code: string | null) => void;
  onToggleLang: () => void;
}

const CHIP_SHORT_KO: Record<string, string> = {
  LAX: "LA",
  FRA: "프랑크푸르트",
  MRS: "마르세유",
};

export function TopTelemetryBar({
  snapshot,
  scopeFilter,
  lang,
  selectedCountryCode,
  onSelectCountry,
  onToggleLang,
}: TopTelemetryBarProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const filteredCities = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return [...CITY_HUBS]
        .sort(
          (a, b) =>
            (snapshot.cityStats.get(b.code)?.totalTbps ?? 0) -
            (snapshot.cityStats.get(a.code)?.totalTbps ?? 0)
        )
        .slice(0, 10);
    }
    return CITY_HUBS.filter(
      (c) =>
        c.cityKo.toLowerCase().includes(q) ||
        c.cityEn.toLowerCase().includes(q) ||
        c.countryKo.toLowerCase().includes(q) ||
        c.countryEn.toLowerCase().includes(q) ||
        c.ixpName.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q)
    ).slice(0, 10);
  }, [query, snapshot.cityStats]);

  const scopedCorridors = useMemo(
    () =>
      scopeFilter === "all"
        ? snapshot.corridors
        : snapshot.corridors.filter((c) => c.scope === scopeFilter),
    [snapshot.corridors, scopeFilter]
  );

  const displayedBw = useMemo(
    () =>
      scopeFilter === "all"
        ? snapshot.filteredGlobalTbps
        : scopedCorridors.reduce((s, c) => s + c.filteredTbps, 0),
    [scopeFilter, snapshot.filteredGlobalTbps, scopedCorridors]
  );

  const displayedActiveCount = useMemo(
    () => scopedCorridors.filter((c) => c.status !== "severed").length,
    [scopedCorridors]
  );

  const displayedAvgRtt = useMemo(() => {
    if (scopeFilter === "all") return snapshot.avgGlobalRttMs;
    let wSum = 0;
    let w = 0;
    for (const c of scopedCorridors) {
      if (c.status === "severed") continue;
      wSum += c.rttMs * c.totalTbps;
      w += c.totalTbps;
    }
    return w > 0 ? Math.round(wSum / w) : 0;
  }, [scopeFilter, snapshot.avgGlobalRttMs, scopedCorridors]);

  const stressedCount = useMemo(
    () =>
      scopedCorridors.filter(
        (c) => c.status === "congested" || c.status === "severed"
      ).length,
    [scopedCorridors]
  );

  return (
    <header className="top-telemetry-bar" id="top-telemetry-bar">
      <div className="brand-block">
        <div className="brand-icon" aria-hidden="true">
          <Globe2 size={18} />
        </div>
        <div className="brand-text">
          <h1 id="app-title">NetPulse 3D</h1>
          <p className="brand-subtitle">
            {lang === "ko"
              ? "전 세계 63개 주요 도시 네트워크 트래픽"
              : "Global 63-City Network Traffic"}
          </p>
        </div>
      </div>

      <div className="kpi-strip" role="region" aria-label="Global KPIs">
        <div className="kpi-cell">
          <span className="kpi-label">
            <Activity size={12} />
            {lang === "ko" ? "실시간 대역폭" : "Live Bandwidth"}
          </span>
          <span className="kpi-value mono accent-cyan">
            {formatTbps(displayedBw)}
          </span>
        </div>

        <div className="kpi-divider" />

        <div className="kpi-cell">
          <span className="kpi-label">
            {lang === "ko" ? "활성 백본" : "Active Trunks"}
          </span>
          <span className="kpi-value mono">
            {displayedActiveCount}
            <span className="kpi-unit">/{scopedCorridors.length}</span>
          </span>
        </div>

        <div className="kpi-divider" />

        <div className="kpi-cell">
          <span className="kpi-label">
            <Timer size={12} />
            {lang === "ko" ? "평균 지연" : "Avg RTT"}
          </span>
          <span className="kpi-value mono">
            {displayedAvgRtt}
            <span className="kpi-unit">ms</span>
          </span>
        </div>

        <div className="kpi-divider" />

        <div className="kpi-cell">
          <span className="kpi-label">
            <AlertTriangle size={12} />
            {lang === "ko" ? "혼잡·단선" : "Alerts"}
          </span>
          <span
            className={`kpi-value mono ${
              stressedCount > 0 ? "accent-coral" : "accent-emerald"
            }`}
          >
            {stressedCount}
            <span className="kpi-unit">{lang === "ko" ? "건" : ""}</span>
          </span>
        </div>
      </div>

      <div className="top-actions">
        <div className="quick-jump-row" aria-label="Quick city focus">
          {QUICK_JUMP_CODES.map((code) => {
            const hub = CITY_BY_CODE.get(code);
            if (!hub) return null;
            const active = selectedCountryCode === code;
            return (
              <button
                key={code}
                id={`quick-jump-${code.toLowerCase()}`}
                type="button"
                className={`chip-btn ${active ? "is-active" : ""}`}
                onClick={() => onSelectCountry(active ? null : code)}
                title={`${lang === "ko" ? hub.cityKo : hub.cityEn} (${lang === "ko" ? hub.countryKo : hub.countryEn})`}
              >
                <span>{hub.flag}</span>
                <span className="chip-label">
                  {lang === "ko" ? (CHIP_SHORT_KO[code] ?? hub.cityKo) : hub.code}
                </span>
              </button>
            );
          })}
        </div>

        <div className="search-wrap">
          <Search size={14} className="search-icon" aria-hidden="true" />
          <input
            id="country-search-input"
            type="text"
            className="search-input"
            value={query}
            placeholder={lang === "ko" ? "도시 검색..." : "Search city..."}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 160)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              aria-label="Clear search"
              onMouseDown={(e) => {
                e.preventDefault();
                setQuery("");
              }}
            >
              <X size={12} />
            </button>
          )}
          {open && (
            <div className="search-dropdown" role="listbox">
              {filteredCities.length === 0 ? (
                <div className="search-empty">
                  {lang === "ko" ? "일치하는 도시 허브 없음" : "No matching cities"}
                </div>
              ) : (
                filteredCities.map((hub) => {
                  const st = snapshot.cityStats.get(hub.code);
                  return (
                    <button
                      key={hub.code}
                      type="button"
                      className="search-option"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        onSelectCountry(hub.code);
                        setQuery("");
                        setOpen(false);
                      }}
                    >
                      <span className="opt-main">
                        <span>{hub.flag}</span>
                        <span>
                          <strong>{lang === "ko" ? hub.cityKo : hub.cityEn}</strong>
                          <span className="opt-country">
                            {" "}
                            {lang === "ko" ? hub.countryKo : hub.code}
                          </span>
                        </span>
                      </span>
                      <span className="opt-val mono">
                        {st ? formatTbps(st.totalTbps) : "—"}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        <button
          id="lang-toggle-btn"
          type="button"
          className="lang-toggle"
          onClick={onToggleLang}
          aria-label="Switch language"
        >
          <span className={lang === "ko" ? "is-on" : ""}>KO</span>
          <span className="lang-sep">/</span>
          <span className={lang === "en" ? "is-on" : ""}>EN</span>
        </button>
      </div>
    </header>
  );
}
