import { COUNTRY_BY_CODE, COUNTRY_HUBS } from "./countries";
import { CORRIDOR_DEFINITIONS } from "./corridors";
import type {
  CorridorStatus,
  GlobalNetworkSnapshot,
  ScenarioId,
  SimulatedCorridor,
  SimulatedCountryStats,
  TrafficClass,
  TrafficFilter,
} from "./types";

const EARTH_RADIUS_KM = 6371;
const TRAFFIC_CLASSES: TrafficClass[] = ["video", "cloud", "ai", "realtime"];

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_KM * c;
}

const CORRIDOR_DISTANCES = new Map<string, number>(
  CORRIDOR_DEFINITIONS.map((cor) => {
    const a = COUNTRY_BY_CODE.get(cor.from);
    const b = COUNTRY_BY_CODE.get(cor.to);
    if (!a || !b) return [cor.id, 3000];
    return [cor.id, haversineDistanceKm(a.lat, a.lng, b.lat, b.lng)];
  })
);

function gaussian(diff: number, sigma: number): number {
  return Math.exp(-(diff * diff) / (2 * sigma * sigma));
}

function circularHourDiff(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2) % 24;
  return d > 12 ? 24 - d : d;
}

/**
 * Computes realistic regional diurnal multiplier (0.58 - 1.34) based on local solar hour.
 * Combines daytime business/cloud peak (14:00) and evening video/CDN prime-time peak (21:30).
 */
