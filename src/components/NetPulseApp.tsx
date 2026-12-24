"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, RotateCcw, SlidersHorizontal } from "lucide-react";
import { CITY_BY_CODE } from "@/lib/network/countries";
import {
  computeNetworkSnapshot,
  getCurrentUtcHours,
  haversineDistanceKm,
} from "@/lib/network/simulation";
import type {
  Language,
  LayerVisibility,
  ScenarioId,
  ScopeFilter,
  TrafficFilter,
} from "@/lib/network/types";
import { ControlDock } from "./ControlDock";
import {
  getMidpointCoords,
  NetworkGlobeCanvas,
  type GlobeFocusTarget,
} from "./NetworkGlobeCanvas";
import { TimelineBar } from "./TimelineBar";
import { TopTelemetryBar } from "./TopTelemetryBar";
import { TrafficInspector } from "./TrafficInspector";

export function NetPulseApp() {
  const [lang, setLang] = useState<Language>("ko");
  const [scenario, setScenario] = useState<ScenarioId>("normal");
  const [trafficFilter, setTrafficFilter] = useState<TrafficFilter>("all");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [minBandwidthTbps, setMinBandwidthTbps] = useState<number>(0);

  const [layers, setLayers] = useState<LayerVisibility>({
    arcs: true,
    pillars: true,
    cables: true,
    heatmap: true,
    dayNight: true,
    bloom: true,
    autoRotate: true,
  });

  // Initialize deterministically for SSR safety; sync to real UTC on mount
  const [utcHours, setUtcHours] = useState<number>(12.5);
  const [isLiveUtc, setIsLiveUtc] = useState<boolean>(true);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playSpeed, setPlaySpeed] = useState<1 | 60 | 240>(60);
  const [microPhase, setMicroPhase] = useState<number>(0);

  const [selectedCountryCode, setSelectedCountryCode] = useState<string | null>(null);
  const [selectedCorridorId, setSelectedCorridorId] = useState<string | null>(null);
  const [hoveredCountryCode, setHoveredCountryCode] = useState<string | null>(null);

  const [controlsCollapsed, setControlsCollapsed] = useState<boolean>(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);

  const [focusTarget, setFocusTarget] = useState<GlobeFocusTarget | null>(null);
  const [zoomCommand, setZoomCommand] = useState<{ delta: number; nonce: number } | null>(
    null
  );
  const nonceRef = useRef(1);

  // Sync document title with active language
  useEffect(() => {
    document.title =
      lang === "ko"
        ? "NetPulse 3D — 전 세계 63개 주요 도시 네트워크 트래픽 3D 시각화"
        : "NetPulse 3D — Global 63-City Network Traffic";
  }, [lang]);

  // Sync initial UTC hour & collapse left dock on narrow mobile viewports
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setUtcHours(getCurrentUtcHours());
      if (window.innerWidth < 960) {
        setControlsCollapsed(true);
        setInspectorOpen(false);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Gentle live telemetry tick & optional time-lapse playback
  useEffect(() => {
    const id = window.setInterval(() => {
      setMicroPhase((p) => p + 0.35);
      if (isPlaying) {
        setUtcHours((h) => (h + (playSpeed * 0.25) / 3600) % 24);
      } else if (isLiveUtc) {
        setUtcHours(getCurrentUtcHours());
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [isPlaying, playSpeed, isLiveUtc]);

  const snapshot = useMemo(
    () => computeNetworkSnapshot(utcHours, scenario, trafficFilter, microPhase),
    [utcHours, scenario, trafficFilter, microPhase]
  );

  const flyTo = useCallback((lat: number, lng: number, distance = 2.08) => {
    nonceRef.current += 1;
    setFocusTarget({ lat, lng, distance, nonce: nonceRef.current });
  }, []);

  const handleSelectCountry = useCallback(
    (code: string | null) => {
      setSelectedCountryCode(code);
      setSelectedCorridorId(null);
      if (code) {
        setInspectorOpen(true);
        if (typeof window !== "undefined" && window.innerWidth < 960) {
          setControlsCollapsed(true);
        }
        const hub = CITY_BY_CODE.get(code);
        if (hub) flyTo(hub.lat, hub.lng, 1.98);
      }
    },
    [flyTo]
  );

  const handleSelectCorridor = useCallback(
    (corridorId: string | null) => {
      setSelectedCorridorId(corridorId);
      if (!corridorId) return;
      setInspectorOpen(true);
      if (typeof window !== "undefined" && window.innerWidth < 960) {
        setControlsCollapsed(true);
      }
      const cor = snapshot.corridorById.get(corridorId);
      if (cor) {
        const a = CITY_BY_CODE.get(cor.from);
        const b = CITY_BY_CODE.get(cor.to);
        if (a && b) {
          const mid = getMidpointCoords(a, b);
          const distKm = haversineDistanceKm(a.lat, a.lng, b.lat, b.lng);
          const camDist = Math.min(3.9, Math.max(2.05, 1.65 + (distKm / 6371) * 1.18));
          const tiltLat =
            distKm > 5000 ? Math.max(-55, Math.min(62, mid.lat - 14)) : mid.lat;
          flyTo(tiltLat, mid.lng, camDist);
        }
      }
    },
    [snapshot.corridorById, flyTo]
  );

  const handleChangeScenario = useCallback(
    (s: ScenarioId) => {
      setScenario(s);
      if (s === "red_sea_cut") {
        flyTo(18, 42, 2.38);
      } else if (s === "transpacific_cut") {
        flyTo(26, -162, 2.72);
      }
    },
    [flyTo]
  );

  const handleToggleLayer = useCallback((key: keyof LayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleZoom = useCallback((delta: number) => {
    nonceRef.current += 1;
    setZoomCommand({ delta, nonce: nonceRef.current });
  }, []);

  const handleResetView = useCallback(() => {
    setSelectedCountryCode(null);
    setSelectedCorridorId(null);
    const isPortrait = typeof window !== "undefined" && window.innerWidth < 700;
    flyTo(24, 118, isPortrait ? 3.85 : 2.75);
  }, [flyTo]);

  return (
    <div className="app-shell">
      <NetworkGlobeCanvas
        snapshot={snapshot}
        scenario={scenario}
        lang={lang}
        layers={layers}
        scopeFilter={scopeFilter}
        minBandwidthTbps={minBandwidthTbps}
        selectedCountryCode={selectedCountryCode}
        selectedCorridorId={selectedCorridorId}
        hoveredCountryCode={hoveredCountryCode}
        focusTarget={focusTarget}
        zoomCommand={zoomCommand}
        onSelectCountry={handleSelectCountry}
        onSelectCorridor={handleSelectCorridor}
        onHoverCountry={setHoveredCountryCode}
      />

      <TopTelemetryBar
        snapshot={snapshot}
        scopeFilter={scopeFilter}
        lang={lang}
        selectedCountryCode={selectedCountryCode}
        onSelectCountry={handleSelectCountry}
        onToggleLang={() => setLang((l) => (l === "ko" ? "en" : "ko"))}
      />

      <ControlDock
        snapshot={snapshot}
        scenario={scenario}
        trafficFilter={trafficFilter}
        scopeFilter={scopeFilter}
        minBandwidthTbps={minBandwidthTbps}
        layers={layers}
        lang={lang}
        selectedCountryCode={selectedCountryCode}
        selectedCorridorId={selectedCorridorId}
        collapsed={controlsCollapsed}
        onToggleCollapse={() =>
          setControlsCollapsed((v) => {
            const next = !v;
            if (!next && typeof window !== "undefined" && window.innerWidth < 960) {
              setInspectorOpen(false);
            }
            return next;
          })
        }
        onChangeScenario={handleChangeScenario}
        onChangeTrafficFilter={setTrafficFilter}
        onChangeScopeFilter={setScopeFilter}
        onChangeMinBandwidth={setMinBandwidthTbps}
        onToggleLayer={handleToggleLayer}
        onSelectCountry={handleSelectCountry}
        onSelectCorridor={handleSelectCorridor}
      />

      {inspectorOpen ? (
        <TrafficInspector
          snapshot={snapshot}
          lang={lang}
          selectedCountryCode={selectedCountryCode}
          selectedCorridorId={selectedCorridorId}
          onSelectCountry={handleSelectCountry}
          onSelectCorridor={handleSelectCorridor}
          onClose={() => {
            setSelectedCountryCode(null);
            setSelectedCorridorId(null);
            if (window.innerWidth < 960) setInspectorOpen(false);
          }}
        />
      ) : (
        <button
          id="open-inspector-btn"
          type="button"
          className="dock-collapsed-handle dock-right"
          onClick={() => {
            setInspectorOpen(true);
            if (typeof window !== "undefined" && window.innerWidth < 960) {
              setControlsCollapsed(true);
            }
          }}
        >
          <SlidersHorizontal size={14} />
          <span>{lang === "ko" ? "트래픽 상세" : "Inspector"}</span>
        </button>
      )}

      {/* Floating camera zoom & quick focus rail */}
      <div className="camera-rail" role="group" aria-label="Camera controls">
        <button
          id="camera-zoom-in-btn"
          type="button"
          className="cam-btn"
          onClick={() => handleZoom(-0.35)}
          title={lang === "ko" ? "확대" : "Zoom in"}
          aria-label="Zoom in"
        >
          <Plus size={16} />
        </button>
        <button
          id="camera-zoom-out-btn"
          type="button"
          className="cam-btn"
          onClick={() => handleZoom(0.35)}
          title={lang === "ko" ? "축소" : "Zoom out"}
          aria-label="Zoom out"
        >
          <Minus size={16} />
        </button>
        <button
          id="camera-focus-kr-btn"
          type="button"
          className="cam-btn cam-flag"
          onClick={() => handleSelectCountry("SEL")}
          title={lang === "ko" ? "서울 허브로 이동" : "Focus Seoul hub"}
          aria-label="Focus Seoul hub"
        >
          🇰🇷
        </button>
        <button
          id="camera-reset-btn"
          type="button"
          className="cam-btn"
          onClick={handleResetView}
          title={lang === "ko" ? "지구 전체 보기" : "Reset global view"}
          aria-label="Reset camera view"
        >
          <RotateCcw size={15} />
        </button>
      </div>

      <TimelineBar
        utcHours={utcHours}
        scenario={scenario}
        isPlaying={isPlaying}
        playSpeed={playSpeed}
        isLiveUtc={isLiveUtc}
        lang={lang}
        selectedCountryCode={selectedCountryCode}
        onChangeUtcHours={(h) => {
          setIsLiveUtc(false);
          setIsPlaying(false);
          setUtcHours(h);
        }}
        onTogglePlay={() => {
          setIsLiveUtc(false);
          setIsPlaying((p) => !p);
        }}
        onCycleSpeed={() => {
          setPlaySpeed((s) => (s === 1 ? 60 : s === 60 ? 240 : 1));
        }}
        onSyncLive={() => {
          setIsPlaying(false);
          setIsLiveUtc(true);
          setUtcHours(getCurrentUtcHours());
        }}
      />
    </div>
  );
}
