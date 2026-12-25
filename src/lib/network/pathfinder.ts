import { CITY_BY_CODE, CITY_HUBS } from "./countries";
import { haversineDistanceKm } from "./simulation";
import type {
  GlobalNetworkSnapshot,
  IsochroneBand,
  IsochroneEntry,
  IsochroneMapResult,
  SimulatedCorridor,
  TracerouteHop,
  TracerouteKind,
  TraceroutePath,
  TracerouteResult,
} from "./types";

interface GraphEdge {
  neighbor: string;
  corridor: SimulatedCorridor;
}

function buildActiveGraph(snapshot: GlobalNetworkSnapshot): Map<string, GraphEdge[]> {
  const adj = new Map<string, GraphEdge[]>();
  for (const hub of CITY_HUBS) adj.set(hub.code, []);

  for (const cor of snapshot.corridors) {
    if (!cor.isEraActive || cor.status === "severed") continue;
    adj.get(cor.from)?.push({ neighbor: cor.to, corridor: cor });
    adj.get(cor.to)?.push({ neighbor: cor.from, corridor: cor });
  }
  return adj;
}

function runDijkstra(
  sourceCode: string,
  destCode: string,
  adj: Map<string, GraphEdge[]>,
  costFn: (cor: SimulatedCorridor) => number,
  blockedCorridorIds?: ReadonlySet<string>
): { cityCodes: string[]; corridors: SimulatedCorridor[] } | null {
  if (sourceCode === destCode) return null;

  const dist = new Map<string, number>();
  const prev = new Map<string, { city: string; corridor: SimulatedCorridor }>();
  const visited = new Set<string>();
  dist.set(sourceCode, 0);

  while (true) {
    let u: string | null = null;
    let best = Infinity;
    for (const [node, d] of dist.entries()) {
      if (!visited.has(node) && d < best) {
        best = d;
        u = node;
      }
    }
    if (!u || u === destCode) break;
    visited.add(u);

    for (const edge of adj.get(u) ?? []) {
      if (blockedCorridorIds?.has(edge.corridor.id)) continue;
      if (visited.has(edge.neighbor)) continue;
      const alt = best + costFn(edge.corridor);
      if (alt < (dist.get(edge.neighbor) ?? Infinity)) {
        dist.set(edge.neighbor, alt);
        prev.set(edge.neighbor, { city: u, corridor: edge.corridor });
      }
    }
  }

  if (!prev.has(destCode)) return null;

  const cityCodes: string[] = [destCode];
  const corridors: SimulatedCorridor[] = [];
  let cur = destCode;
  while (cur !== sourceCode) {
    const step = prev.get(cur);
    if (!step) return null;
    corridors.push(step.corridor);
    cityCodes.push(step.city);
    cur = step.city;
  }
  cityCodes.reverse();
  corridors.reverse();
  return { cityCodes, corridors };
}

function formatTraceroutePath(
  kind: TracerouteKind,
  labelKo: string,
  labelEn: string,
  color: string,
  cityCodes: string[],
  corridors: SimulatedCorridor[]
): TraceroutePath {
  let cumulativeRtt = 0;
  let totalDist = 0;
  let maxUtil = 0;
  const hops: TracerouteHop[] = [];

  for (let i = 0; i < corridors.length; i++) {
    const cor = corridors[i];
    cumulativeRtt += cor.rttMs;
    totalDist += cor.opticalDistanceKm;
    if (cor.utilizationPct > maxUtil) maxUtil = cor.utilizationPct;
    hops.push({
      from: cityCodes[i],
      to: cityCodes[i + 1],
      corridorId: cor.id,
      hopRttMs: cor.rttMs,
      cumulativeRttMs: cumulativeRtt,
      distanceKm: cor.opticalDistanceKm,
      cableNames: cor.cableNames,
      utilizationPct: cor.utilizationPct,
    });
  }

  return {
    kind,
    labelKo,
    labelEn,
    color,
    cityCodes,
    corridorIds: corridors.map((c) => c.id),
    hops,
    totalRttMs: Math.max(1, Math.round(cumulativeRtt)),
    totalDistanceKm: Math.round(totalDist),
    bottleneckUtilPct: Math.round(maxUtil),
    isOrbital: false,
  };
}

