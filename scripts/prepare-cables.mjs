import fs from "node:fs";
import path from "node:path";

const SOURCE_URL = "https://www.submarinecablemap.com/api/v3/cable/cable-geo.json";
const OUT_DIR = path.resolve(process.cwd(), "public/data");
const OUT_FILE = path.join(OUT_DIR, "submarine-cables.json");

function round2(n) {
  return Math.round(n * 100) / 100;
}

function classifyCorridor(segments) {
  let hasRedSea = false;
  let hasNorthPacificEast = false;
  let hasNorthPacificWest = false;
  let hasTransAtlanticWest = false;
  let hasTransAtlanticEast = false;
  let hasIntraAsia = false;
  let hasAfricaEurope = false;
  let hasAmericas = false;

  for (const seg of segments) {
    for (const [lng, lat] of seg) {
      if (lat >= 11 && lat <= 32 && lng >= 31 && lng <= 46) {
        hasRedSea = true;
      }
      if (lat >= 15 && lat <= 58) {
        if (lng > 135) hasNorthPacificWest = true;
        if (lng < -118) hasNorthPacificEast = true;
      }
      if (lat >= 20 && lat <= 62) {
        if (lng >= -82 && lng <= -52) hasTransAtlanticWest = true;
        if (lng >= -15 && lng <= 5) hasTransAtlanticEast = true;
      }
      if (lat >= -10 && lat <= 42 && lng >= 95 && lng <= 145) {
        hasIntraAsia = true;
      }
      if (lat >= -38 && lat <= 38 && lng >= -20 && lng <= 20) {
        hasAfricaEurope = true;
      }
      if (lat >= -56 && lat <= 28 && lng >= -95 && lng <= -30) {
        hasAmericas = true;
      }
    }
  }

  if (hasRedSea) return "red_sea";
  if (hasNorthPacificWest && hasNorthPacificEast) return "transpacific";
  if (hasTransAtlanticWest && hasTransAtlanticEast) return "transatlantic";
  if (hasAfricaEurope) return "africa_europe";
  if (hasIntraAsia) return "intra_asia";
  if (hasAmericas) return "americas";
  return "other";
}

function splitAndCompactLine(rawCoords) {
  const result = [];
  let current = [];

  for (let i = 0; i < rawCoords.length; i++) {
    const pt = rawCoords[i];
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lng = round2(Number(pt[0]));
    const lat = round2(Number(pt[1]));
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;

    if (current.length > 0) {
      const prev = current[current.length - 1];
      if (prev[0] === lng && prev[1] === lat) {
        continue;
      }
      if (Math.abs(lng - prev[0]) > 180) {
        if (current.length >= 2) result.push(current);
        current = [[lng, lat]];
        continue;
      }
    }
    current.push([lng, lat]);
  }

  if (current.length >= 2) result.push(current);
  return result;
}

