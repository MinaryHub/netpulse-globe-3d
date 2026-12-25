import { NextResponse } from "next/server";
import type { LiveOutageEvent, LiveTelemetryPayload } from "@/lib/network/types";

const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedPayload: { expiresAt: number; data: LiveTelemetryPayload } | null = null;

const FALLBACK_IXP_COUNTS: Record<string, { ixpCount: number; topIxp?: string }> = {
  US: { ixpCount: 148, topIxp: "Equinix Ashburn" },
  DE: { ixpCount: 44, topIxp: "DE-CIX Frankfurt" },
  GB: { ixpCount: 38, topIxp: "LINX London" },
  BR: { ixpCount: 37, topIxp: "IX.br São Paulo" },
  FR: { ixpCount: 31, topIxp: "France-IX" },
  JP: { ixpCount: 28, topIxp: "JPIX Tokyo" },
  NL: { ixpCount: 24, topIxp: "AMS-IX" },
  AU: { ixpCount: 22, topIxp: "IX Australia" },
  IN: { ixpCount: 21, topIxp: "DE-CIX Mumbai" },
  SG: { ixpCount: 14, topIxp: "Equinix SG" },
  KR: { ixpCount: 7, topIxp: "KINX Seoul" },
  ZA: { ixpCount: 9, topIxp: "NAPAfrica" },
};

interface PeeringDbIxRecord {
  country?: string;
  name?: string;
}

interface IodaAlertRecord {
  entity?: {
    code?: string;
    name?: string;
    type?: string;
  };
  datasource?: string;
  level?: string;
  condition?: string;
  time?: number;
}

export async function GET() {
  const nowMs = Date.now();
  if (cachedPayload && nowMs < cachedPayload.expiresAt) {
    return NextResponse.json(cachedPayload.data, {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
      },
    });
  }

  const sources: string[] = [];
  const peeringDbByCountry: Record<string, { ixpCount: number; topIxp?: string }> = {
    ...FALLBACK_IXP_COUNTS,
  };
  let globalIxpCount = 960;
  const outageAlerts: LiveOutageEvent[] = [];
  const countryMultipliers: Record<string, number> = {};

  // 1. Query public PeeringDB IX directory
  try {
    const pdbRes = await fetch("https://www.peeringdb.com/api/ix?status=ok", {
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
    });
    if (pdbRes.ok) {
      const pdbJson = (await pdbRes.json()) as { data?: PeeringDbIxRecord[] };
      if (Array.isArray(pdbJson.data) && pdbJson.data.length > 0) {
        sources.push("PeeringDB Live IX Directory");
        globalIxpCount = pdbJson.data.length;
        const freshCounts: Record<string, { ixpCount: number; topIxp?: string }> = {};
        for (const ix of pdbJson.data) {
          const cc = String(ix.country ?? "").toUpperCase();
          if (cc.length !== 2) continue;
          if (!freshCounts[cc]) {
            freshCounts[cc] = { ixpCount: 1, topIxp: ix.name };
          } else {
            freshCounts[cc].ixpCount += 1;
          }
        }
        Object.assign(peeringDbByCountry, freshCounts);
      }
    }
  } catch {
    // Gracefully retain curated baseline IXP counts
  }

  // 2. Query public Georgia Tech IODA Internet Outage Detection API (last 12 hours)
  try {
    const until = Math.floor(nowMs / 1000);
    const from = until - 43200;
    const iodaUrl = `https://api.ioda.inetintel.cc.gatech.edu/v2/outages/alerts?entityType=country&from=${from}&until=${until}&limit=15`;
    const iodaRes = await fetch(iodaUrl, {
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
    });
    if (iodaRes.ok) {
      const iodaJson = (await iodaRes.json()) as { data?: IodaAlertRecord[] };
      if (Array.isArray(iodaJson.data)) {
        sources.push("IODA Global BGP/Active-Probing Alerts");
        const seenCc = new Set<string>();
        for (const item of iodaJson.data) {
          const cc = String(item.entity?.code ?? "").toUpperCase();
          const level = String(item.level ?? "warning").toLowerCase();
          if (cc.length !== 2 || level === "normal" || seenCc.has(cc)) continue;
          seenCc.add(cc);
          const isCrit = level === "critical";
          outageAlerts.push({
            id: `${cc}-${item.time ?? until}`,
            countryCode: cc,
            countryName: item.entity?.name ?? cc,
            severity: isCrit ? "critical" : "warning",
            datasource: item.datasource ?? "bgp",
            summary: `${item.entity?.name ?? cc}: ${item.datasource?.toUpperCase() ?? "BGP"} ${level} anomaly`,
          });
          countryMultipliers[cc] = isCrit ? 0.68 : 0.84;
          if (outageAlerts.length >= 6) break;
        }
      }
    }
  } catch {
    // Gracefully proceed without external IODA alerts
  }

  const payload: LiveTelemetryPayload = {
    mode: sources.length > 0 ? "live" : "fallback",
    fetchedAt: new Date(nowMs).toISOString(),
    sources:
      sources.length > 0
        ? sources
        : ["Deterministic Optical Physics Baseline"],
    globalIxpCount,
    peeringDbByCountry,
    outageAlerts,
    countryMultipliers,
  };

  cachedPayload = { expiresAt: nowMs + CACHE_TTL_MS, data: payload };

  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
    },
  });
}