/**
 * Computes up to 4 end-to-end routes between any two global cities:
 * 1) Primary Lowest Optical RTT
 * 2) Congestion-Aware Max Headroom Path
 * 3) Diverse Link-Disjoint Backup Path
 * 4) 550 km LEO Orbital Vacuum Laser ISL Path (c = 299,792 km/s vs 200,000 km/s silica glass)
 */
export function computeTraceroutePaths(
  snapshot: GlobalNetworkSnapshot,
  sourceCode: string,
  destCode: string,
  includeLeo = true
): TracerouteResult | null {
  const src = CITY_BY_CODE.get(sourceCode);
  const dst = CITY_BY_CODE.get(destCode);
  if (!src || !dst || sourceCode === destCode) return null;

  const adj = buildActiveGraph(snapshot);
  const greatCircleKm = Math.round(
    haversineDistanceKm(src.lat, src.lng, dst.lat, dst.lng)
  );
  const paths: TraceroutePath[] = [];
  const seenSignatures = new Set<string>();

  // 1. Primary Lowest Optical RTT
  const primaryRaw = runDijkstra(
    sourceCode,
    destCode,
    adj,
    (cor) => Math.max(1, cor.rttMs)
  );
  if (primaryRaw) {
    const p1 = formatTraceroutePath(
      "lowest_rtt",
      "주 경로 (최단 광섬유 RTT)",
      "Primary (Lowest Fiber RTT)",
      "#22f0ff",
      primaryRaw.cityCodes,
      primaryRaw.corridors
    );
    paths.push(p1);
    seenSignatures.add(p1.corridorIds.join(">"));
  }

  // 2. Max Headroom / Low-Congestion Path
  const headroomRaw = runDijkstra(sourceCode, destCode, adj, (cor) => {
    const spare = Math.max(2, cor.capacityTbps - cor.totalTbps);
    const utilPenalty = Math.pow(cor.utilizationPct / 42, 2.4) * 28;
    return cor.rttMs * 0.65 + utilPenalty + 180 / spare;
  });
  if (headroomRaw) {
    const sig = headroomRaw.corridors.map((c) => c.id).join(">");
    if (!seenSignatures.has(sig)) {
      paths.push(
        formatTraceroutePath(
          "max_headroom",
          "여유 대역폭 최적 경로",
          "Max Headroom Route",
          "#34d399",
          headroomRaw.cityCodes,
          headroomRaw.corridors
        )
      );
      seenSignatures.add(sig);
    }
  }

  // 3. Link-Disjoint Diverse Failover Path (avoids primary path edges; falls back to heavily penalized)
  if (primaryRaw) {
    const primarySet = new Set(primaryRaw.corridors.map((c) => c.id));
    let disjointRaw = runDijkstra(
      sourceCode,
      destCode,
      adj,
      (cor) => Math.max(1, cor.rttMs),
      primarySet
    );
    if (!disjointRaw) {
      disjointRaw = runDijkstra(sourceCode, destCode, adj, (cor) =>
        primarySet.has(cor.id) ? cor.rttMs + 5000 : Math.max(1, cor.rttMs)
      );
    }
    if (disjointRaw) {
      const sig = disjointRaw.corridors.map((c) => c.id).join(">");
      if (!seenSignatures.has(sig)) {
        paths.push(
          formatTraceroutePath(
            "disjoint",
            "분리 우회 백업 경로",
            "Diverse Backup Route",
            "#c084fc",
            disjointRaw.cityCodes,
            disjointRaw.corridors
          )
        );
        seenSignatures.add(sig);
      }
    }
  }

  // 4. LEO 550 km Orbital Vacuum Laser Mesh Path (ISL)
  if (includeLeo) {
    const altitudeKm = 550;
    const orbitalScale = (6371 + altitudeKm) / 6371;
    // Slight zig-zag factor across inclined orbital planes (~1.06x) + two 550km slant up/downlinks (~1,500 km each)
    const orbitalLaserKm = Math.round(greatCircleKm * orbitalScale * 1.06 + 1600);
    const islSats = Math.max(2, Math.ceil(greatCircleKm / 2200));
    // Speed of light in vacuum ~299.79 km/ms => RTT = 2 * dist / 299.79 + switching/gateway framing overhead
    const vacuumPropRtt = (2 * orbitalLaserKm) / 299.792;
    const switchingAndGatewayMs = 11 + islSats * 1.4;
    const leoRttMs = Math.round(vacuumPropRtt + switchingAndGatewayMs);

    paths.push({
      kind: "leo_laser",
      labelKo: "저궤도 위성 레이저 (LEO ISL)",
      labelEn: "LEO Space Laser (Vacuum ISL)",
      color: "#a3e635",
      cityCodes: [sourceCode, destCode],
      corridorIds: [],
      hops: [
        {
          from: sourceCode,
          to: destCode,
          corridorId: null,
          hopRttMs: leoRttMs,
          cumulativeRttMs: leoRttMs,
          distanceKm: orbitalLaserKm,
          cableNames: [`550km LEO Shell (${islSats} Laser Sats)`],
          utilizationPct: 34,
        },
      ],
      totalRttMs: leoRttMs,
      totalDistanceKm: orbitalLaserKm,
      bottleneckUtilPct: 34,
      isOrbital: true,
    });
  }

  return {
    sourceCode,
    destCode,
    greatCircleKm,
    paths,
  };
}