export function getLocalDiurnalFactor(utcHours: number, utcOffset: number): number {
  const localHour = ((utcHours + utcOffset) % 24 + 24) % 24;
  const businessWave = 0.28 * gaussian(circularHourDiff(localHour, 14.0), 3.6);
  const eveningWave = 0.48 * gaussian(circularHourDiff(localHour, 21.5), 3.2);
  return 0.58 + businessWave + eveningWave;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function determineStatus(
  utilizationPct: number,
  isSevered: boolean,
  isRerouted: boolean
): CorridorStatus {
  if (isSevered) return "severed";
  if (utilizationPct >= 86) return "congested";
  if (isRerouted) return "rerouted";
  if (utilizationPct >= 70) return "elevated";
  return "normal";
}

export function computeNetworkSnapshot(
  utcHours: number,
  scenario: ScenarioId,
  trafficFilter: TrafficFilter,
  microJitterPhase = 0
): GlobalNetworkSnapshot {
  const corridors: SimulatedCorridor[] = [];
  const corridorById = new Map<string, SimulatedCorridor>();

  const countryAcc = new Map<
    string,
    {
      outbound: number;
      inbound: number;
      filtered: number;
      incidentCapacity: number;
      rttWeightedSum: number;
      rttWeight: number;
      activePeers: number;
      severedPeers: number;
      hasCongested: boolean;
      hasRerouted: boolean;
      hasElevated: boolean;
      mixTbps: Record<TrafficClass, number>;
    }
  >();

  for (const hub of COUNTRY_HUBS) {
    countryAcc.set(hub.code, {
      outbound: 0,
      inbound: 0,
      filtered: 0,
      incidentCapacity: 0,
      rttWeightedSum: 0,
      rttWeight: 0,
      activePeers: 0,
      severedPeers: 0,
      hasCongested: false,
      hasRerouted: false,
      hasElevated: false,
      mixTbps: { video: 0, cloud: 0, ai: 0, realtime: 0 },
    });
  }

  let totalGlobalTbps = 0;
  let filteredGlobalTbps = 0;
  let activeCorridorCount = 0;
  let severedCorridorCount = 0;
  let congestedCorridorCount = 0;
  let reroutedCorridorCount = 0;
  let globalRttWeighted = 0;
  let globalRttWeight = 0;

  const classTotalsTbps: Record<TrafficClass, number> = {
    video: 0,
    cloud: 0,
    ai: 0,
    realtime: 0,
  };

  for (const def of CORRIDOR_DEFINITIONS) {
    const hubA = COUNTRY_BY_CODE.get(def.from)!;
    const hubB = COUNTRY_BY_CODE.get(def.to)!;
    const distKm = CORRIDOR_DISTANCES.get(def.id) ?? 3000;
    const opticalDistanceKm = Math.round(distKm * 1.28);

    const factorA = getLocalDiurnalFactor(utcHours, hubA.utcOffset);
    const factorB = getLocalDiurnalFactor(utcHours, hubB.utcOffset);
    const corridorDiurnal = 0.52 * factorA + 0.48 * factorB;

    const phaseSeed = (hashSeed(def.id) % 1000) / 1000;
    const micro = 1 + 0.016 * Math.sin(microJitterPhase * 1.15 + phaseSeed * Math.PI * 2);

    let forwardTbps = def.baseForwardTbps * (0.45 * factorA + 0.55 * factorB) * micro;
    let reverseTbps = def.baseReverseTbps * (0.55 * factorA + 0.45 * factorB) * micro;
    let capacityTbps = def.capacityTbps;
    let isSevered = false;
    let isRerouted = false;
    let rttPenaltyMs = 0;
    let rerouteNoteKo: string | undefined;
    let rerouteNoteEn: string | undefined;

    const mixShare: Record<TrafficClass, number> = { ...def.mix };

    // Apply scenario physics
    if (scenario === "red_sea_cut") {
      if (def.routeGroup === "red_sea") {
        isSevered = true;
        forwardTbps = 0;
        reverseTbps = 0;
        rerouteNoteKo =
          "홍해·수에즈 해저 광케이블(SEA-ME-WE·AAE-1) 단선으로 트래픽이 아프리카 희망봉 및 태평양 우회로로 전환되었습니다.";
        rerouteNoteEn =
          "Severed in the Red Sea / Suez corridor (SEA-ME-WE / AAE-1). Traffic dynamically shifted to Cape of Good Hope & Trans-Pacific paths.";
      } else if (def.routeGroup === "africa_cape") {
        forwardTbps *= 1.82;
        reverseTbps *= 1.78;
        isRerouted = true;
        rttPenaltyMs = 92;
        rerouteNoteKo = "홍해 장애 우회 트래픽 집중 (아프리카 희망봉 2Africa·Equiano 경로, +92ms 지연 증가)";
        rerouteNoteEn = "Carrying Red Sea reroute overflow via Cape of Good Hope (2Africa / Equiano, +92 ms RTT penalty).";
      } else if (def.routeGroup === "eurasia_terrestrial") {
        forwardTbps *= 1.48;
        reverseTbps *= 1.44;
        isRerouted = true;
        rttPenaltyMs = 46;
        rerouteNoteKo = "홍해 해저케이블 장애로 유라시아 육상 백본 우회 부하 급증 (+46ms)";
        rerouteNoteEn = "Absorbing Red Sea failover load on Eurasia terrestrial trunks (+46 ms RTT).";
      } else if (def.routeGroup === "transpacific" && (def.to === "SG" || def.to === "JP" || def.to === "KR")) {
        forwardTbps *= 1.24;
        reverseTbps *= 1.22;
        isRerouted = true;
        rttPenaltyMs = 34;
        rerouteNoteKo = "유럽-아시아 직결 단선으로 태평양 횡단 우회 트래픽 유입";
        rerouteNoteEn = "Handling Europe-Asia overflow routed eastward across the Pacific.";
      } else if (def.routeGroup === "transatlantic") {
        forwardTbps *= 1.18;
        reverseTbps *= 1.16;
        isRerouted = true;
        rttPenaltyMs = 14;
        rerouteNoteKo = "유럽발 아시아 우회 트래픽 대서양 구간 분산";
        rerouteNoteEn = "Carrying redistributed Europe-to-Asia transit across North Atlantic.";
      }
    } else if (scenario === "transpacific_cut") {
      if (def.id === "US-JP" || def.id === "US-CN") {
        isSevered = true;
        forwardTbps = 0;
        reverseTbps = 0;
        rerouteNoteKo =
          "북태평양 해구 단층 케이블 장애로 직결 트렁크가 차단되어 남태평양·호주·싱가포르 경로로 우회 중입니다.";
        rerouteNoteEn =
          "North Pacific trench trunk severed. Traffic rerouted south via Taiwan, Singapore, Australia & Eurasia.";
      } else if (def.id === "KR-US" || def.id === "US-TW") {
        capacityTbps = def.capacityTbps * 0.44;
        forwardTbps *= 0.62;
        reverseTbps *= 0.6;
        isRerouted = true;
        rttPenaltyMs = 58;
        rerouteNoteKo = "북태평양 직결 회선 일부 손상으로 대역폭 56% 축소 및 잔여 회선 혼잡 발생";
        rerouteNoteEn = "Partial trunk loss in North Pacific: 56% capacity degraded with heavy queueing.";
      } else if (def.routeGroup === "oceania" || def.id === "JP-SG" || def.id === "KR-SG" || def.id === "US-SG" || def.id === "TW-SG") {
        forwardTbps *= 1.56;
        reverseTbps *= 1.52;
        isRerouted = true;
        rttPenaltyMs = 74;
        rerouteNoteKo = "북태평양 장애로 남태평양·싱가포르·호주 경유 우회 트래픽 집중 (+74ms)";
        rerouteNoteEn = "Absorbing North Pacific failover traffic via South Pacific / SG / AU (+74 ms RTT).";
      } else if (def.routeGroup === "red_sea" || def.routeGroup === "eurasia_terrestrial") {
        forwardTbps *= 1.32;
        reverseTbps *= 1.29;
        isRerouted = true;
        rttPenaltyMs = 42;
        rerouteNoteKo = "동아시아발 미주 트래픽 유라시아·홍해 서향 우회 유입";
        rerouteNoteEn = "Carrying westward East Asia → US rerouted traffic across Eurasia & Red Sea.";
      }
    } else if (scenario === "global_surge") {
      // Volumetric live-stream + AI sync + DDoS surge on top IXP hubs
      const majorBoost = def.capacityTbps >= 50 ? 1.58 : 1.38;
      forwardTbps *= majorBoost;
      reverseTbps *= majorBoost * 0.96;
      mixShare.video = Math.min(0.62, mixShare.video + 0.14);
      mixShare.ai = Math.min(0.45, mixShare.ai + 0.08);
      const sum = mixShare.video + mixShare.cloud + mixShare.ai + mixShare.realtime;
      for (const k of TRAFFIC_CLASSES) mixShare[k] /= sum;
      rttPenaltyMs = def.capacityTbps >= 60 ? 28 : 16;
      rerouteNoteKo = "글로벌 라이브 스트리밍 피크 및 볼륨메트릭 트래픽 급증으로 백본 포화 주의";
      rerouteNoteEn = "Global live-stream peak & volumetric burst driving elevated trunk utilization.";
    }

    // Clamp slightly below physical cap unless severely stressed (cap visual at 99.4%)
    const rawTotal = forwardTbps + reverseTbps;
    const maxRenderable = capacityTbps * 0.994;
    if (!isSevered && rawTotal > maxRenderable && capacityTbps > 0) {
      const ratio = maxRenderable / rawTotal;
      forwardTbps *= ratio;
      reverseTbps *= ratio;
    }

    const totalTbps = isSevered ? 0 : forwardTbps + reverseTbps;
    const utilizationPct = isSevered
      ? 0
      : Math.min(100, (totalTbps / Math.max(1, capacityTbps)) * 100);

    // Silica optical fiber speed ~200 km/ms => round trip = (2 * opticalDistanceKm) / 200 = opticalDistanceKm / 100
    const baseRtt = opticalDistanceKm / 100 + 8;
    const queuePenalty =
      utilizationPct > 76 ? Math.pow((utilizationPct - 76) / 9, 2) * 6.5 : 0;
    const rttMs = isSevered ? 0 : Math.round(baseRtt + queuePenalty + rttPenaltyMs);

    const status = determineStatus(utilizationPct, isSevered, isRerouted);

    const mixTbps: Record<TrafficClass, number> = {
      video: totalTbps * mixShare.video,
      cloud: totalTbps * mixShare.cloud,
      ai: totalTbps * mixShare.ai,
      realtime: totalTbps * mixShare.realtime,
    };

    const classMultiplier =
      trafficFilter === "all" ? 1 : mixShare[trafficFilter];
    const filteredForwardTbps = forwardTbps * classMultiplier;
    const filteredReverseTbps = reverseTbps * classMultiplier;
    const filteredTbps = totalTbps * classMultiplier;

    // Slight diurnal bias check so corridorDiurnal isn't unused
    void corridorDiurnal;

    const sim: SimulatedCorridor = {
      id: def.id,
      from: def.from,
      to: def.to,
      routeGroup: def.routeGroup,
      cableNames: def.cableNames,
      forwardTbps,
      reverseTbps,
      totalTbps,
      filteredForwardTbps,
      filteredReverseTbps,
      filteredTbps,
      capacityTbps,
      utilizationPct,
      rttMs,
      distanceKm: Math.round(distKm),
      opticalDistanceKm,
      status,
      mixTbps,
      mixShare,
      rerouteNoteKo,
      rerouteNoteEn,
    };

    corridors.push(sim);
    corridorById.set(sim.id, sim);

    totalGlobalTbps += totalTbps;
    filteredGlobalTbps += filteredTbps;
    for (const k of TRAFFIC_CLASSES) classTotalsTbps[k] += mixTbps[k];

    if (isSevered) {
      severedCorridorCount++;
    } else {
      activeCorridorCount++;
      globalRttWeighted += rttMs * totalTbps;
      globalRttWeight += totalTbps;
    }
    if (status === "congested") congestedCorridorCount++;
    if (status === "rerouted") reroutedCorridorCount++;

    // Accumulate country stats (from = outbound forward / inbound reverse)
    const accA = countryAcc.get(def.from)!;
    const accB = countryAcc.get(def.to)!;

    accA.outbound += forwardTbps;
    accA.inbound += reverseTbps;
    accA.filtered += filteredTbps;
    accA.incidentCapacity += capacityTbps;

    accB.outbound += reverseTbps;
    accB.inbound += forwardTbps;
    accB.filtered += filteredTbps;
    accB.incidentCapacity += capacityTbps;

    for (const k of TRAFFIC_CLASSES) {
      accA.mixTbps[k] += mixTbps[k];
      accB.mixTbps[k] += mixTbps[k];
    }

    if (isSevered) {
      accA.severedPeers++;
      accB.severedPeers++;
    } else {
      accA.activePeers++;
      accB.activePeers++;
      accA.rttWeightedSum += rttMs * totalTbps;
      accA.rttWeight += totalTbps;
      accB.rttWeightedSum += rttMs * totalTbps;
      accB.rttWeight += totalTbps;
    }

    if (status === "congested") {
      accA.hasCongested = true;
      accB.hasCongested = true;
    }
    if (status === "rerouted") {
      accA.hasRerouted = true;
      accB.hasRerouted = true;
    }
    if (status === "elevated") {
      accA.hasElevated = true;
      accB.hasElevated = true;
    }
  }

  const countryStats = new Map<string, SimulatedCountryStats>();
  const sumCountryTraffic = Array.from(countryAcc.values()).reduce(
    (s, a) => s + a.outbound + a.inbound,
    0
  );

  for (const hub of COUNTRY_HUBS) {
    const acc = countryAcc.get(hub.code)!;
    const totalTbps = acc.outbound + acc.inbound;
    const effectiveCap = Math.max(hub.peakCapacityTbps, acc.incidentCapacity);
    const utilizationPct = Math.min(
      100,
      (totalTbps / Math.max(1, effectiveCap)) * 100
    );
    const status: CorridorStatus =
      acc.severedPeers > 0 && acc.activePeers === 0
        ? "severed"
        : acc.hasCongested || utilizationPct >= 86
          ? "congested"
          : acc.hasRerouted
            ? "rerouted"
            : acc.hasElevated || utilizationPct >= 70
              ? "elevated"
              : "normal";

    countryStats.set(hub.code, {
      code: hub.code,
      outboundTbps: acc.outbound,
      inboundTbps: acc.inbound,
      totalTbps,
      filteredTbps: acc.filtered,
      peakCapacityTbps: effectiveCap,
      utilizationPct,
      globalSharePct:
        sumCountryTraffic > 0 ? (totalTbps / sumCountryTraffic) * 100 : 0,
      avgRttMs:
        acc.rttWeight > 0 ? Math.round(acc.rttWeightedSum / acc.rttWeight) : 0,
      activePeers: acc.activePeers,
      severedPeers: acc.severedPeers,
      status,
      mixTbps: acc.mixTbps,
    });
  }

  return {
    utcHours,
    scenario,
    trafficFilter,
    totalGlobalTbps,
    filteredGlobalTbps,
    activeCorridorCount,
    severedCorridorCount,
    congestedCorridorCount,
    reroutedCorridorCount,
    avgGlobalRttMs:
      globalRttWeight > 0 ? Math.round(globalRttWeighted / globalRttWeight) : 0,
    corridors,
    corridorById,
    countryStats,
    classTotalsTbps,
  };
}

/**
 * Generates 24 hourly samples for the global traffic SVG curve on the bottom timeline.
 */
export function computeDiurnalCurve(scenario: ScenarioId): number[] {
  const pts: number[] = [];
  for (let h = 0; h < 24; h++) {
    const snap = computeNetworkSnapshot(h, scenario, "all", 0);
    pts.push(Math.round(snap.totalGlobalTbps));
  }
  return pts;
}

export function getCurrentUtcHours(): number {
  const now = new Date();
  return now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
}

export function formatClock(hours: number): string {
  const normalized = ((hours % 24) + 24) % 24;
  const h = Math.floor(normalized);
  const m = Math.floor((normalized - h) * 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatTbps(val: number): string {
  if (val >= 1000) return `${(val / 1000).toFixed(2)} Pbps`;
  if (val >= 100) return `${val.toFixed(0)} Tbps`;
  return `${val.toFixed(1)} Tbps`;
}

export function formatTbpsNumber(val: number): string {
  if (val >= 1000) return `${(val / 1000).toFixed(2)}`;
  if (val >= 100) return `${val.toFixed(0)}`;
  return `${val.toFixed(1)}`;
}
