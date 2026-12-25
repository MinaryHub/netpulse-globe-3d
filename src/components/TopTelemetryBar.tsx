"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Camera,
  Check,
  Download,
  Globe2,
  Link2,
  MonitorPlay,
  Radio,
  Search,
  Share2,
  Timer,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { CITY_BY_CODE, CITY_HUBS } from "@/lib/network/countries";
import { formatTbps } from "@/lib/network/simulation";
import type {
  GlobalNetworkSnapshot,
  Language,
  LiveTelemetryPayload,
  ScopeFilter,
  SubmarineCableRecord,
} from "@/lib/network/types";

interface TopTelemetryBarProps {
  snapshot: GlobalNetworkSnapshot;
  scopeFilter: ScopeFilter;
  lang: Language;
  selectedCountryCode: string | null;
  cables: SubmarineCableRecord[];
  liveFeedEnabled: boolean;
  liveTelemetry: LiveTelemetryPayload | null;
  audioEnabled: boolean;
  kioskMode: boolean;
  onSelectCountry: (code: string | null) => void;
  onSelectCorridor: (corridorId: string) => void;
  onSelectCable: (cable: SubmarineCableRecord) => void;
  onToggleLiveFeed: () => void;
  onToggleAudio: () => void;
  onToggleKiosk: () => void;
  onCopyShareUrl: () => void;
  onCapturePng: () => void;
  onExportCsv: () => void;
  onToggleLang: () => void;
}

const COMPACT_QUICK_CODES = ["SEL", "PUS", "NYC", "TYO", "FRA"] as const;

const CHIP_SHORT_KO: Record<string, string> = {
  LAX: "LA",
  FRA: "독일",
  SIN: "싱가포르",
};

type SearchResultItem =
  | {
      kind: "city";
      id: string;
      title: string;
      sub: string;
      valText: string;
      flag: string;
    }
  | {
      kind: "corridor";
      id: string;
      title: string;
      sub: string;
      valText: string;
    }
  | {
      kind: "cable";
      id: string;
      cable: SubmarineCableRecord;
      title: string;
      sub: string;
      valText: string;
    };

