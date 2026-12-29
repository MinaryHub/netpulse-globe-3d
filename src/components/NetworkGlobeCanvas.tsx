"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import * as topojson from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import countriesAtlas from "world-atlas/countries-50m.json";
import {
  CITIES_BY_ISO_NUMERIC,
  CITY_BY_CODE,
  CITY_HUBS,
} from "@/lib/network/countries";
import { CORRIDOR_DEFINITIONS } from "@/lib/network/corridors";
import { ISOCHRONE_BAND_META, STATUS_META } from "@/lib/network/i18n";
import {
  ANYCAST_SCRUBBER_CODES,
  cableMatchesCorridorTag,
  HYPERSCALER_META,
} from "@/lib/network/metadata";
import { formatTbps } from "@/lib/network/simulation";
import type {
  CityHub,
  GlobalNetworkSnapshot,
  IsochroneMapResult,
  Language,
  LayerVisibility,
  ProviderFilter,
  ScenarioId,
  ScopeFilter,
  SubmarineCableBundle,
  SubmarineCableRecord,
  TracerouteResult,
} from "@/lib/network/types";

export interface GlobeFocusTarget {
  lat: number;
  lng: number;
  distance?: number;
  nonce: number;
}

export interface NetworkGlobeCanvasProps {
  snapshot: GlobalNetworkSnapshot;
  scenario: ScenarioId;
  lang: Language;
  layers: LayerVisibility;
  scopeFilter: ScopeFilter;
  providerFilter: ProviderFilter;
  maxRfsYear: number;
  minBandwidthTbps: number;
  selectedCountryCode: string | null;
  selectedCorridorId: string | null;
  hoveredCountryCode: string | null;
  highlightedCableName: string | null;
  tracerouteResult: TracerouteResult | null;
  raceNonce: number;
  isochroneMap: IsochroneMapResult | null;
  ddosTargetCode: string;
  anycastMitigation: boolean;
  reducedMotion: boolean;
  focusTarget: GlobeFocusTarget | null;
  zoomCommand: { delta: number; nonce: number } | null;
  onSelectCountry: (code: string | null) => void;
  onSelectCorridor: (corridorId: string | null) => void;
  onHoverCountry: (code: string | null) => void;
  onCablesLoaded?: (cables: SubmarineCableRecord[]) => void;
  onRegisterCapture?: (captureFn: (() => string | null) | null) => void;
}

const GLOBE_RADIUS = 1.0;
const ARC_SEGMENTS = 64; // 65 rings per arc
const ARC_RADIAL_SIDES = 6;
const VERTS_PER_ARC = (ARC_SEGMENTS + 1) * ARC_RADIAL_SIDES; // 390
const INDICES_PER_ARC = ARC_SEGMENTS * ARC_RADIAL_SIDES * 6; // 2304
const COMET_TAIL_COUNT = 3;
const MAX_PACKETS = 9000;
const MAX_COMETS = MAX_PACKETS / COMET_TAIL_COUNT;
const LEO_PLANES = 4;
const LEO_SATS_PER_PLANE = 12;
const LEO_TOTAL_SATS = LEO_PLANES * LEO_SATS_PER_PLANE;
const LEO_ALT_RADIUS = GLOBE_RADIUS + 0.118;
const UP_VEC = new THREE.Vector3(0, 1, 0);

export function latLngToVector3(
  lat: number,
  lng: number,
  radius = GLOBE_RADIUS
): THREE.Vector3 {
  const phi = ((lng + 180) * Math.PI) / 180;
  const theta = ((90 - lat) * Math.PI) / 180;
  const sinTheta = Math.sin(theta);
  return new THREE.Vector3(
    -radius * Math.cos(phi) * sinTheta,
    radius * Math.cos(theta),
    radius * Math.sin(phi) * sinTheta
  );
}

export function vector3ToLatLng(point: THREE.Vector3): {
  lat: number;
  lng: number;
} {
  const n = point.clone().normalize();
  const lat =
    90 - (Math.acos(THREE.MathUtils.clamp(n.y, -1, 1)) * 180) / Math.PI;
  let phi = Math.atan2(n.z, -n.x);
  if (phi < 0) phi += Math.PI * 2;
  const lng = (phi * 180) / Math.PI - 180;
  return { lat, lng };
}

export function getMidpointCoords(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): { lat: number; lng: number } {
  const va = latLngToVector3(a.lat, a.lng, 1);
  const vb = latLngToVector3(b.lat, b.lng, 1);
  const sum = va.clone().add(vb);
  if (sum.lengthSq() < 1e-5) {
    const perp = new THREE.Vector3(0, 1, 0).cross(va);
    if (perp.lengthSq() < 1e-5) perp.set(1, 0, 0);
    return vector3ToLatLng(perp.normalize());
  }
  return vector3ToLatLng(sum.normalize());
}

function getSubsolarVectorFromUtcHour(utcHours: number): THREE.Vector3 {
  const now = new Date();
  const startOfYear = Date.UTC(now.getUTCFullYear(), 0, 1);
  const dayOfYear = (now.getTime() - startOfYear) / 86_400_000;
  const declinationDeg =
    -23.44 * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
  const subsolarLng = (12 - (((utcHours % 24) + 24) % 24)) * 15;
  return latLngToVector3(declinationDeg, subsolarLng, 1).normalize();
}

function getHeatmapColor(totalTbps: number): string {
  const norm = Math.min(1, Math.pow(Math.max(0, totalTbps) / 1400, 0.52));
  let r: number;
  let g: number;
  let b: number;
  if (norm < 0.58) {
    const t = norm / 0.58;
    r = Math.round(10 + t * 16);
    g = Math.round(54 + t * 82);
    b = Math.round(96 + t * 74);
  } else {
    const t = (norm - 0.58) / 0.42;
    r = Math.round(26 + t * 164);
    g = Math.round(136 - t * 24);
    b = Math.round(170 - t * 130);
  }
  const alpha = 0.10 + norm * 0.19;
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
}

function getIsochroneHeatmapColor(rttMs: number): string {
  if (rttMs < 40) return "rgba(16, 185, 129, 0.34)";
  if (rttMs <= 110) return "rgba(34, 211, 238, 0.26)";
  if (rttMs <= 200) return "rgba(245, 158, 11, 0.26)";
  return "rgba(244, 63, 94, 0.28)";
}

const VOL_COL_BLUE = new THREE.Color(0x3b82f6);
const VOL_COL_CYAN = new THREE.Color(0x22d3ee);
const VOL_COL_EMERALD = new THREE.Color(0x34d399);
const VOL_COL_GOLD = new THREE.Color(0xfde047);

function getVolumeHex(tbps: number): string {
  if (tbps >= 80) return "#fde047";
  if (tbps >= 50) return "#34d399";
  if (tbps >= 20) return "#22d3ee";
  return "#3b82f6";
}

function getVolumeColor(tbps: number, out: THREE.Color): THREE.Color {
  if (tbps <= 20) {
    const t = Math.max(0, Math.min(1, tbps / 20));
    return out.copy(VOL_COL_BLUE).lerp(VOL_COL_CYAN, t * 0.85);
  }
  if (tbps <= 50) {
    const t = (tbps - 20) / 30;
    return out.copy(VOL_COL_CYAN).lerp(VOL_COL_EMERALD, t);
  }
  const t = Math.min(1, (tbps - 50) / 45);
  return out.copy(VOL_COL_EMERALD).lerp(VOL_COL_GOLD, t);
}

interface ProjectedLabel {
  code: string;
  flag: string;
  name: string;
  tbpsText: string;
  valueColor?: string;
  x: number;
  y: number;
  status: string;
  isSelected: boolean;
  isPeer: boolean;
  isHovered: boolean;
  rank: number;
}

interface ProjectedCorridorLabel {
  id: string;
  tbpsText: string;
  color: string;
  lineHeight: number;
  x: number;
  y: number;
  isHeavy: boolean;
  isSelected: boolean;
}

type HoverTooltipState =
  | { type: "country"; id: string; x: number; y: number }
  | { type: "corridor"; id: string; x: number; y: number }
  | {
      type: "cable";
      cable: SubmarineCableRecord;
      x: number;
      y: number;
    };

interface PrecomputedArc {
  index: number;
  id: string;
  from: string;
  to: string;
  points: THREE.Vector3[];
  pickPoints: THREE.Vector3[];
  normals: THREE.Vector3[];
  binormals: THREE.Vector3[];
  angularDist: number;
  visible: boolean;
  lastRadius: number;
  lastHexA: number;
  lastHexB: number;
  lastOpacity: number;
  lastPattern: number;
  lastPulse: number;
}

interface CometSlot {
  corridorIndex: number;
  direction: 1 | -1;
  laneIndex: number;
  progress: number;
  speed: number;
  size: number;
  color: THREE.Color;
  active: boolean;
}

interface CablePickSegment {
  cable: SubmarineCableRecord;
  mid: THREE.Vector3;
}

function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (Math.abs(xi - xj) > 180) continue;
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

interface CountryPolyRecord {
  isoNumeric: string;
  rings: number[][][][];
  bbox: [number, number, number, number];
  borderPositions: Float32Array;
}

function buildCountryGeography() {
  const topology = countriesAtlas as unknown as Topology<{
    countries: GeometryCollection;
  }>;
  const featureCollection = topojson.feature(
    topology,
    topology.objects.countries
  );
  const coastlines = topojson.mesh(
    topology,
    topology.objects.countries,
    (a, b) => a === b
  );
  const interiorBorders = topojson.mesh(
    topology,
    topology.objects.countries,
    (a, b) => a !== b
  );

  const convertMultiLineToPositions = (
    coords: number[][][],
    radius: number
  ): Float32Array => {
    const verts: number[] = [];
    for (const line of coords) {
      for (let i = 1; i < line.length; i++) {
        const [lng1, lat1] = line[i - 1];
        const [lng2, lat2] = line[i];
        if (Math.abs(lng2 - lng1) > 180) continue;
        const p1 = latLngToVector3(lat1, lng1, radius);
        const p2 = latLngToVector3(lat2, lng2, radius);
        verts.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
      }
    }
    return new Float32Array(verts);
  };

  const coastlineGeom = new THREE.BufferGeometry();
  coastlineGeom.setAttribute(
    "position",
    new THREE.BufferAttribute(
      convertMultiLineToPositions(coastlines.coordinates, GLOBE_RADIUS + 0.0014),
      3
    )
  );

  const borderGeom = new THREE.BufferGeometry();
  borderGeom.setAttribute(
    "position",
    new THREE.BufferAttribute(
      convertMultiLineToPositions(
        interiorBorders.coordinates,
        GLOBE_RADIUS + 0.0015
      ),
      3
    )
  );

  const countryPolys: CountryPolyRecord[] = [];
  const countryBorderMap = new Map<string, Float32Array>();

  if (featureCollection.type === "FeatureCollection") {
    for (const feature of featureCollection.features) {
      const isoNumeric = String(feature.id ?? "").padStart(3, "0");
      const geom = feature.geometry;
      if (!geom) continue;
      const polys: number[][][][] =
        geom.type === "Polygon"
          ? [geom.coordinates]
          : geom.type === "MultiPolygon"
            ? geom.coordinates
            : [];

      let minLng = 180;
      let maxLng = -180;
      let minLat = 90;
      let maxLat = -90;
      const borderVerts: number[] = [];

      for (const poly of polys) {
        for (const ring of poly) {
          for (let i = 0; i < ring.length; i++) {
            const [lng, lat] = ring[i];
            if (lng < minLng) minLng = lng;
            if (lng > maxLng) maxLng = lng;
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
            if (i > 0) {
              const [prevLng, prevLat] = ring[i - 1];
              if (Math.abs(lng - prevLng) <= 180) {
                const p1 = latLngToVector3(
                  prevLat,
                  prevLng,
                  GLOBE_RADIUS + 0.0034
                );
                const p2 = latLngToVector3(lat, lng, GLOBE_RADIUS + 0.0034);
                borderVerts.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
              }
            }
          }
        }
      }

      const borderPositions = new Float32Array(borderVerts);
      countryPolys.push({
        isoNumeric,
        rings: polys,
        bbox: [minLng, minLat, maxLng, maxLat],
        borderPositions,
      });

      if (CITIES_BY_ISO_NUMERIC.has(isoNumeric)) {
        const existing = countryBorderMap.get(isoNumeric);
        if (existing) {
          const merged = new Float32Array(
            existing.length + borderPositions.length
          );
          merged.set(existing, 0);
          merged.set(borderPositions, existing.length);
          countryBorderMap.set(isoNumeric, merged);
        } else {
          countryBorderMap.set(isoNumeric, borderPositions);
        }
      }
    }
  }

  return {
    featureCollection,
    coastlineGeom,
    borderGeom,
    countryPolys,
    countryBorderMap,
  };
}

function createLandMicroPattern(
  ctx: CanvasRenderingContext2D,
  scale: number
): CanvasPattern | null {
  const tile = document.createElement("canvas");
  const size = Math.max(8, Math.round(14 * scale));
  tile.width = size;
  tile.height = size;
  const tctx = tile.getContext("2d");
  if (!tctx) return null;
  tctx.fillStyle = "rgba(186, 230, 253, 0.055)";
  tctx.beginPath();
  tctx.arc(size * 0.25, size * 0.25, Math.max(0.7, 0.7 * scale), 0, Math.PI * 2);
  tctx.arc(size * 0.75, size * 0.75, Math.max(0.6, 0.55 * scale), 0, Math.PI * 2);
  tctx.fill();
  return ctx.createPattern(tile, "repeat");
}

function createCloudTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);

  let seed = 13379;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 240; i++) {
    const x = rand() * w;
    const band = rand();
    let yNorm: number;
    if (band < 0.35) yNorm = 0.48 + (rand() - 0.5) * 0.14;
    else if (band < 0.68) yNorm = 0.28 + (rand() - 0.5) * 0.18;
    else yNorm = 0.72 + (rand() - 0.5) * 0.18;

    const y = yNorm * h;
    const rx = 28 + rand() * 88;
    const ry = 8 + rand() * 24;
    const alpha = 0.04 + rand() * 0.075;

    const drawBlob = (cx: number) => {
      ctx.save();
      ctx.translate(cx, y);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      grad.addColorStop(0, `rgba(198, 232, 255, ${alpha.toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(148, 206, 245, ${(alpha * 0.45).toFixed(3)})`);
      grad.addColorStop(1, "rgba(148, 206, 245, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    drawBlob(x);
    if (x < rx) drawBlob(x + w);
    if (x > w - rx) drawBlob(x - w);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * P0-3 Optimization:
 * Bakes static 4K Day/Night Earth base maps + Ocean specular mask ONCE on mount,
 * while dynamic country choropleth heatmap & Isochrone reachability overlays
 * repaint onto a fast 1024x512 overlay CanvasTexture (`heatmapMap`)!
 */
function buildEarthTexturePainter(
  featureCollection: ReturnType<typeof topojson.feature>,
  maxTextureSize: number,
  maxAnisotropy: number
) {
  const width = maxTextureSize >= 4096 ? 4096 : 2048;
  const height = width / 2;
  const scale = width / 2048;

  const dayCanvas = document.createElement("canvas");
  dayCanvas.width = width;
  dayCanvas.height = height;
  const dctx = dayCanvas.getContext("2d")!;
  dctx.lineJoin = "round";
  dctx.lineCap = "round";

  const nightCanvas = document.createElement("canvas");
  nightCanvas.width = width;
  nightCanvas.height = height;
  const nctx = nightCanvas.getContext("2d")!;
  nctx.lineJoin = "round";
  nctx.lineCap = "round";

  const oceanMaskCanvas = document.createElement("canvas");
  oceanMaskCanvas.width = 1024;
  oceanMaskCanvas.height = 512;
  const mctx = oceanMaskCanvas.getContext("2d")!;
  const mScaleX = 1024 / width;
  const mScaleY = 512 / height;

  const hmWidth = 1024;
  const hmHeight = 512;
  const heatmapCanvas = document.createElement("canvas");
  heatmapCanvas.width = hmWidth;
  heatmapCanvas.height = hmHeight;
  const hctx = heatmapCanvas.getContext("2d")!;
  const hScaleX = hmWidth / width;
  const hScaleY = hmHeight / height;

  const px = (lng: number) => ((lng + 180) / 360) * width;
  const py = (lat: number) => ((90 - lat) / 180) * height;

  const landPatternDay = createLandMicroPattern(dctx, scale);

  const traceRing = (
    ctx: CanvasRenderingContext2D,
    ring: number[][],
    sx = 1,
    sy = 1
  ) => {
    if (ring.length === 0) return;
    ctx.moveTo(px(ring[0][0]) * sx, py(ring[0][1]) * sy);
    for (let i = 1; i < ring.length; i++) {
      const prevLng = ring[i - 1][0];
      const currLng = ring[i][0];
      const x = px(currLng) * sx;
      const y = py(ring[i][1]) * sy;
      if (Math.abs(currLng - prevLng) > 180) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  };

  // 1. Static Ocean Mask (once)
  mctx.fillStyle = "#ffffff";
  mctx.fillRect(0, 0, 1024, 512);
  if (featureCollection.type === "FeatureCollection") {
    mctx.fillStyle = "#000000";
    for (const feature of featureCollection.features) {
      const geom = feature.geometry;
      if (!geom) continue;
      mctx.beginPath();
      if (geom.type === "Polygon") {
        for (const ring of geom.coordinates) traceRing(mctx, ring, mScaleX, mScaleY);
      } else if (geom.type === "MultiPolygon") {
        for (const poly of geom.coordinates) {
          for (const ring of poly) traceRing(mctx, ring, mScaleX, mScaleY);
        }
      }
      mctx.fill();
    }
  }

  // 2. Bake Static 4K Day & Night Base Maps ONCE!
  const oceanDay = dctx.createLinearGradient(0, 0, 0, height);
  oceanDay.addColorStop(0, "#0b2442");
  oceanDay.addColorStop(0.28, "#081c35");
  oceanDay.addColorStop(0.5, "#061529");
  oceanDay.addColorStop(0.72, "#081c35");
  oceanDay.addColorStop(1, "#0b2442");
  dctx.fillStyle = oceanDay;
  dctx.fillRect(0, 0, width, height);

  dctx.strokeStyle = "rgba(125, 195, 240, 0.065)";
  dctx.lineWidth = 0.8 * scale;
  for (let lng = -150; lng <= 180; lng += 30) {
    const x = px(lng);
    dctx.beginPath();
    dctx.moveTo(x, 0);
    dctx.lineTo(x, height);
    dctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = py(lat);
    dctx.beginPath();
    dctx.moveTo(0, y);
    dctx.lineTo(width, y);
    dctx.stroke();
  }
  dctx.strokeStyle = "rgba(56, 189, 248, 0.14)";
  dctx.beginPath();
  dctx.moveTo(0, height / 2);
  dctx.lineTo(width, height / 2);
  dctx.stroke();

  const oceanNight = nctx.createLinearGradient(0, 0, 0, height);
  oceanNight.addColorStop(0, "#040d1b");
  oceanNight.addColorStop(0.5, "#020812");
  oceanNight.addColorStop(1, "#040d1b");
  nctx.fillStyle = oceanNight;
  nctx.fillRect(0, 0, width, height);

  nctx.strokeStyle = "rgba(56, 148, 210, 0.04)";
  nctx.lineWidth = 0.75 * scale;
  for (let lng = -150; lng <= 180; lng += 30) {
    const x = px(lng);
    nctx.beginPath();
    nctx.moveTo(x, 0);
    nctx.lineTo(x, height);
    nctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = py(lat);
    nctx.beginPath();
    nctx.moveTo(0, y);
    nctx.lineTo(width, y);
    nctx.stroke();
  }

  if (featureCollection.type === "FeatureCollection") {
    dctx.save();
    dctx.shadowColor = "rgba(14, 165, 233, 0.34)";
    dctx.shadowBlur = 11 * scale;

    for (const feature of featureCollection.features) {
      const geom = feature.geometry;
      if (!geom) continue;
      const traceGeom = (ctx: CanvasRenderingContext2D) => {
        ctx.beginPath();
        if (geom.type === "Polygon") {
          for (const ring of geom.coordinates) traceRing(ctx, ring);
        } else if (geom.type === "MultiPolygon") {
          for (const poly of geom.coordinates) {
            for (const ring of poly) traceRing(ctx, ring);
          }
        }
      };

      traceGeom(dctx);
      dctx.fillStyle = "#162d47";
      dctx.fill();

      if (landPatternDay) {
        dctx.save();
        dctx.shadowBlur = 0;
        dctx.fillStyle = landPatternDay;
        dctx.fill();
        dctx.restore();
      }

      traceGeom(nctx);
      nctx.fillStyle = "#091525";
      nctx.fill();
    }
    dctx.restore();
  }

  // Night city clusters (baked once!)
  nctx.save();
  nctx.strokeStyle = "rgba(251, 191, 36, 0.14)";
  nctx.lineWidth = 0.9 * scale;
  for (let i = 0; i < CITY_HUBS.length; i++) {
    for (let j = i + 1; j < CITY_HUBS.length; j++) {
      const a = CITY_HUBS[i];
      const b = CITY_HUBS[j];
      const dLng = Math.abs(a.lng - b.lng);
      const dLat = Math.abs(a.lat - b.lat);
      if (dLng > 24 || dLat > 16) continue;
      if (Math.hypot(dLng, dLat) < 16) {
        nctx.beginPath();
        nctx.moveTo(px(a.lng), py(a.lat));
        nctx.lineTo(px(b.lng), py(b.lat));
        nctx.stroke();
      }
    }
  }
  for (let i = 0; i < CITY_HUBS.length; i++) {
    const hub = CITY_HUBS[i];
    const cx = px(hub.lng);
    const cy = py(hub.lat);
    const rad = (12 + Math.sqrt(hub.peakCapacityTbps / 680) * 20) * scale;
    const g = nctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, "rgba(255, 240, 185, 0.95)");
    g.addColorStop(0.24, "rgba(251, 191, 36, 0.42)");
    g.addColorStop(0.55, "rgba(217, 119, 6, 0.14)");
    g.addColorStop(1, "rgba(217, 119, 6, 0)");
    nctx.fillStyle = g;
    nctx.beginPath();
    nctx.arc(cx, cy, rad, 0, Math.PI * 2);
    nctx.fill();

    const count = 12 + Math.round(hub.submarineLandings * 0.35);
    for (let k = 0; k < count; k++) {
      const angle = (i * 1.9 + k * 2.39996) % (Math.PI * 2);
      const dist = Math.pow((k + 1) / count, 0.78) * rad * 1.05;
      const sx = cx + Math.cos(angle) * dist;
      const sy = cy + Math.sin(angle) * dist * 0.72;
      nctx.fillStyle =
        k % 4 === 0
          ? "rgba(186, 230, 253, 0.75)"
          : "rgba(253, 224, 71, 0.72)";
      nctx.beginPath();
      nctx.arc(sx, sy, (0.85 + (k % 2) * 0.5) * scale, 0, Math.PI * 2);
      nctx.fill();
    }
  }
  nctx.restore();

  const dayMap = new THREE.CanvasTexture(dayCanvas);
  dayMap.colorSpace = THREE.SRGBColorSpace;
  dayMap.anisotropy = Math.min(8, maxAnisotropy);
  dayMap.needsUpdate = true;

  const nightMap = new THREE.CanvasTexture(nightCanvas);
  nightMap.colorSpace = THREE.SRGBColorSpace;
  nightMap.anisotropy = Math.min(8, maxAnisotropy);
  nightMap.needsUpdate = true;

  const oceanMask = new THREE.CanvasTexture(oceanMaskCanvas);
  oceanMask.needsUpdate = true;

  const heatmapMap = new THREE.CanvasTexture(heatmapCanvas);
  heatmapMap.colorSpace = THREE.SRGBColorSpace;
  heatmapMap.needsUpdate = true;

  // Fast 1024x512 dynamic overlay repaint (< 1.5 ms!)
  const repaintHeatmap = (
    tbpsByIso: Map<string, number> | null,
    isochroneRttByIso: Map<string, number> | null,
    selectedIso: string | null
  ) => {
    hctx.clearRect(0, 0, hmWidth, hmHeight);
    if (
      !tbpsByIso &&
      !isochroneRttByIso &&
      !selectedIso
    ) {
      heatmapMap.needsUpdate = true;
      return;
    }

    if (featureCollection.type === "FeatureCollection") {
      for (const feature of featureCollection.features) {
        const geom = feature.geometry;
        if (!geom) continue;
        const isoId = String(feature.id ?? "").padStart(3, "0");

        const hasIsoRtt = isochroneRttByIso && isochroneRttByIso.has(isoId);
        const hasTbps = !isochroneRttByIso && tbpsByIso && tbpsByIso.has(isoId);
        const isSel = selectedIso !== null && isoId === selectedIso;
        if (!hasIsoRtt && !hasTbps && !isSel) continue;

        hctx.beginPath();
        if (geom.type === "Polygon") {
          for (const ring of geom.coordinates) traceRing(hctx, ring, hScaleX, hScaleY);
        } else if (geom.type === "MultiPolygon") {
          for (const poly of geom.coordinates) {
            for (const ring of poly) traceRing(hctx, ring, hScaleX, hScaleY);
          }
        }

        if (hasIsoRtt) {
          hctx.fillStyle = getIsochroneHeatmapColor(isochroneRttByIso!.get(isoId)!);
          hctx.fill();
        } else if (hasTbps) {
          const val = tbpsByIso!.get(isoId)!;
          if (val > 0.05) {
            hctx.fillStyle = getHeatmapColor(val);
            hctx.fill();
          }
        }

        if (isSel) {
          hctx.fillStyle = "rgba(56, 189, 248, 0.30)";
          hctx.fill();
        }
      }
    }
    heatmapMap.needsUpdate = true;
  };

  return {
    dayMap,
    nightMap,
    oceanMask,
    heatmapMap,
    repaintHeatmap,
    dispose: () => {
      dayMap.dispose();
      nightMap.dispose();
      oceanMask.dispose();
      heatmapMap.dispose();
    },
  };
}

function precomputeArcFrames(fromHub: CityHub, toHub: CityHub) {
  const va = latLngToVector3(fromHub.lat, fromHub.lng, 1).normalize();
  const vb = latLngToVector3(toHub.lat, toHub.lng, 1).normalize();
  const dot = THREE.MathUtils.clamp(va.dot(vb), -1, 1);
  const angularDist = Math.acos(dot);

  const axis = new THREE.Vector3().crossVectors(va, vb);
  if (axis.lengthSq() < 1e-6) {
    axis.crossVectors(va, UP_VEC);
    if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
  }
  axis.normalize();

  const peakAlt = 0.022 + Math.pow(angularDist / Math.PI, 0.78) * 0.34;
  const points: THREE.Vector3[] = [];
  const pickPoints: THREE.Vector3[] = [];
  const normals: THREE.Vector3[] = [];
  const binormals: THREE.Vector3[] = [];

  for (let i = 0; i <= ARC_SEGMENTS; i++) {
    const t = i / ARC_SEGMENTS;
    const angle = angularDist * t;
    const dir = va.clone().applyAxisAngle(axis, angle).normalize();
    const arch = Math.pow(Math.sin(Math.PI * t), 0.84) * peakAlt;
    const r = GLOBE_RADIUS + 0.004 + arch;
    const pt = dir.multiplyScalar(r);
    points.push(pt);
    if (i % 4 === 0) pickPoints.push(pt);
  }

  for (let i = 0; i <= ARC_SEGMENTS; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(ARC_SEGMENTS, i + 1)];
    const tangent = next.clone().sub(prev).normalize();

    const radial = points[i].clone().normalize();
    const binormal = new THREE.Vector3().crossVectors(tangent, radial);
    if (binormal.lengthSq() < 1e-6) binormal.set(1, 0, 0);
    binormal.normalize();
    const normal = new THREE.Vector3()
      .crossVectors(binormal, tangent)
      .normalize();
    normals.push(normal);
    binormals.push(binormal);
  }

  return { points, pickPoints, normals, binormals, angularDist };
}

function writeArcIntoBatchedBuffers(
  arc: PrecomputedArc,
  baseRadius: number,
  colorA: THREE.Color,
  colorB: THREE.Color,
  posArr: Float32Array,
  nrmArr: Float32Array,
  colArr: Float32Array,
  updateGeometry: boolean,
  updateColors: boolean
) {
  const vertOffset = arc.index * VERTS_PER_ARC;
  const tmpColor = new THREE.Color();

  for (let i = 0; i <= ARC_SEGMENTS; i++) {
    const t = i / ARC_SEGMENTS;
    const taper = 0.36 + 0.64 * Math.sin(Math.PI * t);
    const radius = baseRadius * taper;
    const center = arc.points[i];
    const normal = arc.normals[i];
    const binormal = arc.binormals[i];

    if (updateColors) tmpColor.lerpColors(colorA, colorB, t);

    for (let j = 0; j < ARC_RADIAL_SIDES; j++) {
      const idx = (vertOffset + i * ARC_RADIAL_SIDES + j) * 3;
      if (updateGeometry) {
        const theta = (j / ARC_RADIAL_SIDES) * Math.PI * 2;
        const cosA = Math.cos(theta);
        const sinA = Math.sin(theta);
        const nx = normal.x * cosA + binormal.x * sinA;
        const ny = normal.y * cosA + binormal.y * sinA;
        const nz = normal.z * cosA + binormal.z * sinA;
        posArr[idx] = center.x + nx * radius;
        posArr[idx + 1] = center.y + ny * radius;
        posArr[idx + 2] = center.z + nz * radius;

        nrmArr[idx] = nx;
        nrmArr[idx + 1] = ny;
        nrmArr[idx + 2] = nz;
      }
      if (updateColors) {
        colArr[idx] = tmpColor.r;
        colArr[idx + 1] = tmpColor.g;
        colArr[idx + 2] = tmpColor.b;
      }
    }
  }
}

function writeArcParamsIntoBatchedBuffer(
  arcIndex: number,
  opacity: number,
  pattern: number,
  pulseSpeed: number,
  phase: number,
  paramArr: Float32Array
) {
  const start = arcIndex * VERTS_PER_ARC * 4;
  const end = start + VERTS_PER_ARC * 4;
  for (let k = start; k < end; k += 4) {
    paramArr[k] = opacity;
    paramArr[k + 1] = pattern;
    paramArr[k + 2] = pulseSpeed;
    paramArr[k + 3] = phase;
  }
}

function samplePolylinePosition(
  points: THREE.Vector3[],
  t: number,
  altitudeOffset: number,
  out: THREE.Vector3
) {
  const segs = points.length - 1;
  if (segs <= 0) {
    if (points[0]) out.copy(points[0]);
    return;
  }
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * segs;
  const i0 = Math.min(segs - 1, Math.floor(scaled));
  const frac = scaled - i0;
  out.lerpVectors(points[i0], points[i0 + 1], frac);
  if (altitudeOffset !== 0) {
    const len = out.length();
    if (len > 1e-6) out.multiplyScalar((len + altitudeOffset) / len);
  }
}

function buildOrbitalGreatCirclePoints(
  fromHub: CityHub,
  toHub: CityHub,
  orbitalRadius: number,
  segments = 72
): THREE.Vector3[] {
  const gA = latLngToVector3(fromHub.lat, fromHub.lng, GLOBE_RADIUS + 0.005);
  const gB = latLngToVector3(toHub.lat, toHub.lng, GLOBE_RADIUS + 0.005);
  const va = gA.clone().normalize();
  const vb = gB.clone().normalize();
  const angularDist = Math.acos(THREE.MathUtils.clamp(va.dot(vb), -1, 1));
  const axis = new THREE.Vector3().crossVectors(va, vb);
  if (axis.lengthSq() < 1e-6) axis.crossVectors(va, UP_VEC);
  axis.normalize();

  const pts: THREE.Vector3[] = [gA];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const dir = va.clone().applyAxisAngle(axis, angularDist * t).normalize();
    // Smoothly ramp up to orbital shell (550 km) and stay on orbital arc
    const ramp = Math.min(1, Math.sin(Math.PI * t) * 4.5);
    const r = THREE.MathUtils.lerp(GLOBE_RADIUS + 0.03, orbitalRadius, ramp);
    pts.push(dir.multiplyScalar(r));
  }
  pts.push(gB);
  return pts;
}

export function NetworkGlobeCanvas({
  snapshot,
  scenario,
  lang,
  layers,
  scopeFilter,
  providerFilter,
  maxRfsYear,
  minBandwidthTbps,
  selectedCountryCode,
  selectedCorridorId,
  hoveredCountryCode,
  highlightedCableName,
  tracerouteResult,
  raceNonce,
  isochroneMap,
  ddosTargetCode,
  anycastMitigation,
  reducedMotion,
  focusTarget,
  zoomCommand,
  onSelectCountry,
  onSelectCorridor,
  onHoverCountry,
  onCablesLoaded,
  onRegisterCapture,
}: NetworkGlobeCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [corridorLabels, setCorridorLabels] = useState<ProjectedCorridorLabel[]>(
    []
  );
  const [hoverTip, setHoverTip] = useState<HoverTooltipState | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const propsRef = useRef({
    snapshot,
    scenario,
    lang,
    layers,
    scopeFilter,
    providerFilter,
    maxRfsYear,
    minBandwidthTbps,
    selectedCountryCode,
    selectedCorridorId,
    hoveredCountryCode,
    highlightedCableName,
    tracerouteResult,
    raceNonce,
    isochroneMap,
    ddosTargetCode,
    anycastMitigation,
    reducedMotion,
    onSelectCountry,
    onSelectCorridor,
    onHoverCountry,
    onCablesLoaded,
  });

  useEffect(() => {
    propsRef.current = {
      snapshot,
      scenario,
      lang,
      layers,
      scopeFilter,
      providerFilter,
      maxRfsYear,
      minBandwidthTbps,
      selectedCountryCode,
      selectedCorridorId,
      hoveredCountryCode,
      highlightedCableName,
      tracerouteResult,
      raceNonce,
      isochroneMap,
      ddosTargetCode,
      anycastMitigation,
      reducedMotion,
      onSelectCountry,
      onSelectCorridor,
      onHoverCountry,
      onCablesLoaded,
    };
  }, [
    snapshot,
    scenario,
    lang,
    layers,
    scopeFilter,
    providerFilter,
    maxRfsYear,
    minBandwidthTbps,
    selectedCountryCode,
    selectedCorridorId,
    hoveredCountryCode,
    highlightedCableName,
    tracerouteResult,
    raceNonce,
    isochroneMap,
    ddosTargetCode,
    anycastMitigation,
    reducedMotion,
    onSelectCountry,
    onSelectCorridor,
    onHoverCountry,
    onCablesLoaded,
  ]);

  const syncDataRef = useRef<(() => void) | null>(null);
  const syncCablesRef = useRef<(() => void) | null>(null);
  const syncTracerouteRef = useRef<(() => void) | null>(null);
  const triggerRaceRef = useRef<(() => void) | null>(null);
  const flyToRef = useRef<((target: GlobeFocusTarget) => void) | null>(null);
  const zoomRef = useRef<((delta: number) => void) | null>(null);
  const lastHeatmapKeyRef = useRef<string>("");

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      const errFrame = window.requestAnimationFrame(() => {
        setWebglError("WebGL rendering context could not be initialized.");
      });
      return () => window.cancelAnimationFrame(errFrame);
    }

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x030812);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 50);
    const initialDist = width / height < 0.78 ? 4.05 : 2.75;
    camera.position.copy(latLngToVector3(24, 118, initialDist));

    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
    });
    const composer = new EffectComposer(renderer, rt);
    const renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.24,
      0.30,
      0.84
    );
    composer.addPass(bloomPass);
    const outputPass = new OutputPass();
    composer.addPass(outputPass);

    // Register high-res PNG capture function (P2-3)
    onRegisterCapture?.(() => {
      if (propsRef.current.layers.bloom) composer.render();
      else renderer.render(scene, camera);
      return renderer.domElement.toDataURL("image/png");
    });

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.minDistance = 1.32;
    controls.maxDistance = 5.4;
    controls.rotateSpeed = 0.62;
    controls.zoomSpeed = 0.85;
    controls.autoRotate =
      propsRef.current.layers.autoRotate && !propsRef.current.reducedMotion;
    controls.autoRotateSpeed = 0.25;

    let isUserInteracting = false;
    const onControlStart = () => {
      isUserInteracting = true;
      flyAnim.active = false;
    };
    const onControlEnd = () => {
      isUserInteracting = false;
    };
    controls.addEventListener("start", onControlStart);
    controls.addEventListener("end", onControlEnd);

    // 1. Deep-space starfield
    const starCount = 1600;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const starSizes = new Float32Array(starCount);
    const starPhases = new Float32Array(starCount);
    for (let i = 0; i < starCount; i++) {
      const u = ((i * 73.17 + 17) % 1000) / 1000;
      const v = ((i * 31.91 + 43) % 1000) / 1000;
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = 10 + (i % 9) * 1.45;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const tint = i % 5;
      if (tint === 0) {
        starColors[i * 3] = 0.68;
        starColors[i * 3 + 1] = 0.86;
        starColors[i * 3 + 2] = 1.0;
      } else if (tint === 1) {
        starColors[i * 3] = 1.0;
        starColors[i * 3 + 1] = 0.92;
        starColors[i * 3 + 2] = 0.78;
      } else {
        starColors[i * 3] = 0.84;
        starColors[i * 3 + 1] = 0.91;
        starColors[i * 3 + 2] = 1.0;
      }
      starSizes[i] = 1.4 + ((i * 19) % 10) * 0.24;
      starPhases[i] = ((i * 23.7) % 100) * 0.0628;
    }
    const starGeom = new THREE.BufferGeometry();
    starGeom.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    starGeom.setAttribute("aColor", new THREE.BufferAttribute(starColors, 3));
    starGeom.setAttribute("aSize", new THREE.BufferAttribute(starSizes, 1));
    starGeom.setAttribute("aPhase", new THREE.BufferAttribute(starPhases, 1));
    const starMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = 0.38 + 0.42 * (0.5 + 0.5 * sin(uTime * 1.15 + aPhase));
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (28.0 / -mvPos.z), 1.0, 5.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float d = length(c);
          if (d > 0.5) discard;
          float glow = pow(1.0 - d * 2.0, 2.2);
          gl_FragColor = vec4(vColor, glow * vAlpha);
        }
      `,
    });
    const stars = new THREE.Points(starGeom, starMat);
    scene.add(stars);

    // 2. Earth Geography + Decoupled 4K Base & 1K Dynamic Heatmap Overlay (P0-3)
    const {
      featureCollection,
      coastlineGeom,
      borderGeom,
      countryPolys,
      countryBorderMap,
    } = buildCountryGeography();

    const earthPainter = buildEarthTexturePainter(
      featureCollection,
      renderer.capabilities.maxTextureSize,
      renderer.capabilities.getMaxAnisotropy()
    );

    const earthGeom = new THREE.SphereGeometry(GLOBE_RADIUS, 96, 64);
    const earthMat = new THREE.ShaderMaterial({
      uniforms: {
        uDayMap: { value: earthPainter.dayMap },
        uNightMap: { value: earthPainter.nightMap },
        uOceanMask: { value: earthPainter.oceanMask },
        uHeatmapMap: { value: earthPainter.heatmapMap },
        uSunDir: {
          value: getSubsolarVectorFromUtcHour(propsRef.current.snapshot.utcHours),
        },
        uShowDayNight: { value: propsRef.current.layers.dayNight ? 1.0 : 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uDayMap;
        uniform sampler2D uNightMap;
        uniform sampler2D uOceanMask;
        uniform sampler2D uHeatmapMap;
        uniform vec3 uSunDir;
        uniform float uShowDayNight;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);

          vec3 dayCol = texture2D(uDayMap, vUv).rgb;
          vec3 nightCol = texture2D(uNightMap, vUv).rgb;
          float isOcean = texture2D(uOceanMask, vUv).r;
          vec4 hm = texture2D(uHeatmapMap, vUv);

          float ndl = dot(N, L);
          float dayBlend = smoothstep(-0.24, 0.28, ndl);
          float effectiveBlend = mix(0.84, dayBlend, uShowDayNight);

          vec3 baseColor = mix(nightCol, dayCol, effectiveBlend);
          // Composite decoupled dynamic country heatmap / isochrone overlay
          baseColor = mix(baseColor, hm.rgb, hm.a);

          vec3 H = normalize(L + V);
          float spec = pow(max(0.0, dot(N, H)), 42.0) * isOcean * smoothstep(-0.08, 0.25, ndl);
          baseColor += vec3(0.18, 0.48, 0.72) * spec * 0.42 * mix(0.45, 1.0, uShowDayNight);

          float twilight = exp(-pow(ndl * 5.2, 2.0)) * uShowDayNight;
          baseColor += vec3(0.09, 0.22, 0.34) * twilight * 0.46;

          float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.2);
          float sunLimbBoost = 0.72 + 0.55 * max(0.0, ndl) * uShowDayNight;
          baseColor += vec3(0.07, 0.46, 0.78) * fresnel * 0.52 * sunLimbBoost;

          gl_FragColor = vec4(baseColor, 1.0);
        }
      `,
    });
    const earthMesh = new THREE.Mesh(earthGeom, earthMat);
    scene.add(earthMesh);

    // Drifting clouds & Rayleigh atmosphere
    const cloudTex = createCloudTexture();
    const cloudGeom = new THREE.SphereGeometry(GLOBE_RADIUS + 0.0065, 64, 48);
    const cloudMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uCloudMap: { value: cloudTex },
        uSunDir: {
          value: getSubsolarVectorFromUtcHour(propsRef.current.snapshot.utcHours),
        },
        uShowDayNight: { value: propsRef.current.layers.dayNight ? 1.0 : 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        void main() {
          vUv = uv;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uCloudMap;
        uniform vec3 uSunDir;
        uniform float uShowDayNight;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        void main() {
          vec4 c = texture2D(uCloudMap, vUv);
          float ndl = dot(normalize(vWorldNormal), normalize(uSunDir));
          float light = mix(0.75, smoothstep(-0.35, 0.35, ndl) * 0.85 + 0.15, uShowDayNight);
          gl_FragColor = vec4(c.rgb * light, c.a * light * 0.88);
        }
      `,
    });
    const cloudMesh = new THREE.Mesh(cloudGeom, cloudMat);
    scene.add(cloudMesh);

    const atmosGeom = new THREE.SphereGeometry(GLOBE_RADIUS * 1.11, 64, 48);
    const atmosMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uSunDir: {
          value: getSubsolarVectorFromUtcHour(propsRef.current.snapshot.utcHours),
        },
        uShowDayNight: { value: propsRef.current.layers.dayNight ? 1.0 : 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vWorldNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          vec4 mvPos = viewMatrix * worldPos;
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform float uShowDayNight;
        varying vec3 vNormal;
        varying vec3 vWorldNormal;
        varying vec3 vViewDir;
        void main() {
          float rim = pow(clamp(0.62 - dot(vNormal, -vViewDir), 0.0, 1.0), 3.6);
          float sunFacing = max(0.0, dot(normalize(vWorldNormal), normalize(uSunDir)));
          float boost = mix(0.85, 0.58 + sunFacing * 0.65, uShowDayNight);
          vec3 col = mix(vec3(0.05, 0.34, 0.70), vec3(0.16, 0.68, 0.96), sunFacing * 0.5 + 0.5);
          gl_FragColor = vec4(col, rim * 0.62 * boost);
        }
      `,
    });
    const atmosMesh = new THREE.Mesh(atmosGeom, atmosMat);
    scene.add(atmosMesh);

    const coastMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    scene.add(new THREE.LineSegments(coastlineGeom, coastMat));

    const borderMat = new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    scene.add(new THREE.LineSegments(borderGeom, borderMat));

    const highlightBorderGeom = new THREE.BufferGeometry();
    const highlightBorderMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const highlightBorderLines = new THREE.LineSegments(
      highlightBorderGeom,
      highlightBorderMat
    );
    highlightBorderLines.visible = false;
    scene.add(highlightBorderLines);

    // 3. Submarine Cable Layer (735 cables) + P1-2 Individual Cable Glow + F4/F7 Filtering
    const cablesGroup = new THREE.Group();
    scene.add(cablesGroup);
    const cableRegionMaterials = new Map<string, THREE.LineBasicMaterial>();
    let cableGeomsToDispose: THREE.BufferGeometry[] = [];
    let loadedCables: SubmarineCableRecord[] = [];
    let cablePickSegments: CablePickSegment[] = [];

    const highlightCableGeom = new THREE.BufferGeometry();
    const highlightCableMat = new THREE.LineBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const highlightCableLines = new THREE.LineSegments(
      highlightCableGeom,
      highlightCableMat
    );
    highlightCableLines.visible = false;
    scene.add(highlightCableLines);

    const rebuildCableLayers = () => {
      if (loadedCables.length === 0) return;
      const {
        maxRfsYear: curMaxYear,
        providerFilter: curProv,
        selectedCorridorId: selCorId,
        highlightedCableName: hiCable,
        snapshot: snap,
      } = propsRef.current;

      // Clear previous region meshes
      while (cablesGroup.children.length > 0) {
        cablesGroup.remove(cablesGroup.children[0]);
      }
      cableGeomsToDispose.forEach((g) => g.dispose());
      cableGeomsToDispose = [];
      cableRegionMaterials.forEach((m) => m.dispose());
      cableRegionMaterials.clear();
      cablePickSegments = [];

      const buckets = new Map<string, number[]>();
      const hiVerts: number[] = [];

      const selCor = selCorId ? snap.corridorById.get(selCorId) : null;
      const activeCableTags: string[] = [];
      if (hiCable) activeCableTags.push(hiCable);
      else if (selCor) activeCableTags.push(...selCor.cableNames);

      for (const cable of loadedCables) {
        const rfs = cable.rfsYear ?? 2015;
        if (rfs > curMaxYear) continue;
        const provMatch =
          curProv === "all" || (cable.providers?.includes(curProv) ?? false);
        if (!provMatch) continue;

        const isHighlighted =
          activeCableTags.length > 0 &&
          cableMatchesCorridorTag(cable.name, activeCableTags);

        const region = cable.region || "other";
        if (!buckets.has(region)) buckets.set(region, []);
        const arr = buckets.get(region)!;

        for (const seg of cable.segments) {
          for (let i = 1; i < seg.length; i++) {
            const [lng1, lat1] = seg[i - 1];
            const [lng2, lat2] = seg[i];
            if (Math.abs(lng2 - lng1) > 180) continue;
            const p1 = latLngToVector3(lat1, lng1, GLOBE_RADIUS + 0.0021);
            const p2 = latLngToVector3(lat2, lng2, GLOBE_RADIUS + 0.0021);
            arr.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);

            if (i % 2 === 1) {
              cablePickSegments.push({
                cable,
                mid: p1.clone().add(p2).multiplyScalar(0.5).normalize(),
              });
            }

            if (isHighlighted) {
              const hp1 = latLngToVector3(lat1, lng1, GLOBE_RADIUS + 0.0038);
              const hp2 = latLngToVector3(lat2, lng2, GLOBE_RADIUS + 0.0038);
              hiVerts.push(hp1.x, hp1.y, hp1.z, hp2.x, hp2.y, hp2.z);
            }
          }
        }
      }

      buckets.forEach((verts, region) => {
        if (verts.length === 0) return;
        const geom = new THREE.BufferGeometry();
        geom.setAttribute(
          "position",
          new THREE.BufferAttribute(new Float32Array(verts), 3)
        );
        cableGeomsToDispose.push(geom);
        const mat = new THREE.LineBasicMaterial({
          color:
            curProv !== "all"
              ? new THREE.Color(HYPERSCALER_META[curProv].color)
              : region === "red_sea" || region === "transpacific"
                ? 0x0ea5e9
                : 0x0369a1,
          transparent: true,
          opacity: curProv !== "all" ? 0.62 : 0.08,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        cableRegionMaterials.set(region, mat);
        cablesGroup.add(new THREE.LineSegments(geom, mat));
      });

      if (hiVerts.length > 0) {
        highlightCableGeom.setAttribute(
          "position",
          new THREE.BufferAttribute(new Float32Array(hiVerts), 3)
        );
        highlightCableLines.visible = true;
      } else {
        highlightCableLines.visible = false;
      }
    };

    syncCablesRef.current = rebuildCableLayers;

    let disposed = false;
    fetch("/data/submarine-cables.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((bundle: SubmarineCableBundle | null) => {
        if (disposed || !bundle?.cables) return;
        loadedCables = bundle.cables;
        propsRef.current.onCablesLoaded?.(bundle.cables);
        rebuildCableLayers();
      })
      .catch(() => {
        // Optional layer degrades gracefully
      });

    // 4. Holographic City Pillars, Crown Orbs & Expanding Sonar / Anycast Shield Rings
    const pillarColorsArr = new Float32Array(CITY_HUBS.length * 3);
    const pillarIntensityArr = new Float32Array(CITY_HUBS.length);
    const pillarColorAttr = new THREE.InstancedBufferAttribute(pillarColorsArr, 3);
    const pillarIntensityAttr = new THREE.InstancedBufferAttribute(
      pillarIntensityArr,
      1
    );

    const pillarBaseGeom = new THREE.CylinderGeometry(0.0036, 0.0066, 1.0, 8, 1, false);
    pillarBaseGeom.translate(0, 0.5, 0);
    pillarBaseGeom.setAttribute("aInstanceColor", pillarColorAttr);
    pillarBaseGeom.setAttribute("aIntensity", pillarIntensityAttr);

    const pillarMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 aInstanceColor;
        attribute float aIntensity;
        varying vec3 vColor;
        varying float vLocalY;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying float vIntensity;
        void main() {
          vColor = aInstanceColor;
          vLocalY = position.y;
          vIntensity = aIntensity;
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
          mat3 instNormalMat = mat3(modelMatrix) * mat3(instanceMatrix);
          vec3 wNorm = normalize(instNormalMat * normal);
          vNormal = wNorm;
          vViewDir = normalize(cameraPosition - worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vColor;
        varying float vLocalY;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying float vIntensity;
        void main() {
          float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 1.4);
          float baseGlow = mix(0.28, 1.18, pow(vLocalY, 1.15));
          float scan = 0.85 + 0.15 * sin(vLocalY * 32.0 - uTime * 3.2);
          float tierLine = smoothstep(0.86, 0.98, fract(vLocalY * 6.0));
          float alpha = clamp((0.38 + rim * 0.48 + tierLine * 0.25) * baseGlow * vIntensity, 0.0, 0.95);
          vec3 col = mix(vColor * 0.85, vec3(1.0), pow(vLocalY, 3.0) * 0.55 + tierLine * 0.18);
          gl_FragColor = vec4(col * scan * (0.9 + 0.55 * vIntensity), alpha);
        }
      `,
    });
    const pillarMesh = new THREE.InstancedMesh(
      pillarBaseGeom,
      pillarMat,
      CITY_HUBS.length
    );
    pillarMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(pillarMesh);

    const crownColorArr = new Float32Array(CITY_HUBS.length * 3);
    const crownColorAttr = new THREE.InstancedBufferAttribute(crownColorArr, 3);
    const crownGeom = new THREE.SphereGeometry(0.0068, 12, 10);
    crownGeom.setAttribute("aInstanceColor", crownColorAttr);
    const crownMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aInstanceColor;
        varying vec3 vColor;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vColor = aInstanceColor;
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          vViewDir = normalize(cameraPosition - worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float core = pow(max(0.0, dot(normalize(vNormal), normalize(vViewDir))), 1.2);
          vec3 col = mix(vColor, vec3(1.0), core * 0.38);
          gl_FragColor = vec4(col * 1.08, 0.32 + core * 0.58);
        }
      `,
    });
    const crownMesh = new THREE.InstancedMesh(
      crownGeom,
      crownMat,
      CITY_HUBS.length
    );
    crownMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(crownMesh);

    const ringColorArr = new Float32Array(CITY_HUBS.length * 3);
    const ringPhaseArr = new Float32Array(CITY_HUBS.length);
    for (let i = 0; i < CITY_HUBS.length; i++) {
      ringPhaseArr[i] = (i * 0.27) % 1;
    }
    const ringColorAttr = new THREE.InstancedBufferAttribute(ringColorArr, 3);
    const ringPhaseAttr = new THREE.InstancedBufferAttribute(ringPhaseArr, 1);

    const ringGeom = new THREE.PlaneGeometry(0.068, 0.068);
    ringGeom.setAttribute("aInstanceColor", ringColorAttr);
    ringGeom.setAttribute("aPhase", ringPhaseAttr);
    const ringMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 aInstanceColor;
        attribute float aPhase;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vPhase;
        void main() {
          vUv = uv;
          vColor = aInstanceColor;
          vPhase = aPhase;
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vPhase;
        void main() {
          float d = length(vUv - vec2(0.5)) * 2.0;
          if (d > 1.0) discard;
          float anchor = smoothstep(0.07, 0.0, abs(d - 0.24)) * 0.55;
          float r1 = fract(uTime * 0.42 + vPhase);
          float w1 = smoothstep(0.08, 0.0, abs(d - r1)) * (1.0 - r1) * 0.85;
          float r2 = fract(uTime * 0.42 + vPhase + 0.5);
          float w2 = smoothstep(0.06, 0.0, abs(d - r2)) * (1.0 - r2) * 0.45;
          float alpha = clamp(anchor + w1 + w2, 0.0, 0.9);
          gl_FragColor = vec4(vColor * 1.2, alpha);
        }
      `,
    });
    const hubRings = new THREE.InstancedMesh(
      ringGeom,
      ringMat,
      CITY_HUBS.length
    );
    hubRings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(hubRings);

    const hubNormals = CITY_HUBS.map((h) =>
      latLngToVector3(h.lat, h.lng, 1).normalize()
    );
    const hubBaseQuats = hubNormals.map((n) =>
      new THREE.Quaternion().setFromUnitVectors(UP_VEC, n)
    );
    const hubRingQuats = hubNormals.map((n) =>
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)
    );
    const hubBasePositions = CITY_HUBS.map((h) =>
      latLngToVector3(h.lat, h.lng, GLOBE_RADIUS + 0.002)
    );

    // 5. P0-2 Single Batched Fiber-Optic Arc Mesh (150 Draw Calls -> 1 Draw Call!)
    // + P3-2 Accessible wave patterns (0=normal, 1=rerouted double-pulse, 2=congested rapid, 3=severed dash)
    const arcs: PrecomputedArc[] = [];
    const arcIndexById = new Map<string, number>();

    for (let i = 0; i < CORRIDOR_DEFINITIONS.length; i++) {
      const def = CORRIDOR_DEFINITIONS[i];
      const hubA = CITY_BY_CODE.get(def.from);
      const hubB = CITY_BY_CODE.get(def.to);
      if (!hubA || !hubB) continue;
      const frames = precomputeArcFrames(hubA, hubB);
      const idx = arcs.length;
      arcIndexById.set(def.id, idx);
      arcs.push({
        index: idx,
        id: def.id,
        from: def.from,
        to: def.to,
        points: frames.points,
        pickPoints: frames.pickPoints,
        normals: frames.normals,
        binormals: frames.binormals,
        angularDist: frames.angularDist,
        visible: true,
        lastRadius: -1,
        lastHexA: -1,
        lastHexB: -1,
        lastOpacity: -1,
        lastPattern: -1,
        lastPulse: -1,
      });
    }

    const totalArcVerts = arcs.length * VERTS_PER_ARC;
    const batchedPos = new Float32Array(totalArcVerts * 3);
    const batchedNrm = new Float32Array(totalArcVerts * 3);
    const batchedCol = new Float32Array(totalArcVerts * 3);
    const batchedT = new Float32Array(totalArcVerts);
    const batchedParams = new Float32Array(totalArcVerts * 4); // opacity, pattern, pulseSpeed, phase
    const batchedIndices = new Uint32Array(arcs.length * INDICES_PER_ARC);

    for (let aIdx = 0; aIdx < arcs.length; aIdx++) {
      const vOff = aIdx * VERTS_PER_ARC;
      const iOff = aIdx * INDICES_PER_ARC;
      for (let i = 0; i <= ARC_SEGMENTS; i++) {
        const t = i / ARC_SEGMENTS;
        for (let j = 0; j < ARC_RADIAL_SIDES; j++) {
          batchedT[vOff + i * ARC_RADIAL_SIDES + j] = t;
        }
      }
      let ptr = iOff;
      for (let i = 0; i < ARC_SEGMENTS; i++) {
        for (let j = 0; j < ARC_RADIAL_SIDES; j++) {
          const nextJ = (j + 1) % ARC_RADIAL_SIDES;
          const a = vOff + i * ARC_RADIAL_SIDES + j;
          const b = vOff + i * ARC_RADIAL_SIDES + nextJ;
          const c = vOff + (i + 1) * ARC_RADIAL_SIDES + nextJ;
          const d = vOff + (i + 1) * ARC_RADIAL_SIDES + j;
          batchedIndices[ptr++] = a;
          batchedIndices[ptr++] = b;
          batchedIndices[ptr++] = d;
          batchedIndices[ptr++] = b;
          batchedIndices[ptr++] = c;
          batchedIndices[ptr++] = d;
        }
      }
    }

    const batchedPosAttr = new THREE.BufferAttribute(batchedPos, 3);
    const batchedNrmAttr = new THREE.BufferAttribute(batchedNrm, 3);
    const batchedColAttr = new THREE.BufferAttribute(batchedCol, 3);
    const batchedTAttr = new THREE.BufferAttribute(batchedT, 1);
    const batchedParamsAttr = new THREE.BufferAttribute(batchedParams, 4);
    batchedPosAttr.setUsage(THREE.DynamicDrawUsage);
    batchedNrmAttr.setUsage(THREE.DynamicDrawUsage);
    batchedColAttr.setUsage(THREE.DynamicDrawUsage);
    batchedParamsAttr.setUsage(THREE.DynamicDrawUsage);

    const batchedArcGeom = new THREE.BufferGeometry();
    batchedArcGeom.setAttribute("position", batchedPosAttr);
    batchedArcGeom.setAttribute("aNormal", batchedNrmAttr);
    batchedArcGeom.setAttribute("aColor", batchedColAttr);
    batchedArcGeom.setAttribute("aT", batchedTAttr);
    batchedArcGeom.setAttribute("aParams", batchedParamsAttr);
    batchedArcGeom.setIndex(new THREE.BufferAttribute(batchedIndices, 1));
    batchedArcGeom.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2.2);

    const batchedArcMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute vec3 aNormal;
        attribute float aT;
        attribute vec4 aParams;
        varying vec3 vColor;
        varying float vT;
        varying vec3 vWorldNormal;
        varying vec3 vViewDir;
        varying vec4 vParams;
        void main() {
          vParams = aParams;
          if (aParams.x <= 0.001) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          vColor = aColor;
          vT = aT;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * aNormal);
          vViewDir = normalize(cameraPosition - worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vColor;
        varying float vT;
        varying vec3 vWorldNormal;
        varying vec3 vViewDir;
        varying vec4 vParams;
        void main() {
          float uOpacity = vParams.x;
          float pattern = vParams.y;
          float uPulseSpeed = vParams.z;
          float uPhase = vParams.w;

          if (uOpacity <= 0.001) discard;

          // Pattern 3: Severed dashed red warning line
          if (pattern > 2.5) {
            float dash = step(0.42, fract(vT * 14.0 - uTime * 1.4));
            float pulse = 0.55 + 0.45 * sin(uTime * 6.0);
            if (dash < 0.5) discard;
            gl_FragColor = vec4(vec3(1.0, 0.24, 0.36) * (1.1 + 0.5 * pulse), uOpacity * (0.65 + 0.35 * pulse));
            return;
          }

          float viewAlign = abs(dot(normalize(vWorldNormal), normalize(vViewDir)));
          float core = pow(viewAlign, 0.85);
          float freq = pattern > 1.5 ? 9.0 : (pattern > 0.5 ? 7.0 : 5.0);
          float wFwd = pow(max(0.0, sin((vT * freq - uTime * uPulseSpeed + uPhase) * 3.14159)), 10.0);
          float wRev = pow(max(0.0, sin((vT * freq + uTime * uPulseSpeed * 0.85 + uPhase) * 3.14159)), 10.0);

          // Accessible double-pulse chevron signature for rerouted paths (pattern == 1)
          if (pattern > 0.5 && pattern < 1.5) {
            float wSecond = pow(max(0.0, sin((vT * freq - uTime * uPulseSpeed + uPhase + 0.22) * 3.14159)), 12.0);
            wFwd = max(wFwd, wSecond * 0.85);
          }

          float energy = 0.50 + 0.30 * core + 0.38 * (wFwd + wRev);
          vec3 col = mix(vColor, vec3(1.0), core * 0.10 + (wFwd + wRev) * 0.24);
          float endFade = smoothstep(0.0, 0.06, vT) * smoothstep(1.0, 0.94, vT);
          gl_FragColor = vec4(col * energy, uOpacity * (0.52 + 0.48 * core) * (0.40 + 0.60 * endFade));
        }
      `,
    });
    const batchedArcMesh = new THREE.Mesh(batchedArcGeom, batchedArcMat);
    batchedArcMesh.frustumCulled = false;
    scene.add(batchedArcMesh);

    // 6. Directional Optical Comet Streams (P0-1 progress-preserving!)
    const packetPositions = new Float32Array(MAX_PACKETS * 3);
    const packetColors = new Float32Array(MAX_PACKETS * 3);
    const packetSizes = new Float32Array(MAX_PACKETS);
    const packetAlphas = new Float32Array(MAX_PACKETS);

    const packetGeom = new THREE.BufferGeometry();
    packetGeom.setAttribute("position", new THREE.BufferAttribute(packetPositions, 3));
    packetGeom.setAttribute("aColor", new THREE.BufferAttribute(packetColors, 3));
    packetGeom.setAttribute("aSize", new THREE.BufferAttribute(packetSizes, 1));
    packetGeom.setAttribute("aAlpha", new THREE.BufferAttribute(packetAlphas, 1));

    const packetMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (200.0 / -mvPos.z), 1.5, 24.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          vec2 c = gl_PointCoord - vec2(0.5);
          float d = length(c);
          if (d > 0.5) discard;
          float glow = pow(1.0 - d * 2.0, 2.2);
          float core = smoothstep(0.24, 0.0, d);
          vec3 col = mix(vColor, vec3(1.0), core * 0.38);
          gl_FragColor = vec4(col * 1.12, (glow * 0.85 + core * 0.42) * vAlpha);
        }
      `,
    });
    const packetPoints = new THREE.Points(packetGeom, packetMat);
    packetPoints.frustumCulled = false;
    scene.add(packetPoints);

    const cometSlots: CometSlot[] = Array.from({ length: MAX_COMETS }, () => ({
      corridorIndex: -1,
      direction: 1,
      laneIndex: -1,
      progress: Math.random(),
      speed: 0.25,
      size: 0.08,
      color: new THREE.Color(0x22d3ee),
      active: false,
    }));

    // 7. F2: 3D LEO Satellite Constellation & Inter-Satellite Laser Mesh (550 km shell)
    const leoGroup = new THREE.Group();
    leoGroup.visible = propsRef.current.layers.leo;
    scene.add(leoGroup);

    const satGeom = new THREE.OctahedronGeometry(0.011, 1);
    const satMat = new THREE.MeshBasicMaterial({
      color: 0xa3e635,
      transparent: true,
      opacity: 0.92,
    });
    const satInstMesh = new THREE.InstancedMesh(satGeom, satMat, LEO_TOTAL_SATS);
    satInstMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    leoGroup.add(satInstMesh);

    const maxIslVerts = LEO_TOTAL_SATS * 4 * 2;
    const islPositions = new Float32Array(maxIslVerts * 3);
    const islGeom = new THREE.BufferGeometry();
    islGeom.setAttribute("position", new THREE.BufferAttribute(islPositions, 3));
    const islMat = new THREE.LineBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const islLines = new THREE.LineSegments(islGeom, islMat);
    islLines.frustumCulled = false;
    leoGroup.add(islLines);

    const downlinkPositions = new Float32Array(LEO_TOTAL_SATS * 2 * 3);
    const downlinkGeom = new THREE.BufferGeometry();
    downlinkGeom.setAttribute(
      "position",
      new THREE.BufferAttribute(downlinkPositions, 3)
    );
    const downlinkMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const downlinkLines = new THREE.LineSegments(downlinkGeom, downlinkMat);
    downlinkLines.frustumCulled = false;
    leoGroup.add(downlinkLines);

    const satPositions: THREE.Vector3[] = Array.from(
      { length: LEO_TOTAL_SATS },
      () => new THREE.Vector3()
    );
    const tier1Gateways = CITY_HUBS.filter((h) => h.tier === "tier1").map((h) =>
      latLngToVector3(h.lat, h.lng, GLOBE_RADIUS + 0.01)
    );

    // 8. F1: 3D Multi-Hop Traceroute Paths & Live Racing Photons
    const tracerouteGroup = new THREE.Group();
    scene.add(tracerouteGroup);
    let traceDisposables: Array<{ dispose: () => void }> = [];

    interface ActiveRaceRunner {
      points: THREE.Vector3[];
      totalRttMs: number;
      headMesh: THREE.Mesh;
      trailMeshes: THREE.Mesh[];
    }
    let raceRunners: ActiveRaceRunner[] = [];
    let raceStartTime = performance.now();

    const rebuildTracerouteVisuals = () => {
      while (tracerouteGroup.children.length > 0) {
        tracerouteGroup.remove(tracerouteGroup.children[0]);
      }
      traceDisposables.forEach((d) => d.dispose());
      traceDisposables = [];
      raceRunners = [];

      const tr = propsRef.current.tracerouteResult;
      if (!tr || tr.paths.length === 0) {
        tracerouteGroup.visible = false;
        return;
      }
      tracerouteGroup.visible = true;

      tr.paths.forEach((path, pIdx) => {
        const pathPoints: THREE.Vector3[] = [];

        if (path.isOrbital) {
          const srcHub = CITY_BY_CODE.get(tr.sourceCode);
          const dstHub = CITY_BY_CODE.get(tr.destCode);
          if (srcHub && dstHub) {
            pathPoints.push(
              ...buildOrbitalGreatCirclePoints(srcHub, dstHub, LEO_ALT_RADIUS + 0.012)
            );
          }
        } else {
          for (let h = 0; h < path.corridorIds.length; h++) {
            const cid = path.corridorIds[h];
            const aIdx = arcIndexById.get(cid);
            if (aIdx === undefined) continue;
            const arc = arcs[aIdx];
            const forward = arc.from === path.cityCodes[h];
            const altBoost = 1.008 + pIdx * 0.004;
            if (forward) {
              for (let k = h === 0 ? 0 : 1; k < arc.points.length; k++) {
                pathPoints.push(arc.points[k].clone().multiplyScalar(altBoost));
              }
            } else {
              for (
                let k = h === 0 ? arc.points.length - 1 : arc.points.length - 2;
                k >= 0;
                k--
              ) {
                pathPoints.push(arc.points[k].clone().multiplyScalar(altBoost));
              }
            }
          }
        }

        if (pathPoints.length < 2) return;

        const curve = new THREE.CatmullRomCurve3(pathPoints);
        const tubeRadius = pIdx === 0 ? 0.0052 : 0.0036;
        const tubeGeom = new THREE.TubeGeometry(
          curve,
          Math.min(180, pathPoints.length * 2),
          tubeRadius,
          8,
          false
        );
        const tubeMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(path.color),
          transparent: true,
          opacity: pIdx === 0 ? 0.92 : 0.72,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const tubeMesh = new THREE.Mesh(tubeGeom, tubeMat);
        tracerouteGroup.add(tubeMesh);
        traceDisposables.push(tubeGeom, tubeMat);

        // Racing photon sphere + 2 trailing echo orbs
        const headGeom = new THREE.SphereGeometry(
          pIdx === 0 ? 0.0155 : 0.0125,
          14,
          12
        );
        const headMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(path.color).lerp(new THREE.Color(0xffffff), 0.35),
          transparent: true,
          opacity: 0.98,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const headMesh = new THREE.Mesh(headGeom, headMat);
        tracerouteGroup.add(headMesh);
        traceDisposables.push(headGeom, headMat);

        const trailMeshes: THREE.Mesh[] = [];
        for (let t = 1; t <= 2; t++) {
          const tg = new THREE.SphereGeometry(
            (pIdx === 0 ? 0.012 : 0.0095) * (1 - t * 0.24),
            10,
            8
          );
          const tm = new THREE.MeshBasicMaterial({
            color: new THREE.Color(path.color),
            transparent: true,
            opacity: 0.65 - t * 0.22,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const m = new THREE.Mesh(tg, tm);
          tracerouteGroup.add(m);
          trailMeshes.push(m);
          traceDisposables.push(tg, tm);
        }

        raceRunners.push({
          points: pathPoints,
          totalRttMs: path.totalRttMs,
          headMesh,
          trailMeshes,
        });
      });

      raceStartTime = performance.now();
    };

    syncTracerouteRef.current = rebuildTracerouteVisuals;
    triggerRaceRef.current = () => {
      raceStartTime = performance.now();
    };

    const dummyObj = new THREE.Object3D();
    const tmpColorA = new THREE.Color();
    const tmpColorB = new THREE.Color();
    const tmpVec = new THREE.Vector3();
    const tmpProj = new THREE.Vector3();
    const tmpCamDir = new THREE.Vector3();

    const syncData = () => {
      const {
        snapshot: snap,
        scenario: curScenario,
        layers: curLayers,
        scopeFilter: curScope,
        providerFilter: curProv,
        minBandwidthTbps: minBw,
        selectedCountryCode: selCountry,
        selectedCorridorId: selCorridor,
        hoveredCountryCode: hovCountry,
        tracerouteResult: curTrace,
        isochroneMap: curIso,
        ddosTargetCode: curDdosTarget,
        anycastMitigation: curAnycast,
        reducedMotion: curReduced,
      } = propsRef.current;

      controls.autoRotate =
        curLayers.autoRotate &&
        !curReduced &&
        !selCorridor &&
        !curTrace &&
        !isUserInteracting;

      const sunVec = getSubsolarVectorFromUtcHour(snap.utcHours);
      const showDN = curLayers.dayNight ? 1.0 : 0.0;
      earthMat.uniforms.uShowDayNight.value = showDN;
      earthMat.uniforms.uSunDir.value.copy(sunVec);
      cloudMat.uniforms.uShowDayNight.value = showDN;
      cloudMat.uniforms.uSunDir.value.copy(sunVec);
      atmosMat.uniforms.uShowDayNight.value = showDN;
      atmosMat.uniforms.uSunDir.value.copy(sunVec);

      pillarMesh.visible = curLayers.pillars;
      crownMesh.visible = curLayers.pillars;
      hubRings.visible = curLayers.pillars;
      cablesGroup.visible = curLayers.cables;
      leoGroup.visible =
        curLayers.leo || Boolean(curTrace?.paths.some((p) => p.isOrbital));
      batchedArcMesh.visible = curLayers.arcs;
      packetPoints.visible = curLayers.arcs;

      // Update decoupled 1K Heatmap / Isochrone overlay texture (P0-3 + P1-1 + F3)
      const selHub = selCountry ? CITY_BY_CODE.get(selCountry) : null;
      const hmBucket = Math.floor(snap.utcHours * 2);
      const hmKey = [
        curLayers.heatmap ? 1 : 0,
        snap.scenario,
        curScope,
        snap.trafficFilter,
        curProv,
        snap.maxRfsYear,
        hmBucket,
        selCountry ?? "",
        curIso ? `iso:${curIso.originCode}` : "vol",
        snap.severedCorridorCount,
      ].join("|");

      if (hmKey !== lastHeatmapKeyRef.current) {
        lastHeatmapKeyRef.current = hmKey;
        const selectedIsoStr = selHub ? selHub.isoNumeric.padStart(3, "0") : null;
        if (curIso) {
          earthPainter.repaintHeatmap(
            null,
            curIso.isoRttByCountryNumeric,
            selectedIsoStr
          );
        } else if (curLayers.heatmap) {
          earthPainter.repaintHeatmap(
            snap.filteredCountryTbpsByIso,
            null,
            selectedIsoStr
          );
        } else {
          earthPainter.repaintHeatmap(null, null, selectedIsoStr);
        }
      }

      // Highlight 3D border for selected or hovered city's country
      const borderCode = hovCountry || selCountry;
      const borderHub = borderCode ? CITY_BY_CODE.get(borderCode) : null;
      if (borderHub) {
        const bPos = countryBorderMap.get(borderHub.isoNumeric.padStart(3, "0"));
        if (bPos && bPos.length > 0) {
          highlightBorderGeom.setAttribute(
            "position",
            new THREE.BufferAttribute(bPos, 3)
          );
          highlightBorderMat.color.setHex(
            borderCode === selCountry ? 0xfbbf24 : 0x38bdf8
          );
          highlightBorderLines.visible = true;
        } else {
          highlightBorderLines.visible = false;
        }
      } else {
        highlightBorderLines.visible = false;
      }

      // Active peers & traceroute focus cities
      const activePeers = new Set<string>();
      if (curTrace) {
        for (const p of curTrace.paths) {
          for (const code of p.cityCodes) activePeers.add(code);
        }
      } else if (selCorridor) {
        const sc = snap.corridorById.get(selCorridor);
        if (sc) {
          activePeers.add(sc.from);
          activePeers.add(sc.to);
        }
      } else if (selCountry) {
        activePeers.add(selCountry);
        for (const cor of snap.corridors) {
          if (!cor.isEraActive) continue;
          if (cor.from === selCountry) activePeers.add(cor.to);
          if (cor.to === selCountry) activePeers.add(cor.from);
        }
      }

      // Update Holographic Pillars, Crown Orbs & Sonar Rings (P1-1 filteredTbps + F3 Isochrone + F5 Anycast)
      for (let i = 0; i < CITY_HUBS.length; i++) {
        const hub = CITY_HUBS[i];
        const st = snap.cityStats.get(hub.code);
        const displayVolume = st?.filteredTbps ?? 0;
        const heightScale =
          0.014 + Math.sqrt(Math.max(0, displayVolume) / 480) * 0.155;
        const isDdosTarget =
          curScenario === "ddos_attack" && hub.code === curDdosTarget;
        const isScrubberActive =
          curScenario === "ddos_attack" &&
          curAnycast &&
          ANYCAST_SCRUBBER_CODES.has(hub.code);

        const isFocus =
          hub.code === selCountry ||
          hub.code === hovCountry ||
          isDdosTarget ||
          activePeers.has(hub.code);
        const dimmed =
          (selCountry !== null || selCorridor !== null || curTrace !== null) &&
          !isFocus &&
          !curIso;
        const thickness =
          hub.code === selCountry || hub.code === hovCountry || isDdosTarget
            ? 1.6
            : dimmed
              ? 0.58
              : hub.tier === "tier1"
                ? 1.05
                : 0.82;

        dummyObj.position.copy(hubBasePositions[i]);
        dummyObj.quaternion.copy(hubBaseQuats[i]);
        dummyObj.scale.set(thickness, heightScale, thickness);
        dummyObj.updateMatrix();
        pillarMesh.setMatrixAt(i, dummyObj.matrix);

        const tipRadius = GLOBE_RADIUS + 0.002 + heightScale;
        dummyObj.position.copy(hubNormals[i]).multiplyScalar(tipRadius);
        dummyObj.quaternion.identity();
        const crownScale =
          hub.code === selCountry || hub.code === hovCountry || isDdosTarget
            ? 1.6
            : dimmed
              ? 0.42
              : (hub.tier === "tier1" ? 1.0 : 0.78) +
                Math.min(0.4, displayVolume / 750);
        dummyObj.scale.setScalar(crownScale);
        dummyObj.updateMatrix();
        crownMesh.setMatrixAt(i, dummyObj.matrix);

        if (curIso) {
          const entry = curIso.entries.get(hub.code);
          if (hub.code === curIso.originCode) {
            tmpColorA.setHex(0xffffff);
            pillarIntensityArr[i] = 1.32;
          } else if (entry) {
            tmpColorA.set(ISOCHRONE_BAND_META[entry.band].color);
            pillarIntensityArr[i] = 1.05;
          } else {
            tmpColorA.setHex(0x06b6d4);
            pillarIntensityArr[i] = 0.85;
          }
        } else if (isDdosTarget) {
          tmpColorA.setHex(curAnycast ? 0x10b981 : 0xf43f5e);
          pillarIntensityArr[i] = 1.35;
        } else if (isScrubberActive) {
          tmpColorA.setHex(0x34d399);
          pillarIntensityArr[i] = 1.15;
        } else if (hub.code === selCountry) {
          tmpColorA.setHex(0xffc940);
          pillarIntensityArr[i] = 1.25;
        } else if (hub.code === hovCountry) {
          tmpColorA.setHex(0x67f0ff);
          pillarIntensityArr[i] = 1.15;
        } else if (dimmed) {
          tmpColorA.setHex(0x1b3a5f);
          pillarIntensityArr[i] = 0.2;
        } else if (st?.status === "congested" || st?.status === "severed") {
          tmpColorA.setHex(0xf43f5e);
          pillarIntensityArr[i] = 1.08;
        } else if (st?.status === "rerouted") {
          tmpColorA.setHex(0xf59e0b);
          pillarIntensityArr[i] = 1.02;
        } else if (displayVolume >= 180) {
          tmpColorA.setHex(0x38bdf8);
          pillarIntensityArr[i] = 0.94;
        } else {
          tmpColorA.setHex(0x06b6d4);
          pillarIntensityArr[i] = 0.84;
        }

        pillarColorsArr[i * 3] = tmpColorA.r;
        pillarColorsArr[i * 3 + 1] = tmpColorA.g;
        pillarColorsArr[i * 3 + 2] = tmpColorA.b;

        crownColorArr[i * 3] = tmpColorA.r;
        crownColorArr[i * 3 + 1] = tmpColorA.g;
        crownColorArr[i * 3 + 2] = tmpColorA.b;

        dummyObj.position.copy(hubBasePositions[i]);
        dummyObj.quaternion.copy(hubRingQuats[i]);
        const ringScale = isDdosTarget
          ? 2.25
          : isScrubberActive
            ? 1.65
            : isFocus
              ? 1.32 + Math.sqrt(displayVolume / 600) * 0.8
              : dimmed
                ? 0.48
                : (hub.tier === "tier1" ? 1.0 : 0.72) +
                  Math.sqrt(displayVolume / 800) * 0.3;
        dummyObj.scale.set(ringScale, ringScale, 1);
        dummyObj.updateMatrix();
        hubRings.setMatrixAt(i, dummyObj.matrix);

        ringColorArr[i * 3] = tmpColorA.r;
        ringColorArr[i * 3 + 1] = tmpColorA.g;
        ringColorArr[i * 3 + 2] = tmpColorA.b;
      }

      pillarMesh.instanceMatrix.needsUpdate = true;
      pillarColorAttr.needsUpdate = true;
      pillarIntensityAttr.needsUpdate = true;
      crownMesh.instanceMatrix.needsUpdate = true;
      crownColorAttr.needsUpdate = true;
      hubRings.instanceMatrix.needsUpdate = true;
      ringColorAttr.needsUpdate = true;

      // Update Single Batched Arc Buffer + Progress-Preserving Comet Pool (P0-1 & P0-2)
      let geomDirty = false;
      let colDirty = false;
      let paramDirty = false;
      let cometCursor = 0;

      const traceCorridorSet = new Set<string>();
      if (curTrace) {
        for (const p of curTrace.paths) {
          for (const cid of p.corridorIds) traceCorridorSet.add(cid);
        }
      }

      for (let i = 0; i < snap.corridors.length; i++) {
        const cor = snap.corridors[i];
        const arcIdx = arcIndexById.get(cor.id);
        if (arcIdx === undefined) continue;
        const arc = arcs[arcIdx];

        const isCorSelected = selCorridor === cor.id;
        const isConnectedToSelCountry =
          selCountry !== null &&
          (cor.from === selCountry || cor.to === selCountry);
        const isSevered = cor.status === "severed";

        const scopeMatches = curScope === "all" || cor.scope === curScope;
        const passesFilter =
          cor.isEraActive &&
          (isCorSelected ||
            traceCorridorSet.has(cor.id) ||
            (scopeMatches &&
              cor.passesProviderFilter &&
              (cor.filteredTbps >= minBw ||
                isConnectedToSelCountry ||
                isSevered)));

        arc.visible = passesFilter;
        if (!passesFilter) {
          if (arc.lastOpacity !== 0) {
            arc.lastOpacity = 0;
            writeArcParamsIntoBatchedBuffer(arc.index, 0, 0, 0, 0, batchedParams);
            paramDirty = true;
          }
          continue;
        }

        const focusMode =
          selCountry !== null || selCorridor !== null || curTrace !== null;
        const isHighlighted =
          isCorSelected ||
          traceCorridorSet.has(cor.id) ||
          (selCorridor === null && curTrace === null && isConnectedToSelCountry);

        const volNorm = Math.min(
          1,
          Math.pow(Math.max(0, cor.filteredTbps) / 125, 0.82)
        );
        const baseRadius = isSevered
          ? 0.0024
          : (0.00085 + volNorm * 0.0088) * (isHighlighted ? 1.24 : 1.0);

        if (isHighlighted && selCountry && !curTrace) {
          const fromIsSelected = cor.from === selCountry;
          if (fromIsSelected) {
            tmpColorA.setHex(0x22f0ff);
            tmpColorB.setHex(cor.status === "congested" ? 0xf43f5e : 0xffb830);
          } else {
            tmpColorA.setHex(cor.status === "congested" ? 0xf43f5e : 0xffb830);
            tmpColorB.setHex(0x22f0ff);
          }
        } else if (curProv !== "all") {
          tmpColorA.set(HYPERSCALER_META[curProv].color);
          tmpColorB.copy(tmpColorA);
        } else if (
          cor.status === "severed" ||
          cor.status === "congested" ||
          cor.utilizationPct >= 88
        ) {
          tmpColorA.setHex(0xf43f5e);
          tmpColorB.copy(tmpColorA);
        } else if (cor.status === "rerouted") {
          tmpColorA.setHex(0xf59e0b);
          tmpColorB.copy(tmpColorA);
        } else {
          getVolumeColor(cor.filteredTbps, tmpColorA);
          tmpColorB.copy(tmpColorA);
        }

        const hexA = tmpColorA.getHex();
        const hexB = tmpColorB.getHex();
        const radiusChanged =
          arc.lastRadius < 0 ||
          Math.abs(baseRadius - arc.lastRadius) / Math.max(0.0001, arc.lastRadius) >
            0.025;
        const colorChanged = hexA !== arc.lastHexA || hexB !== arc.lastHexB;

        if (radiusChanged || colorChanged) {
          writeArcIntoBatchedBuffers(
            arc,
            baseRadius,
            tmpColorA,
            tmpColorB,
            batchedPos,
            batchedNrm,
            batchedCol,
            radiusChanged,
            colorChanged
          );
          if (radiusChanged) {
            arc.lastRadius = baseRadius;
            geomDirty = true;
          }
          if (colorChanged) {
            arc.lastHexA = hexA;
            arc.lastHexB = hexB;
            colDirty = true;
          }
        }

        const pattern = isSevered
          ? 3
          : cor.status === "congested"
            ? 2
            : cor.status === "rerouted"
              ? 1
              : 0;
        const pulseSpeed = curReduced
          ? 0.16
          : 0.25 +
            Math.min(0.75, 28 / Math.max(24, cor.rttMs)) +
            (cor.status === "congested" ? 0.35 : 0);
        const opacity = focusMode
          ? isHighlighted
            ? 0.86
            : isSevered
              ? 0.42
              : 0.04
          : isSevered
            ? 0.88
            : cor.status === "congested" || cor.status === "rerouted"
              ? 0.76
              : 0.22 + volNorm * 0.56;

        if (
          Math.abs(opacity - arc.lastOpacity) > 0.005 ||
          pattern !== arc.lastPattern ||
          Math.abs(pulseSpeed - arc.lastPulse) > 0.02
        ) {
          arc.lastOpacity = opacity;
          arc.lastPattern = pattern;
          arc.lastPulse = pulseSpeed;
          writeArcParamsIntoBatchedBuffer(
            arc.index,
            opacity,
            pattern,
            pulseSpeed,
            (arc.index * 0.37) % 10,
            batchedParams
          );
          paramDirty = true;
        }

        if (isSevered || (!isHighlighted && focusMode)) continue;

        const maxCountPerLane = isHighlighted
          ? 14
          : Math.max(2, Math.round(2 + volNorm * 8));
        const fwdCount = Math.min(
          maxCountPerLane,
          Math.max(
            1,
            Math.round(
              Math.sqrt(Math.max(0.1, cor.filteredForwardTbps)) *
                (isHighlighted ? 2.0 : 0.9)
            )
          )
        );
        const revCount = Math.min(
          maxCountPerLane,
          Math.max(
            1,
            Math.round(
              Math.sqrt(Math.max(0.1, cor.filteredReverseTbps)) *
                (isHighlighted ? 2.0 : 0.9)
            )
          )
        );

        const speedFactor =
          (curReduced ? 0.5 : 1.0) *
          (0.11 +
            Math.min(0.32, 22 / Math.max(28, cor.rttMs)) +
            (cor.status === "congested" ? 0.14 : 0));
        const sizeBase = 0.044 + volNorm * 0.072;

        const isDdosInboundFwd =
          curScenario === "ddos_attack" &&
          !curAnycast &&
          cor.to === curDdosTarget;
        const isDdosInboundRev =
          curScenario === "ddos_attack" &&
          !curAnycast &&
          cor.from === curDdosTarget;

        const volHex = tmpColorA.getHex();
        let fwdHex = volHex;
        if (isDdosInboundFwd) fwdHex = 0xff2e55;
        else if (selCountry) fwdHex = cor.from === selCountry ? 0x38f6ff : 0xffb72b;
        else if (cor.status === "congested") fwdHex = 0xfb7185;
        else if (cor.status === "rerouted") fwdHex = 0xfbbf24;

        for (let p = 0; p < fwdCount && cometCursor < MAX_COMETS; p++) {
          const slot = cometSlots[cometCursor++];
          // P0-1 Fix: Preserve `slot.progress` when keeping same corridor/direction/lane!
          if (
            !slot.active ||
            slot.corridorIndex !== arcIdx ||
            slot.direction !== 1 ||
            slot.laneIndex !== p
          ) {
            slot.progress = (p / fwdCount + ((arcIdx * 0.17) % 1)) % 1;
          }
          slot.corridorIndex = arcIdx;
          slot.direction = 1;
          slot.laneIndex = p;
          slot.speed =
            speedFactor *
            (isDdosInboundFwd ? 1.55 : 1.0) *
            (0.94 + (p % 3) * 0.06);
          slot.size =
            sizeBase * (isHighlighted || isDdosInboundFwd ? 1.3 : 1.0);
          slot.color.setHex(fwdHex);
          slot.active = true;
        }

        let revHex = volHex;
        if (isDdosInboundRev) revHex = 0xff2e55;
        else if (selCountry) revHex = cor.to === selCountry ? 0x38f6ff : 0xffb72b;
        else if (cor.status === "congested") revHex = 0xf43f5e;
        else if (cor.status === "rerouted") revHex = 0xf59e0b;

        for (let p = 0; p < revCount && cometCursor < MAX_COMETS; p++) {
          const slot = cometSlots[cometCursor++];
          if (
            !slot.active ||
            slot.corridorIndex !== arcIdx ||
            slot.direction !== -1 ||
            slot.laneIndex !== p
          ) {
            slot.progress = (p / revCount + ((arcIdx * 0.31) % 1)) % 1;
          }
          slot.corridorIndex = arcIdx;
          slot.direction = -1;
          slot.laneIndex = p;
          slot.speed =
            speedFactor *
            (isDdosInboundRev ? 1.55 : 1.0) *
            (0.9 + (p % 4) * 0.05);
          slot.size =
            sizeBase * (isHighlighted || isDdosInboundRev ? 1.3 : 1.0);
          slot.color.setHex(revHex);
          slot.active = true;
        }
      }

      if (geomDirty) {
        batchedPosAttr.needsUpdate = true;
        batchedNrmAttr.needsUpdate = true;
      }
      if (colDirty) batchedColAttr.needsUpdate = true;
      if (paramDirty) batchedParamsAttr.needsUpdate = true;

      for (let i = cometCursor; i < MAX_COMETS; i++) {
        cometSlots[i].active = false;
        cometSlots[i].corridorIndex = -1;
        const baseIdx = i * COMET_TAIL_COUNT;
        packetAlphas[baseIdx] = 0;
        packetAlphas[baseIdx + 1] = 0;
        packetAlphas[baseIdx + 2] = 0;
      }
      (packetGeom.getAttribute("aAlpha") as THREE.BufferAttribute).needsUpdate =
        true;
    };

    syncDataRef.current = syncData;
    syncData();

    const flyAnim = {
      active: false,
      startTime: 0,
      duration: 850,
      startPos: new THREE.Vector3(),
      endDir: new THREE.Vector3(),
      startDist: 2.75,
      endDist: 2.15,
    };

    flyToRef.current = (target: GlobeFocusTarget) => {
      flyAnim.active = true;
      flyAnim.startTime = performance.now();
      flyAnim.startPos.copy(camera.position).normalize();
      flyAnim.endDir.copy(latLngToVector3(target.lat, target.lng, 1)).normalize();
      flyAnim.startDist = camera.position.length();
      flyAnim.endDist = THREE.MathUtils.clamp(target.distance ?? 2.15, 1.45, 4.2);
    };

    zoomRef.current = (delta: number) => {
      const dist = camera.position.length();
      camera.position.setLength(THREE.MathUtils.clamp(dist + delta, 1.35, 5.2));
      controls.update();
    };

    // Fast Geometric Arc Ray Picking + Submarine Cable Picking + Earth Picking
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let lastHoverTs = 0;

    const getPointerNDC = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      return {
        localX: ev.clientX - rect.left,
        localY: ev.clientY - rect.top,
      };
    };

    const pickVisibleArc = (ray: THREE.Ray, earthHitDist: number): string | null => {
      const thresholdSq = 0.017 * 0.017;
      let bestId: string | null = null;
      let bestDistSq = thresholdSq;
      const segPtOnRay = new THREE.Vector3();
      const segPtOnArc = new THREE.Vector3();

      for (let i = 0; i < arcs.length; i++) {
        const arc = arcs[i];
        if (!arc.visible || arc.lastOpacity < 0.08) continue;
        const pts = arc.pickPoints;
        for (let k = 1; k < pts.length; k++) {
          const dSq = ray.distanceSqToSegment(
            pts[k - 1],
            pts[k],
            segPtOnRay,
            segPtOnArc
          );
          if (dSq < bestDistSq) {
            const camToHit = segPtOnRay.distanceTo(ray.origin);
            if (camToHit < earthHitDist + 0.04) {
              bestDistSq = dSq;
              bestId = arc.id;
            }
          }
        }
      }
      return bestId;
    };

    const pickSubmarineCable = (earthPoint: THREE.Vector3): SubmarineCableRecord | null => {
      if (!propsRef.current.layers.cables || cablePickSegments.length === 0) {
        return null;
      }
      const n = earthPoint.clone().normalize();
      let best: SubmarineCableRecord | null = null;
      let bestDot = Math.cos((2.1 * Math.PI) / 180); // within ~2.1 deg
      for (let i = 0; i < cablePickSegments.length; i++) {
        const dot = n.dot(cablePickSegments[i].mid);
        if (dot > bestDot) {
          bestDot = dot;
          best = cablePickSegments[i].cable;
        }
      }
      return best;
    };

    const resolveCityFromLatLng = (
      lat: number,
      lng: number
    ): string | null => {
      const distDeg = (hub: CityHub) => {
        const dLat = hub.lat - lat;
        const dLng = Math.min(
          Math.abs(hub.lng - lng),
          360 - Math.abs(hub.lng - lng)
        );
        return Math.hypot(dLat, dLng);
      };

      for (const poly of countryPolys) {
        const cities = CITIES_BY_ISO_NUMERIC.get(poly.isoNumeric);
        if (!cities || cities.length === 0) continue;
        const [minLng, minLat, maxLng, maxLat] = poly.bbox;
        if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) {
          continue;
        }
        for (const p of poly.rings) {
          if (p.length > 0 && pointInRing(lng, lat, p[0])) {
            let best = cities[0];
            let bestD = distDeg(best);
            for (let k = 1; k < cities.length; k++) {
              const d = distDeg(cities[k]);
              if (d < bestD) {
                bestD = d;
                best = cities[k];
              }
            }
            return best.code;
          }
        }
      }

      let bestCode: string | null = null;
      let bestDist = 7.0;
      for (const hub of CITY_HUBS) {
        const d = distDeg(hub);
        if (d < bestDist) {
          bestDist = d;
          bestCode = hub.code;
        }
      }
      return bestCode;
    };

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };

    const onPointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTs < 38) return;
      lastHoverTs = now;
      const { localX, localY } = getPointerNDC(ev);
      raycaster.setFromCamera(pointer, camera);

      if (propsRef.current.layers.pillars) {
        const hits = raycaster.intersectObject(pillarMesh, false);
        if (hits.length > 0 && hits[0].instanceId !== undefined) {
          const hub = CITY_HUBS[hits[0].instanceId];
          if (hub) {
            renderer.domElement.style.cursor = "pointer";
            if (propsRef.current.hoveredCountryCode !== hub.code) {
              propsRef.current.onHoverCountry(hub.code);
            }
            setHoverTip({ type: "country", id: hub.code, x: localX, y: localY });
            return;
          }
        }
      }

      const earthHits = raycaster.intersectObject(earthMesh, false);
      const earthDist = earthHits.length > 0 ? earthHits[0].distance : Infinity;

      if (propsRef.current.layers.arcs) {
        const cid = pickVisibleArc(raycaster.ray, earthDist);
        if (cid) {
          renderer.domElement.style.cursor = "pointer";
          if (propsRef.current.hoveredCountryCode !== null) {
            propsRef.current.onHoverCountry(null);
          }
          setHoverTip({ type: "corridor", id: cid, x: localX, y: localY });
          return;
        }
      }

      if (earthHits.length > 0 && propsRef.current.layers.cables) {
        const hitCable = pickSubmarineCable(earthHits[0].point);
        if (hitCable) {
          renderer.domElement.style.cursor = "crosshair";
          if (propsRef.current.hoveredCountryCode !== null) {
            propsRef.current.onHoverCountry(null);
          }
          setHoverTip({ type: "cable", cable: hitCable, x: localX, y: localY });
          return;
        }
      }

      renderer.domElement.style.cursor = isUserInteracting ? "grabbing" : "grab";
      if (propsRef.current.hoveredCountryCode !== null) {
        propsRef.current.onHoverCountry(null);
      }
      setHoverTip(null);
    };

    const onPointerLeave = () => {
      setHoverTip(null);
      if (propsRef.current.hoveredCountryCode !== null) {
        propsRef.current.onHoverCountry(null);
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - downX, ev.clientY - downY);
      if (dist >= 5) return;

      getPointerNDC(ev);
      raycaster.setFromCamera(pointer, camera);

      if (propsRef.current.layers.pillars) {
        const pillarHits = raycaster.intersectObject(pillarMesh, false);
        if (pillarHits.length > 0 && pillarHits[0].instanceId !== undefined) {
          const hub = CITY_HUBS[pillarHits[0].instanceId];
          if (hub) {
            propsRef.current.onSelectCountry(hub.code);
            return;
          }
        }
      }

      const earthHits = raycaster.intersectObject(earthMesh, false);
      const earthDist = earthHits.length > 0 ? earthHits[0].distance : Infinity;

      if (propsRef.current.layers.arcs) {
        const cid = pickVisibleArc(raycaster.ray, earthDist);
        if (cid) {
          propsRef.current.onSelectCorridor(cid);
          return;
        }
      }

      if (earthHits.length > 0) {
        const { lat, lng } = vector3ToLatLng(earthHits[0].point);
        const found = resolveCityFromLatLng(lat, lng);
        if (found) {
          propsRef.current.onSelectCountry(found);
          return;
        }
      }

      propsRef.current.onSelectCountry(null);
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerleave", onPointerLeave);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
      bloomPass.setSize(w, h);
    });
    resizeObserver.observe(container);

    let animFrame = 0;
    let prevTime = performance.now();
    let labelTimer = 0;
    let elapsedSec = 0;

    const animate = (now: number) => {
      animFrame = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - prevTime) / 1000);
      prevTime = now;
      elapsedSec += dt;

      if (flyAnim.active) {
        const elapsed = now - flyAnim.startTime;
        const rawT = Math.min(1, elapsed / flyAnim.duration);
        const eased = 1 - Math.pow(1 - rawT, 3);
        const qStart = new THREE.Quaternion().setFromUnitVectors(
          UP_VEC,
          flyAnim.startPos
        );
        const qEnd = new THREE.Quaternion().setFromUnitVectors(
          UP_VEC,
          flyAnim.endDir
        );
        qStart.slerp(qEnd, eased);
        const dir = UP_VEC.clone().applyQuaternion(qStart).normalize();
        const dist = THREE.MathUtils.lerp(
          flyAnim.startDist,
          flyAnim.endDist,
          eased
        );
        camera.position.copy(dir.multiplyScalar(dist));
        if (rawT >= 1) flyAnim.active = false;
      }

      controls.update();

      starMat.uniforms.uTime.value = elapsedSec;
      pillarMat.uniforms.uTime.value = elapsedSec;
      ringMat.uniforms.uTime.value = elapsedSec;
      batchedArcMat.uniforms.uTime.value = elapsedSec;
      if (!propsRef.current.reducedMotion) {
        cloudMesh.rotation.y += dt * 0.0038;
      }

      // Pulse submarine cables during fault scenarios & highlight
      const curScenario = propsRef.current.scenario;
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.0055);
      if (highlightCableLines.visible) {
        highlightCableMat.opacity = 0.72 + pulse * 0.28;
      }
      cableRegionMaterials.forEach((mat, region) => {
        if (curScenario === "red_sea_cut" && region === "red_sea") {
          mat.color.setHex(0xf43f5e);
          mat.opacity = 0.55 + pulse * 0.45;
        } else if (
          curScenario === "transpacific_cut" &&
          region === "transpacific"
        ) {
          mat.color.setHex(0xf43f5e);
          mat.opacity = 0.55 + pulse * 0.45;
        } else if (propsRef.current.providerFilter === "all") {
          mat.color.setHex(
            propsRef.current.layers.arcs ? 0x0c4a6e : 0x0ea5e9
          );
          mat.opacity = propsRef.current.layers.arcs ? 0.08 : 0.55;
        }
      });

      // F2: Animate 48 LEO Satellites in 53° Walker-Delta Orbital Shells + Laser Mesh
      if (leoGroup.visible) {
        const inc = (53 * Math.PI) / 180;
        const cosInc = Math.cos(inc);
        const sinInc = Math.sin(inc);
        const speedScale = propsRef.current.reducedMotion ? 0.05 : 0.16;

        for (let p = 0; p < LEO_PLANES; p++) {
          const raan = (p / LEO_PLANES) * Math.PI * 2;
          const cosR = Math.cos(raan);
          const sinR = Math.sin(raan);
          for (let s = 0; s < LEO_SATS_PER_PLANE; s++) {
            const idx = p * LEO_SATS_PER_PLANE + s;
            const u =
              (s / LEO_SATS_PER_PLANE) * Math.PI * 2 +
              (p * Math.PI) / LEO_SATS_PER_PLANE +
              elapsedSec * speedScale;
            const cu = Math.cos(u);
            const su = Math.sin(u);

            const x = LEO_ALT_RADIUS * (cosR * cu - sinR * su * cosInc);
            const y = LEO_ALT_RADIUS * (su * sinInc);
            const z = LEO_ALT_RADIUS * (sinR * cu + cosR * su * cosInc);

            satPositions[idx].set(x, y, z);
            dummyObj.position.set(x, y, z);
            dummyObj.quaternion.identity();
            dummyObj.scale.setScalar(1.0);
            dummyObj.updateMatrix();
            satInstMesh.setMatrixAt(idx, dummyObj.matrix);
          }
        }
        satInstMesh.instanceMatrix.needsUpdate = true;

        // Update Inter-Satellite Laser Links (in-plane + nearest cross-plane)
        let islPtr = 0;
        for (let p = 0; p < LEO_PLANES; p++) {
          const nextP = (p + 1) % LEO_PLANES;
          for (let s = 0; s < LEO_SATS_PER_PLANE; s++) {
            const idx = p * LEO_SATS_PER_PLANE + s;
            const nextInPlane =
              p * LEO_SATS_PER_PLANE + ((s + 1) % LEO_SATS_PER_PLANE);
            const crossIdx = nextP * LEO_SATS_PER_PLANE + s;

            const a = satPositions[idx];
            const b = satPositions[nextInPlane];
            islPositions[islPtr++] = a.x;
            islPositions[islPtr++] = a.y;
            islPositions[islPtr++] = a.z;
            islPositions[islPtr++] = b.x;
            islPositions[islPtr++] = b.y;
            islPositions[islPtr++] = b.z;

            const c = satPositions[crossIdx];
            if (a.distanceToSquared(c) < 0.85) {
              islPositions[islPtr++] = a.x;
              islPositions[islPtr++] = a.y;
              islPositions[islPtr++] = a.z;
              islPositions[islPtr++] = c.x;
              islPositions[islPtr++] = c.y;
              islPositions[islPtr++] = c.z;
            }
          }
        }
        for (let z = islPtr; z < islPositions.length; z++) islPositions[z] = 0;
        islGeom.setDrawRange(0, islPtr / 3);
        (islGeom.getAttribute("position") as THREE.BufferAttribute).needsUpdate =
          true;

        // Ground gateway laser uplinks/downlinks
        let dlPtr = 0;
        for (let i = 0; i < LEO_TOTAL_SATS; i++) {
          const sp = satPositions[i];
          let bestGw: THREE.Vector3 | null = null;
          let bestD2 = 0.14; // max slant range^2
          for (let g = 0; g < tier1Gateways.length; g++) {
            const d2 = sp.distanceToSquared(tier1Gateways[g]);
            if (d2 < bestD2) {
              bestD2 = d2;
              bestGw = tier1Gateways[g];
            }
          }
          if (bestGw) {
            downlinkPositions[dlPtr++] = sp.x;
            downlinkPositions[dlPtr++] = sp.y;
            downlinkPositions[dlPtr++] = sp.z;
            downlinkPositions[dlPtr++] = bestGw.x;
            downlinkPositions[dlPtr++] = bestGw.y;
            downlinkPositions[dlPtr++] = bestGw.z;
          }
        }
        downlinkGeom.setDrawRange(0, dlPtr / 3);
        (
          downlinkGeom.getAttribute("position") as THREE.BufferAttribute
        ).needsUpdate = true;
      }

      // F1: Animate Racing Traceroute Photons proportional to real totalRttMs!
      if (tracerouteGroup.visible && raceRunners.length > 0) {
        const maxRtt = Math.max(
          1,
          ...raceRunners.map((r) => r.totalRttMs)
        );
        const slowestDurationMs = 2400;
        const cycleDurationMs = slowestDurationMs + 950; // pause briefly at destination before repeating
        const raceElapsed = (now - raceStartTime) % cycleDurationMs;

        for (let r = 0; r < raceRunners.length; r++) {
          const runner = raceRunners[r];
          const pathDuration = Math.max(
            420,
            (runner.totalRttMs / maxRtt) * slowestDurationMs
          );
          const prog = Math.min(1, raceElapsed / pathDuration);
          samplePolylinePosition(runner.points, prog, 0, tmpVec);
          runner.headMesh.position.copy(tmpVec);

          for (let t = 0; t < runner.trailMeshes.length; t++) {
            const lagProg = Math.max(0, prog - (t + 1) * 0.032);
            samplePolylinePosition(runner.points, lagProg, 0, tmpVec);
            runner.trailMeshes[t].position.copy(tmpVec);
          }
        }
      }

      // Animate Directional Comet Packet Streams
      if (propsRef.current.layers.arcs) {
        const pAttr = packetGeom.getAttribute("position") as THREE.BufferAttribute;
        const cAttr = packetGeom.getAttribute("aColor") as THREE.BufferAttribute;
        const sAttr = packetGeom.getAttribute("aSize") as THREE.BufferAttribute;
        const aAttr = packetGeom.getAttribute("aAlpha") as THREE.BufferAttribute;

        const pArr = pAttr.array as Float32Array;
        const cArr = cAttr.array as Float32Array;
        const sArr = sAttr.array as Float32Array;
        const aArr = aAttr.array as Float32Array;

        for (let i = 0; i < MAX_COMETS; i++) {
          const slot = cometSlots[i];
          const baseIdx = i * COMET_TAIL_COUNT;
          if (!slot.active || slot.corridorIndex < 0) {
            aArr[baseIdx] = 0;
            aArr[baseIdx + 1] = 0;
            aArr[baseIdx + 2] = 0;
            continue;
          }

          slot.progress = (slot.progress + dt * slot.speed) % 1;
          const arc = arcs[slot.corridorIndex];
          const altOffset = slot.direction === 1 ? 0.0045 : -0.0045;
          const edgeFade = Math.min(1, Math.sin(Math.PI * slot.progress) * 2.8);

          for (let k = 0; k < COMET_TAIL_COUNT; k++) {
            const pIdx = baseIdx + k;
            const lag = k * 0.017;
            const rawProg = Math.max(0, slot.progress - lag);
            const t = slot.direction === 1 ? rawProg : 1 - rawProg;
            samplePolylinePosition(arc.points, t, altOffset, tmpVec);

            pArr[pIdx * 3] = tmpVec.x;
            pArr[pIdx * 3 + 1] = tmpVec.y;
            pArr[pIdx * 3 + 2] = tmpVec.z;

            cArr[pIdx * 3] = slot.color.r;
            cArr[pIdx * 3 + 1] = slot.color.g;
            cArr[pIdx * 3 + 2] = slot.color.b;

            const tailScale = k === 0 ? 1.0 : k === 1 ? 0.68 : 0.44;
            const tailAlpha = k === 0 ? 1.0 : k === 1 ? 0.56 : 0.28;
            sArr[pIdx] = slot.size * tailScale;
            aArr[pIdx] = (0.2 + 0.8 * edgeFade) * tailAlpha;
          }
        }

        pAttr.needsUpdate = true;
        cAttr.needsUpdate = true;
        sAttr.needsUpdate = true;
        aAttr.needsUpdate = true;
      }

      if (propsRef.current.layers.bloom) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      // P1-3: Camera-distance LOD 2D Hub Badges (~14 Hz) + F3 Isochrone RTT Readout
      labelTimer += dt;
      if (labelTimer >= 0.07) {
        labelTimer = 0;
        const {
          snapshot: snap,
          lang: curLang,
          selectedCountryCode: selCode,
          selectedCorridorId: selCor,
          hoveredCountryCode: hovCode,
          tracerouteResult: curTr,
          isochroneMap: curIsoMap,
        } = propsRef.current;

        const curW = renderer.domElement.clientWidth;
        const curH = renderer.domElement.clientHeight;
        const camDist = camera.position.length();
        tmpCamDir.copy(camera.position).normalize();

        // Camera LOD thresholds: zooming in progressively reveals Tier-2 regional hubs
        const maxRankByZoom =
          curW < 640
            ? camDist < 2.25
              ? 12
              : 6
            : camDist < 1.95
              ? 42
              : camDist < 2.45
                ? 24
                : 14;
        const minGapX =
          curW < 640
            ? 94
            : camDist < 1.95
              ? 54
              : camDist < 2.45
                ? 68
                : 82;

        const ranked = [...CITY_HUBS]
          .map((h) => ({ hub: h, st: snap.cityStats.get(h.code) }))
          .sort(
            (a, b) => (b.st?.filteredTbps ?? 0) - (a.st?.filteredTbps ?? 0)
          );

        const peerSet = new Set<string>();
        if (curTr) {
          for (const p of curTr.paths) {
            for (const c of p.cityCodes) peerSet.add(c);
          }
        } else if (selCor) {
          const c = snap.corridorById.get(selCor);
          if (c) {
            peerSet.add(c.from);
            peerSet.add(c.to);
          }
        } else if (selCode) {
          for (const c of snap.corridors) {
            if (!c.isEraActive) continue;
            if (c.from === selCode) peerSet.add(c.to);
            if (c.to === selCode) peerSet.add(c.from);
          }
        }

        const nextLabels: ProjectedLabel[] = [];
        const occupied: Array<{ x: number; y: number }> = [];

        for (let r = 0; r < ranked.length; r++) {
          const { hub, st } = ranked[r];
          if (!st) continue;
          const isSelected =
            hub.code === selCode || hub.code === curIsoMap?.originCode;
          const isHovered = hub.code === hovCode;
          const isPeer = peerSet.has(hub.code);
          const tierAllowed = camDist < 2.45 || hub.tier === "tier1";
          const showCandidate =
            isSelected ||
            isHovered ||
            isPeer ||
            (tierAllowed && r < maxRankByZoom) ||
            hub.code === "SEL" ||
            hub.code === "PUS";
          if (!showCandidate) continue;

          const n =
            hubNormals[CITY_HUBS.findIndex((x) => x.code === hub.code)];
          if (n.dot(tmpCamDir) < 0.22) continue;

          const tipHeight =
            0.03 + Math.sqrt(Math.max(0, st.filteredTbps) / 480) * 0.25;
          tmpProj.copy(n).multiplyScalar(GLOBE_RADIUS + tipHeight + 0.03);
          tmpProj.project(camera);

          const x = (tmpProj.x * 0.5 + 0.5) * curW;
          const y = (-tmpProj.y * 0.5 + 0.5) * curH;
          const leftPad = curW >= 960 ? 314 : 44;
          const rightPad = curW >= 960 ? (selCode || selCor ? 344 : 72) : 44;
          if (x < leftPad || x > curW - rightPad || y < 92 || y > curH - 86) {
            continue;
          }

          if (!isSelected && !isHovered) {
            const overlaps = occupied.some(
              (o) => Math.abs(o.x - x) < minGapX && Math.abs(o.y - y) < 26
            );
            if (overlaps) continue;
          }

          let tbpsText = `${st.filteredTbps.toFixed(st.filteredTbps >= 100 ? 0 : 1)}T`;
          let valueColor: string | undefined;
          if (curIsoMap) {
            const isoEntry = curIsoMap.entries.get(hub.code);
            if (hub.code === curIsoMap.originCode) {
              tbpsText = "0ms";
              valueColor = "#10b981";
            } else if (isoEntry) {
              tbpsText = isoEntry.reachable ? `${isoEntry.rttMs}ms` : "CUT";
              valueColor = ISOCHRONE_BAND_META[isoEntry.band].color;
            }
          }

          occupied.push({ x, y });
          nextLabels.push({
            code: hub.code,
            flag: hub.flag,
            name: curLang === "ko" ? hub.cityKo : hub.cityEn,
            tbpsText,
            valueColor,
            x,
            y,
            status: st.status,
            isSelected,
            isPeer,
            isHovered,
            rank: r + 1,
          });
        }

        setLabels(nextLabels);

        // Project clickable mid-arc Tbps micro-badges on prominent visible corridors
        if (!propsRef.current.layers.arcs || curTr || curIsoMap) {
          setCorridorLabels([]);
        } else {
          const leftPad = curW >= 960 ? 314 : 44;
          const rightPad = curW >= 960 ? (selCode || selCor ? 344 : 72) : 44;
          const maxCorLabels = curW < 640 ? 4 : selCode ? 8 : 9;
          const corCandidates = snap.corridors
            .filter((c) => {
              if (!c.isEraActive) return false;
              const aIdx = arcIndexById.get(c.id);
              if (aIdx === undefined || !arcs[aIdx].visible) return false;
              if (selCor) return c.id === selCor;
              if (selCode) return c.from === selCode || c.to === selCode;
              return (
                c.filteredTbps >= 18 ||
                c.status === "congested" ||
                c.status === "rerouted"
              );
            })
            .sort((a, b) => {
              const aPrio = a.id === selCor ? 2 : a.status === "severed" ? 1 : 0;
              const bPrio = b.id === selCor ? 2 : b.status === "severed" ? 1 : 0;
              if (aPrio !== bPrio) return bPrio - aPrio;
              return b.filteredTbps - a.filteredTbps;
            });

          const nextCorLabels: ProjectedCorridorLabel[] = [];
          const corOccupied: Array<{ x: number; y: number }> = [];

          for (let i = 0; i < corCandidates.length; i++) {
            if (nextCorLabels.length >= maxCorLabels) break;
            const cor = corCandidates[i];
            const aIdx = arcIndexById.get(cor.id);
            if (aIdx === undefined) continue;
            const arc = arcs[aIdx];
            const midPt = arc.points[Math.floor(arc.points.length / 2)];
            if (tmpVec.copy(midPt).normalize().dot(tmpCamDir) < 0.28) continue;

            tmpProj.copy(midPt).project(camera);
            const cx = (tmpProj.x * 0.5 + 0.5) * curW;
            const cy = (-tmpProj.y * 0.5 + 0.5) * curH;
            if (cx < leftPad || cx > curW - rightPad || cy < 92 || cy > curH - 88) {
              continue;
            }

            const isSelCor = cor.id === selCor;
            if (!isSelCor) {
              const hitsCity = occupied.some(
                (o) => Math.abs(o.x - cx) < 62 && Math.abs(o.y - cy) < 24
              );
              const hitsCor = corOccupied.some(
                (o) => Math.abs(o.x - cx) < 58 && Math.abs(o.y - cy) < 22
              );
              if (hitsCity || hitsCor) continue;
            }

            const tbpsText =
              cor.status === "severed"
                ? curLang === "ko"
                  ? "단선"
                  : "CUT"
                : `${cor.filteredTbps >= 10 ? Math.round(cor.filteredTbps) : cor.filteredTbps.toFixed(1)}T`;
            const color =
              cor.status === "severed" || cor.status === "congested"
                ? "#fb7185"
                : cor.status === "rerouted"
                  ? "#fbbf24"
                  : getVolumeHex(cor.filteredTbps);
            const lineHeight =
              cor.filteredTbps >= 80
                ? 5
                : cor.filteredTbps >= 50
                  ? 4
                  : cor.filteredTbps >= 20
                    ? 3
                    : 2;

            corOccupied.push({ x: cx, y: cy });
            nextCorLabels.push({
              id: cor.id,
              tbpsText,
              color,
              lineHeight,
              x: cx,
              y: cy,
              isHeavy: cor.filteredTbps >= 80,
              isSelected: isSelCor,
            });
          }
          setCorridorLabels(nextCorLabels);
        }
      }
    };

    animFrame = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      onRegisterCapture?.(null);
      cancelAnimationFrame(animFrame);
      resizeObserver.disconnect();
      controls.removeEventListener("start", onControlStart);
      controls.removeEventListener("end", onControlEnd);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();

      starGeom.dispose();
      starMat.dispose();
      earthGeom.dispose();
      earthMat.dispose();
      earthPainter.dispose();
      cloudGeom.dispose();
      cloudMat.dispose();
      cloudTex.dispose();
      atmosGeom.dispose();
      atmosMat.dispose();
      coastlineGeom.dispose();
      coastMat.dispose();
      borderGeom.dispose();
      borderMat.dispose();
      highlightBorderGeom.dispose();
      highlightBorderMat.dispose();
      cableGeomsToDispose.forEach((g) => g.dispose());
      cableRegionMaterials.forEach((m) => m.dispose());
      highlightCableGeom.dispose();
      highlightCableMat.dispose();
      pillarBaseGeom.dispose();
      pillarMat.dispose();
      crownGeom.dispose();
      crownMat.dispose();
      ringGeom.dispose();
      ringMat.dispose();
      batchedArcGeom.dispose();
      batchedArcMat.dispose();
      packetGeom.dispose();
      packetMat.dispose();
      satGeom.dispose();
      satMat.dispose();
      islGeom.dispose();
      islMat.dispose();
      downlinkGeom.dispose();
      downlinkMat.dispose();
      traceDisposables.forEach((d) => d.dispose());
      bloomPass.dispose();
      outputPass.dispose();
      rt.dispose();
      composer.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [onRegisterCapture]);

  useEffect(() => {
    syncDataRef.current?.();
  }, [
    snapshot,
    scenario,
    layers,
    scopeFilter,
    providerFilter,
    maxRfsYear,
    minBandwidthTbps,
    selectedCountryCode,
    selectedCorridorId,
    hoveredCountryCode,
    tracerouteResult,
    isochroneMap,
    ddosTargetCode,
    anycastMitigation,
    reducedMotion,
  ]);

  useEffect(() => {
    syncCablesRef.current?.();
  }, [maxRfsYear, providerFilter, selectedCorridorId, highlightedCableName]);

  useEffect(() => {
    syncTracerouteRef.current?.();
  }, [tracerouteResult]);

  useEffect(() => {
    if (raceNonce > 0) triggerRaceRef.current?.();
  }, [raceNonce]);

  useEffect(() => {
    if (focusTarget) flyToRef.current?.(focusTarget);
  }, [focusTarget]);

  useEffect(() => {
    if (zoomCommand) zoomRef.current?.(zoomCommand.delta);
  }, [zoomCommand]);

  if (webglError) {
    return (
      <div className="globe-fallback">
        <p>{webglError}</p>
      </div>
    );
  }

  let tooltipNode: React.ReactNode = null;
  if (hoverTip) {
    const style: React.CSSProperties = {
      transform: `translate3d(${hoverTip.x + 14}px, ${Math.max(76, hoverTip.y - 12)}px, 0)`,
    };
    if (hoverTip.type === "country") {
      const hub = CITY_BY_CODE.get(hoverTip.id);
      const st = hub ? snapshot.cityStats.get(hub.code) : null;
      if (hub && st) {
        const sm = STATUS_META[st.status];
        const isoEntry = isochroneMap?.entries.get(hub.code);
        tooltipNode = (
          <div className="globe-hover-tooltip" style={style}>
            <div className="tt-head">
              <span>
                {hub.flag} {lang === "ko" ? hub.cityKo : hub.cityEn}
                <span className="tt-sub">
                  {" "}
                  · {lang === "ko" ? hub.countryKo : hub.countryEn}
                </span>
              </span>
              <span
                className="tt-badge"
                style={{ color: sm.color, backgroundColor: sm.bg }}
              >
                {lang === "ko" ? sm.labelKo : sm.labelEn}
              </span>
            </div>
            <div className="tt-grid mono">
              <span className="accent-cyan">{formatTbps(st.filteredTbps)}</span>
              <span>{st.utilizationPct.toFixed(0)}% load</span>
              <span>
                {isoEntry
                  ? `Ping ${isoEntry.rttMs} ms`
                  : `${st.avgRttMs} ms`}
              </span>
            </div>
          </div>
        );
      }
    } else if (hoverTip.type === "corridor") {
      const cor = snapshot.corridorById.get(hoverTip.id);
      if (cor) {
        const a = CITY_BY_CODE.get(cor.from);
        const b = CITY_BY_CODE.get(cor.to);
        if (a && b) {
          const sm = STATUS_META[cor.status];
          tooltipNode = (
            <div className="globe-hover-tooltip" style={style}>
              <div className="tt-head">
                <span>
                  {a.flag} {lang === "ko" ? a.cityKo : a.code} ↔ {b.flag}{" "}
                  {lang === "ko" ? b.cityKo : b.code}
                </span>
                <span
                  className="tt-badge"
                  style={{ color: sm.color, backgroundColor: sm.bg }}
                >
                  {cor.isCustomCut
                    ? "CHAOS CUT"
                    : cor.scope === "domestic"
                      ? lang === "ko"
                        ? "국내"
                        : "DOM"
                      : lang === "ko"
                        ? sm.labelKo
                        : sm.labelEn}
                </span>
              </div>
              <div className="tt-grid mono">
                <span className="accent-cyan">
                  {formatTbps(cor.filteredTbps)}
                </span>
                <span>{Math.round(cor.utilizationPct)}% load</span>
                <span>
                  {cor.status === "severed" ? "CUT" : `${cor.rttMs} ms`}
                </span>
                <span>RFS {cor.rfsYear}</span>
              </div>
            </div>
          );
        }
      }
    } else if (hoverTip.type === "cable") {
      const cb = hoverTip.cable;
      tooltipNode = (
        <div className="globe-hover-tooltip" style={style}>
          <div className="tt-head">
            <span>🌊 {cb.name}</span>
            <span
              className="tt-badge"
              style={{
                color: "#38bdf8",
                backgroundColor: "rgba(56, 189, 248, 0.16)",
              }}
            >
              RFS {cb.rfsYear ?? 2018}
            </span>
          </div>
          <div className="tt-grid mono">
            <span>{cb.region.replace("_", " ")}</span>
            {cb.providers && cb.providers.length > 0 && (
              <span className="accent-amber">
                {cb.providers.map((p) => HYPERSCALER_META[p].short).join(" · ")}
              </span>
            )}
          </div>
        </div>
      );
    }
  }

  return (
    <div ref={containerRef} className="globe-stage" id="globe-canvas-stage">
      <div className="globe-labels-layer">
        {corridorLabels.map((cl) => (
          <button
            key={cl.id}
            type="button"
            className={`globe-corridor-badge mono ${cl.isHeavy ? "is-heavy" : ""} ${
              cl.isSelected ? "is-selected" : ""
            }`}
            style={{
              transform: `translate3d(${cl.x}px, ${cl.y}px, 0) translate(-50%, -50%)`,
              borderColor: `${cl.color}88`,
              color: cl.color,
            }}
            onClick={(e) => {
              e.stopPropagation();
              onSelectCorridor(cl.id);
            }}
            title={cl.id}
          >
            <span
              className="cor-badge-line"
              style={{ height: cl.lineHeight, backgroundColor: cl.color }}
            />
            <span>{cl.tbpsText}</span>
          </button>
        ))}
        {labels.map((lbl) => (
          <button
            key={lbl.code}
            type="button"
            className={`globe-hub-badge ${lbl.isSelected ? "is-selected" : ""} ${
              lbl.isHovered ? "is-hovered" : ""
            } ${lbl.isPeer ? "is-peer" : ""} status-${lbl.status}`}
            style={{
              transform: `translate3d(${lbl.x}px, ${lbl.y}px, 0) translate(-50%, -100%)`,
            }}
            onClick={(e) => {
              e.stopPropagation();
              onSelectCountry(lbl.code);
            }}
          >
            <span className="badge-flag">{lbl.flag}</span>
            <span className="badge-name">{lbl.name}</span>
            <span
              className="badge-val"
              style={lbl.valueColor ? { color: lbl.valueColor } : undefined}
            >
              {lbl.tbpsText}
            </span>
          </button>
        ))}
      </div>
      {tooltipNode}
    </div>
  );
}
