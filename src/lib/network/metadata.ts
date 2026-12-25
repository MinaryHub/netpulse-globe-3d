import type {
  CityHub,
  CorridorDefinition,
  HyperscalerId,
  StoryTour,
} from "./types";

export const HYPERSCALER_META: Record<
  HyperscalerId,
  { labelKo: string; labelEn: string; short: string; color: string }
> = {
  google: {
    labelKo: "Google Cloud 망",
    labelEn: "Google Subsea",
    short: "Google",
    color: "#38bdf8",
  },
  meta: {
    labelKo: "Meta (2Africa·MAREA)",
    labelEn: "Meta Subsea",
    short: "Meta",
    color: "#818cf8",
  },
  microsoft: {
    labelKo: "Microsoft Azure 망",
    labelEn: "Microsoft",
    short: "MSFT",
    color: "#22d3ee",
  },
  aws: {
    labelKo: "AWS 글로벌 백본",
    labelEn: "AWS Backbone",
    short: "AWS",
    color: "#fb923c",
  },
};

export const ANYCAST_SCRUBBER_CODES = new Set<string>([
  "SEL",
  "TYO",
  "SIN",
  "HKG",
  "BOM",
  "SYD",
  "IAD",
  "NYC",
  "LAX",
  "SFO",
  "FRA",
  "LON",
  "AMS",
  "PAR",
  "MRS",
  "SAO",
]);

export interface CableRule {
  pattern: RegExp;
  rfsYear: number;
  providers: HyperscalerId[];
}

