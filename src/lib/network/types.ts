export type Language = "ko" | "en";

export type TrafficClass = "video" | "cloud" | "ai" | "realtime";

export type TrafficFilter = "all" | TrafficClass;

export type CorridorScope = "international" | "domestic";

export type ScopeFilter = "all" | CorridorScope;

export type HyperscalerId = "google" | "meta" | "microsoft" | "aws";

export type ProviderFilter = "all" | HyperscalerId;

export type TimelineMode = "diurnal" | "era";

export type HubTier = "tier1" | "tier2";

export type ScenarioId =
  | "normal"
  | "red_sea_cut"
  | "transpacific_cut"
  | "global_surge"
  | "ddos_attack";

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
  rfsYear?: number;
  providers?: HyperscalerId[];
}

export interface SimulatedCorridor {
  id: string;
  from: string;
  to: string;
  scope: CorridorScope;
  routeGroup: RouteGroup;
  cableNames: string[];
  rfsYear: number;
  providers: HyperscalerId[];
  isCustomCut: boolean;
  isEraActive: boolean;
  passesProviderFilter: boolean;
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
  filteredOutboundTbps: number;
  filteredInboundTbps: number;
  filteredTbps: number;
  peakCapacityTbps: number;
  utilizationPct: number;
  globalSharePct: number;
  filteredSharePct: number;
  avgRttMs: number;
  activePeers: number;
  severedPeers: number;
  status: CorridorStatus;
  mixTbps: Record<TrafficClass, number>;
  isAnycastScrubber: boolean;
  scrubbedTbps: number;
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
  filteredTbps: number;
  outboundTbps: number;
  inboundTbps: number;
  globalSharePct: number;
  filteredSharePct: number;
  status: CorridorStatus;
}

export interface SnapshotOptions {
  utcHours: number;
  scenario: ScenarioId;
  trafficFilter: TrafficFilter;
  scopeFilter?: ScopeFilter;
  providerFilter?: ProviderFilter;
  maxRfsYear?: number;
  customCutIds?: Iterable<string>;
  ddosTargetCode?: string;
  anycastMitigation?: boolean;
  leoEnabled?: boolean;
  liveCountryMultipliers?: ReadonlyMap<string, number>;
  microJitterPhase?: number;
}

export interface GlobalNetworkSnapshot {
  utcHours: number;
  scenario: ScenarioId;
  trafficFilter: TrafficFilter;
  scopeFilter: ScopeFilter;
  providerFilter: ProviderFilter;
  maxRfsYear: number;
  totalGlobalTbps: number;
  filteredGlobalTbps: number;
  activeCorridorCount: number;
  severedCorridorCount: number;
  congestedCorridorCount: number;
  reroutedCorridorCount: number;
  avgGlobalRttMs: number;
  scrubbedGlobalTbps: number;
  leoOffloadTbps: number;
  corridors: SimulatedCorridor[];
  corridorById: Map<string, SimulatedCorridor>;
  cityStats: Map<string, SimulatedCityStats>;
  countryTotals: AggregatedCountryStats[];
  countryTbpsByIso: Map<string, number>;
  filteredCountryTbpsByIso: Map<string, number>;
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
  rfsYear?: number;
  providers?: HyperscalerId[];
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
  leo: boolean;
  heatmap: boolean;
  dayNight: boolean;
  bloom: boolean;
  autoRotate: boolean;
}

export type TracerouteKind = "lowest_rtt" | "max_headroom" | "disjoint" | "leo_laser";

export interface TracerouteHop {
  from: string;
  to: string;
  corridorId: string | null;
  hopRttMs: number;
  cumulativeRttMs: number;
  distanceKm: number;
  cableNames: string[];
  utilizationPct: number;
}

export interface TraceroutePath {
  kind: TracerouteKind;
  labelKo: string;
  labelEn: string;
  color: string;
  cityCodes: string[];
  corridorIds: string[];
  hops: TracerouteHop[];
  totalRttMs: number;
  totalDistanceKm: number;
  bottleneckUtilPct: number;
  isOrbital: boolean;
}

export interface TracerouteResult {
  sourceCode: string;
  destCode: string;
  greatCircleKm: number;
  paths: TraceroutePath[];
}

export type IsochroneBand = "ultra" | "regional" | "intercontinental" | "remote";

export interface IsochroneEntry {
  code: string;
  rttMs: number;
  hops: number;
  band: IsochroneBand;
  reachable: boolean;
}

export interface IsochroneMapResult {
  originCode: string;
  entries: Map<string, IsochroneEntry>;
  isoRttByCountryNumeric: Map<string, number>;
  bandCounts: Record<IsochroneBand, number>;
}

export interface LiveOutageEvent {
  id: string;
  countryCode: string;
  countryName: string;
  severity: "warning" | "critical";
  datasource: string;
  summary: string;
}

export interface LiveTelemetryPayload {
  mode: "live" | "fallback";
  fetchedAt: string;
  sources: string[];
  globalIxpCount: number;
  peeringDbByCountry: Record<string, { ixpCount: number; topIxp?: string }>;
  outageAlerts: LiveOutageEvent[];
  countryMultipliers: Record<string, number>;
}

export interface StoryStep {
  titleKo: string;
  titleEn: string;
  bodyKo: string;
  bodyEn: string;
  lat: number;
  lng: number;
  distance: number;
  scenario?: ScenarioId;
  selectCity?: string | null;
  selectCorridor?: string | null;
  enableLeo?: boolean;
  tracePair?: [string, string] | null;
}

export interface StoryTour {
  id: string;
  titleKo: string;
  titleEn: string;
  badgeKo: string;
  badgeEn: string;
  steps: StoryStep[];
}