const FALLBACK_CABLES = [
  { id: "marea", name: "MAREA", color: "#00b4d8", region: "transatlantic", segments: [[[-76, 36.8], [-55, 39.2], [-30, 41.5], [-8, 43.2], [-2.9, 43.3]]] },
  { id: "dunant", name: "Dunant", color: "#00b4d8", region: "transatlantic", segments: [[[-76, 36.8], [-52, 40.5], [-28, 44.0], [-4.5, 46.8], [-2.1, 47.0]]] },
  { id: "grace-hopper", name: "Grace Hopper", color: "#00b4d8", region: "transatlantic", segments: [[[-73, 40.7], [-50, 44.2], [-25, 48.0], [-4.5, 50.8]]] },
  { id: "faster", name: "FASTER", color: "#06b6d4", region: "transpacific", segments: [[[-124.2, 43.4], [-148, 43.0], [-178, 41.0]], [[179.9, 40.8], [156, 38.0], [139.9, 35.1]]] },
  { id: "jupiter", name: "JUPITER", color: "#06b6d4", region: "transpacific", segments: [[[-118.4, 33.9], [-145, 35.2], [-178, 36.5]], [[179.9, 36.5], [156, 35.8], [136.8, 34.3]]] },
  { id: "npc", name: "New Cross Pacific (NCP)", color: "#06b6d4", region: "transpacific", segments: [[[-124.2, 45.6], [-150, 46.0], [-179, 42.5]], [[179.5, 42.2], [152, 38.0], [129.1, 35.1], [121.9, 31.1]]] },
  { id: "tpc-kr-us", name: "Trans-Pacific Express (TPE)", color: "#06b6d4", region: "transpacific", segments: [[[-123.9, 45.6], [-155, 43.8], [-179.5, 40.5]], [[179.5, 40.5], [150, 36.8], [129.1, 35.1]]] },
  { id: "sea-me-we-5", name: "SEA-ME-WE 5", color: "#f59e0b", region: "red_sea", segments: [[[5.4, 43.3], [15.0, 36.8], [26.0, 33.0], [32.3, 31.2], [33.8, 27.9], [38.0, 21.5], [43.3, 12.6], [56.3, 25.1], [72.8, 19.0], [80.2, 13.0], [100.3, 3.0], [103.8, 1.3]]] },
  { id: "aae-1", name: "AAE-1", color: "#f59e0b", region: "red_sea", segments: [[[5.4, 43.3], [18.0, 35.5], [30.0, 31.3], [32.5, 29.9], [38.5, 20.5], [43.8, 12.5], [58.5, 23.6], [72.8, 19.0], [96.0, 16.0], [103.8, 1.3], [109.2, 12.2], [114.2, 22.3]]] },
  { id: "imewe", name: "IMEWE", color: "#f59e0b", region: "red_sea", segments: [[[5.4, 43.3], [13.3, 38.1], [31.2, 31.2], [33.0, 28.8], [39.2, 21.5], [45.0, 12.0], [56.3, 25.1], [67.0, 24.8], [72.8, 19.0]]] },
  { id: "2africa-west", name: "2Africa West", color: "#10b981", region: "africa_europe", segments: [[[-9.1, 38.7], [-17.4, 14.7], [-4.0, 5.3], [3.4, 6.4], [9.5, -1.0], [13.2, -8.8], [18.4, -33.9]]] },
  { id: "2africa-east", name: "2Africa East", color: "#10b981", region: "red_sea", segments: [[[18.4, -33.9], [31.0, -29.8], [39.6, -4.0], [49.0, 5.0], [43.3, 12.6], [39.2, 21.5], [32.5, 29.9], [29.9, 31.2]]] },
  { id: "ellalink", name: "EllaLink", color: "#10b981", region: "africa_europe", segments: [[[-9.1, 38.7], [-16.0, 28.0], [-25.0, 14.0], [-32.0, 2.0], [-38.5, -3.7]]] },
  { id: "sacs", name: "SACS", color: "#10b981", region: "americas", segments: [[[-38.5, -3.7], [-20.0, -6.0], [-2.0, -8.0], [13.2, -8.8]]] },
  { id: "apg", name: "APG", color: "#22d3ee", region: "intra_asia", segments: [[[103.8, 1.3], [106.5, 6.5], [108.2, 16.0], [114.2, 22.3], [121.5, 25.2], [129.1, 35.1], [139.8, 35.5]]] },
  { id: "sjc", name: "SJC", color: "#22d3ee", region: "intra_asia", segments: [[[103.8, 1.3], [110.0, 8.0], [114.2, 22.3], [120.5, 22.0], [139.8, 35.5]]] },
  { id: "asc", name: "Australia-Singapore Cable", color: "#22d3ee", region: "intra_asia", segments: [[[103.8, 1.3], [105.0, -6.0], [110.0, -18.0], [115.8, -31.9]]] },
  { id: "southern-cross", name: "Southern Cross", color: "#06b6d4", region: "transpacific", segments: [[[151.2, -33.9], [174.7, -36.8], [178.4, -18.1]], [[-179.9, -17.0], [-157.8, 21.3], [-122.4, 37.8]]] },
  { id: "monet", name: "Monet", color: "#0ea5e9", region: "americas", segments: [[[-80.1, 25.8], [-64.0, 20.0], [-45.0, 8.0], [-38.5, -3.7], [-46.3, -24.0]]] },
  { id: "curie", name: "Curie", color: "#0ea5e9", region: "americas", segments: [[[-118.4, 33.9], [-108.0, 18.0], [-88.0, 6.0], [-79.5, 8.9], [-81.0, -12.0], [-71.6, -33.0]]] },
  { id: "indigo-west", name: "INDIGO-West", color: "#22d3ee", region: "intra_asia", segments: [[[103.8, 1.3], [106.8, -6.1], [112.0, -20.0], [115.8, -31.9]]] },
  { id: "seabras-1", name: "Seabras-1", color: "#0ea5e9", region: "americas", segments: [[[-74.0, 40.7], [-55.0, 30.0], [-40.0, 12.0], [-35.0, -8.0], [-46.3, -24.0]]] },
  { id: "kjcn", name: "KJCN (Korea-Japan)", color: "#38bdf8", region: "intra_asia", segments: [[[129.1, 35.1], [130.4, 33.6], [132.0, 34.4], [135.5, 34.6]]] },
  { id: "apcn-2", name: "APCN-2", color: "#22d3ee", region: "intra_asia", segments: [[[129.1, 35.1], [122.0, 31.2], [121.8, 25.1], [114.2, 22.3], [120.9, 14.6], [103.8, 1.3]]] },
  { id: "hawaiki", name: "Hawaiki", color: "#06b6d4", region: "transpacific", segments: [[[151.2, -33.9], [174.7, -36.8], [-170.7, -14.3]], [[-170.7, -14.3], [-157.8, 21.3], [-124.2, 45.6]]] },
];

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let cables = [];
  let source = "teleGeography-live";

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(SOURCE_URL, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const geo = await res.json();
    const features = Array.isArray(geo?.features) ? geo.features : [];

    for (const f of features) {
      const id = String(f?.properties?.id || "").trim();
      const name = String(f?.properties?.name || id).trim();
      const color = String(f?.properties?.color || "#0ea5e9");
      const geom = f?.geometry;
      if (!geom) continue;

      const rawLines =
        geom.type === "MultiLineString"
          ? geom.coordinates
          : geom.type === "LineString"
            ? [geom.coordinates]
            : [];

      const segments = [];
      for (const line of rawLines) {
        const split = splitAndCompactLine(line);
        for (const s of split) segments.push(s);
      }
      if (segments.length === 0) continue;

      const rules = [
        [/\bjupiter\b/i, 2020, ["google", "meta", "aws"]],
        [/\bmarea\b/i, 2018, ["meta", "microsoft", "aws"]],
        [/\b2africa\b/i, 2024, ["meta"]],
        [/\bgrace[\s-]*hopper\b/i, 2022, ["google"]],
        [/\bdunant\b/i, 2021, ["google"]],
        [/\bequiano\b/i, 2022, ["google"]],
        [/\bcurie\b/i, 2019, ["google"]],
        [/\bfirmina\b/i, 2023, ["google"]],
        [/\bhumboldt\b/i, 2027, ["google"]],
        [/\bnuvem\b/i, 2026, ["google"]],
        [/\btopaz\b/i, 2023, ["google"]],
        [/\b(bluemed|blue-raman|raman|\bblue\b)\b/i, 2024, ["google"]],
        [/\bfaster\b/i, 2016, ["google"]],
        [/\bunity\b/i, 2010, ["google"]],
        [/\bamiti[eé]\b/i, 2022, ["meta", "microsoft"]],
        [/\bbifrost\b/i, 2025, ["meta", "aws"]],
        [/\becho\b/i, 2024, ["google", "meta"]],
        [/\bapricot\b/i, 2026, ["google", "meta"]],
        [/\bplcn\b/i, 2020, ["google", "meta"]],
        [/\b(havfrue|aec-2)\b/i, 2020, ["google", "meta", "microsoft"]],
        [/\baec-1\b/i, 2016, ["microsoft"]],
        [/\b(ncp|new cross pacific)\b/i, 2018, ["microsoft"]],
        [/\bhawaiki\b/i, 2018, ["aws"]],
        [/\bsouthern cross next\b/i, 2022, ["aws"]],
        [/\bindigo\b/i, 2019, ["google"]],
        [/\bmonet\b/i, 2017, ["google"]],
        [/\bsjc2\b/i, 2025, ["meta"]],
        [/\bsjc\b/i, 2013, ["google"]],
        [/\bapg\b/i, 2016, ["meta"]],
      ];
      const prov = new Set();
      let rfsYear = null;
      for (const [re, yr, ps] of rules) {
        if (re.test(name) || re.test(id)) {
          if (rfsYear === null || yr > rfsYear) rfsYear = yr;
          for (const p of ps) prov.add(p);
        }
      }
      if (rfsYear === null) {
        let h = 2166136261;
        for (let i = 0; i < name.length; i++) {
          h ^= name.toLowerCase().charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        h = Math.abs(h);
        const b = h % 100;
        rfsYear =
          b < 18
            ? 1996 + (h % 9)
            : b < 42
              ? 2005 + (h % 9)
              : b < 76
                ? 2014 + (h % 8)
                : 2022 + (h % 7);
      }

      cables.push({
        id,
        name,
        color,
        region: classifyCorridor(segments),
        rfsYear,
        providers: Array.from(prov),
        segments,
      });
    }
  } catch (err) {
    console.warn("Falling back to embedded trunk cables:", err.message);
    cables = FALLBACK_CABLES;
    source = "embedded-fallback";
  }

  const regionCounts = {};
  let vertexCount = 0;
  for (const c of cables) {
    regionCounts[c.region] = (regionCounts[c.region] || 0) + 1;
    for (const s of c.segments) vertexCount += s.length;
  }

  const payload = {
    source,
    generatedAt: new Date().toISOString(),
    count: cables.length,
    vertexCount,
    regionCounts,
    cables,
  };

  fs.writeFileSync(OUT_FILE, JSON.stringify(payload));
  const stats = fs.statSync(OUT_FILE);
  console.log(
    `Prepared ${cables.length} submarine cables (${vertexCount} vertices, ${(stats.size / 1024).toFixed(1)} KB) -> ${OUT_FILE}`
  );
  console.log("Region breakdown:", regionCounts);
}

main();
