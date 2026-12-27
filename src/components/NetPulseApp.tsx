"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight as ChevronRightIcon,
  Minus,
  MonitorOff,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { nocAudio } from "@/lib/network/audio";
import { CITY_BY_CODE } from "@/lib/network/countries";
import {
  ISOCHRONE_BAND_META,
  SCENARIO_META,
  TRAFFIC_CLASS_META,
} from "@/lib/network/i18n";
import { HYPERSCALER_META, STORY_TOURS } from "@/lib/network/metadata";
import {
  computeIsochroneMap,
  computeTraceroutePaths,
} from "@/lib/network/pathfinder";
import {
  computeNetworkSnapshot,
  formatClock,
  formatTbps,
  getCurrentUtcHours,
  haversineDistanceKm,
} from "@/lib/network/simulation";
import type {
  HyperscalerId,
  Language,
  LayerVisibility,
  LiveTelemetryPayload,
  ProviderFilter,
  ScenarioId,
  ScopeFilter,
  SubmarineCableRecord,
  TimelineMode,
  TrafficFilter,
} from "@/lib/network/types";
import { ControlDock, type DockTabId } from "./ControlDock";
import {
  getMidpointCoords,
  NetworkGlobeCanvas,
  type GlobeFocusTarget,
} from "./NetworkGlobeCanvas";
import { TimelineBar } from "./TimelineBar";
import { TopTelemetryBar } from "./TopTelemetryBar";
import { TrafficInspector } from "./TrafficInspector";

const KIOSK_SPOTLIGHT_HUBS = [
  "SEL",
  "TYO",
  "SIN",
  "FRA",
  "LON",
  "IAD",
  "LAX",
  "SAO",
  "CPT",
  "DXB",
] as const;