export function classifyIsochroneBand(rttMs: number, reachable: boolean): IsochroneBand {
  if (!reachable || rttMs > 200) return "remote";
  if (rttMs < 40) return "ultra";
  if (rttMs <= 110) return "regional";
  return "intercontinental";
}

/**
 * Single-source Dijkstra from `originCode` to all 63 global hubs for Ping Isochrone Reachability Radar (F3).
 */
export function computeIsochroneMap(
  snapshot: GlobalNetworkSnapshot,
  originCode: string
): IsochroneMapResult {
  const adj = buildActiveGraph(snapshot);
  const dist = new Map<string, number>();
  const hops = new Map<string, number>();
  const visited = new Set<string>();

  dist.set(originCode, 0);
  hops.set(originCode, 0);

  while (true) {
    let u: string | null = null;
    let best = Infinity;
    for (const [node, d] of dist.entries()) {
      if (!visited.has(node) && d < best) {
        best = d;
        u = node;
      }
    }
    if (!u) break;
    visited.add(u);

    for (const edge of adj.get(u) ?? []) {
      if (visited.has(edge.neighbor)) continue;
      const alt = best + Math.max(1, edge.corridor.rttMs);
      if (alt < (dist.get(edge.neighbor) ?? Infinity)) {
        dist.set(edge.neighbor, alt);
        hops.set(edge.neighbor, (hops.get(u) ?? 0) + 1);
      }
    }
  }

  const entries = new Map<string, IsochroneEntry>();
  const isoRttByCountryNumeric = new Map<string, number>();
  const bandCounts: Record<IsochroneBand, number> = {
    ultra: 0,
    regional: 0,
    intercontinental: 0,
    remote: 0,
  };

  for (const hub of CITY_HUBS) {
    const rawRtt = dist.get(hub.code);
    const reachable = rawRtt !== undefined && Number.isFinite(rawRtt);
    const rttMs = reachable ? Math.round(rawRtt!) : 999;
    const band =
      hub.code === originCode ? "ultra" : classifyIsochroneBand(rttMs, reachable);
    bandCounts[band]++;

    entries.set(hub.code, {
      code: hub.code,
      rttMs,
      hops: hops.get(hub.code) ?? 0,
      band,
      reachable,
    });

    const iso = hub.isoNumeric.padStart(3, "0");
    const prevCountryBest = isoRttByCountryNumeric.get(iso);
    if (prevCountryBest === undefined || rttMs < prevCountryBest) {
      isoRttByCountryNumeric.set(iso, rttMs);
    }
  }

  return {
    originCode,
    entries,
    isoRttByCountryNumeric,
    bandCounts,
  };
}
