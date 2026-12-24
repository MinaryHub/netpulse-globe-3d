export type Language = "ko" | "en";

export type TrafficClass = "video" | "cloud" | "ai" | "realtime";

export type TrafficFilter = "all" | TrafficClass;

export type CorridorScope = "international" | "domestic";

export type ScopeFilter = "all" | CorridorScope;

export type HubTier = "tier1" | "tier2";

export type ScenarioId =
  | "normal"
  | "red_sea_cut"
  | "transpacific_cut"
  | "global_surge";

export type CorridorStatus =
  | "normal"
  | "elevated"
  | "congested"
  | "rerouted"
  | "severed";

export type RegionName =
  | "Asia-Pacific"
  | "North America"
  | "Europe"
  | "Latin America"
  | "Middle East & Africa";

export type RouteGroup =
  | "transpacific"
  | "transatlantic"
  | "red_sea"
  | "eurasia_terrestrial"
  | "intra_asia"
  | "intra_europe"
  | "americas"
  | "africa_cape"
  | "oceania"
  | "domestic";

export interface CityHub {
  code: string;
  countryCode: string;
  isoNumeric: string;
  cityKo: string;
  cityEn: string;
  countryKo: string;
  countryEn: string;
  flag: string;
  region: RegionName;
  tier: HubTier;
  lat: number;
  lng: number;
  utcOffset: number;
  ixpName: string;
  submarineLandings: number;
  peakCapacityTbps: number;
}

export type CountryHub = CityHub;

export interface CorridorDefinition {
  id: string;
  from: string;
  to: string;
  scope: CorridorScope;
  capacityTbps: number;
  baseForwardTbps: number;
  baseReverseTbps: number;
  cableNames: string[];
  routeGroup: RouteGroup;
  mix: Record<TrafficClass, number>;
}

export interface SimulatedCorridor {
  id: string;
  from: string;
  to: string;
  scope: CorridorScope;
  routeGroup: RouteGroup;
  cableNames: string[];
  forwardTbps: number;
  reverseTbps: number;
  totalTbps: number;
  filteredForwardTbps: number;
  filteredReverseTbps: number;
  filteredTbps: number;
  capacityTbps: number;
  utilizationPct: number;
  rttMs: number;
  distanceKm: number;
  opticalDistanceKm: number;
  status: CorridorStatus;
  mixTbps: Record<TrafficClass, number>;
  mixShare: Record<TrafficClass, number>;
  rerouteNoteKo?: string;
  rerouteNoteEn?: string;
}

export interface SimulatedCityStats {
  code: string;
  outboundTbps: number;
  inboundTbps: number;
  totalTbps: number;
  filteredTbps: number;
  peakCapacityTbps: number;
  utilizationPct: number;
  globalSharePct: number;
  avgRttMs: number;
  activePeers: number;
  severedPeers: number;
  status: CorridorStatus;
  mixTbps: Record<TrafficClass, number>;
}

export interface AggregatedCountryStats {
  countryCode: string;
  isoNumeric: string;
  countryKo: string;
  countryEn: string;
  flag: string;
  cityCodes: string[];
  topCityCode: string;
  totalTbps: number;
  outboundTbps: number;
  inboundTbps: number;
  globalSharePct: number;
  status: CorridorStatus;
}

export interface GlobalNetworkSnapshot {
  utcHours: number;
  scenario: ScenarioId;
  trafficFilter: TrafficFilter;
  totalGlobalTbps: number;
  filteredGlobalTbps: number;
  activeCorridorCount: number;
  severedCorridorCount: number;
  congestedCorridorCount: number;
  reroutedCorridorCount: number;
  avgGlobalRttMs: number;
  corridors: SimulatedCorridor[];
  corridorById: Map<string, SimulatedCorridor>;
  cityStats: Map<string, SimulatedCityStats>;
  countryTotals: AggregatedCountryStats[];
  countryTbpsByIso: Map<string, number>;
  classTotalsTbps: Record<TrafficClass, number>;
}

export interface SubmarineCableRecord {
  id: string;
  name: string;
  color: string;
  region:
    | "red_sea"
    | "transpacific"
    | "transatlantic"
    | "africa_europe"
    | "intra_asia"
    | "americas"
    | "other";
  segments: number[][][];
}

export interface SubmarineCableBundle {
  source: string;
  generatedAt: string;
  count: number;
  vertexCount: number;
  regionCounts: Record<string, number>;
  cables: SubmarineCableRecord[];
}

export interface LayerVisibility {
  arcs: boolean;
  pillars: boolean;
  cables: boolean;
  heatmap: boolean;
  dayNight: boolean;
  bloom: boolean;
  autoRotate: boolean;
}