export function NetPulseApp() {
  const [lang, setLang] = useState<Language>("ko");
  const [dockTab, setDockTab] = useState<DockTabId>("controls");
  const [scenario, setScenario] = useState<ScenarioId>("normal");
  const [trafficFilter, setTrafficFilter] = useState<TrafficFilter>("all");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>("all");
  const [minBandwidthTbps, setMinBandwidthTbps] = useState<number>(0);

  const [layers, setLayers] = useState<LayerVisibility>({
    arcs: true,
    pillars: true,
    cables: true,
    leo: false,
    heatmap: true,
    dayNight: true,
    bloom: true,
    autoRotate: true,
  });

  const [timelineMode, setTimelineMode] = useState<TimelineMode>("diurnal");
  const [maxRfsYear, setMaxRfsYear] = useState<number>(2028);
  const [utcHours, setUtcHours] = useState<number>(12.5);
  const [isLiveUtc, setIsLiveUtc] = useState<boolean>(true);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playSpeed, setPlaySpeed] = useState<1 | 60 | 240>(60);
  const [microPhase, setMicroPhase] = useState<number>(0);

  const [selectedCountryCode, setSelectedCountryCode] = useState<string | null>(null);
  const [selectedCorridorId, setSelectedCorridorId] = useState<string | null>(null);
  const [hoveredCountryCode, setHoveredCountryCode] = useState<string | null>(null);
  const [highlightedCableName, setHighlightedCableName] = useState<string | null>(
    null
  );
  const [cables, setCables] = useState<SubmarineCableRecord[]>([]);

  // P2-1 Chaos What-If Cuts
  const [customCutIds, setCustomCutIds] = useState<string[]>([]);

  // F5 DDoS & Anycast Scrubbing
  const [ddosTargetCode, setDdosTargetCode] = useState<string>("IAD");
  const [anycastMitigation, setAnycastMitigation] = useState<boolean>(false);

  // F1 Virtual Traceroute & Packet Race
  const [traceSource, setTraceSource] = useState<string>("SEL");
  const [traceDest, setTraceDest] = useState<string>("LON");
  const [traceActive, setTraceActive] = useState<boolean>(false);
  const [raceNonce, setRaceNonce] = useState<number>(0);

  // F3 Ping Isochrone Reachability Radar
  const [isochroneEnabled, setIsochroneEnabled] = useState<boolean>(false);
  const [isochroneOrigin, setIsochroneOrigin] = useState<string>("SEL");

  // F6 Guided Story Tours & NOC Wallboard Kiosk Mode
  const [activeTourId, setActiveTourId] = useState<string | null>(null);
  const [tourStepIdx, setTourStepIdx] = useState<number>(0);
  const [tourAutoPlay, setTourAutoPlay] = useState<boolean>(true);
  const [kioskMode, setKioskMode] = useState<boolean>(false);

  // P2-2 Hybrid Live Internet Telemetry
  const [liveFeedEnabled, setLiveFeedEnabled] = useState<boolean>(false);
  const [liveTelemetry, setLiveTelemetry] = useState<LiveTelemetryPayload | null>(
    null
  );

  // F8 Web Audio & P3-2 Reduced Motion
  const [audioEnabled, setAudioEnabled] = useState<boolean>(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);

  const [controlsCollapsed, setControlsCollapsed] = useState<boolean>(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);

  const [focusTarget, setFocusTarget] = useState<GlobeFocusTarget | null>(null);
  const [zoomCommand, setZoomCommand] = useState<{ delta: number; nonce: number } | null>(
    null
  );
  const nonceRef = useRef(1);
  const captureFnRef = useRef<(() => string | null) | null>(null);
  const urlInitializedRef = useRef(false);

  const flyTo = useCallback((lat: number, lng: number, distance = 2.08) => {
    nonceRef.current += 1;
    setFocusTarget({ lat, lng, distance, nonce: nonceRef.current });
  }, []);

  // Sync document title with active language
  useEffect(() => {
    document.title =
      lang === "ko"
        ? "NetPulse 3D — 전 세계 63개 주요 도시 해저·위성 네트워크 트래픽 3D 시각화"
        : "NetPulse 3D — Global 63-City Subsea & LEO Network Traffic";
  }, [lang]);

  // Initial mount: UTC sync, mobile responsive dock collapse, prefers-reduced-motion, and URL Deep-Link hydration (P2-3 & P3-2)
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const mql = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      if (mql?.matches) {
        setReducedMotion(true);
        setLayers((prev) => ({ ...prev, autoRotate: false }));
      }

      setUtcHours(getCurrentUtcHours());
      if (window.innerWidth < 960) {
        setControlsCollapsed(true);
        setInspectorOpen(false);
      }

      const params = new URLSearchParams(window.location.search);
      const pScenario = params.get("scenario") as ScenarioId | null;
      if (
        pScenario &&
        [
          "normal",
          "red_sea_cut",
          "transpacific_cut",
          "global_surge",
          "ddos_attack",
        ].includes(pScenario)
      ) {
        setScenario(pScenario);
      }
      const pScope = params.get("scope") as ScopeFilter | null;
      if (pScope && ["all", "international", "domestic"].includes(pScope)) {
        setScopeFilter(pScope);
      }
      const pClass = params.get("class") as TrafficFilter | null;
      if (pClass && ["all", "video", "cloud", "ai", "realtime"].includes(pClass)) {
        setTrafficFilter(pClass);
      }
      const pProv = params.get("provider") as ProviderFilter | null;
      if (
        pProv &&
        ["all", "google", "meta", "microsoft", "aws"].includes(pProv)
      ) {
        setProviderFilter(pProv);
      }
      const pYear = Number(params.get("year"));
      if (Number.isFinite(pYear) && pYear >= 1996 && pYear <= 2028) {
        setMaxRfsYear(Math.round(pYear));
        if (pYear < 2028) setTimelineMode("era");
      }
      const pCuts = params.get("cuts");
      if (pCuts) {
        setCustomCutIds(pCuts.split(",").filter(Boolean));
      }
      if (params.get("leo") === "1") {
        setLayers((prev) => ({ ...prev, leo: true }));
      }
      if (params.get("anycast") === "1") {
        setAnycastMitigation(true);
      }
      const pDdos = params.get("ddos");
      if (pDdos && CITY_BY_CODE.has(pDdos)) {
        setDdosTargetCode(pDdos);
      }
      const pCity = params.get("city");
      if (pCity && CITY_BY_CODE.has(pCity)) {
        setSelectedCountryCode(pCity);
        const hub = CITY_BY_CODE.get(pCity)!;
        flyTo(hub.lat, hub.lng, 1.98);
      }
      const pCor = params.get("corridor");
      if (pCor) {
        setSelectedCorridorId(pCor);
      }
      const pTrace = params.get("trace");
      if (pTrace && pTrace.includes("-")) {
        const [s, d] = pTrace.split("-");
        if (CITY_BY_CODE.has(s) && CITY_BY_CODE.has(d) && s !== d) {
          setTraceSource(s);
          setTraceDest(d);
          setTraceActive(true);
          setDockTab("lab");
        }
      }
      const pIso = params.get("iso");
      if (pIso && CITY_BY_CODE.has(pIso)) {
        setIsochroneOrigin(pIso);
        setIsochroneEnabled(true);
      }

      urlInitializedRef.current = true;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [flyTo]);

  // P2-3 Keep URL query string cleanly synced via replaceState
  useEffect(() => {
    if (!urlInitializedRef.current || typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (scenario !== "normal") params.set("scenario", scenario);
    if (scopeFilter !== "all") params.set("scope", scopeFilter);
    if (trafficFilter !== "all") params.set("class", trafficFilter);
    if (providerFilter !== "all") params.set("provider", providerFilter);
    if (maxRfsYear < 2028) params.set("year", String(maxRfsYear));
    if (customCutIds.length > 0) params.set("cuts", customCutIds.join(","));
    if (layers.leo) params.set("leo", "1");
    if (scenario === "ddos_attack") {
      params.set("ddos", ddosTargetCode);
      if (anycastMitigation) params.set("anycast", "1");
    }
    if (selectedCountryCode) params.set("city", selectedCountryCode);
    if (selectedCorridorId) params.set("corridor", selectedCorridorId);
    if (traceActive) params.set("trace", `${traceSource}-${traceDest}`);
    if (isochroneEnabled) params.set("iso", isochroneOrigin);

    const qs = params.toString();
    const nextUrl = qs
      ? `${window.location.pathname}?${qs}`
      : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [
    scenario,
    scopeFilter,
    trafficFilter,
    providerFilter,
    maxRfsYear,
    customCutIds,
    layers.leo,
    ddosTargetCode,
    anycastMitigation,
    selectedCountryCode,
    selectedCorridorId,
    traceActive,
    traceSource,
    traceDest,
    isochroneEnabled,
    isochroneOrigin,
  ]);

  // P0-1 Optimized telemetry tick: 1000ms gentle UI tick instead of 250ms thrashing!
  useEffect(() => {
    const intervalMs = isPlaying ? 250 : 1000;
    const id = window.setInterval(() => {
      setMicroPhase((p) => p + 0.55);
      if (isPlaying) {
        if (timelineMode === "diurnal") {
          setUtcHours((h) => (h + (playSpeed * 0.25) / 3600) % 24);
        } else {
          setMaxRfsYear((yr) => (yr >= 2028 ? 1996 : yr + 1));
        }
      } else if (isLiveUtc && timelineMode === "diurnal") {
        setUtcHours(getCurrentUtcHours());
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPlaying, playSpeed, isLiveUtc, timelineMode]);

  // P2-2 Fetch Hybrid Live Internet Telemetry when toggled ON (with resilient baseline fallback)
  useEffect(() => {
    if (!liveFeedEnabled) return;
    let cancelled = false;
    const fallbackData: LiveTelemetryPayload = {
      mode: "fallback",
      fetchedAt: new Date().toISOString(),
      sources: ["PeeringDB Curated IX Directory", "Optical Physics Baseline"],
      globalIxpCount: 964,
      peeringDbByCountry: {
        US: { ixpCount: 148, topIxp: "Equinix Ashburn" },
        DE: { ixpCount: 44, topIxp: "DE-CIX Frankfurt" },
        GB: { ixpCount: 38, topIxp: "LINX London" },
        BR: { ixpCount: 37, topIxp: "IX.br São Paulo" },
        FR: { ixpCount: 31, topIxp: "France-IX" },
        JP: { ixpCount: 28, topIxp: "JPIX Tokyo" },
        NL: { ixpCount: 24, topIxp: "AMS-IX" },
        SG: { ixpCount: 14, topIxp: "Equinix SG" },
        KR: { ixpCount: 7, topIxp: "KINX Seoul" },
      },
      outageAlerts: [],
      countryMultipliers: {},
    };

    fetch("/api/live-telemetry")
      .then((r) => (r.ok ? r.json() : fallbackData))
      .then((data: LiveTelemetryPayload) => {
        if (!cancelled) setLiveTelemetry(data ?? fallbackData);
      })
      .catch(() => {
        if (!cancelled) setLiveTelemetry(fallbackData);
      });
    return () => {
      cancelled = true;
    };
  }, [liveFeedEnabled]);

  // Keyboard shortcuts: `K` toggles NOC Wallboard Kiosk mode, `Escape` exits Kiosk or Tour
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.key === "k" || e.key === "K") {
        setKioskMode((v) => !v);
      } else if (e.key === "Escape") {
        if (kioskMode) setKioskMode(false);
        else if (activeTourId) setActiveTourId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [kioskMode, activeTourId]);

  // F6 Kiosk Wallboard auto-spotlight loop (every 9s)
  useEffect(() => {
    if (!kioskMode) return;
    let idx = 0;
    const id = window.setInterval(() => {
      const code = KIOSK_SPOTLIGHT_HUBS[idx % KIOSK_SPOTLIGHT_HUBS.length];
      idx += 1;
      const hub = CITY_BY_CODE.get(code);
      if (hub) {
        setSelectedCountryCode(code);
        setSelectedCorridorId(null);
        flyTo(hub.lat, hub.lng, 2.25);
      }
    }, 9000);
    return () => window.clearInterval(id);
  }, [kioskMode, flyTo]);

  const liveMultiplierMap = useMemo(() => {
    if (!liveFeedEnabled || !liveTelemetry?.countryMultipliers) return undefined;
    return new Map<string, number>(
      Object.entries(liveTelemetry.countryMultipliers)
    );
  }, [liveFeedEnabled, liveTelemetry]);

  const snapshot = useMemo(
    () =>
      computeNetworkSnapshot({
        utcHours,
        scenario,
        trafficFilter,
        scopeFilter,
        providerFilter,
        maxRfsYear,
        customCutIds,
        ddosTargetCode,
        anycastMitigation,
        leoEnabled: layers.leo,
        liveCountryMultipliers: liveMultiplierMap,
        microJitterPhase: microPhase,
      }),
    [
      utcHours,
      scenario,
      trafficFilter,
      scopeFilter,
      providerFilter,
      maxRfsYear,
      customCutIds,
      ddosTargetCode,
      anycastMitigation,
      layers.leo,
      liveMultiplierMap,
      microPhase,
    ]
  );

  const tracerouteResult = useMemo(() => {
    if (!traceActive) return null;
    return computeTraceroutePaths(snapshot, traceSource, traceDest, true);
  }, [traceActive, snapshot, traceSource, traceDest]);

  const isochroneMap = useMemo(() => {
    if (!isochroneEnabled) return null;
    return computeIsochroneMap(snapshot, isochroneOrigin);
  }, [isochroneEnabled, snapshot, isochroneOrigin]);

  const handleSelectCountry = useCallback(
    (code: string | null) => {
      setSelectedCountryCode(code);
      setSelectedCorridorId(null);
      setHighlightedCableName(null);
      if (code) {
        if (!kioskMode) setInspectorOpen(true);
        if (typeof window !== "undefined" && window.innerWidth < 960) {
          setControlsCollapsed(true);
        }
        const hub = CITY_BY_CODE.get(code);
        if (hub) {
          flyTo(hub.lat, hub.lng, 1.98);
          nocAudio.playSelectHub(hub.peakCapacityTbps);
        }
      }
    },
    [flyTo, kioskMode]
  );

  const handleSelectCorridor = useCallback(
    (corridorId: string | null) => {
      setSelectedCorridorId(corridorId);
      setHighlightedCableName(null);
      if (!corridorId) return;
      if (!kioskMode) setInspectorOpen(true);
      if (typeof window !== "undefined" && window.innerWidth < 960) {
        setControlsCollapsed(true);
      }
      const cor = snapshot.corridorById.get(corridorId);
      if (cor) {
        nocAudio.playSelectCorridor(cor.rttMs);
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
    [snapshot.corridorById, flyTo, kioskMode]
  );

  const handleSelectCableFromSearch = useCallback(
    (cable: SubmarineCableRecord) => {
      setLayers((prev) => ({ ...prev, cables: true }));
      setHighlightedCableName(cable.name);
      // Fly camera to middle vertex of first cable segment
      const firstSeg = cable.segments[0];
      if (firstSeg && firstSeg.length > 0) {
        const midPt = firstSeg[Math.floor(firstSeg.length / 2)];
        flyTo(midPt[1], midPt[0], 2.35);
      }
      nocAudio.playSelectCorridor(60);
    },
    [flyTo]
  );

  const handleChangeScenario = useCallback(
    (s: ScenarioId) => {
      setScenario(s);
      if (s === "red_sea_cut") {
        nocAudio.playFaultAlert();
        flyTo(18, 42, 2.38);
      } else if (s === "transpacific_cut") {
        nocAudio.playFaultAlert();
        flyTo(26, -162, 2.72);
      } else if (s === "ddos_attack") {
        nocAudio.playFaultAlert();
        const target = CITY_BY_CODE.get(ddosTargetCode);
        if (target) flyTo(target.lat, target.lng, 2.25);
      } else {
        nocAudio.playRestoreChime();
      }
    },
    [flyTo, ddosTargetCode]
  );

  const handleToggleChaosCut = useCallback((corridorId: string) => {
    setCustomCutIds((prev) => {
      const exists = prev.includes(corridorId);
      if (exists) {
        nocAudio.playRestoreChime();
        return prev.filter((id) => id !== corridorId);
      }
      nocAudio.playFaultAlert();
      return [...prev, corridorId];
    });
  }, []);

  const handleLaunchTraceRace = useCallback(
    (overrideSrc?: string, overrideDst?: string) => {
      const src = overrideSrc ?? traceSource;
      let dst = overrideDst ?? traceDest;
      if (src === dst) {
        dst = src === "LON" ? "SEL" : "LON";
      }
      setTraceSource(src);
      setTraceDest(dst);
      setTraceActive(true);
      setRaceNonce((n) => n + 1);
      nocAudio.playPacketRaceLaunch();

      const hubA = CITY_BY_CODE.get(src);
      const hubB = CITY_BY_CODE.get(dst);
      if (hubA && hubB) {
        const mid = getMidpointCoords(hubA, hubB);
        const distKm = haversineDistanceKm(
          hubA.lat,
          hubA.lng,
          hubB.lat,
          hubB.lng
        );
        const camDist = Math.min(3.85, Math.max(2.25, 1.85 + (distKm / 6371) * 1.1));
        flyTo(mid.lat, mid.lng, camDist);
      }
    },
    [traceSource, traceDest, flyTo]
  );

  // F6 Apply Story Tour Step side-effects cleanly via helper
  const applyStoryStep = useCallback(
    (tourId: string, stepIndex: number) => {
      const tour = STORY_TOURS.find((t) => t.id === tourId);
      if (!tour) return;
      const step = tour.steps[stepIndex];
      if (!step) return;

      if (step.scenario) setScenario(step.scenario);
      if (step.enableLeo !== undefined) {
        setLayers((prev) => ({ ...prev, leo: Boolean(step.enableLeo) }));
      }
      if (step.selectCity !== undefined) {
        setSelectedCountryCode(step.selectCity);
      }
      if (step.selectCorridor !== undefined) {
        setSelectedCorridorId(step.selectCorridor);
      }
      if (step.tracePair) {
        setTraceSource(step.tracePair[0]);
        setTraceDest(step.tracePair[1]);
        setTraceActive(true);
        setRaceNonce((n) => n + 1);
      } else if (step.tracePair === null) {
        setTraceActive(false);
      }
      flyTo(step.lat, step.lng, step.distance);
    },
    [flyTo]
  );

  const handleStartTour = useCallback(
    (tourId: string) => {
      setActiveTourId(tourId);
      setTourStepIdx(0);
      setTourAutoPlay(true);
      applyStoryStep(tourId, 0);
    },
    [applyStoryStep]
  );

  const activeTour = useMemo(
    () => STORY_TOURS.find((t) => t.id === activeTourId) ?? null,
    [activeTourId]
  );

  useEffect(() => {
    if (!activeTour || !tourAutoPlay) return;
    const id = window.setInterval(() => {
      setTourStepIdx((prev) => {
        const next = (prev + 1) % activeTour.steps.length;
        applyStoryStep(activeTour.id, next);
        return next;
      });
    }, 8000);
    return () => window.clearInterval(id);
  }, [activeTour, tourAutoPlay, applyStoryStep]);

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
    setHighlightedCableName(null);
    setTraceActive(false);
    setIsochroneEnabled(false);
    const isPortrait = typeof window !== "undefined" && window.innerWidth < 700;
    flyTo(24, 118, isPortrait ? 3.85 : 2.75);
  }, [flyTo]);

  const handleResetAllModes = useCallback(() => {
    setScenario("normal");
    setTrafficFilter("all");
    setScopeFilter("all");
    setProviderFilter("all");
    setMinBandwidthTbps(0);
    setCustomCutIds([]);
    setTraceActive(false);
    setIsochroneEnabled(false);
    setTimelineMode("diurnal");
    setMaxRfsYear(2028);
    setHighlightedCableName(null);
    setLayers((prev) => ({ ...prev, leo: false }));
    setSelectedCountryCode(null);
    setSelectedCorridorId(null);
    setInspectorOpen(false);
    setActiveTourId(null);
    nocAudio.playRestoreChime();
    const isPortrait = typeof window !== "undefined" && window.innerWidth < 700;
    flyTo(24, 118, isPortrait ? 3.85 : 2.75);
  }, [flyTo]);

  const activeModeTags = useMemo(() => {
    const tags: string[] = [];
    if (scenario !== "normal") {
      tags.push(
        lang === "ko"
          ? SCENARIO_META[scenario].labelKo
          : SCENARIO_META[scenario].labelEn
      );
    }
    if (customCutIds.length > 0) {
      tags.push(
        lang === "ko"
          ? `수동 단선 ${customCutIds.length}개`
          : `${customCutIds.length} manual cuts`
      );
    }
    if (traceActive) {
      tags.push(lang === "ko" ? "경로 추적" : "Traceroute");
    }
    if (isochroneEnabled) {
      tags.push(lang === "ko" ? "등시선 레이더" : "Isochrone");
    }
    if (timelineMode === "era" && maxRfsYear < 2028) {
      tags.push(
        lang === "ko" ? `${maxRfsYear}년 기준` : `Up to ${maxRfsYear}`
      );
    }
    if (providerFilter !== "all") {
      tags.push(HYPERSCALER_META[providerFilter].short);
    }
    if (trafficFilter !== "all") {
      tags.push(
        lang === "ko"
          ? TRAFFIC_CLASS_META[trafficFilter].labelKo
          : TRAFFIC_CLASS_META[trafficFilter].labelEn
      );
    }
    if (scopeFilter !== "all") {
      tags.push(
        scopeFilter === "domestic"
          ? lang === "ko"
            ? "국내"
            : "Domestic"
          : lang === "ko"
            ? "국제"
            : "International"
      );
    }
    if (minBandwidthTbps > 0) {
      tags.push(`${minBandwidthTbps}T+`);
    }
    if (layers.leo) {
      tags.push(lang === "ko" ? "위성망 LEO" : "LEO Mesh");
    }
    return tags;
  }, [
    scenario,
    customCutIds.length,
    traceActive,
    isochroneEnabled,
    timelineMode,
    maxRfsYear,
    providerFilter,
    trafficFilter,
    scopeFilter,
    minBandwidthTbps,
    layers.leo,
    lang,
  ]);

  // P2-3 Share URL, Watermarked PNG Snapshot & CSV Export
  const handleCopyShareUrl = useCallback(() => {
    if (typeof window === "undefined") return;
    void navigator.clipboard?.writeText(window.location.href);
  }, []);

  const handleCapturePng = useCallback(() => {
    const rawDataUrl = captureFnRef.current?.();
    if (!rawDataUrl) return;
    const img = new Image();
    img.onload = () => {
      const out = document.createElement("canvas");
      out.width = img.width;
      out.height = img.height;
      const ctx = out.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);

      // Composite sleek telemetry watermark bar at bottom-left
      const pad = Math.round(out.width * 0.022);
      const boxH = Math.max(54, Math.round(out.height * 0.068));
      const boxW = Math.min(out.width - pad * 2, Math.round(out.width * 0.56));
      ctx.fillStyle = "rgba(6, 15, 29, 0.84)";
      ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(pad, out.height - boxH - pad, boxW, boxH, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#eef4fa";
      ctx.font = `700 ${Math.round(boxH * 0.32)}px sans-serif`;
      ctx.fillText(
        `NetPulse 3D · ${formatTbps(snapshot.filteredGlobalTbps)} · ${snapshot.activeCorridorCount}/150 Trunks`,
        pad + 16,
        out.height - boxH - pad + Math.round(boxH * 0.44)
      );
      ctx.fillStyle = "#38bdf8";
      ctx.font = `500 ${Math.round(boxH * 0.23)}px monospace`;
      ctx.fillText(
        `Scenario: ${scenario.toUpperCase()} | Avg RTT: ${snapshot.avgGlobalRttMs}ms | UTC ${formatClock(utcHours)} | RFS <= ${maxRfsYear}`,
        pad + 16,
        out.height - boxH - pad + Math.round(boxH * 0.78)
      );

      const a = document.createElement("a");
      a.href = out.toDataURL("image/png");
      a.download = `netpulse-3d-${scenario}-${maxRfsYear}.png`;
      a.click();
    };
    img.src = rawDataUrl;
  }, [snapshot, scenario, utcHours, maxRfsYear]);

  const handleExportCsv = useCallback(() => {
    const header = [
      "id",
      "from",
      "to",
      "scope",
      "rfsYear",
      "providers",
      "status",
      "forwardTbps",
      "reverseTbps",
      "totalTbps",
      "filteredTbps",
      "capacityTbps",
      "utilizationPct",
      "rttMs",
      "opticalDistanceKm",
    ].join(",");

    const rows = snapshot.corridors.map((c) =>
      [
        c.id,
        c.from,
        c.to,
        c.scope,
        c.rfsYear,
        `"${c.providers.join("|")}"`,
        c.status,
        c.forwardTbps.toFixed(2),
        c.reverseTbps.toFixed(2),
        c.totalTbps.toFixed(2),
        c.filteredTbps.toFixed(2),
        c.capacityTbps.toFixed(1),
        c.utilizationPct.toFixed(1),
        c.rttMs,
        c.opticalDistanceKm,
      ].join(",")
    );

    const blob = new Blob([[header, ...rows].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `netpulse-3d-telemetry-${scenario}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [snapshot.corridors, scenario]);

  const registerCapture = useCallback(
    (fn: (() => string | null) | null) => {
      captureFnRef.current = fn;
    },
    []
  );

  return (
    <div className={`app-shell ${kioskMode ? "is-kiosk" : ""}`}>
      <NetworkGlobeCanvas
        snapshot={snapshot}
        scenario={scenario}
        lang={lang}
        layers={layers}
        scopeFilter={scopeFilter}
        providerFilter={providerFilter}
        maxRfsYear={maxRfsYear}
        minBandwidthTbps={minBandwidthTbps}
        selectedCountryCode={selectedCountryCode}
        selectedCorridorId={selectedCorridorId}
        hoveredCountryCode={hoveredCountryCode}
        highlightedCableName={highlightedCableName}
        tracerouteResult={tracerouteResult}
        raceNonce={raceNonce}
        isochroneMap={isochroneMap}
        ddosTargetCode={ddosTargetCode}
        anycastMitigation={anycastMitigation}
        reducedMotion={reducedMotion}
        focusTarget={focusTarget}
        zoomCommand={zoomCommand}
        onSelectCountry={handleSelectCountry}
        onSelectCorridor={handleSelectCorridor}
        onHoverCountry={setHoveredCountryCode}
        onCablesLoaded={setCables}
        onRegisterCapture={registerCapture}
      />

      <TopTelemetryBar
        snapshot={snapshot}
        scopeFilter={scopeFilter}
        lang={lang}
        selectedCountryCode={selectedCountryCode}
        cables={cables}
        liveFeedEnabled={liveFeedEnabled}
        liveTelemetry={liveTelemetry}
        audioEnabled={audioEnabled}
        kioskMode={kioskMode}
        onSelectCountry={handleSelectCountry}
        onSelectCorridor={handleSelectCorridor}
        onSelectCable={handleSelectCableFromSearch}
        onToggleLiveFeed={() => setLiveFeedEnabled((v) => !v)}
        onToggleAudio={() => {
          const next = !audioEnabled;
          setAudioEnabled(next);
          nocAudio.setEnabled(next);
        }}
        onToggleKiosk={() => setKioskMode((v) => !v)}
        onCopyShareUrl={handleCopyShareUrl}
        onCapturePng={handleCapturePng}
        onExportCsv={handleExportCsv}
        onToggleLang={() => setLang((l) => (l === "ko" ? "en" : "ko"))}
      />

      {!kioskMode && activeModeTags.length > 0 && (
        <div className="active-mode-banner" id="active-mode-banner" role="status">
          <div className="active-mode-tags">
            <span className="active-mode-dot" aria-hidden="true" />
            {activeModeTags.slice(0, 3).map((tag) => (
              <span key={tag} className="active-mode-chip">
                {tag}
              </span>
            ))}
            {activeModeTags.length > 3 && (
              <span className="active-mode-chip is-more mono">
                +{activeModeTags.length - 3}
              </span>
            )}
          </div>
          <button
            id="active-mode-reset-btn"
            type="button"
            className="active-mode-reset-btn"
            onClick={handleResetAllModes}
          >
            <RotateCcw size={11} />
            <span>{lang === "ko" ? "초기화" : "Reset"}</span>
          </button>
        </div>
      )}

      {!kioskMode && (
        <ControlDock
          snapshot={snapshot}
          scenario={scenario}
          trafficFilter={trafficFilter}
          scopeFilter={scopeFilter}
          providerFilter={providerFilter}
          minBandwidthTbps={minBandwidthTbps}
          layers={layers}
          lang={lang}
          activeTab={dockTab}
          selectedCountryCode={selectedCountryCode}
          selectedCorridorId={selectedCorridorId}
          customCutCount={customCutIds.length}
          ddosTargetCode={ddosTargetCode}
          anycastMitigation={anycastMitigation}
          traceSource={traceSource}
          traceDest={traceDest}
          traceActive={traceActive}
          tracerouteResult={tracerouteResult}
          isochroneEnabled={isochroneEnabled}
          isochroneOrigin={isochroneOrigin}
          isochroneMap={isochroneMap}
          activeTourId={activeTourId}
          collapsed={controlsCollapsed}
          onChangeTab={setDockTab}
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
          onChangeProviderFilter={(p: HyperscalerId | "all") =>
            setProviderFilter(p)
          }
          onChangeMinBandwidth={setMinBandwidthTbps}
          onToggleLayer={handleToggleLayer}
          onClearCustomCuts={() => {
            setCustomCutIds([]);
            nocAudio.playRestoreChime();
          }}
          onChangeDdosTarget={(code) => {
            setDdosTargetCode(code);
            const hub = CITY_BY_CODE.get(code);
            if (hub) flyTo(hub.lat, hub.lng, 2.25);
          }}
          onToggleAnycast={() => {
            setAnycastMitigation((v) => {
              const next = !v;
              if (next) nocAudio.playRestoreChime();
              else nocAudio.playFaultAlert();
              return next;
            });
          }}
          onChangeTraceSource={setTraceSource}
          onChangeTraceDest={setTraceDest}
          onSwapTraceEndpoints={() => {
            setTraceSource(traceDest);
            setTraceDest(traceSource);
            if (traceActive) setRaceNonce((n) => n + 1);
          }}
          onLaunchTraceRace={handleLaunchTraceRace}
          onClearTrace={() => setTraceActive(false)}
          onToggleIsochrone={() => setIsochroneEnabled((v) => !v)}
          onChangeIsochroneOrigin={(code) => {
            setIsochroneOrigin(code);
            setIsochroneEnabled(true);
            const hub = CITY_BY_CODE.get(code);
            if (hub) flyTo(hub.lat, hub.lng, 2.35);
          }}
          onStartTour={handleStartTour}
          onSelectCountry={handleSelectCountry}
          onSelectCorridor={handleSelectCorridor}
        />
      )}

      {!kioskMode &&
        (inspectorOpen ? (
          <TrafficInspector
            snapshot={snapshot}
            lang={lang}
            selectedCountryCode={selectedCountryCode}
            selectedCorridorId={selectedCorridorId}
            highlightedCableName={highlightedCableName}
            liveFeedEnabled={liveFeedEnabled}
            liveTelemetry={liveTelemetry}
            onSelectCountry={handleSelectCountry}
            onSelectCorridor={handleSelectCorridor}
            onToggleChaosCut={handleToggleChaosCut}
            onHighlightCable={(name) => {
              if (name) setLayers((prev) => ({ ...prev, cables: true }));
              setHighlightedCableName(name);
            }}
            onTraceFromCity={(code) => {
              const dst = code === "LON" ? "SEL" : "LON";
              setDockTab("lab");
              setControlsCollapsed(false);
              handleLaunchTraceRace(code, dst);
            }}
            onIsochroneFromCity={(code) => {
              setIsochroneOrigin(code);
              setIsochroneEnabled(true);
              setDockTab("lab");
              setControlsCollapsed(false);
            }}
            onClose={() => {
              setSelectedCountryCode(null);
              setSelectedCorridorId(null);
              setHighlightedCableName(null);
              setInspectorOpen(false);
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
            <span>{lang === "ko" ? "글로벌 요약" : "Overview"}</span>
          </button>
        ))}

      {/* F6 Guided Story Briefing Floating Cinema Overlay */}
      {activeTour && (
        <div className="story-cinema-card" id="story-tour-overlay">
          <div className="story-cinema-top">
            <span className="story-step-pill mono">
              {lang === "ko"
                ? `${activeTour.titleKo} · ${tourStepIdx + 1}/${activeTour.steps.length}`
                : `${activeTour.titleEn} · ${tourStepIdx + 1}/${activeTour.steps.length}`}
            </span>
            <button
              id="story-close-btn"
              type="button"
              className="icon-btn"
              onClick={() => setActiveTourId(null)}
              aria-label="Close guided tour"
            >
              <X size={14} />
            </button>
          </div>
          <h3 className="story-step-title">
            {lang === "ko"
              ? activeTour.steps[tourStepIdx]?.titleKo
              : activeTour.steps[tourStepIdx]?.titleEn}
          </h3>
          <p className="story-step-body">
            {lang === "ko"
              ? activeTour.steps[tourStepIdx]?.bodyKo
              : activeTour.steps[tourStepIdx]?.bodyEn}
          </p>
          <div className="story-controls-row">
            <button
              id="story-prev-btn"
              type="button"
              className="mini-action-btn"
              onClick={() => {
                setTourAutoPlay(false);
                const prev =
                  (tourStepIdx - 1 + activeTour.steps.length) %
                  activeTour.steps.length;
                setTourStepIdx(prev);
                applyStoryStep(activeTour.id, prev);
              }}
            >
              <ChevronLeft size={12} />
              <span>{lang === "ko" ? "이전" : "Prev"}</span>
            </button>
            <button
              id="story-play-toggle-btn"
              type="button"
              className="mini-action-btn"
              onClick={() => setTourAutoPlay((v) => !v)}
            >
              {tourAutoPlay ? <Pause size={11} /> : <Play size={11} />}
              <span>
                {tourAutoPlay
                  ? lang === "ko"
                    ? "자동 진행 중"
                    : "Auto"
                  : lang === "ko"
                    ? "일시정지됨"
                    : "Paused"}
              </span>
            </button>
            <button
              id="story-next-btn"
              type="button"
              className="mini-action-btn"
              onClick={() => {
                setTourAutoPlay(false);
                const next = (tourStepIdx + 1) % activeTour.steps.length;
                setTourStepIdx(next);
                applyStoryStep(activeTour.id, next);
              }}
            >
              <span>{lang === "ko" ? "다음" : "Next"}</span>
              <ChevronRightIcon size={12} />
            </button>
          </div>
        </div>
      )}

      {/* F6 NOC Wallboard Kiosk Floating Exit Pill */}
      {kioskMode && (
        <button
          id="kiosk-exit-pill"
          type="button"
          className="kiosk-exit-pill"
          onClick={() => setKioskMode(false)}
        >
          <MonitorOff size={13} />
          <span>
            {lang === "ko"
              ? "NOC 월보드 자동 순환 중 · 종료 (ESC)"
              : "NOC Wallboard Active · Exit (ESC)"}
          </span>
        </button>
      )}

      {/* Contextual 3D Legend Pill */}
      {!kioskMode && !activeTour && isochroneEnabled && isochroneMap && (
        <div className="context-legend-pill" id="context-legend-pill" aria-label="Isochrone latency legend">
          {(["ultra", "regional", "intercontinental", "remote"] as const).map(
            (band) => {
              const bm = ISOCHRONE_BAND_META[band];
              return (
                <span key={band} className="context-legend-item">
                  <span
                    className="legend-dot"
                    style={{ background: bm.color }}
                  />
                  <span className="mono">{bm.rangeText}</span>
                </span>
              );
            }
          )}
        </div>
      )}
      {!kioskMode &&
        !activeTour &&
        !(isochroneEnabled && isochroneMap) &&
        (selectedCountryCode || selectedCorridorId) && (
          <div className="context-legend-pill" id="context-legend-pill" aria-label="Directional flow legend">
            <span className="context-legend-item">
              <span className="legend-dot" style={{ background: "#22d3ee" }} />
              {lang === "ko" ? "송신 (TX)" : "Outbound TX"}
            </span>
            <span className="context-legend-sep">·</span>
            <span className="context-legend-item">
              <span className="legend-dot" style={{ background: "#fbbf24" }} />
              {lang === "ko" ? "수신 (RX)" : "Inbound RX"}
            </span>
            <span className="context-legend-sep">·</span>
            <span className="context-legend-hint">
              {lang === "ko" ? "ESC 해제" : "ESC to clear"}
            </span>
          </div>
        )}

      {/* Floating camera zoom & quick focus rail */}
      <div className="camera-rail" role="group" aria-label="Camera controls">
        <button
          id="camera-zoom-in-btn"
          type="button"
          className="cam-btn mobile-hide-cam"
          onClick={() => handleZoom(-0.35)}
          title={lang === "ko" ? "확대" : "Zoom in"}
          aria-label="Zoom in"
        >
          <Plus size={16} />
        </button>
        <button
          id="camera-zoom-out-btn"
          type="button"
          className="cam-btn mobile-hide-cam"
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
          title={lang === "ko" ? "지구 전체 초기화" : "Reset global view"}
          aria-label="Reset camera view"
        >
          <RotateCcw size={15} />
        </button>
      </div>

      <TimelineBar
        timelineMode={timelineMode}
        utcHours={utcHours}
        maxRfsYear={maxRfsYear}
        scenario={scenario}
        isPlaying={isPlaying}
        playSpeed={playSpeed}
        isLiveUtc={isLiveUtc}
        lang={lang}
        selectedCountryCode={selectedCountryCode}
        selectedCorridorId={selectedCorridorId}
        cables={cables}
        activeCorridorCount={snapshot.activeCorridorCount}
        onChangeTimelineMode={(m) => {
          setIsPlaying(false);
          setTimelineMode(m);
          if (m === "diurnal") {
            setMaxRfsYear(2028);
          } else if (maxRfsYear >= 2028) {
            setMaxRfsYear(2008);
          }
        }}
        onChangeUtcHours={(h) => {
          setIsLiveUtc(false);
          setIsPlaying(false);
          setUtcHours(h);
        }}
        onChangeMaxRfsYear={(yr) => {
          setIsPlaying(false);
          setMaxRfsYear(yr);
        }}
        onTogglePlay={() => {
          if (timelineMode === "diurnal") setIsLiveUtc(false);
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
