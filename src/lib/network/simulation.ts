import { CITY_BY_CODE, CITY_HUBS } from "./countries";
import { CORRIDOR_DEFINITIONS } from "./corridors";
import { ANYCAST_SCRUBBER_CODES, inferCorridorMetadata } from "./metadata";
import type {
  AggregatedCountryStats,
  CorridorStatus,
  GlobalNetworkSnapshot,
  HyperscalerId,
  ProviderFilter,
  ScenarioId,
  ScopeFilter,
  SimulatedCityStats,
  SimulatedCorridor,
  SnapshotOptions,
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

const CORRIDOR_DISTANCES = new Map<string, number>();
const CORRIDOR_ENRICHED_META = new Map<
  string,
  { rfsYear: number; providers: HyperscalerId[] }
>();

for (const cor of CORRIDOR_DEFINITIONS) {
  const a = CITY_BY_CODE.get(cor.from);
  const b = CITY_BY_CODE.get(cor.to);
  CORRIDOR_DISTANCES.set(
    cor.id,
    a && b ? haversineDistanceKm(a.lat, a.lng, b.lat, b.lng) : 3000
  );
  CORRIDOR_ENRICHED_META.set(cor.id, inferCorridorMetadata(cor));
}

function gaussian(diff: number, sigma: number): number {
  return Math.exp(-(diff * diff) / (2 * sigma * sigma));
}

function circularHourDiff(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2) % 24;
  return d > 12 ? 24 - d : d;
}