export function TopTelemetryBar({
  snapshot,
  scopeFilter,
  lang,
  selectedCountryCode,
  cables,
  liveFeedEnabled,
  liveTelemetry,
  audioEnabled,
  kioskMode,
  onSelectCountry,
  onSelectCorridor,
  onSelectCable,
  onToggleLiveFeed,
  onToggleAudio,
  onToggleKiosk,
  onCopyShareUrl,
  onCapturePng,
  onExportCsv,
  onToggleLang,
}: TopTelemetryBarProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [shareOpen, setShareOpen] = useState(false);
  const [copiedToast, setCopiedToast] = useState(false);

  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const shareWrapRef = useRef<HTMLDivElement | null>(null);

  // Global `/` shortcut to focus unified command search + click-outside dismissal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "SELECT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
        setOpen(true);
      }
    };
    const onPointerDownDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchWrapRef.current && !searchWrapRef.current.contains(target)) {
        setOpen(false);
      }
      if (shareWrapRef.current && !shareWrapRef.current.contains(target)) {
        setShareOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDownDoc);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDownDoc);
    };
  }, []);

  const searchResults = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const items: SearchResultItem[] = [];

    if (!q) {
      const topHubs = [...CITY_HUBS]
        .sort(
          (a, b) =>
            (snapshot.cityStats.get(b.code)?.filteredTbps ?? 0) -
            (snapshot.cityStats.get(a.code)?.filteredTbps ?? 0)
        )
        .slice(0, 8);
      for (const hub of topHubs) {
        const st = snapshot.cityStats.get(hub.code);
        items.push({
          kind: "city",
          id: hub.code,
          flag: hub.flag,
          title: lang === "ko" ? hub.cityKo : hub.cityEn,
          sub: lang === "ko" ? `${hub.countryKo} · ${hub.code}` : hub.code,
          valText: st ? formatTbps(st.filteredTbps) : "—",
        });
      }
      return items;
    }

    // 1. Matching Cities
    for (const c of CITY_HUBS) {
      if (
        c.cityKo.toLowerCase().includes(q) ||
        c.cityEn.toLowerCase().includes(q) ||
        c.countryKo.toLowerCase().includes(q) ||
        c.countryEn.toLowerCase().includes(q) ||
        c.ixpName.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q)
      ) {
        const st = snapshot.cityStats.get(c.code);
        items.push({
          kind: "city",
          id: c.code,
          flag: c.flag,
          title: lang === "ko" ? c.cityKo : c.cityEn,
          sub: `${c.code} · ${c.ixpName}`,
          valText: st ? formatTbps(st.filteredTbps) : "—",
        });
        if (items.length >= 5) break;
      }
    }

    // 2. Matching Corridors (e.g. "PUS-LAX", "부산 LA", "sel tyo")
    const tokens = q.split(/[\s\-↔]+/).filter(Boolean);
    let corMatches = 0;
    for (const cor of snapshot.corridors) {
      if (corMatches >= 4) break;
      const a = CITY_BY_CODE.get(cor.from);
      const b = CITY_BY_CODE.get(cor.to);
      if (!a || !b) continue;
      const hay = `${cor.id} ${a.cityKo} ${a.cityEn} ${b.cityKo} ${b.cityEn} ${cor.cableNames.join(" ")}`.toLowerCase();
      const matched =
        tokens.length >= 2
          ? tokens.every((t) => hay.includes(t))
          : cor.id.toLowerCase().includes(q);
      if (matched) {
        corMatches++;
        items.push({
          kind: "corridor",
          id: cor.id,
          title: `${a.flag} ${lang === "ko" ? a.cityKo : a.code} ↔ ${b.flag} ${lang === "ko" ? b.cityKo : b.code}`,
          sub: lang === "ko" ? "도시간 백본" : "Trunk",
          valText: formatTbps(cor.filteredTbps),
        });
      }
    }

    // 3. Matching Real Submarine Cables (735 TeleGeography cables)
    let cableMatches = 0;
    for (const cb of cables) {
      if (cableMatches >= 4) break;
      if (cb.name.toLowerCase().includes(q) || cb.id.toLowerCase().includes(q)) {
        cableMatches++;
        items.push({
          kind: "cable",
          id: cb.id,
          cable: cb,
          title: `🌊 ${cb.name}`,
          sub: lang === "ko" ? "해저 광케이블" : "Subsea Cable",
          valText: `RFS ${cb.rfsYear ?? 2018}`,
        });
      }
    }

    return items.slice(0, 11);
  }, [query, snapshot.cityStats, snapshot.corridors, cables, lang]);

  const executeSearchSelect = (item: SearchResultItem) => {
    if (item.kind === "city") {
      onSelectCountry(item.id);
    } else if (item.kind === "corridor") {
      onSelectCorridor(item.id);
    } else {
      onSelectCable(item.cable);
    }
    setQuery("");
    setOpen(false);
    setActiveIndex(0);
  };

  const scopedCorridors = useMemo(
    () =>
      snapshot.corridors.filter(
        (c) =>
          c.isEraActive &&
          c.passesProviderFilter &&
          (scopeFilter === "all" || c.scope === scopeFilter)
      ),
    [snapshot.corridors, scopeFilter]
  );

  const displayedBw = snapshot.filteredGlobalTbps;

  const displayedActiveCount = useMemo(
    () => scopedCorridors.filter((c) => c.status !== "severed").length,
    [scopedCorridors]
  );

  const fallbackAvgRtt = snapshot.avgGlobalRttMs;
  const displayedAvgRtt = useMemo(() => {
    let wSum = 0;
    let w = 0;
    for (const c of scopedCorridors) {
      if (c.status === "severed") continue;
      wSum += c.rttMs * c.totalTbps;
      w += c.totalTbps;
    }
    return w > 0 ? Math.round(wSum / w) : fallbackAvgRtt;
  }, [fallbackAvgRtt, scopedCorridors]);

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
              ? "전 세계 63개 주요 도시 · 해저·위성망"
              : "Global 63-City Subsea & LEO Mesh"}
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
          {COMPACT_QUICK_CODES.map((code) => {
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

        {/* Unified Command Search (Cities + Corridors + 735 Subsea Cables, `/` shortcut) */}
        <div className="search-wrap" ref={searchWrapRef}>
          <Search size={13} className="search-icon" aria-hidden="true" />
          <input
            ref={searchInputRef}
            id="country-search-input"
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls="command-search-listbox"
            aria-autocomplete="list"
            className="search-input"
            value={query}
            placeholder={
              lang === "ko" ? "도시·케이블 (/)" : "City / Cable (/)"
            }
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (!open && (e.key === "ArrowDown" || e.key === "Enter")) {
                setOpen(true);
                return;
              }
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((i) =>
                  searchResults.length > 0 ? (i + 1) % searchResults.length : 0
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((i) =>
                  searchResults.length > 0
                    ? (i - 1 + searchResults.length) % searchResults.length
                    : 0
                );
              } else if (e.key === "Enter" && searchResults[activeIndex]) {
                e.preventDefault();
                executeSearchSelect(searchResults[activeIndex]);
              } else if (e.key === "Escape") {
                setOpen(false);
                searchInputRef.current?.blur();
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                setActiveIndex(0);
                searchInputRef.current?.focus();
              }}
            >
              <X size={12} />
            </button>
          )}
          {open && (
            <div
              id="command-search-listbox"
              className="search-dropdown"
              role="listbox"
            >
              {searchResults.length === 0 ? (
                <div className="search-empty">
                  {lang === "ko"
                    ? "일치하는 도시·백본·케이블 없음"
                    : "No matching city, trunk, or cable"}
                </div>
              ) : (
                searchResults.map((item, idx) => (
                  <button
                    key={`${item.kind}-${item.id}`}
                    type="button"
                    role="option"
                    aria-selected={idx === activeIndex}
                    className={`search-option ${idx === activeIndex ? "is-focused" : ""}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => executeSearchSelect(item)}
                  >
                    <span className="opt-main">
                      {"flag" in item ? <span>{item.flag}</span> : null}
                      <span className="opt-text-col">
                        <strong>{item.title}</strong>
                        <span className="opt-country">{item.sub}</span>
                      </span>
                    </span>
                    <span className="opt-val mono">{item.valText}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* P2-2 Hybrid Live Telemetry Feed Toggle */}
        <button
          id="live-feed-toggle-btn"
          type="button"
          className={`util-pill-btn ${liveFeedEnabled ? "is-live-feed" : ""}`}
          onClick={onToggleLiveFeed}
          title={
            liveTelemetry
              ? `PeeringDB ${liveTelemetry.globalIxpCount} IXPs · IODA ${liveTelemetry.outageAlerts.length} alerts`
              : lang === "ko"
                ? "외부 실시간 인터넷 관측 데이터(IODA·PeeringDB) 연동"
                : "Toggle Hybrid Live Internet Telemetry (IODA & PeeringDB)"
          }
        >
          <Radio size={12} />
          <span className="util-pill-text">
            {lang === "ko" ? "실시간 관측" : "Feed"}
          </span>
        </button>

        {/* F8 Web Audio NOC Soundscape Toggle */}
        <button
          id="audio-toggle-btn"
          type="button"
          className={`top-icon-btn ${audioEnabled ? "is-on" : ""}`}
          onClick={onToggleAudio}
          title={
            lang === "ko"
              ? "사이버네틱 NOC 사운드 피드백 (Web Audio)"
              : "Toggle Web Audio Telemetry Sound"
          }
          aria-label="Toggle telemetry audio"
        >
          {audioEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
        </button>

        {/* F6 NOC Wallboard Kiosk Mode */}
        <button
          id="kiosk-toggle-btn"
          type="button"
          className={`top-icon-btn ${kioskMode ? "is-on" : ""}`}
          onClick={onToggleKiosk}
          title={
            lang === "ko"
              ? "NOC 관제 월보드 키오스크 모드 (K)"
              : "NOC Wallboard Kiosk Mode (K)"
          }
          aria-label="Toggle NOC wallboard kiosk mode"
        >
          <MonitorPlay size={14} />
        </button>

        {/* P2-3 Share Deep-Link, PNG Snapshot & CSV Export Menu */}
        <div className="share-wrap" ref={shareWrapRef}>
          <button
            id="export-menu-btn"
            type="button"
            className={`top-icon-btn ${shareOpen ? "is-on" : ""}`}
            onClick={() => setShareOpen((v) => !v)}
            title={
              lang === "ko"
                ? "공유 링크 · PNG 캡처 · CSV 내보내기"
                : "Share URL, PNG Snapshot & CSV Export"
            }
            aria-label="Share and export options"
          >
            {copiedToast ? <Check size={14} className="accent-emerald" /> : <Share2 size={14} />}
          </button>

          {shareOpen && (
            <div className="share-dropdown" id="export-dropdown-menu">
              <button
                id="copy-deeplink-btn"
                type="button"
                className="share-item"
                onClick={() => {
                  onCopyShareUrl();
                  setCopiedToast(true);
                  setShareOpen(false);
                  setTimeout(() => setCopiedToast(false), 2000);
                }}
              >
                <Link2 size={13} className="accent-cyan" />
                <span>
                  {lang === "ko" ? "현재 분석 뷰 URL 복사" : "Copy Deep-Link URL"}
                </span>
              </button>
              <button
                id="capture-png-btn"
                type="button"
                className="share-item"
                onClick={() => {
                  setShareOpen(false);
                  onCapturePng();
                }}
              >
                <Camera size={13} className="accent-amber" />
                <span>
                  {lang === "ko"
                    ? "3D 지구본 PNG 스냅샷 저장"
                    : "Save 3D PNG Snapshot"}
                </span>
              </button>
              <button
                id="export-csv-btn"
                type="button"
                className="share-item"
                onClick={() => {
                  setShareOpen(false);
                  onExportCsv();
                }}
              >
                <Download size={13} className="accent-emerald" />
                <span>
                  {lang === "ko"
                    ? "150개 백본 CSV 데이터 저장"
                    : "Export 150 Trunks CSV"}
                </span>
              </button>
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