export const KNOWN_CABLE_RULES: CableRule[] = [
  // Hyperscaler modern flagship systems
  { pattern: /\bjupiter\b/i, rfsYear: 2020, providers: ["google", "meta", "aws"] },
  { pattern: /\bmarea\b/i, rfsYear: 2018, providers: ["meta", "microsoft", "aws"] },
  { pattern: /\b2africa\b/i, rfsYear: 2024, providers: ["meta"] },
  { pattern: /\bgrace[\s-]*hopper\b/i, rfsYear: 2022, providers: ["google"] },
  { pattern: /\bdunant\b/i, rfsYear: 2021, providers: ["google"] },
  { pattern: /\bequiano\b/i, rfsYear: 2022, providers: ["google"] },
  { pattern: /\bcurie\b/i, rfsYear: 2019, providers: ["google"] },
  { pattern: /\bfirmina\b/i, rfsYear: 2023, providers: ["google"] },
  { pattern: /\bhumboldt\b/i, rfsYear: 2027, providers: ["google"] },
  { pattern: /\bnuvem\b/i, rfsYear: 2026, providers: ["google"] },
  { pattern: /\btopaz\b/i, rfsYear: 2023, providers: ["google"] },
  { pattern: /\b(bluemed|blue-raman|raman|\bblue\b)\b/i, rfsYear: 2024, providers: ["google"] },
  { pattern: /\bfaster\b/i, rfsYear: 2016, providers: ["google"] },
  { pattern: /\bunity\b/i, rfsYear: 2010, providers: ["google"] },
  { pattern: /\bamiti[eé]\b/i, rfsYear: 2022, providers: ["meta", "microsoft"] },
  { pattern: /\bbifrost\b/i, rfsYear: 2025, providers: ["meta", "aws"] },
  { pattern: /\becho\b/i, rfsYear: 2024, providers: ["google", "meta"] },
  { pattern: /\bapricot\b/i, rfsYear: 2026, providers: ["google", "meta"] },
  { pattern: /\bplcn\b/i, rfsYear: 2020, providers: ["google", "meta"] },
  { pattern: /\b(havfrue|aec-2)\b/i, rfsYear: 2020, providers: ["google", "meta", "microsoft"] },
  { pattern: /\baec-1\b/i, rfsYear: 2016, providers: ["microsoft"] },
  { pattern: /\b(ncp|new cross pacific)\b/i, rfsYear: 2018, providers: ["microsoft"] },
  { pattern: /\b(exa express|hibernia)\b/i, rfsYear: 2015, providers: ["microsoft"] },
  { pattern: /\bhawaiki\b/i, rfsYear: 2018, providers: ["aws"] },
  { pattern: /\bsouthern cross next\b/i, rfsYear: 2022, providers: ["aws"] },
  { pattern: /\bcap-1\b/i, rfsYear: 2023, providers: ["meta", "aws"] },
  { pattern: /\bindigo\b/i, rfsYear: 2019, providers: ["google"] },
  { pattern: /\bmonet\b/i, rfsYear: 2017, providers: ["google"] },
  { pattern: /\btannat\b/i, rfsYear: 2018, providers: ["google"] },
  { pattern: /\bmalbec\b/i, rfsYear: 2021, providers: ["meta"] },
  { pattern: /\bsjc2\b/i, rfsYear: 2025, providers: ["meta"] },
  { pattern: /\bsjc\b/i, rfsYear: 2013, providers: ["google"] },
  { pattern: /\bapg\b/i, rfsYear: 2016, providers: ["meta"] },
  { pattern: /\bjakabare\b/i, rfsYear: 2009, providers: ["aws"] },

  // Major telecom & consortium historical milestones
  { pattern: /\b(ac-1|atlantic crossing)\b/i, rfsYear: 1998, providers: [] },
  { pattern: /\b(pc-1|pacific crossing)\b/i, rfsYear: 1999, providers: [] },
  { pattern: /\b(sea-me-we 3|smw3)\b/i, rfsYear: 1999, providers: [] },
  { pattern: /\bpan-am\b/i, rfsYear: 1999, providers: [] },
  { pattern: /\bsouthern cross\b/i, rfsYear: 2000, providers: [] },
  { pattern: /\bglobenet\b/i, rfsYear: 2000, providers: [] },
  { pattern: /\b(apcn-2|sam-1|mednautilus|arcos-1|flag atlantic|tgn-a|tgn-atlantic)\b/i, rfsYear: 2001, providers: [] },
  { pattern: /\b(tgn-p|sat-3|eac|c2c|kjcn|apollo)\b/i, rfsYear: 2002, providers: [] },
  { pattern: /\b(sea-me-we 4|smw4|tis)\b/i, rfsYear: 2005, providers: [] },
  { pattern: /\bfalcon\b/i, rfsYear: 2006, providers: [] },
  { pattern: /\b(tpe|trans-pacific express)\b/i, rfsYear: 2008, providers: [] },
  { pattern: /\b(aag|seacom|teams)\b/i, rfsYear: 2009, providers: [] },
  { pattern: /\b(imewe|eassy|mainone|te north)\b/i, rfsYear: 2010, providers: [] },
  { pattern: /\beig\b/i, rfsYear: 2011, providers: [] },
  { pattern: /\b(wacs|ace)\b/i, rfsYear: 2012, providers: [] },
  { pattern: /\bamx-1\b/i, rfsYear: 2014, providers: [] },
  { pattern: /\b(sea-me-we 5|smw5|bbg|c-lion1)\b/i, rfsYear: 2016, providers: [] },
  { pattern: /\b(aae-1|seabras-1|sea-us)\b/i, rfsYear: 2017, providers: [] },
  { pattern: /\b(brusa|sacs|asc)\b/i, rfsYear: 2018, providers: [] },
  { pattern: /\b(jga|dare1)\b/i, rfsYear: 2020, providers: [] },
  { pattern: /\b(ellalink|mistral|north sea connect)\b/i, rfsYear: 2021, providers: [] },
  { pattern: /\b(peace|oman-australia)\b/i, rfsYear: 2022, providers: [] },
  { pattern: /\badc\b/i, rfsYear: 2024, providers: [] },
  { pattern: /\b(sea-me-we 6|smw6|medusa)\b/i, rfsYear: 2026, providers: [] },
];

function deterministicHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function inferCableMetadata(name: string): {
  rfsYear: number;
  providers: HyperscalerId[];
} {
  const providersSet = new Set<HyperscalerId>();
  let matchedYear: number | null = null;

  for (const rule of KNOWN_CABLE_RULES) {
    if (rule.pattern.test(name)) {
      if (matchedYear === null || rule.rfsYear > matchedYear) {
        matchedYear = rule.rfsYear;
      }
      for (const p of rule.providers) providersSet.add(p);
    }
  }

  if (matchedYear !== null) {
    return { rfsYear: matchedYear, providers: Array.from(providersSet) };
  }

  const h = deterministicHash(name.toLowerCase());
  const bucket = h % 100;
  let rfsYear: number;
  if (bucket < 18) rfsYear = 1996 + (h % 9); // 1996..2004
  else if (bucket < 42) rfsYear = 2005 + (h % 9); // 2005..2013
  else if (bucket < 76) rfsYear = 2014 + (h % 8); // 2014..2021
  else rfsYear = 2022 + (h % 7); // 2022..2028

  return { rfsYear, providers: [] };
}

