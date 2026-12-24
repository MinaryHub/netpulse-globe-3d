import type { CorridorDefinition, RouteGroup, TrafficClass } from "./types";

type Mix = Record<TrafficClass, number>;

function c(
  from: string,
  to: string,
  capacityTbps: number,
  baseForwardTbps: number,
  baseReverseTbps: number,
  routeGroup: RouteGroup,
  cableNames: string[],
  mix: Mix
): CorridorDefinition {
  return {
    id: `${from}-${to}`,
    from,
    to,
    capacityTbps,
    baseForwardTbps,
    baseReverseTbps,
    routeGroup,
    cableNames,
    mix,
  };
}

export const CORRIDOR_DEFINITIONS: CorridorDefinition[] = [
  // === Korea Core Trunks (9) ===
  c("KR", "JP", 52, 19.4, 18.2, "intra_asia", ["KJCN", "Korea-Japan Cable", "APG"], { video: 0.34, cloud: 0.28, ai: 0.2, realtime: 0.18 }),
  c("KR", "US", 68, 22.8, 30.6, "transpacific", ["NCP (New Cross Pacific)", "TPE", "FASTER"], { video: 0.36, cloud: 0.31, ai: 0.24, realtime: 0.09 }),
  c("KR", "SG", 36, 13.8, 12.1, "intra_asia", ["APG", "SJC2", "APCN-2"], { video: 0.33, cloud: 0.35, ai: 0.19, realtime: 0.13 }),
  c("KR", "TW", 24, 9.2, 8.8, "intra_asia", ["NCP", "APG", "TPE"], { video: 0.28, cloud: 0.31, ai: 0.29, realtime: 0.12 }),
  c("KR", "CN", 34, 12.4, 13.6, "intra_asia", ["TPE", "APCN-2", "Korea-China"], { video: 0.42, cloud: 0.29, ai: 0.15, realtime: 0.14 }),
  c("KR", "VN", 18, 8.4, 5.1, "intra_asia", ["APG", "ADC"], { video: 0.48, cloud: 0.27, ai: 0.12, realtime: 0.13 }),
  c("KR", "PH", 14, 6.2, 3.8, "intra_asia", ["APCN-2", "CAP-1"], { video: 0.52, cloud: 0.26, ai: 0.08, realtime: 0.14 }),
  c("KR", "DE", 18, 5.4, 6.8, "eurasia_terrestrial", ["TEA Eurasia", "SEA-ME-WE 6"], { video: 0.24, cloud: 0.38, ai: 0.21, realtime: 0.17 }),
  c("KR", "AU", 12, 4.1, 3.6, "oceania", ["APG + ASC", "SJC2"], { video: 0.39, cloud: 0.34, ai: 0.14, realtime: 0.13 }),

  // === Trans-Pacific Core (11) ===
  c("US", "JP", 96, 44.5, 36.2, "transpacific", ["FASTER", "JUPITER", "Unity", "Topaz"], { video: 0.31, cloud: 0.34, ai: 0.24, realtime: 0.11 }),
  c("US", "TW", 52, 24.6, 17.8, "transpacific", ["PLCN", "Capella", "TPE"], { video: 0.27, cloud: 0.31, ai: 0.33, realtime: 0.09 }),
  c("US", "SG", 58, 25.4, 19.6, "transpacific", ["Echo", "Bifrost", "SEA-US"], { video: 0.34, cloud: 0.36, ai: 0.2, realtime: 0.1 }),
  c("US", "CN", 54, 18.8, 22.4, "transpacific", ["NCP", "TPE", "CUCN"], { video: 0.38, cloud: 0.33, ai: 0.17, realtime: 0.12 }),
  c("US", "AU", 34, 16.5, 11.2, "oceania", ["Southern Cross NEXT", "Hawaiki", "Tabua"], { video: 0.43, cloud: 0.34, ai: 0.13, realtime: 0.1 }),
  c("US", "NZ", 14, 6.2, 4.1, "oceania", ["Southern Cross", "Hawaiki"], { video: 0.46, cloud: 0.32, ai: 0.12, realtime: 0.1 }),
  c("US", "PH", 22, 10.6, 7.2, "transpacific", ["SEA-US", "PLCN", "Bifrost"], { video: 0.51, cloud: 0.28, ai: 0.09, realtime: 0.12 }),
  c("US", "ID", 18, 8.9, 5.4, "transpacific", ["SEA-US", "Bifrost", "Echo"], { video: 0.54, cloud: 0.28, ai: 0.09, realtime: 0.09 }),
  c("CA", "JP", 20, 7.4, 6.8, "transpacific", ["Topaz", "PC-1"], { video: 0.34, cloud: 0.36, ai: 0.2, realtime: 0.1 }),
  c("US", "VN", 14, 6.3, 3.9, "transpacific", ["AAG", "CAP-1"], { video: 0.52, cloud: 0.29, ai: 0.08, realtime: 0.11 }),
  c("US", "MY", 16, 7.8, 4.6, "transpacific", ["MIST", "SEA-US"], { video: 0.44, cloud: 0.35, ai: 0.12, realtime: 0.09 }),

  // === Trans-Atlantic Core (12) ===
  c("US", "GB", 128, 56.2, 51.4, "transatlantic", ["Grace Hopper", "EXA Express", "AEC-2"], { video: 0.27, cloud: 0.33, ai: 0.19, realtime: 0.21 }),
  c("US", "FR", 98, 43.8, 35.6, "transatlantic", ["Dunant", "Amitié", "Apollo"], { video: 0.32, cloud: 0.34, ai: 0.22, realtime: 0.12 }),
  c("US", "ES", 72, 31.4, 24.8, "transatlantic", ["MAREA", "Grace Hopper"], { video: 0.36, cloud: 0.35, ai: 0.18, realtime: 0.11 }),
  c("US", "IE", 84, 34.2, 37.8, "transatlantic", ["AEC-1", "Havhingsten", "CeltixConnect"], { video: 0.19, cloud: 0.46, ai: 0.27, realtime: 0.08 }),
  c("US", "DE", 110, 46.5, 44.2, "transatlantic", ["MAREA", "AC-1", "TGN-Atlantic"], { video: 0.28, cloud: 0.36, ai: 0.21, realtime: 0.15 }),
  c("US", "NL", 92, 41.2, 36.8, "transatlantic", ["TAT-14 Succ", "AEC-2", "Flag Atlantic"], { video: 0.29, cloud: 0.37, ai: 0.2, realtime: 0.14 }),
  c("US", "PT", 32, 13.8, 10.4, "transatlantic", ["Nuvem", "Medusa"], { video: 0.36, cloud: 0.38, ai: 0.15, realtime: 0.11 }),
  c("US", "SE", 28, 12.1, 10.9, "transatlantic", ["Havfrue / AEC-2"], { video: 0.31, cloud: 0.38, ai: 0.22, realtime: 0.09 }),
  c("CA", "GB", 38, 16.2, 14.5, "transatlantic", ["EXA Express", "HIBERNIA"], { video: 0.32, cloud: 0.35, ai: 0.18, realtime: 0.15 }),
  c("CA", "FR", 22, 8.9, 7.6, "transatlantic", ["Amitié", "Dunant"], { video: 0.34, cloud: 0.36, ai: 0.18, realtime: 0.12 }),
  c("BR", "PT", 28, 9.6, 13.8, "transatlantic", ["EllaLink"], { video: 0.44, cloud: 0.31, ai: 0.12, realtime: 0.13 }),
  c("BR", "ES", 18, 6.2, 7.8, "transatlantic", ["EllaLink", "Medusa"], { video: 0.46, cloud: 0.3, ai: 0.11, realtime: 0.13 }),

  // === Intra-Europe Mesh (16) ===
  c("DE", "NL", 136, 59.4, 58.1, "intra_europe", ["Terrestrial Fiber Ring", "Cobra"], { video: 0.28, cloud: 0.36, ai: 0.21, realtime: 0.15 }),
  c("DE", "GB", 118, 49.2, 51.8, "intra_europe", ["North Sea Connect", "Concert"], { video: 0.27, cloud: 0.34, ai: 0.18, realtime: 0.21 }),
  c("DE", "FR", 104, 44.6, 43.2, "intra_europe", ["Cross-Border DWDM"], { video: 0.31, cloud: 0.35, ai: 0.2, realtime: 0.14 }),
  c("GB", "FR", 96, 42.1, 39.8, "intra_europe", ["CrossChannel Fibre", "Eurotunnel"], { video: 0.29, cloud: 0.33, ai: 0.17, realtime: 0.21 }),
  c("GB", "NL", 92, 40.4, 41.2, "intra_europe", ["Concerto", "Tampnet"], { video: 0.26, cloud: 0.36, ai: 0.19, realtime: 0.19 }),
  c("GB", "IE", 56, 22.8, 25.4, "intra_europe", ["CeltixConnect-2", "Emerald Bridge"], { video: 0.22, cloud: 0.47, ai: 0.22, realtime: 0.09 }),
  c("FR", "ES", 58, 26.8, 22.4, "intra_europe", ["MAREA Backhaul", "Iberian Ring"], { video: 0.39, cloud: 0.34, ai: 0.15, realtime: 0.12 }),
  c("FR", "IT", 64, 28.4, 25.2, "intra_europe", ["Marseille-Milan DWDM", "Medusa"], { video: 0.38, cloud: 0.34, ai: 0.15, realtime: 0.13 }),
  c("DE", "SE", 46, 19.6, 18.2, "intra_europe", ["Baltica", "C-Lion1"], { video: 0.32, cloud: 0.37, ai: 0.21, realtime: 0.1 }),
  c("DE", "CH", 54, 23.4, 22.8, "intra_europe", ["Alpine Fiber Express"], { video: 0.24, cloud: 0.34, ai: 0.18, realtime: 0.24 }),
  c("DE", "PL", 52, 24.8, 19.4, "intra_europe", ["Central Europe Ring"], { video: 0.41, cloud: 0.34, ai: 0.13, realtime: 0.12 }),
  c("ES", "PT", 34, 14.8, 12.6, "intra_europe", ["Iberian Optical Mesh"], { video: 0.43, cloud: 0.33, ai: 0.11, realtime: 0.13 }),
  c("DE", "IT", 52, 22.6, 20.8, "intra_europe", ["Gotthard Trunk"], { video: 0.36, cloud: 0.34, ai: 0.15, realtime: 0.15 }),
  c("NL", "SE", 36, 15.8, 14.2, "intra_europe", ["North Sea Express"], { video: 0.31, cloud: 0.39, ai: 0.2, realtime: 0.1 }),
  c("DE", "TR", 38, 17.6, 13.8, "eurasia_terrestrial", ["Balkan Optical Trunk"], { video: 0.45, cloud: 0.31, ai: 0.11, realtime: 0.13 }),
  c("DE", "RU", 42, 16.2, 14.4, "eurasia_terrestrial", ["Baltic-Moscow DWDM", "TEA"], { video: 0.44, cloud: 0.32, ai: 0.11, realtime: 0.13 }),

  // === Mediterranean / Red Sea / Suez Critical Chokepoint (10) ===
  c("FR", "EG", 78, 36.2, 29.8, "red_sea", ["SEA-ME-WE 5", "AAE-1", "IMEWE"], { video: 0.37, cloud: 0.35, ai: 0.16, realtime: 0.12 }),
  c("IT", "EG", 62, 28.4, 24.1, "red_sea", ["SEA-ME-WE 6", "MedNautilus", "TE North"], { video: 0.38, cloud: 0.34, ai: 0.15, realtime: 0.13 }),
  c("EG", "SA", 76, 35.8, 29.4, "red_sea", ["2Africa Red Sea", "SMW5", "EIG"], { video: 0.38, cloud: 0.35, ai: 0.16, realtime: 0.11 }),
  c("EG", "AE", 82, 39.2, 32.6, "red_sea", ["AAE-1", "EIG", "FALCON"], { video: 0.35, cloud: 0.36, ai: 0.17, realtime: 0.12 }),
  c("EG", "IN", 74, 34.4, 28.2, "red_sea", ["IMEWE", "SMW4", "SMW5"], { video: 0.41, cloud: 0.34, ai: 0.15, realtime: 0.1 }),
  c("SA", "IN", 42, 18.6, 15.8, "red_sea", ["Saudi Vision", "MENA", "SMW5"], { video: 0.42, cloud: 0.33, ai: 0.14, realtime: 0.11 }),
  c("AE", "IN", 56, 26.8, 23.4, "red_sea", ["Europe India Gateway", "BBG", "2Africa Pearls"], { video: 0.39, cloud: 0.35, ai: 0.16, realtime: 0.1 }),
  c("EG", "SG", 68, 30.8, 27.6, "red_sea", ["SEA-ME-WE 5", "SEA-ME-WE 6", "AAE-1"], { video: 0.36, cloud: 0.37, ai: 0.16, realtime: 0.11 }),
  c("FR", "IL", 22, 9.8, 8.2, "intra_europe", ["Blue-Raman Med", "MedNautilus"], { video: 0.28, cloud: 0.38, ai: 0.22, realtime: 0.12 }),
  c("IT", "IL", 16, 6.9, 6.1, "intra_europe", ["Jonah", "MedNautilus"], { video: 0.29, cloud: 0.37, ai: 0.2, realtime: 0.14 }),

  // === Eurasia Terrestrial / Middle East / South Asia (9) ===
  c("TR", "AE", 28, 12.2, 10.6, "eurasia_terrestrial", ["RCN Terrestrial", "GBI"], { video: 0.4, cloud: 0.34, ai: 0.14, realtime: 0.12 }),
  c("RU", "CN", 34, 14.8, 12.9, "eurasia_terrestrial", ["TEA-2", "Trans-Eurasia"], { video: 0.44, cloud: 0.31, ai: 0.13, realtime: 0.12 }),
  c("RU", "JP", 18, 6.8, 6.2, "eurasia_terrestrial", ["RJE (Russia-Japan Express)"], { video: 0.34, cloud: 0.33, ai: 0.17, realtime: 0.16 }),
  c("AE", "PK", 22, 9.8, 7.6, "red_sea", ["TW1", "PEACE", "AAE-1"], { video: 0.51, cloud: 0.31, ai: 0.08, realtime: 0.1 }),
  c("PK", "SG", 16, 6.4, 7.8, "intra_asia", ["SMW4", "SMW5"], { video: 0.53, cloud: 0.29, ai: 0.08, realtime: 0.1 }),
  c("IN", "SG", 66, 29.8, 31.4, "intra_asia", ["i2i", "TIISCS", "MIST", "SMW5"], { video: 0.42, cloud: 0.34, ai: 0.14, realtime: 0.1 }),
  c("IN", "AU", 22, 9.4, 8.6, "oceania", ["INDIGO-West", "Oman-Australia"], { video: 0.41, cloud: 0.35, ai: 0.14, realtime: 0.1 }),
  c("SA", "AE", 32, 14.2, 13.6, "eurasia_terrestrial", ["Gulf Fiber Ring", "2Africa"], { video: 0.41, cloud: 0.34, ai: 0.14, realtime: 0.11 }),
  c("IL", "AE", 14, 5.4, 5.1, "eurasia_terrestrial", ["Raman Corridor"], { video: 0.29, cloud: 0.37, ai: 0.22, realtime: 0.12 }),

  // === Intra-Asia & Oceania Mesh (12) ===
  c("JP", "TW", 46, 20.6, 19.4, "intra_asia", ["APG", "FASTER-Ext", "SJC2"], { video: 0.32, cloud: 0.32, ai: 0.24, realtime: 0.12 }),
  c("JP", "SG", 58, 25.8, 23.2, "intra_asia", ["SJC", "SJC2", "APG"], { video: 0.34, cloud: 0.35, ai: 0.19, realtime: 0.12 }),
  c("CN", "JP", 52, 22.4, 21.8, "intra_asia", ["TPE", "APCN-2", "C2C"], { video: 0.4, cloud: 0.31, ai: 0.16, realtime: 0.13 }),
  c("CN", "SG", 68, 29.6, 30.8, "intra_asia", ["SJC", "APG", "SMW5"], { video: 0.42, cloud: 0.33, ai: 0.14, realtime: 0.11 }),
  c("TW", "SG", 38, 15.8, 14.6, "intra_asia", ["APG", "SJC2", "APCN-2"], { video: 0.35, cloud: 0.34, ai: 0.2, realtime: 0.11 }),
  c("SG", "ID", 44, 21.4, 15.8, "intra_asia", ["Jakabare", "Echo", "IGG"], { video: 0.54, cloud: 0.29, ai: 0.08, realtime: 0.09 }),
  c("SG", "MY", 52, 24.6, 21.8, "intra_asia", ["Johor Terrestrial Ring", "SKR1M"], { video: 0.43, cloud: 0.35, ai: 0.12, realtime: 0.1 }),
  c("SG", "TH", 36, 16.4, 13.8, "intra_asia", ["TIS", "APG", "ADC"], { video: 0.49, cloud: 0.31, ai: 0.1, realtime: 0.1 }),
  c("SG", "VN", 32, 14.8, 11.4, "intra_asia", ["APG", "IA", "AAE-1"], { video: 0.52, cloud: 0.28, ai: 0.09, realtime: 0.11 }),
  c("SG", "AU", 42, 18.8, 16.2, "oceania", ["ASC", "INDIGO-West", "SMW3"], { video: 0.41, cloud: 0.36, ai: 0.13, realtime: 0.1 }),
  c("AU", "NZ", 24, 11.2, 8.9, "oceania", ["TGA", "Hawaiki", "Southern Cross"], { video: 0.46, cloud: 0.34, ai: 0.11, realtime: 0.09 }),
  c("CN", "TW", 26, 10.6, 11.2, "intra_asia", ["APCN-2", "TSE-1"], { video: 0.39, cloud: 0.32, ai: 0.18, realtime: 0.11 }),

  // === Africa Cape Route & Atlantic/Indian Connectors (8) ===
  c("PT", "NG", 40, 14.8, 11.6, "africa_cape", ["Equiano", "2Africa West", "MainOne"], { video: 0.46, cloud: 0.33, ai: 0.1, realtime: 0.11 }),
  c("FR", "NG", 26, 9.8, 7.6, "africa_cape", ["ACE", "2Africa"], { video: 0.47, cloud: 0.32, ai: 0.1, realtime: 0.11 }),
  c("NG", "ZA", 44, 15.2, 16.4, "africa_cape", ["Equiano", "2Africa", "WACS"], { video: 0.45, cloud: 0.33, ai: 0.11, realtime: 0.11 }),
  c("GB", "ZA", 38, 14.4, 12.2, "africa_cape", ["WACS", "SAT-3", "2Africa"], { video: 0.41, cloud: 0.36, ai: 0.12, realtime: 0.11 }),
  c("ZA", "KE", 38, 13.8, 12.6, "africa_cape", ["2Africa East", "EASSy", "SEACOM"], { video: 0.46, cloud: 0.32, ai: 0.1, realtime: 0.12 }),
  c("KE", "IN", 36, 13.2, 14.8, "africa_cape", ["SEACOM", "PEACE", "DARE1"], { video: 0.48, cloud: 0.31, ai: 0.1, realtime: 0.11 }),
  c("KE", "AE", 28, 10.6, 11.4, "africa_cape", ["2Africa", "TEAMS", "PEACE"], { video: 0.46, cloud: 0.33, ai: 0.11, realtime: 0.1 }),
  c("BR", "ZA", 22, 7.2, 6.8, "africa_cape", ["SACS + WACS", "SAEx"], { video: 0.43, cloud: 0.34, ai: 0.11, realtime: 0.12 }),

  // === Americas Mesh & South Pacific (10) ===
  c("US", "CA", 124, 58.6, 51.2, "americas", ["Terrestrial Cross-Border Mesh"], { video: 0.36, cloud: 0.35, ai: 0.18, realtime: 0.11 }),
  c("US", "MX", 66, 33.4, 24.8, "americas", ["AMX-1", "Arcos-1", "Border DWDM"], { video: 0.49, cloud: 0.31, ai: 0.1, realtime: 0.1 }),
  c("US", "BR", 76, 38.2, 26.4, "americas", ["Monet", "Seabras-1", "Firmina", "BRUSA"], { video: 0.47, cloud: 0.32, ai: 0.11, realtime: 0.1 }),
  c("US", "CO", 28, 13.4, 8.6, "americas", ["AMX-1", "SAm-1", "GlobeNet"], { video: 0.51, cloud: 0.29, ai: 0.09, realtime: 0.11 }),
  c("US", "PA", 34, 15.8, 11.4, "americas", ["PAN-AM", "SAm-1", "Curie"], { video: 0.45, cloud: 0.33, ai: 0.1, realtime: 0.12 }),
  c("US", "CL", 32, 15.6, 10.8, "americas", ["Curie", "Mistral", "SAm-1"], { video: 0.44, cloud: 0.34, ai: 0.12, realtime: 0.1 }),
  c("BR", "AR", 34, 15.2, 12.4, "americas", ["Firmina", "Malbec", "Tannat"], { video: 0.48, cloud: 0.31, ai: 0.1, realtime: 0.11 }),
  c("AR", "CL", 24, 9.8, 9.2, "americas", ["Andean Fiber Crossings"], { video: 0.46, cloud: 0.32, ai: 0.1, realtime: 0.12 }),
  c("PA", "CO", 22, 9.4, 8.2, "americas", ["PAC", "CFX-1"], { video: 0.5, cloud: 0.3, ai: 0.09, realtime: 0.11 }),
  c("CL", "AU", 16, 4.8, 5.4, "oceania", ["Humboldt (Planned/Direct South Pacific)"], { video: 0.38, cloud: 0.36, ai: 0.16, realtime: 0.1 }),
];