export function getLocalDiurnalFactor(utcHours: number, utcOffset: number): number {
  const localHour = (((utcHours + utcOffset) % 24) + 24) % 24;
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

interface WorkingCorridor {
  id: string;
  from: string;
  to: string;
  scope: "international" | "domestic";
  routeGroup: SimulatedCorridor["routeGroup"];
  cableNames: string[];
  rfsYear: number;
  providers: HyperscalerId[];
  isCustomCut: boolean;
  isEraActive: boolean;
  passesProviderFilter: boolean;
  origForwardTbps: number;
  origReverseTbps: number;
  forwardTbps: number;
  reverseTbps: number;
  capacityTbps: number;
  isSevered: boolean;
  isRerouted: boolean;
  rttPenaltyMs: number;
  distKm: number;
  opticalDistanceKm: number;
  mixShare: Record<TrafficClass, number>;
  rerouteNoteKo?: string;
  rerouteNoteEn?: string;
}

/**
 * Finds shortest surviving path between `source` and `target` across non-severed working corridors
 * so manual Chaos Cuts dynamically redistribute traffic onto real surviving detours.
 */
function findSurvivingDetourPath(
  source: string,
  target: string,
  adj: Map<string, Array<{ neighbor: string; corIdx: number; cost: number }>>
): Array<{ corIdx: number; forwardAligned: boolean }> | null {
  if (source === target) return null;
  const dist = new Map<string, number>();
  const prev = new Map<
    string,
    { node: string; corIdx: number; neighborFrom: string }
  >();
  const visited = new Set<string>();

  dist.set(source, 0);

  while (true) {
    let u: string | null = null;
    let best = Infinity;
    for (const [node, d] of dist.entries()) {
      if (!visited.has(node) && d < best) {
        best = d;
        u = node;
      }
    }
    if (!u || u === target) break;
    visited.add(u);

    const edges = adj.get(u) ?? [];
    for (const edge of edges) {
      if (visited.has(edge.neighbor)) continue;
      const alt = best + edge.cost;
      if (alt < (dist.get(edge.neighbor) ?? Infinity)) {
        dist.set(edge.neighbor, alt);
        prev.set(edge.neighbor, {
          node: u,
          corIdx: edge.corIdx,
          neighborFrom: u,
        });
      }
    }
  }

  if (!prev.has(target)) return null;
  const steps: Array<{ corIdx: number; forwardAligned: boolean }> = [];
  let cur = target;
  while (cur !== source) {
    const step = prev.get(cur);
    if (!step) return null;
    const def = CORRIDOR_DEFINITIONS[step.corIdx];
    steps.push({
      corIdx: step.corIdx,
      forwardAligned: def.from === step.node,
    });
    cur = step.node;
  }
  steps.reverse();
  return steps;
}

export function computeNetworkSnapshot(
  utcHoursOrOpts: number | SnapshotOptions,
  scenarioArg: ScenarioId = "normal",
  trafficFilterArg: TrafficFilter = "all",
  microJitterPhaseArg = 0
): GlobalNetworkSnapshot {
  const opts: SnapshotOptions =
    typeof utcHoursOrOpts === "number"
      ? {
          utcHours: utcHoursOrOpts,
          scenario: scenarioArg,
          trafficFilter: trafficFilterArg,
          microJitterPhase: microJitterPhaseArg,
        }
      : utcHoursOrOpts;

  const utcHours = opts.utcHours;
  const scenario = opts.scenario;
  const trafficFilter: TrafficFilter = opts.trafficFilter ?? "all";
  const scopeFilter: ScopeFilter = opts.scopeFilter ?? "all";
  const providerFilter: ProviderFilter = opts.providerFilter ?? "all";
  const maxRfsYear = opts.maxRfsYear ?? 2028;
  const customCuts = new Set<string>(opts.customCutIds ?? []);
  const ddosTargetCode = opts.ddosTargetCode ?? "IAD";
  const anycastMitigation = opts.anycastMitigation ?? false;
  const leoEnabled = opts.leoEnabled ?? false;
  const liveMultipliers = opts.liveCountryMultipliers;
  const microJitterPhase = opts.microJitterPhase ?? 0;

  // Historical global traffic capacity scale factor when scrubbing pre-2026 eras
  const eraVolumeScale =
    maxRfsYear >= 2025
      ? 1.0
      : Math.max(0.18, Math.pow((maxRfsYear - 1994) / 31, 1.35));

  const working: WorkingCorridor[] = [];
  let leoOffloadTbps = 0;
  let scrubbedGlobalTbps = 0;
  const scrubbedByCity = new Map<string, number>();

  // Pass 1: Base traffic, preset scenario physics, RFS era filter, and live telemetry multipliers
  for (const def of CORRIDOR_DEFINITIONS) {
    const hubA = CITY_BY_CODE.get(def.from)!;
    const hubB = CITY_BY_CODE.get(def.to)!;
    const distKm = CORRIDOR_DISTANCES.get(def.id) ?? 2000;
    const opticalDistanceKm = Math.round(
      distKm * (def.scope === "domestic" ? 1.18 : 1.28)
    );
    const meta = CORRIDOR_ENRICHED_META.get(def.id)!;
    const isEraActive = meta.rfsYear <= maxRfsYear;
    const passesProviderFilter =
      providerFilter === "all" || meta.providers.includes(providerFilter);
    const isCustomCut = customCuts.has(def.id);

    const factorA = getLocalDiurnalFactor(utcHours, hubA.utcOffset);
    const factorB = getLocalDiurnalFactor(utcHours, hubB.utcOffset);

    const liveMultA = liveMultipliers?.get(hubA.countryCode) ?? 1.0;
    const liveMultB = liveMultipliers?.get(hubB.countryCode) ?? 1.0;
    const liveMult = (liveMultA + liveMultB) * 0.5;

    const phaseSeed = (hashSeed(def.id) % 1000) / 1000;
    const micro =
      1 + 0.015 * Math.sin(microJitterPhase * 1.15 + phaseSeed * Math.PI * 2);

    let forwardTbps =
      def.baseForwardTbps *
      (0.45 * factorA + 0.55 * factorB) *
      micro *
      eraVolumeScale *
      liveMult;
    let reverseTbps =
      def.baseReverseTbps *
      (0.55 * factorA + 0.45 * factorB) *
      micro *
      eraVolumeScale *
      liveMult;

    const origForwardTbps = forwardTbps;
    const origReverseTbps = reverseTbps;

    let capacityTbps =
      def.capacityTbps * (maxRfsYear >= 2024 ? 1 : Math.max(0.32, eraVolumeScale * 1.12));
    let isSevered = false;
    let isRerouted = false;
    let rttPenaltyMs = 0;
    let rerouteNoteKo: string | undefined;
    let rerouteNoteEn: string | undefined;

    const mixShare: Record<TrafficClass, number> = { ...def.mix };

    if (!isEraActive) {
      forwardTbps = 0;
      reverseTbps = 0;
    } else if (scenario === "red_sea_cut") {
      if (def.routeGroup === "red_sea") {
        isSevered = true;
        forwardTbps = 0;
        reverseTbps = 0;
        rerouteNoteKo =
          "홍해·수에즈 해저 광케이블(마르세유·팔레르모 ↔ 카이로·제다·두바이·뭄바이) 단선으로 트래픽이 케이프타운·라고스 우회로 및 태평양으로 전환되었습니다.";
        rerouteNoteEn =
          "Severed in the Red Sea / Suez corridor (Marseille/Palermo ↔ Cairo/Jeddah/Dubai/Mumbai). Shifted to Cape Town/Lagos & Trans-Pacific paths.";
      } else if (def.routeGroup === "africa_cape") {
        forwardTbps *= 1.82;
        reverseTbps *= 1.78;
        isRerouted = true;
        rttPenaltyMs = 92;
        rerouteNoteKo =
          "홍해 단선 우회 트래픽 집중 (리스본·라고스·케이프타운·몸바사 2Africa 경로, +92ms)";
        rerouteNoteEn =
          "Carrying Red Sea reroute overflow via Lisbon/Lagos/Cape Town/Mombasa (+92 ms RTT).";
      } else if (def.routeGroup === "eurasia_terrestrial") {
        forwardTbps *= 1.48;
        reverseTbps *= 1.44;
        isRerouted = true;
        rttPenaltyMs = 46;
        rerouteNoteKo =
          "홍해 단선으로 유라시아 육상 백본(이스탄불·모스크바·프랑크푸르트) 우회 부하 급증 (+46ms)";
        rerouteNoteEn =
          "Absorbing Red Sea failover load on Eurasia terrestrial trunks (+46 ms RTT).";
      } else if (
        def.routeGroup === "transpacific" &&
        (def.to === "SIN" || def.to === "TYO" || def.from === "PUS")
      ) {
        forwardTbps *= 1.24;
        reverseTbps *= 1.22;
        isRerouted = true;
        rttPenaltyMs = 34;
        rerouteNoteKo = "유럽-아시아 직결 단선으로 태평양 횡단 우회 트래픽 유입";
        rerouteNoteEn =
          "Handling Europe-Asia overflow routed eastward across the Pacific.";
      } else if (def.routeGroup === "transatlantic") {
        forwardTbps *= 1.18;
        reverseTbps *= 1.16;
        isRerouted = true;
        rttPenaltyMs = 14;
        rerouteNoteKo = "유럽발 아시아 우회 트래픽 대서양 도시 간 구간 분산";
        rerouteNoteEn =
          "Carrying redistributed Europe-to-Asia transit across North Atlantic cities.";
      }
    } else if (scenario === "transpacific_cut") {
      if (def.id === "LAX-TYO" || def.id === "SEA-TYO" || def.id === "SEA-SHA") {
        isSevered = true;
        forwardTbps = 0;
        reverseTbps = 0;
        rerouteNoteKo =
          "북태평양 해구 케이블 장애로 직결 트렁크(LA/시애틀 ↔ 도쿄·상하이)가 차단되어 괌(GUM)·싱가포르·시드니 경로로 우회 중입니다.";
        rerouteNoteEn =
          "North Pacific trench trunk severed (LAX/SEA ↔ TYO/SHA). Traffic rerouted via Guam, Singapore & Sydney.";
      } else if (
        def.id === "PUS-LAX" ||
        def.id === "PUS-SEA" ||
        def.id === "SFO-TYO" ||
        def.id === "SFO-TPE"
      ) {
        capacityTbps = capacityTbps * 0.44;
        forwardTbps *= 0.62;
        reverseTbps *= 0.6;
        isRerouted = true;
        rttPenaltyMs = 58;
        rerouteNoteKo =
          "북태평양 직결 회선 일부 손상으로 대역폭 56% 축소 및 잔여 회선 혼잡 발생";
        rerouteNoteEn =
          "Partial trunk loss in North Pacific: 56% capacity degraded with heavy queueing.";
      } else if (
        def.from === "GUM" ||
        def.to === "GUM" ||
        def.routeGroup === "oceania" ||
        def.id === "PUS-SIN" ||
        def.id === "TYO-SIN" ||
        def.id === "LAX-SIN"
      ) {
        forwardTbps *= 1.56;
        reverseTbps *= 1.52;
        isRerouted = true;
        rttPenaltyMs = 74;
        rerouteNoteKo =
          "북태평양 장애로 괌 중계 허브·싱가포르·시드니 남태평양 우회 트래픽 집중 (+74ms)";
        rerouteNoteEn =
          "Absorbing North Pacific failover traffic via Guam, Singapore & Sydney (+74 ms RTT).";
      } else if (
        def.routeGroup === "red_sea" ||
        def.routeGroup === "eurasia_terrestrial"
      ) {
        forwardTbps *= 1.3;
        reverseTbps *= 1.27;
        isRerouted = true;
        rttPenaltyMs = 42;
        rerouteNoteKo = "동아시아발 미주 트래픽 유라시아·홍해 서향 우회 유입";
        rerouteNoteEn =
          "Carrying westward East Asia → Americas failover via Eurasia & Red Sea.";
      }
    } else if (scenario === "global_surge") {
      const majorBoost = def.capacityTbps >= 50 ? 1.54 : 1.36;
      forwardTbps *= majorBoost;
      reverseTbps *= majorBoost * 0.96;
      mixShare.video = Math.min(0.62, mixShare.video + 0.14);
      mixShare.ai = Math.min(0.45, mixShare.ai + 0.08);
      const sum =
        mixShare.video + mixShare.cloud + mixShare.ai + mixShare.realtime;
      for (const k of TRAFFIC_CLASSES) mixShare[k] /= sum;
      rttPenaltyMs = def.capacityTbps >= 60 ? 28 : 16;
      rerouteNoteKo =
        "글로벌 라이브 스트리밍 피크 및 볼륨메트릭 트래픽 급증으로 주요 도시 백본 포화 주의";
      rerouteNoteEn =
        "Global live-stream peak & volumetric burst driving elevated city trunk utilization.";
    } else if (scenario === "ddos_attack") {
      const hitsTarget = def.from === ddosTargetCode || def.to === ddosTargetCode;
      const nearScrubber =
        ANYCAST_SCRUBBER_CODES.has(def.from) || ANYCAST_SCRUBBER_CODES.has(def.to);

      if (hitsTarget) {
        const attackBurst = Math.max(18, capacityTbps * 0.68);
        if (anycastMitigation) {
          // 84% of volumetric DDoS absorbed upstream at Anycast scrubbing centers
          const residual = attackBurst * 0.14;
          if (def.to === ddosTargetCode) forwardTbps += residual;
          else reverseTbps += residual;
          const mitigated = attackBurst * 0.86;
          scrubbedGlobalTbps += mitigated;
          const scrubberPeer =
            def.from === ddosTargetCode ? def.to : def.from;
          const creditCity = ANYCAST_SCRUBBER_CODES.has(scrubberPeer)
            ? scrubberPeer
            : ddosTargetCode;
          scrubbedByCity.set(
            creditCity,
            (scrubbedByCity.get(creditCity) ?? 0) + mitigated
          );
          rerouteNoteKo =
            "Anycast 분산 스크러빙 방어 작동 중 — 인입 DDoS 공격 파동의 86%가 전방 Tier-1 거점에서 흡수·차단되어 백본이 안정화되었습니다.";
          rerouteNoteEn =
            "Anycast distributed scrubbing active — 86% of volumetric attack traffic mitigated upstream at Tier-1 scrubbing centers.";
        } else {
          if (def.to === ddosTargetCode) forwardTbps += attackBurst;
          else reverseTbps += attackBurst;
          rttPenaltyMs = 112;
          rerouteNoteKo = `타깃 허브(${ddosTargetCode})로 수렴하는 대규모 볼륨메트릭 DDoS 공격 파동으로 백본 포화 및 큐잉 지연(+112ms) 발생!`;
          rerouteNoteEn = `Volumetric DDoS flood converging on ${ddosTargetCode} saturating trunk capacity (+112 ms queueing spike)!`;
        }
      } else if (nearScrubber) {
        if (anycastMitigation) {
          const edgeScrub = Math.max(6, def.capacityTbps * 0.16);
          scrubbedGlobalTbps += edgeScrub * 0.35;
          const sHub = ANYCAST_SCRUBBER_CODES.has(def.from) ? def.from : def.to;
          scrubbedByCity.set(
            sHub,
            (scrubbedByCity.get(sHub) ?? 0) + edgeScrub * 0.35
          );
          forwardTbps *= 1.08;
          reverseTbps *= 1.08;
        } else {
          forwardTbps *= 1.24;
          reverseTbps *= 1.22;
          rttPenaltyMs = 22;
        }
      }
    }

    if (isCustomCut && isEraActive) {
      isSevered = true;
      forwardTbps = 0;
      reverseTbps = 0;
      rerouteNoteKo =
        "사용자 Chaos 단선 주입: 해당 백본이 수동 차단되어 인접 최단 광케이블 우회 경로로 트래픽이 동적 재분배되었습니다.";
      rerouteNoteEn =
        "Manual Chaos Cut active: Trunk severed by operator; traffic dynamically rerouted across surviving shortest optical detours.";
    }

    if (isSevered && leoEnabled && isEraActive) {
      // LEO satellite constellation absorbs ~16% emergency low-latency priority traffic
      leoOffloadTbps += (origForwardTbps + origReverseTbps) * 0.16;
    }

    working.push({
      id: def.id,
      from: def.from,
      to: def.to,
      scope: def.scope,
      routeGroup: def.routeGroup,
      cableNames: def.cableNames,
      rfsYear: meta.rfsYear,
      providers: meta.providers,
      isCustomCut,
      isEraActive,
      passesProviderFilter,
      origForwardTbps,
      origReverseTbps,
      forwardTbps,
      reverseTbps,
      capacityTbps,
      isSevered,
      isRerouted,
      rttPenaltyMs,
      distKm,
      opticalDistanceKm,
      mixShare,
      rerouteNoteKo,
      rerouteNoteEn,
    });
  }

  // Pass 2: Dynamic Dijkstra Multi-Hop Rerouting for user-injected Chaos Cuts (P2-1)
  if (customCuts.size > 0) {
    const adj = new Map<
      string,
      Array<{ neighbor: string; corIdx: number; cost: number }>
    >();
    for (let i = 0; i < working.length; i++) {
      const w = working[i];
      if (!w.isEraActive || w.isSevered) continue;
      const spareRatio = Math.max(
        0.08,
        1 - (w.forwardTbps + w.reverseTbps) / Math.max(1, w.capacityTbps)
      );
      const cost = w.opticalDistanceKm / 100 + 8 + (1 / spareRatio) * 8;
      const listA = adj.get(w.from) ?? [];
      listA.push({ neighbor: w.to, corIdx: i, cost });
      adj.set(w.from, listA);

      const listB = adj.get(w.to) ?? [];
      listB.push({ neighbor: w.from, corIdx: i, cost });
      adj.set(w.to, listB);
    }

    const rerouteRetention = leoEnabled ? 0.72 : 0.86;
    for (let i = 0; i < working.length; i++) {
      const cutCor = working[i];
      if (!cutCor.isCustomCut || !cutCor.isEraActive) continue;
      const detour = findSurvivingDetourPath(cutCor.from, cutCor.to, adj);
      if (!detour || detour.length === 0) {
        cutCor.rerouteNoteKo =
          "사용자 Chaos 단선 주입 — 대체 가능한 지상·해저 우회 경로가 없어 고립(Blackhole) 상태입니다!";
        cutCor.rerouteNoteEn =
          "Manual Chaos Cut — No surviving terrestrial/subsea detour exists (Isolated)!";
        continue;
      }

      const detourCities = [cutCor.from];
      let addedDistanceKm = 0;
      for (const step of detour) {
        const hop = working[step.corIdx];
        addedDistanceKm += hop.opticalDistanceKm;
        const nextCity = step.forwardAligned ? hop.to : hop.from;
        detourCities.push(nextCity);

        if (step.forwardAligned) {
          hop.forwardTbps += cutCor.origForwardTbps * rerouteRetention;
          hop.reverseTbps += cutCor.origReverseTbps * rerouteRetention;
        } else {
          hop.reverseTbps += cutCor.origForwardTbps * rerouteRetention;
          hop.forwardTbps += cutCor.origReverseTbps * rerouteRetention;
        }
        hop.isRerouted = true;
        hop.rttPenaltyMs = Math.max(hop.rttPenaltyMs, 18 + detour.length * 9);
        if (!hop.rerouteNoteKo) {
          hop.rerouteNoteKo = `${cutCor.from}↔${cutCor.to} 단선 우회 트래픽 흡수 중 (경유 홉 ${detour.length}개)`;
          hop.rerouteNoteEn = `Absorbing ${cutCor.from}↔${cutCor.to} Chaos Cut failover (${detour.length}-hop detour)`;
        }
      }

      const deltaMs = Math.max(
        12,
        Math.round((addedDistanceKm - cutCor.opticalDistanceKm) / 100 + detour.length * 6)
      );
      cutCor.rerouteNoteKo = `수동 단선됨 — 트래픽이 ${detourCities.join(" → ")} 우회 경로로 자동 전환되었습니다 (예상 지연 +${deltaMs}ms).`;
      cutCor.rerouteNoteEn = `Manually severed — Traffic dynamically rerouted via ${detourCities.join(" → ")} (+${deltaMs} ms detour).`;
    }
  }

  // Pass 3: Finalize corridor clamping, RTT physics, and filtered city/country aggregations (P1-1)
  const corridors: SimulatedCorridor[] = [];
  const corridorById = new Map<string, SimulatedCorridor>();

  const cityAcc = new Map<
    string,
    {
      outbound: number;
      inbound: number;
      filteredOut: number;
      filteredIn: number;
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

  for (const hub of CITY_HUBS) {
    cityAcc.set(hub.code, {
      outbound: 0,
      inbound: 0,
      filteredOut: 0,
      filteredIn: 0,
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

  for (const w of working) {
    let forwardTbps = w.forwardTbps;
    let reverseTbps = w.reverseTbps;
    const rawTotal = forwardTbps + reverseTbps;
    const maxRenderable = w.capacityTbps * 0.994;
    if (!w.isSevered && w.isEraActive && rawTotal > maxRenderable && w.capacityTbps > 0) {
      const ratio = maxRenderable / rawTotal;
      forwardTbps *= ratio;
      reverseTbps *= ratio;
    }

    const totalTbps = w.isSevered || !w.isEraActive ? 0 : forwardTbps + reverseTbps;
    const utilizationPct =
      w.isSevered || !w.isEraActive
        ? 0
        : Math.min(100, (totalTbps / Math.max(1, w.capacityTbps)) * 100);

    const baseRtt = w.opticalDistanceKm / 100 + (w.scope === "domestic" ? 4 : 8);
    const queuePenalty =
      utilizationPct > 76 ? Math.pow((utilizationPct - 76) / 9, 2) * 6.5 : 0;
    const rttMs =
      w.isSevered || !w.isEraActive
        ? 0
        : Math.round(baseRtt + queuePenalty + w.rttPenaltyMs);

    const status: CorridorStatus = !w.isEraActive
      ? "normal"
      : determineStatus(utilizationPct, w.isSevered, w.isRerouted);

    const mixTbps: Record<TrafficClass, number> = {
      video: totalTbps * w.mixShare.video,
      cloud: totalTbps * w.mixShare.cloud,
      ai: totalTbps * w.mixShare.ai,
      realtime: totalTbps * w.mixShare.realtime,
    };

    const scopeMatch = scopeFilter === "all" || w.scope === scopeFilter;
    const classMultiplier =
      trafficFilter === "all" ? 1 : w.mixShare[trafficFilter];
    const activeFilterMultiplier =
      w.isEraActive && scopeMatch && w.passesProviderFilter ? classMultiplier : 0;

    const filteredForwardTbps = forwardTbps * activeFilterMultiplier;
    const filteredReverseTbps = reverseTbps * activeFilterMultiplier;
    const filteredTbps = totalTbps * activeFilterMultiplier;

    const sim: SimulatedCorridor = {
      id: w.id,
      from: w.from,
      to: w.to,
      scope: w.scope,
      routeGroup: w.routeGroup,
      cableNames: w.cableNames,
      rfsYear: w.rfsYear,
      providers: w.providers,
      isCustomCut: w.isCustomCut,
      isEraActive: w.isEraActive,
      passesProviderFilter: w.passesProviderFilter,
      forwardTbps,
      reverseTbps,
      totalTbps,
      filteredForwardTbps,
      filteredReverseTbps,
      filteredTbps,
      capacityTbps: w.capacityTbps,
      utilizationPct,
      rttMs,
      distanceKm: Math.round(w.distKm),
      opticalDistanceKm: w.opticalDistanceKm,
      status,
      mixTbps,
      mixShare: w.mixShare,
      rerouteNoteKo: w.rerouteNoteKo,
      rerouteNoteEn: w.rerouteNoteEn,
    };

    corridors.push(sim);
    corridorById.set(sim.id, sim);

    totalGlobalTbps += totalTbps;
    filteredGlobalTbps += filteredTbps;
    for (const k of TRAFFIC_CLASSES) classTotalsTbps[k] += mixTbps[k];

    if (!w.isEraActive) {
      // Not yet in service in selected Time-Machine year
    } else if (w.isSevered) {
      severedCorridorCount++;
    } else {
      activeCorridorCount++;
      globalRttWeighted += rttMs * totalTbps;
      globalRttWeight += totalTbps;
    }
    if (w.isEraActive && status === "congested") congestedCorridorCount++;
    if (w.isEraActive && !w.isSevered && w.isRerouted) reroutedCorridorCount++;

    const accA = cityAcc.get(w.from)!;
    const accB = cityAcc.get(w.to)!;

    accA.outbound += forwardTbps;
    accA.inbound += reverseTbps;
    accA.filteredOut += filteredForwardTbps;
    accA.filteredIn += filteredReverseTbps;
    if (w.isEraActive) accA.incidentCapacity += w.capacityTbps;

    accB.outbound += reverseTbps;
    accB.inbound += forwardTbps;
    accB.filteredOut += filteredReverseTbps;
    accB.filteredIn += filteredForwardTbps;
    if (w.isEraActive) accB.incidentCapacity += w.capacityTbps;

    for (const k of TRAFFIC_CLASSES) {
      accA.mixTbps[k] += mixTbps[k];
      accB.mixTbps[k] += mixTbps[k];
    }

    if (w.isEraActive) {
      if (w.isSevered) {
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
  }

  const cityStats = new Map<string, SimulatedCityStats>();
  let sumCityTraffic = 0;
  let sumFilteredCityTraffic = 0;
  for (const a of cityAcc.values()) {
    sumCityTraffic += a.outbound + a.inbound;
    sumFilteredCityTraffic += a.filteredOut + a.filteredIn;
  }

  const countryAggMap = new Map<
    string,
    {
      countryCode: string;
      isoNumeric: string;
      countryKo: string;
      countryEn: string;
      flag: string;
      cityCodes: string[];
      topCityCode: string;
      topCityTbps: number;
      totalTbps: number;
      filteredTbps: number;
      outboundTbps: number;
      inboundTbps: number;
      hasCongested: boolean;
      hasRerouted: boolean;
      hasElevated: boolean;
    }
  >();
  const countryTbpsByIso = new Map<string, number>();
  const filteredCountryTbpsByIso = new Map<string, number>();

  for (const hub of CITY_HUBS) {
    const acc = cityAcc.get(hub.code)!;
    const totalTbps = acc.outbound + acc.inbound;
    const filteredTbps = acc.filteredOut + acc.filteredIn;
    const effectiveCap = Math.max(
      hub.peakCapacityTbps * (maxRfsYear >= 2024 ? 1 : Math.max(0.35, eraVolumeScale * 1.1)),
      acc.incidentCapacity
    );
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

    cityStats.set(hub.code, {
      code: hub.code,
      outboundTbps: acc.outbound,
      inboundTbps: acc.inbound,
      totalTbps,
      filteredOutboundTbps: acc.filteredOut,
      filteredInboundTbps: acc.filteredIn,
      filteredTbps,
      peakCapacityTbps: effectiveCap,
      utilizationPct,
      globalSharePct:
        sumCityTraffic > 0 ? (totalTbps / sumCityTraffic) * 100 : 0,
      filteredSharePct:
        sumFilteredCityTraffic > 0
          ? (filteredTbps / sumFilteredCityTraffic) * 100
          : 0,
      avgRttMs:
        acc.rttWeight > 0 ? Math.round(acc.rttWeightedSum / acc.rttWeight) : 0,
      activePeers: acc.activePeers,
      severedPeers: acc.severedPeers,
      status,
      mixTbps: acc.mixTbps,
      isAnycastScrubber: ANYCAST_SCRUBBER_CODES.has(hub.code),
      scrubbedTbps: scrubbedByCity.get(hub.code) ?? 0,
    });

    const iso = hub.isoNumeric.padStart(3, "0");
    countryTbpsByIso.set(iso, (countryTbpsByIso.get(iso) ?? 0) + totalTbps);
    filteredCountryTbpsByIso.set(
      iso,
      (filteredCountryTbpsByIso.get(iso) ?? 0) + filteredTbps
    );

    const existing = countryAggMap.get(hub.countryCode);
    if (!existing) {
      countryAggMap.set(hub.countryCode, {
        countryCode: hub.countryCode,
        isoNumeric: iso,
        countryKo: hub.countryKo,
        countryEn: hub.countryEn,
        flag: hub.flag,
        cityCodes: [hub.code],
        topCityCode: hub.code,
        topCityTbps: filteredTbps,
        totalTbps,
        filteredTbps,
        outboundTbps: acc.outbound,
        inboundTbps: acc.inbound,
        hasCongested: status === "congested" || status === "severed",
        hasRerouted: status === "rerouted",
        hasElevated: status === "elevated",
      });
    } else {
      existing.cityCodes.push(hub.code);
      existing.totalTbps += totalTbps;
      existing.filteredTbps += filteredTbps;
      existing.outboundTbps += acc.outbound;
      existing.inboundTbps += acc.inbound;
      if (filteredTbps > existing.topCityTbps) {
        existing.topCityTbps = filteredTbps;
        existing.topCityCode = hub.code;
      }
      if (status === "congested" || status === "severed") {
        existing.hasCongested = true;
      }
      if (status === "rerouted") existing.hasRerouted = true;
      if (status === "elevated") existing.hasElevated = true;
    }
  }

  const countryTotals: AggregatedCountryStats[] = Array.from(
    countryAggMap.values()
  )
    .map((c) => ({
      countryCode: c.countryCode,
      isoNumeric: c.isoNumeric,
      countryKo: c.countryKo,
      countryEn: c.countryEn,
      flag: c.flag,
      cityCodes: c.cityCodes,
      topCityCode: c.topCityCode,
      totalTbps: c.totalTbps,
      filteredTbps: c.filteredTbps,
      outboundTbps: c.outboundTbps,
      inboundTbps: c.inboundTbps,
      globalSharePct:
        sumCityTraffic > 0 ? (c.totalTbps / sumCityTraffic) * 100 : 0,
      filteredSharePct:
        sumFilteredCityTraffic > 0
          ? (c.filteredTbps / sumFilteredCityTraffic) * 100
          : 0,
      status: (c.hasCongested
        ? "congested"
        : c.hasRerouted
          ? "rerouted"
          : c.hasElevated
            ? "elevated"
            : "normal") as CorridorStatus,
    }))
    .sort((a, b) => b.filteredTbps - a.filteredTbps || b.totalTbps - a.totalTbps);

  return {
    utcHours,
    scenario,
    trafficFilter,
    scopeFilter,
    providerFilter,
    maxRfsYear,
    totalGlobalTbps,
    filteredGlobalTbps,
    activeCorridorCount,
    severedCorridorCount,
    congestedCorridorCount,
    reroutedCorridorCount,
    avgGlobalRttMs:
      globalRttWeight > 0 ? Math.round(globalRttWeighted / globalRttWeight) : 0,
    scrubbedGlobalTbps,
    leoOffloadTbps,
    corridors,
    corridorById,
    cityStats,
    countryTotals,
    countryTbpsByIso,
    filteredCountryTbpsByIso,
    classTotalsTbps,
  };
}

export function computeDiurnalCurve(
  scenario: ScenarioId,
  entity?: { cityCode?: string | null; corridorId?: string | null }
): { global: number[]; focus: number[] | null } {
  const globalPts: number[] = [];
  const focusPts: number[] = [];
  const hasFocus = Boolean(entity?.cityCode || entity?.corridorId);

  for (let h = 0; h < 24; h++) {
    const snap = computeNetworkSnapshot(h, scenario, "all", 0);
    globalPts.push(Math.round(snap.totalGlobalTbps));
    if (entity?.corridorId) {
      focusPts.push(
        Number((snap.corridorById.get(entity.corridorId)?.totalTbps ?? 0).toFixed(1))
      );
    } else if (entity?.cityCode) {
      focusPts.push(
        Number((snap.cityStats.get(entity.cityCode)?.totalTbps ?? 0).toFixed(1))
      );
    }
  }
  return { global: globalPts, focus: hasFocus ? focusPts : null };
}

export function getCurrentUtcHours(): number {
  const now = new Date();
  return (
    now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600
  );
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