export function inferCorridorMetadata(def: CorridorDefinition): {
  rfsYear: number;
  providers: HyperscalerId[];
} {
  if (def.rfsYear && def.providers) {
    return { rfsYear: def.rfsYear, providers: def.providers };
  }

  const providersSet = new Set<HyperscalerId>();
  let earliestYear = 2028;
  let hasNamedMatch = false;

  for (const cable of def.cableNames) {
    for (const rule of KNOWN_CABLE_RULES) {
      if (rule.pattern.test(cable)) {
        hasNamedMatch = true;
        if (rule.rfsYear < earliestYear) earliestYear = rule.rfsYear;
        for (const p of rule.providers) providersSet.add(p);
      }
    }
  }

  // Domestic & major IXP hyperscale interconnects also carry cloud DCI traffic
  if (def.scope === "domestic") {
    const h = deterministicHash(def.id);
    const domesticYear = 1997 + (h % 14); // 1997..2010 core terrestrial fiber
    if (!hasNamedMatch) earliestYear = domesticYear;
    if (def.capacityTbps >= 90) {
      providersSet.add("google");
      providersSet.add("aws");
      providersSet.add("microsoft");
      if (def.mix.video >= 0.3 || def.mix.ai >= 0.2) providersSet.add("meta");
    } else if (def.capacityTbps >= 54) {
      providersSet.add("aws");
      providersSet.add("google");
    }
  } else if (!hasNamedMatch) {
    const h = deterministicHash(def.id);
    earliestYear =
      def.capacityTbps >= 75
        ? 1998 + (h % 10)
        : 2004 + (h % 18);
    if (def.mix.cloud >= 0.38 || def.mix.ai >= 0.22) {
      providersSet.add("aws");
      providersSet.add("microsoft");
    }
  }

  return {
    rfsYear: hasNamedMatch ? earliestYear : Math.min(2026, earliestYear),
    providers: Array.from(providersSet),
  };
}

export function getCityCloudMeta(hub: CityHub): {
  clouds: HyperscalerId[];
  aiTier: "supercluster" | "inference" | "edge";
} {
  const clouds: HyperscalerId[] = [];
  if (hub.tier === "tier1") {
    clouds.push("aws", "google", "microsoft", "meta");
  } else if (hub.peakCapacityTbps >= 100) {
    clouds.push("aws", "google", "microsoft");
  } else if (hub.peakCapacityTbps >= 65) {
    clouds.push("aws", "microsoft");
  } else {
    clouds.push("aws");
  }

  const aiTier =
    hub.tier === "tier1" && hub.peakCapacityTbps >= 200
      ? "supercluster"
      : hub.peakCapacityTbps >= 100
        ? "inference"
        : "edge";

  return { clouds, aiTier };
}

