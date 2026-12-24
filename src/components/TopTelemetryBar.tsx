"use client";

import React, { useMemo, useState } from "react";
import { Activity, AlertTriangle, Globe2, Search, Timer, X } from "lucide-react";
import { COUNTRY_BY_CODE, COUNTRY_HUBS, QUICK_JUMP_CODES } from "@/lib/network/countries";
import { formatTbps } from "@/lib/network/simulation";
import type { GlobalNetworkSnapshot, Language } from "@/lib/network/types";

interface TopTelemetryBarProps {
  snapshot: GlobalNetworkSnapshot;
  lang: Language;
  selectedCountryCode: string | null;
  onSelectCountry: (code: string | null) => void;
  onToggleLang: () => void;
}

export function TopTelemetryBar({
  snapshot,
  lang,
  selectedCountryCode,
  onSelectCountry,
  onToggleLang,
}: TopTelemetryBarProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const filteredCountries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return [...COUNTRY_HUBS]
        .sort(
          (a, b) =>
            (snapshot.countryStats.get(b.code)?.totalTbps ?? 0) -
            (snapshot.countryStats.get(a.code)?.totalTbps ?? 0)
        )
        .slice(0, 8);
    }
    return COUNTRY_HUBS.filter(
      (c) =>
        c.nameKo.toLowerCase().includes(q) ||
        c.nameEn.toLowerCase().includes(q) ||
        c.hubCityKo.toLowerCase().includes(q) ||
        c.hubCityEn.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q)
    ).slice(0, 8);
  }, [query, snapshot.countryStats]);

  const stressedCount = snapshot.congestedCorridorCount + snapshot.severedCorridorCount;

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
              ? "전 세계 국가 간 네트워크 트래픽 3D 관측"
              : "Global Inter-Country Network Traffic"}
          </p>
        </div>
      </div>

      <div className="kpi-strip" role="region" aria-label="Global KPIs">
        <div className="kpi-cell">
          <span className="kpi-label">
            <Activity size={12} />
            {lang === "ko" ? "실시간 총 대역폭" : "Live Bandwidth"}
          </span>
          <span className="kpi-value mono accent-cyan">
            {formatTbps(snapshot.filteredGlobalTbps)}
          </span>
        </div>

        <div className="kpi-divider" />

        <div className="kpi-cell">
          <span className="kpi-label">
            {lang === "ko" ? "활성 백본 노선" : "Active Trunks"}
          </span>
          <span className="kpi-value mono">
            {snapshot.activeCorridorCount}
            <span className="kpi-unit">
              /{snapshot.corridors.length}
            </span>
          </span>
        </div>

        <div className="kpi-divider" />

        <div className="kpi-cell">
          <span className="kpi-label">
            <Timer size={12} />
            {lang === "ko" ? "평균 왕복 지연" : "Avg Optical RTT"}
          </span>
          <span className="kpi-value mono">
            {snapshot.avgGlobalRttMs}
            <span className="kpi-unit">ms</span>
          </span>
        </div>

        <div className="kpi-divider" />

        <div className="kpi-cell">
          <span className="kpi-label">
            <AlertTriangle size={12} />
            {lang === "ko" ? "혼잡·단선" : "Congested / Cut"}
          </span>
          <span
            className={`kpi-value mono ${
              stressedCount > 0 ? "accent-coral" : "accent-emerald"
            }`}
          >
            {stressedCount}
            <span className="kpi-unit">
              {lang === "ko" ? "건" : ""}
            </span>
          </span>
        </div>
      </div>

      <div className="top-actions">
        <div className="quick-jump-row" aria-label="Quick country focus">
          {QUICK_JUMP_CODES.map((code) => {
            const hub = COUNTRY_BY_CODE.get(code);
            if (!hub) return null;
            const active = selectedCountryCode === code;
            return (
              <button
                key={code}
                id={`quick-jump-${code.toLowerCase()}`}
                type="button"
                className={`chip-btn ${active ? "is-active" : ""}`}
                onClick={() => onSelectCountry(active ? null : code)}
                title={lang === "ko" ? hub.nameKo : hub.nameEn}
              >
                <span>{hub.flag}</span>
                <span className="chip-label">
                  {lang === "ko" ? hub.nameKo.replace("대한민국", "한국") : hub.code}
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
            placeholder={lang === "ko" ? "국가·도시 검색..." : "Search country..."}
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
              {filteredCountries.length === 0 ? (
                <div className="search-empty">
                  {lang === "ko" ? "일치하는 거점 국가 없음" : "No matching hubs"}
                </div>
              ) : (
                filteredCountries.map((hub) => {
                  const st = snapshot.countryStats.get(hub.code);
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
                        <span>{lang === "ko" ? hub.nameKo : hub.nameEn}</span>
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
