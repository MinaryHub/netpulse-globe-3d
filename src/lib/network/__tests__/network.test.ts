import { describe, expect, it } from "vitest";
import { CITY_BY_CODE, CITY_HUBS } from "../countries";
import { CORRIDOR_DEFINITIONS } from "../corridors";
import { computeIsochroneMap, computeTraceroutePaths } from "../pathfinder";
import { computeNetworkSnapshot } from "../simulation";

describe("NetPulse 3D Network Dataset & Physics Engine", () => {
  it("maintains 63 valid city hubs and 150 valid corridors with zero broken endpoints", () => {
    expect(CITY_HUBS.length).toBe(63);
    expect(CORRIDOR_DEFINITIONS.length).toBe(150);

    for (const cor of CORRIDOR_DEFINITIONS) {
      expect(CITY_BY_CODE.has(cor.from)).toBe(true);
      expect(CITY_BY_CODE.has(cor.to)).toBe(true);
      expect(cor.from).not.toBe(cor.to);
      const mixSum =
        cor.mix.video + cor.mix.cloud + cor.mix.ai + cor.mix.realtime;
      expect(mixSum).toBeCloseTo(1.0, 2);
    }
  });

  it("synchronizes city, country, and global filteredTbps with scopeFilter, trafficFilter, and providerFilter (P1-1)", () => {
    const allSnap = computeNetworkSnapshot({
      utcHours: 12,
      scenario: "normal",
      trafficFilter: "all",
      scopeFilter: "all",
    });
    const domAiSnap = computeNetworkSnapshot({
      utcHours: 12,
      scenario: "normal",
      trafficFilter: "ai",
      scopeFilter: "domestic",
    });

    expect(domAiSnap.filteredGlobalTbps).toBeGreaterThan(0);
    expect(domAiSnap.filteredGlobalTbps).toBeLessThan(allSnap.filteredGlobalTbps);

    // Singapore (SIN) has no domestic corridors, so its filteredTbps under domestic filter must be 0
    expect(domAiSnap.cityStats.get("SIN")?.filteredTbps).toBe(0);
    // Seoul (SEL) has SEL-PUS domestic trunk, so its filteredTbps must be > 0
    expect(domAiSnap.cityStats.get("SEL")?.filteredTbps).toBeGreaterThan(0);

    const googleSnap = computeNetworkSnapshot({
      utcHours: 12,
      scenario: "normal",
      trafficFilter: "all",
      providerFilter: "google",
    });
    expect(googleSnap.filteredGlobalTbps).toBeGreaterThan(0);
    expect(googleSnap.filteredGlobalTbps).toBeLessThan(allSnap.filteredGlobalTbps);
  });

  it("dynamically reroutes severed traffic across surviving multi-hop detours on manual Chaos Cuts (P2-1)", () => {
    const baseSnap = computeNetworkSnapshot({
      utcHours: 14,
      scenario: "normal",
      trafficFilter: "all",
    });
    const cutSnap = computeNetworkSnapshot({
      utcHours: 14,
      scenario: "normal",
      trafficFilter: "all",
      customCutIds: ["PUS-LAX"],
    });

    const severed = cutSnap.corridorById.get("PUS-LAX")!;
    expect(severed.status).toBe("severed");
    expect(severed.totalTbps).toBe(0);
    expect(severed.rerouteNoteEn).toContain("→");

    // Surviving alternate transpacific trunks absorb overflow traffic
    expect(cutSnap.reroutedCorridorCount).toBeGreaterThan(
      baseSnap.reroutedCorridorCount
    );
  });

  it("models DDoS volumetric saturation and Anycast distributed scrubbing mitigation (F5)", () => {
    const unmitigated = computeNetworkSnapshot({
      utcHours: 15,
      scenario: "ddos_attack",
      trafficFilter: "all",
      ddosTargetCode: "IAD",
      anycastMitigation: false,
    });
    const mitigated = computeNetworkSnapshot({
      utcHours: 15,
      scenario: "ddos_attack",
      trafficFilter: "all",
      ddosTargetCode: "IAD",
      anycastMitigation: true,
    });

    expect(mitigated.scrubbedGlobalTbps).toBeGreaterThan(100);
    expect(mitigated.congestedCorridorCount).toBeLessThan(
      unmitigated.congestedCorridorCount
    );
  });

  it("computes multi-hop Virtual Traceroute paths and LEO 550km vacuum laser advantage (F1 & F2)", () => {
    const snap = computeNetworkSnapshot({
      utcHours: 12,
      scenario: "normal",
      trafficFilter: "all",
    });
    const trace = computeTraceroutePaths(snap, "TYO", "FRA", true);
    expect(trace).not.toBeNull();
    expect(trace!.paths.length).toBeGreaterThanOrEqual(3);

    const fiberPrimary = trace!.paths.find((p) => p.kind === "lowest_rtt")!;
    const leoLaser = trace!.paths.find((p) => p.kind === "leo_laser")!;
    expect(fiberPrimary.cityCodes[0]).toBe("TYO");
    expect(fiberPrimary.cityCodes.at(-1)).toBe("FRA");
    expect(leoLaser.isOrbital).toBe(true);
    // Vacuum light speed over great-circle orbit beats winding Eurasia/subsea fiber on TYO<->FRA
    expect(leoLaser.totalRttMs).toBeLessThan(fiberPrimary.totalRttMs);
  });

  it("computes Ping Isochrone reachability bands and scales RFS Cable Time-Machine eras (F3 & F7)", () => {
    const snap2000 = computeNetworkSnapshot({
      utcHours: 12,
      scenario: "normal",
      trafficFilter: "all",
      maxRfsYear: 2000,
    });
    const snap2028 = computeNetworkSnapshot({
      utcHours: 12,
      scenario: "normal",
      trafficFilter: "all",
      maxRfsYear: 2028,
    });

    expect(snap2000.activeCorridorCount).toBeLessThan(snap2028.activeCorridorCount);
    expect(snap2000.totalGlobalTbps).toBeLessThan(snap2028.totalGlobalTbps * 0.5);

    const iso = computeIsochroneMap(snap2028, "SEL");
    expect(iso.entries.get("SEL")?.rttMs).toBe(0);
    expect(iso.entries.get("PUS")?.band).toBe("ultra");
    expect(iso.entries.get("SAO")?.rttMs).toBeGreaterThan(200);
  });
});