export function normalizeCableToken(name: string): string {
  return name
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/\b(west|east|north|south|med|red sea|pearls|ext|backhaul)\b/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

export function cableMatchesCorridorTag(
  realCableName: string,
  corridorCableNames: string[]
): boolean {
  const realNorm = normalizeCableToken(realCableName);
  if (realNorm.length < 2) return false;
  for (const rawTag of corridorCableNames) {
    let expanded = rawTag;
    if (/^smw\s*(\d)$/i.test(rawTag.trim())) {
      expanded = rawTag.replace(/^smw\s*(\d)$/i, "sea-me-we $1");
    }
    const tagNorm = normalizeCableToken(expanded);
    if (tagNorm.length < 3) continue;
    if (
      realNorm === tagNorm ||
      (tagNorm.length >= 4 && realNorm.includes(tagNorm)) ||
      (realNorm.length >= 5 && tagNorm.includes(realNorm))
    ) {
      return true;
    }
  }
  return false;
}

export const STORY_TOURS: StoryTour[] = [
  {
    id: "korea-gateway",
    titleKo: "대한민국 글로벌 관문과 태평양 해저망",
    titleEn: "Korea's Subsea Gateways & Pacific Trunks",
    badgeKo: "4단계 투어",
    badgeEn: "4 Chapters",
    steps: [
      {
        titleKo: "1. 서울 IXP 코어와 부산 해저 육양 허브",
        titleEn: "1. Seoul IXP Core & Busan Cable Landing Hub",
        bodyKo:
          "대한민국 국제 트래픽의 90% 이상은 서울(KINX·판교)에서 국내 초고속 백본을 거쳐 부산(송정·거제 14개 육양국) 해저 관문으로 집결합니다.",
        bodyEn:
          "Over 90% of South Korea's international traffic flows from Seoul IXPs via domestic DWDM trunks into Busan's 14 submarine cable landings.",
        lat: 36.2,
        lng: 128.2,
        distance: 1.82,
        scenario: "normal",
        selectCity: "PUS",
        selectCorridor: null,
        enableLeo: false,
      },
      {
        titleKo: "2. 태평양 횡단 초고용량 광케이블 (부산 ↔ LA)",
        titleEn: "2. Trans-Pacific Megatrunk (Busan ↔ Los Angeles)",
        bodyKo:
          "JUPITER·FASTER·TPE 해저 광케이블이 약 12,200 km 해저 경로를 따라 AI 연산 동기화 및 클라우드·스트리밍 패킷을 130ms대 RTT로 연결합니다.",
        bodyEn:
          "JUPITER, FASTER, and TPE carry AI sync, cloud, and streaming traffic across 12,200 km of optical fiber between Busan and Los Angeles.",
        lat: 28.0,
        lng: 178.0,
        distance: 2.85,
        scenario: "normal",
        selectCity: null,
        selectCorridor: "PUS-LAX",
      },
      {
        titleKo: "3. 북태평양 해구 장애와 괌·싱가포르 우회",
        titleEn: "3. North Pacific Trench Fault & Guam Failover",
        bodyKo:
          "북태평양 직결 케이블 장애 시 LA·시애틀 ↔ 도쿄·상하이 노선이 차단되며, 트래픽이 즉시 괌(GUM) 중계 허브와 싱가포르 남방 루트로 우회합니다.",
        bodyEn:
          "When North Pacific trunks are severed, East Asia–US traffic automatically fails over southward via Guam (GUM) and Singapore.",
        lat: 23.0,
        lng: 155.0,
        distance: 2.65,
        scenario: "transpacific_cut",
        selectCity: "GUM",
        selectCorridor: null,
      },
      {
        titleKo: "4. 서울 → 런던 멀티홉 라우팅 레이스",
        titleEn: "4. Seoul → London Multi-Hop Routing Race",
        bodyKo:
          "유라시아 육상 경로, 홍해 해저 경로, 우주 저궤도(LEO) 레이저 경로가 동시에 경쟁하며 광속 물리 한계에 따른 도달 시간 차이를 보여줍니다.",
        bodyEn:
          "Compare Eurasia terrestrial fiber, Red Sea subsea cables, and LEO orbital vacuum lasers racing live from Seoul to London.",
        lat: 44.0,
        lng: 64.0,
        distance: 2.75,
        scenario: "normal",
        selectCity: null,
        selectCorridor: null,
        enableLeo: true,
        tracePair: ["SEL", "LON"],
      },
    ],
  },
  {
    id: "red-sea-chokepoint",
    titleKo: "홍해·수에즈 초크포인트와 2Africa 희망봉 우회",
    titleEn: "Red Sea Chokepoint & 2Africa Cape Reroute",
    badgeKo: "4단계 투어",
    badgeEn: "4 Chapters",
    steps: [
      {
        titleKo: "1. 유라시아 트래픽의 병목 — 카이로·수에즈 회랑",
        titleEn: "1. Eurasia's Bottleneck — Cairo & Suez Corridor",
        bodyKo:
          "유럽(마르세유·팔레르모)과 아시아(뭄바이·싱가포르)를 잇는 SEA-ME-WE·AAE-1 등 17개 이상의 핵심 케이블이 좁은 홍해 해협을 통과합니다.",
        bodyEn:
          "Over 17 flagship Eurasia cables funnel through Egypt and the narrow Red Sea corridor linking Marseille/Palermo to Dubai, Mumbai, and Singapore.",
        lat: 27.5,
        lng: 34.5,
        distance: 1.96,
        scenario: "normal",
        selectCity: "CAI",
        selectCorridor: null,
      },
      {
        titleKo: "2. 홍해 해저 광케이블 다중 단선 발생",
        titleEn: "2. Multi-Cable Cut in the Red Sea",
        bodyKo:
          "홍해 구간 9개 핵심 도시간 백본이 단선되면 유럽↔인도·동남아 직결 해저 경로가 즉시 차단되어 글로벌 라우팅 테이블(BGP)이 재수렴합니다.",
        bodyEn:
          "Severing 9 Red Sea trunks cuts direct Europe–Asia subsea transit, forcing immediate global BGP reconvergence.",
        lat: 21.0,
        lng: 39.0,
        distance: 2.25,
        scenario: "red_sea_cut",
        selectCity: null,
        selectCorridor: "MRS-CAI",
      },
      {
        titleKo: "3. 아프리카 희망봉 2Africa · Equiano 우회 급증",
        titleEn: "3. Surge Along Africa's Cape Route (2Africa & Equiano)",
        bodyKo:
          "리스본 → 라고스 → 케이프타운 → 몸바사를 도는 아프리카 순환 해저망이 우회 트래픽을 흡수하며 왕복 지연시간이 +92ms 증가합니다.",
        bodyEn:
          "Traffic diverts around Africa via Lisbon, Lagos, Cape Town, and Mombasa on 2Africa & Equiano (+92 ms RTT).",
        lat: -12.0,
        lng: 16.0,
        distance: 2.75,
        scenario: "red_sea_cut",
        selectCity: "CPT",
        selectCorridor: null,
      },
      {
        titleKo: "4. 마르세유 → 싱가포르 우회 경로 추적",
        titleEn: "4. Marseille → Singapore Failover Traceroute",
        bodyKo:
          "홍해 단선 상태에서 마르세유발 싱가포르행 패킷이 아프리카 희망봉과 대서양·태평양 서향 우회로로 나뉘어 전달되는 모습을 확인합니다.",
        bodyEn:
          "Watch Marseille-to-Singapore packets race around the Cape of Good Hope and across the Americas while the Red Sea remains cut.",
        lat: 8.0,
        lng: 48.0,
        distance: 2.95,
        scenario: "red_sea_cut",
        selectCity: null,
        selectCorridor: null,
        tracePair: ["MRS", "SIN"],
      },
    ],
  },
  {
    id: "leo-vs-subsea",
    titleKo: "해저 유리 광섬유 vs 우주 저궤도(LEO) 레이저망",
    titleEn: "Subsea Glass Fiber vs. LEO Space Laser Mesh",
    badgeKo: "3단계 투어",
    badgeEn: "3 Chapters",
    steps: [
      {
        titleKo: "1. 550km 상공 저궤도 위성 레이저 메시 (ISL)",
        titleEn: "1. 550 km LEO Constellation & Laser Links",
        bodyKo:
          "유리 광섬유 내부 빛의 속도는 굴절률로 인해 진공의 약 67%(20만 km/s)로 감속되지만, 우주 진공 레이저 링크(ISL)는 초속 30만 km로 직진합니다.",
        bodyEn:
          "Light travels ~47% faster in vacuum space lasers (300,000 km/s) than inside silica glass fiber (~200,000 km/s).",
        lat: 28.0,
        lng: -35.0,
        distance: 2.9,
        scenario: "normal",
        selectCity: null,
        selectCorridor: null,
        enableLeo: true,
      },
      {
        titleKo: "2. 도쿄 ↔ 프랑크푸르트 대륙간 광속 역전 현상",
        titleEn: "2. Tokyo ↔ Frankfurt Vacuum Speed Advantage",
        bodyKo:
          "해안선과 수에즈 운하를 우회하는 해저 광케이블 대비, 대권 직선 궤도를 타는 LEO 레이저 경로가 초장거리 RTT에서 더 빠른 도달 시간을 기록합니다.",
        bodyEn:
          "Over ultra-long intercontinental spans like Tokyo to Frankfurt, great-circle LEO laser hops beat winding coastal subsea fiber in raw RTT.",
        lat: 48.0,
        lng: 72.0,
        distance: 2.85,
        scenario: "normal",
        enableLeo: true,
        tracePair: ["TYO", "FRA"],
      },
      {
        titleKo: "3. 대용량 북대서양 하이퍼스케일 백본 (뉴욕 ↔ 런던)",
        titleEn: "3. High-Capacity North Atlantic Fiber (NYC ↔ LON)",
        bodyKo:
          "반면 대역폭 면에서는 Grace Hopper·MAREA 같은 단일 해저 백본이 수백 Tbps를 처리해, 위성망(저지연·백업)과 해저망(초대용량)의 상호보완 구조를 보여줍니다.",
        bodyEn:
          "Conversely, North Atlantic subsea cables carry hundreds of Tbps per corridor—highlighting how LEO lasers and subsea fiber complement each other.",
        lat: 46.0,
        lng: -36.0,
        distance: 2.45,
        scenario: "normal",
        enableLeo: true,
        tracePair: null,
        selectCorridor: "NYC-LON",
      },
    ],
  },
];
