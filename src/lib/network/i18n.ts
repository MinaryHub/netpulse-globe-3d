import type {
  CorridorStatus,
  IsochroneBand,
  Language,
  ScenarioId,
  TrafficClass,
  TrafficFilter,
} from "./types";

export const TRAFFIC_CLASS_META: Record<
  TrafficClass,
  { labelKo: string; labelEn: string; color: string }
> = {
  video: { labelKo: "영상·CDN", labelEn: "Video / CDN", color: "#10b981" },
  cloud: { labelKo: "클라우드·웹", labelEn: "Cloud / Web", color: "#22d3ee" },
  ai: { labelKo: "AI·연산", labelEn: "AI / GPU Sync", color: "#f59e0b" },
  realtime: { labelKo: "금융·초저지연", labelEn: "Finance / RT", color: "#38bdf8" },
};

export const SCENARIO_META: Record<
  ScenarioId,
  {
    id: ScenarioId;
    btnId: string;
    labelKo: string;
    labelEn: string;
    descKo: string;
    descEn: string;
    alertKo?: string;
    alertEn?: string;
    severity: "normal" | "warning" | "critical";
  }
> = {
  normal: {
    id: "normal",
    btnId: "scenario-normal-btn",
    labelKo: "정상 운영",
    labelEn: "Normal Backbone",
    descKo: "실시간 주·야간 피크 기반 글로벌 백본",
    descEn: "Live diurnal global backbone routing",
    severity: "normal",
  },
  red_sea_cut: {
    id: "red_sea_cut",
    btnId: "scenario-red-sea-btn",
    labelKo: "홍해 케이블 단선",
    labelEn: "Red Sea Cable Cut",
    descKo: "수에즈·홍해 단선 → 희망봉/태평양 우회",
    descEn: "Suez severed → Cape & Pacific reroute",
    alertKo:
      "홍해·수에즈 해저 광케이블(마르세유·팔레르모 ↔ 카이로·제다·두바이·뭄바이 9개 백본) 단선 — 유럽↔아시아 트래픽이 케이프타운·라고스 및 태평양으로 우회하며 지연시간이 +92ms 상승했습니다.",
    alertEn:
      "Red Sea / Suez cable cut active (Marseille/Palermo ↔ Cairo/Jeddah/Dubai/Mumbai, 9 trunks severed) — Traffic rerouted via Cape Town/Lagos & Pacific (+92 ms RTT).",
    severity: "critical",
  },
  transpacific_cut: {
    id: "transpacific_cut",
    btnId: "scenario-transpacific-btn",
    labelKo: "북태평양 해저 장애",
    labelEn: "North Pacific Fault",
    descKo: "LA·시애틀 ↔ 도쿄·상하이 단선 → 괌·SG 우회",
    descEn: "LAX/SEA-TYO/SHA severed → Guam/SG",
    alertKo:
      "북태평양 해구 케이블 장애 — LA/시애틀 ↔ 도쿄·상하이 직결 차단 및 부산·실리콘밸리 회선 56% 손상. 트래픽이 괌(GUM)·싱가포르·시드니 경로로 우회 중입니다.",
    alertEn:
      "North Pacific trench cable fault — LAX/SEA ↔ TYO/SHA severed; PUS/SFO trunks degraded 56%. Overflow shifted via Guam, Singapore & Sydney.",
    severity: "critical",
  },
  global_surge: {
    id: "global_surge",
    btnId: "scenario-surge-btn",
    labelKo: "글로벌 트래픽 급증",
    labelEn: "Global Peak Surge",
    descKo: "대형 스트리밍·AI 동기화 피크",
    descEn: "Live-stream & AI cluster sync surge",
    alertKo:
      "전 세계 주요 도시 IXP 볼륨 급증(영상·AI 동기화) 시뮬레이션 활성화 — 핵심 도시간 트렁크 가동률이 85~99% 구간에 도달했습니다.",
    alertEn:
      "Global volumetric surge active — Live video & AI sync bursts pushing major city trunks into 85–99% utilization.",
    severity: "warning",
  },
  ddos_attack: {
    id: "ddos_attack",
    btnId: "scenario-ddos-btn",
    labelKo: "DDoS 공격 · Anycast",
    labelEn: "DDoS & Anycast",
    descKo: "다권역 공격 파동 & 스크러빙 방어",
    descEn: "Volumetric DDoS wave & scrubbing",
    alertKo:
      "다권역 봇넷 볼륨메트릭 DDoS 공격 파동 감지 — Anycast 분산 스크러빙 방어를 켜면 전 세계 16개 Tier-1 거점에서 공격 트래픽을 근접 흡수·차단합니다.",
    alertEn:
      "Multi-region volumetric DDoS wave detected — Enable Anycast Distributed Scrubbing to absorb attack bursts across 16 Tier-1 scrubbing hubs.",
    severity: "critical",
  },
};

export const STATUS_META: Record<
  CorridorStatus,
  { labelKo: string; labelEn: string; color: string; bg: string }
> = {
  normal: {
    labelKo: "정상",
    labelEn: "Normal",
    color: "#10b981",
    bg: "rgba(16, 185, 129, 0.16)",
  },
  elevated: {
    labelKo: "높음",
    labelEn: "Elevated",
    color: "#22d3ee",
    bg: "rgba(34, 211, 238, 0.16)",
  },
  rerouted: {
    labelKo: "우회 중",
    labelEn: "Rerouted",
    color: "#f59e0b",
    bg: "rgba(245, 158, 11, 0.18)",
  },
  congested: {
    labelKo: "혼잡",
    labelEn: "Congested",
    color: "#f43f5e",
    bg: "rgba(244, 63, 94, 0.18)",
  },
  severed: {
    labelKo: "단선",
    labelEn: "Severed",
    color: "#fb7185",
    bg: "rgba(244, 63, 94, 0.24)",
  },
};

export const ISOCHRONE_BAND_META: Record<
  IsochroneBand,
  { labelKo: string; labelEn: string; rangeText: string; color: string }
> = {
  ultra: {
    labelKo: "초저지연 권역",
    labelEn: "Ultra-Low",
    rangeText: "< 40 ms",
    color: "#10b981",
  },
  regional: {
    labelKo: "권역 실시간",
    labelEn: "Regional",
    rangeText: "40–110 ms",
    color: "#22d3ee",
  },
  intercontinental: {
    labelKo: "대륙 간 표준",
    labelEn: "Trans-Ocean",
    rangeText: "110–200 ms",
    color: "#f59e0b",
  },
  remote: {
    labelKo: "초장거리·고립",
    labelEn: "Ultra-Long",
    rangeText: "200 ms+",
    color: "#f43f5e",
  },
};

export function getTrafficFilterLabel(filter: TrafficFilter, lang: Language): string {
  if (filter === "all") return lang === "ko" ? "전체" : "All";
  return lang === "ko"
    ? TRAFFIC_CLASS_META[filter].labelKo
    : TRAFFIC_CLASS_META[filter].labelEn;
}
