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
import { STATUS_META } from "@/lib/network/i18n";
import { formatTbps } from "@/lib/network/simulation";
import type {
  CityHub,
  GlobalNetworkSnapshot,
  Language,
  LayerVisibility,
  ScenarioId,
  ScopeFilter,
  SubmarineCableBundle,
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
  minBandwidthTbps: number;
  selectedCountryCode: string | null;
  selectedCorridorId: string | null;
  hoveredCountryCode: string | null;
  focusTarget: GlobeFocusTarget | null;
  zoomCommand: { delta: number; nonce: number } | null;
  onSelectCountry: (code: string | null) => void;
  onSelectCorridor: (corridorId: string | null) => void;
  onHoverCountry: (code: string | null) => void;
}

const GLOBE_RADIUS = 1.0;
const ARC_SEGMENTS = 64; // 65 rings for silky-smooth parabolic curves
const ARC_RADIAL_SIDES = 6;
const COMET_TAIL_COUNT = 3; // Head + 2 trailing spark particles
const MAX_PACKETS = 9000; // 3000 directional comets * 3 points
const MAX_COMETS = MAX_PACKETS / COMET_TAIL_COUNT;
const UP_VEC = new THREE.Vector3(0, 1, 0);

/**
 * Exact match for Three.js SphereGeometry UV mapping:
 * u = (lng + 180) / 360 -> phi = u * 2*PI
 * v = (90 - lat) / 180  -> theta = v * PI
 */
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

function getHeatmapColor(totalTbps: number, isNight: boolean): string {
  const norm = Math.min(1, Math.pow(totalTbps / 1400, 0.52));
  let r: number;
  let g: number;
  let b: number;
  if (norm < 0.58) {
    const t = norm / 0.58;
    r = Math.round(12 + t * 24);
    g = Math.round(68 + t * 116);
    b = Math.round(112 + t * 94);
  } else {
    const t = (norm - 0.58) / 0.42;
    r = Math.round(36 + t * 184);
    g = Math.round(184 - t * 44);
    b = Math.round(206 - t * 162);
  }
  const alpha = isNight ? 0.22 + norm * 0.34 : 0.24 + norm * 0.38;
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
}

function getStatusColor(
  status: string,
  utilizationPct: number,
  out: THREE.Color
): THREE.Color {
  if (status === "severed") return out.setHex(0xf43f5e);
  if (status === "congested" || utilizationPct >= 86) return out.setHex(0xf43f5e);
  if (status === "rerouted") return out.setHex(0xf59e0b);
  if (status === "elevated" || utilizationPct >= 70) return out.setHex(0x22d3ee);
  return out.setHex(0x0ea5e9);
}

interface ProjectedLabel {
  code: string;
  flag: string;
  name: string;
  tbpsText: string;
  x: number;
  y: number;
  status: string;
  isSelected: boolean;
  isPeer: boolean;
  isHovered: boolean;
  rank: number;
}

interface HoverTooltipState {
  type: "country" | "corridor";
  id: string;
  x: number;
  y: number;
}

interface PrecomputedArc {
  id: string;
  from: string;
  to: string;
  points: THREE.Vector3[];
  normals: THREE.Vector3[];
  binormals: THREE.Vector3[];
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.ShaderMaterial;
  vertexCount: number;
  angularDist: number;
}

interface CometSlot {
  corridorIndex: number;
  direction: 1 | -1;
  progress: number;
  speed: number;
  size: number;
  color: THREE.Color;
  active: boolean;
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

/**
 * Generates a subtle procedural stippled topographic dot pattern for land tactile depth.
 */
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

/**
 * Generates a seamless soft procedural cloud wisp texture for subtle atmospheric parallax.
 */
function createCloudTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);

  // Deterministic pseudo-random wisps concentrated along trade-wind and mid-latitude bands
  let seed = 13379;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 240; i++) {
    const x = rand() * w;
    // Favor equatorial ITCZ + mid-latitude storm tracks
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

  // Build static ocean mask once (white = ocean specular, black = land matte)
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

  const paintBase = (
    tbpsByIso: Map<string, number> | null,
    selectedIso: string | null
  ) => {
    // DAY deep bathymetric ocean
    const oceanDay = dctx.createLinearGradient(0, 0, 0, height);
    oceanDay.addColorStop(0, "#0b2442");
    oceanDay.addColorStop(0.28, "#081c35");
    oceanDay.addColorStop(0.5, "#061529");
    oceanDay.addColorStop(0.72, "#081c35");
    oceanDay.addColorStop(1, "#0b2442");
    dctx.fillStyle = oceanDay;
    dctx.fillRect(0, 0, width, height);

    // Subtle latitude/longitude graticule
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

    // NIGHT ocean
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

    // Continental shelf glow + textured landmasses
    if (featureCollection.type === "FeatureCollection") {
      dctx.save();
      dctx.shadowColor = "rgba(14, 165, 233, 0.34)";
      dctx.shadowBlur = 11 * scale;

      for (const feature of featureCollection.features) {
        const geom = feature.geometry;
        if (!geom) continue;
        const isoId = String(feature.id ?? "").padStart(3, "0");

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

        // Day land base with slight vertical tone warmth toward equator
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

        if (tbpsByIso && tbpsByIso.has(isoId)) {
          dctx.save();
          dctx.shadowBlur = 0;
          dctx.fillStyle = getHeatmapColor(tbpsByIso.get(isoId)!, false);
          dctx.fill();
          dctx.restore();
        }

        if (selectedIso && isoId === selectedIso) {
          dctx.save();
          dctx.shadowBlur = 0;
          dctx.fillStyle = "rgba(56, 189, 248, 0.30)";
          dctx.fill();
          dctx.restore();
        }

        // Night land
        traceGeom(nctx);
        nctx.fillStyle = "#091525";
        nctx.fill();

        if (tbpsByIso && tbpsByIso.has(isoId)) {
          nctx.fillStyle = getHeatmapColor(tbpsByIso.get(isoId)!, true);
          nctx.fill();
        }
        if (selectedIso && isoId === selectedIso) {
          nctx.fillStyle = "rgba(34, 211, 238, 0.24)";
          nctx.fill();
        }
      }
      dctx.restore();
    }

    // Subtle warm terrestrial fiber threads between close regional hubs on night map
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

    // Night-side city light blooms around the 63 major city hubs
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
  };

  paintBase(null, null);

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

  return {
    dayMap,
    nightMap,
    oceanMask,
    repaint: (
      tbpsByIso: Map<string, number> | null,
      selectedIso: string | null
    ) => {
      paintBase(tbpsByIso, selectedIso);
      dayMap.needsUpdate = true;
      nightMap.needsUpdate = true;
    },
    dispose: () => {
      dayMap.dispose();
      nightMap.dispose();
      oceanMask.dispose();
    },
  };
}

function buildArcGeometryAndFrames(fromHub: CityHub, toHub: CityHub) {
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
  const tangents: THREE.Vector3[] = [];
  const normals: THREE.Vector3[] = [];
  const binormals: THREE.Vector3[] = [];

  for (let i = 0; i <= ARC_SEGMENTS; i++) {
    const t = i / ARC_SEGMENTS;
    const angle = angularDist * t;
    const dir = va.clone().applyAxisAngle(axis, angle).normalize();
    const arch = Math.pow(Math.sin(Math.PI * t), 0.84) * peakAlt;
    const r = GLOBE_RADIUS + 0.004 + arch;
    points.push(dir.multiplyScalar(r));
  }

  for (let i = 0; i <= ARC_SEGMENTS; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(ARC_SEGMENTS, i + 1)];
    const tangent = next.clone().sub(prev).normalize();
    tangents.push(tangent);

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

  const ringCount = ARC_SEGMENTS + 1;
  const vertexCount = ringCount * ARC_RADIAL_SIDES;
  const positions = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const normArr = new Float32Array(vertexCount * 3);
  const tArr = new Float32Array(vertexCount);
  const indices: number[] = [];

  for (let i = 0; i <= ARC_SEGMENTS; i++) {
    const t = i / ARC_SEGMENTS;
    for (let j = 0; j < ARC_RADIAL_SIDES; j++) {
      tArr[i * ARC_RADIAL_SIDES + j] = t;
    }
  }

  for (let i = 0; i < ARC_SEGMENTS; i++) {
    for (let j = 0; j < ARC_RADIAL_SIDES; j++) {
      const nextJ = (j + 1) % ARC_RADIAL_SIDES;
      const a = i * ARC_RADIAL_SIDES + j;
      const b = i * ARC_RADIAL_SIDES + nextJ;
      const c = (i + 1) * ARC_RADIAL_SIDES + nextJ;
      const d = (i + 1) * ARC_RADIAL_SIDES + j;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("aNormal", new THREE.BufferAttribute(normArr, 3));
  geometry.setAttribute("aT", new THREE.BufferAttribute(tArr, 1));
  geometry.setIndex(indices);

  return { points, normals, binormals, geometry, vertexCount, angularDist };
}

function updateArcTubeVertices(
  arc: PrecomputedArc,
  baseRadius: number,
  colorA: THREE.Color,
  colorB: THREE.Color
) {
  const posAttr = arc.geometry.getAttribute("position") as THREE.BufferAttribute;
  const colAttr = arc.geometry.getAttribute("aColor") as THREE.BufferAttribute;
  const nrmAttr = arc.geometry.getAttribute("aNormal") as THREE.BufferAttribute;
  const pos = posAttr.array as Float32Array;
  const col = colAttr.array as Float32Array;
  const nrm = nrmAttr.array as Float32Array;

  const tmpColor = new THREE.Color();

  for (let i = 0; i <= ARC_SEGMENTS; i++) {
    const t = i / ARC_SEGMENTS;
    const taper = 0.36 + 0.64 * Math.sin(Math.PI * t);
    const radius = baseRadius * taper;
    const center = arc.points[i];
    const normal = arc.normals[i];
    const binormal = arc.binormals[i];

    tmpColor.lerpColors(colorA, colorB, t);

    for (let j = 0; j < ARC_RADIAL_SIDES; j++) {
      const theta = (j / ARC_RADIAL_SIDES) * Math.PI * 2;
      const cosA = Math.cos(theta);
      const sinA = Math.sin(theta);
      const nx = normal.x * cosA + binormal.x * sinA;
      const ny = normal.y * cosA + binormal.y * sinA;
      const nz = normal.z * cosA + binormal.z * sinA;
      const idx = (i * ARC_RADIAL_SIDES + j) * 3;
      pos[idx] = center.x + nx * radius;
      pos[idx + 1] = center.y + ny * radius;
      pos[idx + 2] = center.z + nz * radius;

      nrm[idx] = nx;
      nrm[idx + 1] = ny;
      nrm[idx + 2] = nz;

      col[idx] = tmpColor.r;
      col[idx + 1] = tmpColor.g;
      col[idx + 2] = tmpColor.b;
    }
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  nrmAttr.needsUpdate = true;
  arc.geometry.computeBoundingSphere();
}

function sampleArcPosition(
  arc: PrecomputedArc,
  t: number,
  altitudeOffset: number,
  out: THREE.Vector3
) {
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * ARC_SEGMENTS;
  const i0 = Math.min(ARC_SEGMENTS - 1, Math.floor(scaled));
  const frac = scaled - i0;
  const p0 = arc.points[i0];
  const p1 = arc.points[i0 + 1];
  out.lerpVectors(p0, p1, frac);
  const len = out.length();
  if (len > 1e-6) {
    out.multiplyScalar((len + altitudeOffset) / len);
  }
}

export function NetworkGlobeCanvas({
  snapshot,
  scenario,
  lang,
  layers,
  scopeFilter,
  minBandwidthTbps,
  selectedCountryCode,
  selectedCorridorId,
  hoveredCountryCode,
  focusTarget,
  zoomCommand,
  onSelectCountry,
  onSelectCorridor,
  onHoverCountry,
}: NetworkGlobeCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [hoverTip, setHoverTip] = useState<HoverTooltipState | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const propsRef = useRef({
    snapshot,
    scenario,
    lang,
    layers,
    scopeFilter,
    minBandwidthTbps,
    selectedCountryCode,
    selectedCorridorId,
    hoveredCountryCode,
    onSelectCountry,
    onSelectCorridor,
    onHoverCountry,
  });

  useEffect(() => {
    propsRef.current = {
      snapshot,
      scenario,
      lang,
      layers,
      scopeFilter,
      minBandwidthTbps,
      selectedCountryCode,
      selectedCorridorId,
      hoveredCountryCode,
      onSelectCountry,
      onSelectCorridor,
      onHoverCountry,
    };
  }, [
    snapshot,
    scenario,
    lang,
    layers,
    scopeFilter,
    minBandwidthTbps,
    selectedCountryCode,
    selectedCorridorId,
    hoveredCountryCode,
    onSelectCountry,
    onSelectCorridor,
    onHoverCountry,
  ]);

  const syncDataRef = useRef<(() => void) | null>(null);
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

    // HDR Post-processing pipeline (selective UnrealBloomPass)
    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
    });
    const composer = new EffectComposer(renderer, rt);
    const renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.28, // refined selective strength (avoids white hub blowout)
      0.32, // tight optical radius
      0.78 // high threshold so only bright comet cores & beacons emit glow
    );
    composer.addPass(bloomPass);
    const outputPass = new OutputPass();
    composer.addPass(outputPass);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.minDistance = 1.32;
    controls.maxDistance = 5.4;
    controls.rotateSpeed = 0.62;
    controls.zoomSpeed = 0.85;
    controls.autoRotate = propsRef.current.layers.autoRotate;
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

    // 1. Twinkling multi-size deep-space starfield (custom radial glow shader)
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
      uniforms: {
        uTime: { value: 0 },
      },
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

    // 2. Country topology, 4K/2K textures, Ocean Specular Glint & Day/Night shader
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

          float ndl = dot(N, L);
          float dayBlend = smoothstep(-0.24, 0.28, ndl);
          float effectiveBlend = mix(0.84, dayBlend, uShowDayNight);

          vec3 baseColor = mix(nightCol, dayCol, effectiveBlend);

          // Solar ocean specular glint (strictly masked to oceans)
          vec3 H = normalize(L + V);
          float spec = pow(max(0.0, dot(N, H)), 42.0) * isOcean * smoothstep(-0.08, 0.25, ndl);
          baseColor += vec3(0.18, 0.48, 0.72) * spec * 0.42 * mix(0.45, 1.0, uShowDayNight);

          // Warm-to-cyan solar terminator twilight rim
          float twilight = exp(-pow(ndl * 5.2, 2.0)) * uShowDayNight;
          baseColor += vec3(0.09, 0.22, 0.34) * twilight * 0.46;

          // Subtle inner Rayleigh atmospheric horizon Fresnel
          float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.2);
          float sunLimbBoost = 0.72 + 0.55 * max(0.0, ndl) * uShowDayNight;
          baseColor += vec3(0.07, 0.46, 0.78) * fresnel * 0.52 * sunLimbBoost;

          gl_FragColor = vec4(baseColor, 1.0);
        }
      `,
    });
    const earthMesh = new THREE.Mesh(earthGeom, earthMat);
    scene.add(earthMesh);

    // Subtle drifting procedural cloud shell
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

    // Outer volumetric Rayleigh scattering atmosphere halo (BackSide)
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

    // 3D Coastlines & Borders
    const coastMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const coastLines = new THREE.LineSegments(coastlineGeom, coastMat);
    scene.add(coastLines);

    const borderMat = new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const borderLines = new THREE.LineSegments(borderGeom, borderMat);
    scene.add(borderLines);

    // Selected/Hovered Country 3D Border Highlight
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

    // 3. Submarine Cable Mesh Group (735 real cables)
    const cablesGroup = new THREE.Group();
    scene.add(cablesGroup);
    const cableRegionMaterials = new Map<string, THREE.LineBasicMaterial>();
    const cableGeomsToDispose: THREE.BufferGeometry[] = [];

    let disposed = false;
    fetch("/data/submarine-cables.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((bundle: SubmarineCableBundle | null) => {
        if (disposed || !bundle?.cables) return;
        const buckets = new Map<string, number[]>();
        for (const cable of bundle.cables) {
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
            }
          }
        }
        buckets.forEach((verts, region) => {
          const geom = new THREE.BufferGeometry();
          geom.setAttribute(
            "position",
            new THREE.BufferAttribute(new Float32Array(verts), 3)
          );
          cableGeomsToDispose.push(geom);
          const mat = new THREE.LineBasicMaterial({
            color:
              region === "red_sea" || region === "transpacific"
                ? 0x0ea5e9
                : 0x0369a1,
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          });
          cableRegionMaterials.set(region, mat);
          cablesGroup.add(new THREE.LineSegments(geom, mat));
        });
      })
      .catch(() => {
        // Submarine cable layer gracefully remains empty if unavailable
      });

    // 4. Holographic Energy-Beacon City Pillars + Crown Nodes + Expanding Sonar Rings
    const pillarColorsArr = new Float32Array(CITY_HUBS.length * 3);
    const pillarIntensityArr = new Float32Array(CITY_HUBS.length);
    const pillarColorAttr = new THREE.InstancedBufferAttribute(pillarColorsArr, 3);
    const pillarIntensityAttr = new THREE.InstancedBufferAttribute(
      pillarIntensityArr,
      1
    );

    const pillarBaseGeom = new THREE.CylinderGeometry(0.0046, 0.0084, 1.0, 8, 1, false);
    pillarBaseGeom.translate(0, 0.5, 0);
    pillarBaseGeom.setAttribute("aInstanceColor", pillarColorAttr);
    pillarBaseGeom.setAttribute("aIntensity", pillarIntensityAttr);

    const pillarMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
      },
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

    // Beacon Crown Orbs perched precisely at pillar tips (bloom catchers!)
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

    // Animated Expanding Sonar Rings at Hub Bases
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
      uniforms: {
        uTime: { value: 0 },
      },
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
          float d = length(vUv - vec2(0.5)) * 2.0; // 0 center .. 1 edge
          if (d > 1.0) discard;
          // Static crisp anchor ring
          float anchor = smoothstep(0.07, 0.0, abs(d - 0.24)) * 0.55;
          // Expanding sonar ripple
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

    // 5. Luminous Fiber-Optic 3D Arc Tubes (Custom GLSL Fresnel + Traveling Waves)
    const arcsGroup = new THREE.Group();
    scene.add(arcsGroup);
    const arcs: PrecomputedArc[] = [];
    const arcMeshes: THREE.Mesh[] = [];
    const arcIndexById = new Map<string, number>();

    const arcVertexShader = /* glsl */ `
      attribute vec3 aColor;
      attribute vec3 aNormal;
      attribute float aT;
      varying vec3 vColor;
      varying float vT;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vColor = aColor;
        vT = aT;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * aNormal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `;

    const arcFragmentShader = /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSevered;
      uniform float uPulseSpeed;
      uniform float uPhase;
      varying vec3 vColor;
      varying float vT;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        if (uSevered > 0.5) {
          float dash = step(0.42, fract(vT * 14.0 - uTime * 1.4));
          float pulse = 0.55 + 0.45 * sin(uTime * 6.0);
          if (dash < 0.5) discard;
          gl_FragColor = vec4(vec3(1.0, 0.24, 0.36) * (1.1 + 0.5 * pulse), uOpacity * (0.65 + 0.35 * pulse));
          return;
        }
        float viewAlign = abs(dot(normalize(vWorldNormal), normalize(vViewDir)));
        // Crisp saturated optical filament core without hub blowout
        float core = pow(viewAlign, 1.5);
        float wFwd = pow(max(0.0, sin((vT * 5.0 - uTime * uPulseSpeed + uPhase) * 3.14159)), 10.0);
        float wRev = pow(max(0.0, sin((vT * 5.0 + uTime * uPulseSpeed * 0.85 + uPhase) * 3.14159)), 10.0);
        float energy = 0.52 + 0.34 * core + 0.42 * (wFwd + wRev);
        vec3 col = mix(vColor, vec3(1.0), core * 0.14 + (wFwd + wRev) * 0.22);
        float endFade = smoothstep(0.0, 0.06, vT) * smoothstep(1.0, 0.94, vT);
        gl_FragColor = vec4(col * energy, uOpacity * (0.28 + 0.72 * core) * (0.35 + 0.65 * endFade));
      }
    `;

    for (let i = 0; i < CORRIDOR_DEFINITIONS.length; i++) {
      const def = CORRIDOR_DEFINITIONS[i];
      const hubA = CITY_BY_CODE.get(def.from);
      const hubB = CITY_BY_CODE.get(def.to);
      if (!hubA || !hubB) continue;

      const built = buildArcGeometryAndFrames(hubA, hubB);
      const mat = new THREE.ShaderMaterial({
        vertexShader: arcVertexShader,
        fragmentShader: arcFragmentShader,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0.68 },
          uSevered: { value: 0 },
          uPulseSpeed: { value: 0.45 },
          uPhase: { value: (i * 0.37) % 10 },
        },
      });
      const mesh = new THREE.Mesh(built.geometry, mat);
      mesh.userData.corridorId = def.id;
      arcsGroup.add(mesh);
      arcMeshes.push(mesh);

      arcIndexById.set(def.id, arcs.length);
      arcs.push({
        id: def.id,
        from: def.from,
        to: def.to,
        points: built.points,
        normals: built.normals,
        binormals: built.binormals,
        mesh,
        geometry: built.geometry,
        material: mat,
        vertexCount: built.vertexCount,
        angularDist: built.angularDist,
      });
    }

    // 6. Directional Optical Comet Packet Streams (Head + 2 Trailing Sparks per comet)
    const packetPositions = new Float32Array(MAX_PACKETS * 3);
    const packetColors = new Float32Array(MAX_PACKETS * 3);
    const packetSizes = new Float32Array(MAX_PACKETS);
    const packetAlphas = new Float32Array(MAX_PACKETS);

    const packetGeom = new THREE.BufferGeometry();
    packetGeom.setAttribute(
      "position",
      new THREE.BufferAttribute(packetPositions, 3)
    );
    packetGeom.setAttribute(
      "aColor",
      new THREE.BufferAttribute(packetColors, 3)
    );
    packetGeom.setAttribute("aSize", new THREE.BufferAttribute(packetSizes, 1));
    packetGeom.setAttribute(
      "aAlpha",
      new THREE.BufferAttribute(packetAlphas, 1)
    );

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
    scene.add(packetPoints);

    const cometSlots: CometSlot[] = Array.from({ length: MAX_COMETS }, () => ({
      corridorIndex: 0,
      direction: 1,
      progress: Math.random(),
      speed: 0.25,
      size: 0.08,
      color: new THREE.Color(0x22d3ee),
      active: false,
    }));

    const dummyObj = new THREE.Object3D();
    const tmpColorA = new THREE.Color();
    const tmpColorB = new THREE.Color();
    const tmpVec = new THREE.Vector3();
    const tmpProj = new THREE.Vector3();
    const tmpCamDir = new THREE.Vector3();

    const syncData = () => {
      const {
        snapshot: snap,
        layers: curLayers,
        scopeFilter: curScope,
        minBandwidthTbps: minBw,
        selectedCountryCode: selCountry,
        selectedCorridorId: selCorridor,
        hoveredCountryCode: hovCountry,
      } = propsRef.current;

      controls.autoRotate =
        curLayers.autoRotate && !selCorridor && !isUserInteracting;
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
      arcsGroup.visible = curLayers.arcs;
      packetPoints.visible = curLayers.arcs;

      // Update Choropleth heatmap texture using country-aggregated ISO totals
      const selHub = selCountry ? CITY_BY_CODE.get(selCountry) : null;
      const hmBucket = Math.floor(snap.utcHours * 2);
      const hmKey = `${curLayers.heatmap ? 1 : 0}|${snap.scenario}|${hmBucket}|${selCountry ?? ""}`;
      if (hmKey !== lastHeatmapKeyRef.current) {
        lastHeatmapKeyRef.current = hmKey;
        if (curLayers.heatmap) {
          earthPainter.repaint(
            snap.countryTbpsByIso,
            selHub ? selHub.isoNumeric.padStart(3, "0") : null
          );
        } else {
          earthPainter.repaint(
            null,
            selHub ? selHub.isoNumeric.padStart(3, "0") : null
          );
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

      // Active peers
      const activePeers = new Set<string>();
      if (selCorridor) {
        const sc = snap.corridorById.get(selCorridor);
        if (sc) {
          activePeers.add(sc.from);
          activePeers.add(sc.to);
        }
      } else if (selCountry) {
        activePeers.add(selCountry);
        for (const cor of snap.corridors) {
          if (cor.from === selCountry) activePeers.add(cor.to);
          if (cor.to === selCountry) activePeers.add(cor.from);
        }
      }

      // Update Holographic Pillars, Crown Orbs & Sonar Rings
      for (let i = 0; i < CITY_HUBS.length; i++) {
        const hub = CITY_HUBS[i];
        const st = snap.cityStats.get(hub.code);
        const total = st?.totalTbps ?? 0;
        const heightScale = 0.022 + Math.sqrt(Math.max(0, total) / 480) * 0.25;
        const isFocus =
          hub.code === selCountry ||
          hub.code === hovCountry ||
          activePeers.has(hub.code);
        const dimmed =
          (selCountry !== null || selCorridor !== null) && !isFocus;
        const thickness =
          hub.code === selCountry || hub.code === hovCountry
            ? 1.55
            : dimmed
              ? 0.6
              : hub.tier === "tier1"
                ? 1.05
                : 0.82;

        dummyObj.position.copy(hubBasePositions[i]);
        dummyObj.quaternion.copy(hubBaseQuats[i]);
        dummyObj.scale.set(thickness, heightScale, thickness);
        dummyObj.updateMatrix();
        pillarMesh.setMatrixAt(i, dummyObj.matrix);

        // Crown orb perched at tip
        const tipRadius = GLOBE_RADIUS + 0.002 + heightScale;
        dummyObj.position.copy(hubNormals[i]).multiplyScalar(tipRadius);
        dummyObj.quaternion.identity();
        const crownScale =
          hub.code === selCountry || hub.code === hovCountry
            ? 1.55
            : dimmed
              ? 0.42
              : (hub.tier === "tier1" ? 1.0 : 0.78) + Math.min(0.4, total / 750);
        dummyObj.scale.setScalar(crownScale);
        dummyObj.updateMatrix();
        crownMesh.setMatrixAt(i, dummyObj.matrix);

        if (hub.code === selCountry) {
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
        } else if (total >= 180) {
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

        // Sonar base ring
        dummyObj.position.copy(hubBasePositions[i]);
        dummyObj.quaternion.copy(hubRingQuats[i]);
        const ringScale = isFocus
          ? 1.32 + Math.sqrt(total / 600) * 0.8
          : dimmed
            ? 0.48
            : (hub.tier === "tier1" ? 1.0 : 0.72) + Math.sqrt(total / 800) * 0.3;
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

      // Update Fiber-Optic Arc Tubes & allocate Directional Comet Lanes
      let cometCursor = 0;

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
          isCorSelected ||
          (scopeMatches &&
            (cor.filteredTbps >= minBw ||
              isConnectedToSelCountry ||
              isSevered));

        arc.mesh.visible = passesFilter;
        if (!passesFilter) continue;

        const focusMode = selCountry !== null || selCorridor !== null;
        const isHighlighted =
          isCorSelected || (selCorridor === null && isConnectedToSelCountry);

        const baseRadius = isSevered
          ? 0.0019
          : (0.00078 + Math.sqrt(Math.max(0.5, cor.filteredTbps) / 150) * 0.004) *
            (isHighlighted ? 1.38 : 1.0);

        if (isHighlighted && selCountry) {
          const fromIsSelected = cor.from === selCountry;
          if (fromIsSelected) {
            tmpColorA.setHex(0x22f0ff);
            tmpColorB.setHex(cor.status === "congested" ? 0xf43f5e : 0xffb830);
          } else {
            tmpColorA.setHex(cor.status === "congested" ? 0xf43f5e : 0xffb830);
            tmpColorB.setHex(0x22f0ff);
          }
        } else if (cor.scope === "domestic" && cor.status === "normal") {
          // Subtle emerald-teal hue for domestic inter-city inland backbones
          tmpColorA.setHex(0x14b8a6);
          tmpColorB.copy(tmpColorA);
        } else {
          getStatusColor(cor.status, cor.utilizationPct, tmpColorA);
          tmpColorB.copy(tmpColorA);
        }

        updateArcTubeVertices(arc, baseRadius, tmpColorA, tmpColorB);

        arc.material.uniforms.uSevered.value = isSevered ? 1.0 : 0.0;
        arc.material.uniforms.uPulseSpeed.value =
          0.25 +
          Math.min(0.75, 28 / Math.max(24, cor.rttMs)) +
          (cor.status === "congested" ? 0.35 : 0);

        if (focusMode) {
          arc.material.uniforms.uOpacity.value = isHighlighted
            ? 0.78
            : isSevered
              ? 0.42
              : 0.055;
        } else {
          arc.material.uniforms.uOpacity.value = isSevered
            ? 0.84
            : cor.status === "congested" || cor.status === "rerouted"
              ? 0.68
              : cor.scope === "domestic"
                ? 0.42
                : 0.36 + Math.min(0.24, cor.filteredTbps / 150);
        }

        if (isSevered || (!isHighlighted && focusMode)) continue;

        const maxCountPerLane = isHighlighted ? 16 : 8;
        const fwdCount = Math.min(
          maxCountPerLane,
          Math.max(
            1,
            Math.round(
              Math.sqrt(cor.filteredForwardTbps) * (isHighlighted ? 2.2 : 1.15)
            )
          )
        );
        const revCount = Math.min(
          maxCountPerLane,
          Math.max(
            1,
            Math.round(
              Math.sqrt(cor.filteredReverseTbps) * (isHighlighted ? 2.2 : 1.15)
            )
          )
        );

        const speedFactor =
          0.11 +
          Math.min(0.32, 22 / Math.max(28, cor.rttMs)) +
          (cor.status === "congested" ? 0.14 : 0);
        const sizeBase =
          0.056 + Math.min(0.068, Math.sqrt(cor.filteredTbps) * 0.0075);

        let fwdHex = 0x38bdf8;
        if (selCountry) {
          fwdHex = cor.from === selCountry ? 0x38f6ff : 0xffb72b;
        } else if (cor.status === "congested") {
          fwdHex = 0xfb7185;
        } else if (cor.status === "rerouted") {
          fwdHex = 0xfbbf24;
        } else {
          fwdHex = 0x22d3ee;
        }

        for (let p = 0; p < fwdCount && cometCursor < MAX_COMETS; p++) {
          const slot = cometSlots[cometCursor++];
          slot.corridorIndex = arcIdx;
          slot.direction = 1;
          slot.progress = (p / fwdCount + ((arcIdx * 0.17) % 1)) % 1;
          slot.speed = speedFactor * (0.94 + (p % 3) * 0.06);
          slot.size = sizeBase * (isHighlighted ? 1.25 : 1.0);
          slot.color.setHex(fwdHex);
          slot.active = true;
        }

        let revHex = 0x34d399;
        if (selCountry) {
          revHex = cor.to === selCountry ? 0x38f6ff : 0xffb72b;
        } else if (cor.status === "congested") {
          revHex = 0xf43f5e;
        } else if (cor.status === "rerouted") {
          revHex = 0xf59e0b;
        } else {
          revHex = 0x34d399;
        }

        for (let p = 0; p < revCount && cometCursor < MAX_COMETS; p++) {
          const slot = cometSlots[cometCursor++];
          slot.corridorIndex = arcIdx;
          slot.direction = -1;
          slot.progress = (p / revCount + ((arcIdx * 0.31) % 1)) % 1;
          slot.speed = speedFactor * (0.9 + (p % 4) * 0.05);
          slot.size = sizeBase * (isHighlighted ? 1.25 : 1.0);
          slot.color.setHex(revHex);
          slot.active = true;
        }
      }

      for (let i = cometCursor; i < MAX_COMETS; i++) {
        cometSlots[i].active = false;
        const baseIdx = i * COMET_TAIL_COUNT;
        packetAlphas[baseIdx] = 0;
        packetAlphas[baseIdx + 1] = 0;
        packetAlphas[baseIdx + 2] = 0;
      }
      const alphaAttr = packetGeom.getAttribute(
        "aAlpha"
      ) as THREE.BufferAttribute;
      alphaAttr.needsUpdate = true;
    };

    syncDataRef.current = syncData;
    syncData();

    // Camera fly-to state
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

    // Raycasting & hover telemetry tooltip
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

      // 1) Inside a country polygon: pick nearest city within that country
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

      // 2) Fallback nearest city within 7° (small island gateways like SIN, GUM, HKG)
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
      if (now - lastHoverTs < 40) return;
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

      const visibleArcs = arcMeshes.filter((m) => m.visible);
      if (propsRef.current.layers.arcs && visibleArcs.length > 0) {
        const arcHits = raycaster.intersectObjects(visibleArcs, false);
        if (arcHits.length > 0) {
          const cid = arcHits[0].object.userData.corridorId as
            | string
            | undefined;
          renderer.domElement.style.cursor = "pointer";
          if (propsRef.current.hoveredCountryCode !== null) {
            propsRef.current.onHoverCountry(null);
          }
          if (cid) {
            setHoverTip({ type: "corridor", id: cid, x: localX, y: localY });
            return;
          }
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

      if (propsRef.current.layers.arcs) {
        const visibleArcs = arcMeshes.filter((m) => m.visible);
        const arcHits = raycaster.intersectObjects(visibleArcs, false);
        if (arcHits.length > 0) {
          const cid = arcHits[0].object.userData.corridorId as
            | string
            | undefined;
          if (cid) {
            propsRef.current.onSelectCorridor(cid);
            return;
          }
        }
      }

      const earthHits = raycaster.intersectObject(earthMesh, false);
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

      // Update continuous shader clocks & cloud drift
      starMat.uniforms.uTime.value = elapsedSec;
      pillarMat.uniforms.uTime.value = elapsedSec;
      ringMat.uniforms.uTime.value = elapsedSec;
      cloudMesh.rotation.y += dt * 0.0038;

      for (let i = 0; i < arcs.length; i++) {
        arcs[i].material.uniforms.uTime.value = elapsedSec;
      }

      // Pulse submarine cables during fault scenarios
      const curScenario = propsRef.current.scenario;
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.0055);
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
        } else {
          mat.color.setHex(
            region === "red_sea" || region === "transpacific"
              ? 0x0ea5e9
              : 0x0284c7
          );
          mat.opacity = propsRef.current.layers.arcs ? 0.28 : 0.58;
        }
      });

      // Animate Directional Comet Packet Streams (3-point head + tail sparks)
      if (propsRef.current.layers.arcs) {
        const pAttr = packetGeom.getAttribute(
          "position"
        ) as THREE.BufferAttribute;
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
          if (!slot.active) {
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
            sampleArcPosition(arc, t, altOffset, tmpVec);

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

      // Render via HDR Bloom Composer or direct fallback
      if (propsRef.current.layers.bloom) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      // Project 2D hub badges (~14 Hz)
      labelTimer += dt;
      if (labelTimer >= 0.07) {
        labelTimer = 0;
        const {
          snapshot: snap,
          lang: curLang,
          selectedCountryCode: selCode,
          selectedCorridorId: selCor,
          hoveredCountryCode: hovCode,
        } = propsRef.current;

        const curW = renderer.domElement.clientWidth;
        const curH = renderer.domElement.clientHeight;
        tmpCamDir.copy(camera.position).normalize();

        const ranked = [...CITY_HUBS]
          .map((h) => ({ hub: h, st: snap.cityStats.get(h.code) }))
          .sort((a, b) => (b.st?.totalTbps ?? 0) - (a.st?.totalTbps ?? 0));

        const peerSet = new Set<string>();
        if (selCor) {
          const c = snap.corridorById.get(selCor);
          if (c) {
            peerSet.add(c.from);
            peerSet.add(c.to);
          }
        } else if (selCode) {
          for (const c of snap.corridors) {
            if (c.from === selCode) peerSet.add(c.to);
            if (c.to === selCode) peerSet.add(c.from);
          }
        }

        const nextLabels: ProjectedLabel[] = [];
        const occupied: Array<{ x: number; y: number }> = [];

        for (let r = 0; r < ranked.length; r++) {
          const { hub, st } = ranked[r];
          if (!st) continue;
          const isSelected = hub.code === selCode;
          const isHovered = hub.code === hovCode;
          const isPeer = peerSet.has(hub.code);
          const showCandidate =
            isSelected ||
            isHovered ||
            isPeer ||
            r < (curW < 640 ? 6 : 15) ||
            hub.code === "SEL" ||
            hub.code === "PUS";
          if (!showCandidate) continue;

          const n =
            hubNormals[CITY_HUBS.findIndex((x) => x.code === hub.code)];
          if (n.dot(tmpCamDir) < 0.22) continue;

          const tipHeight =
            0.03 + Math.sqrt(Math.max(0, st.totalTbps) / 480) * 0.25;
          tmpProj.copy(n).multiplyScalar(GLOBE_RADIUS + tipHeight + 0.03);
          tmpProj.project(camera);

          const x = (tmpProj.x * 0.5 + 0.5) * curW;
          const y = (-tmpProj.y * 0.5 + 0.5) * curH;
          const leftPad = curW >= 960 ? 314 : 44;
          const rightPad = curW >= 960 ? 344 : 44;
          if (x < leftPad || x > curW - rightPad || y < 92 || y > curH - 86) {
            continue;
          }

          if (!isSelected && !isHovered) {
            const minGapX = curW < 640 ? 96 : 78;
            const overlaps = occupied.some(
              (o) => Math.abs(o.x - x) < minGapX && Math.abs(o.y - y) < 28
            );
            if (overlaps) continue;
          }

          occupied.push({ x, y });
          nextLabels.push({
            code: hub.code,
            flag: hub.flag,
            name: curLang === "ko" ? hub.cityKo : hub.cityEn,
            tbpsText: `${st.totalTbps.toFixed(st.totalTbps >= 100 ? 0 : 1)}T`,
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
      }
    };

    animFrame = requestAnimationFrame(animate);

    return () => {
      disposed = true;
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
      pillarBaseGeom.dispose();
      pillarMat.dispose();
      crownGeom.dispose();
      crownMat.dispose();
      ringGeom.dispose();
      ringMat.dispose();
      arcs.forEach((a) => {
        a.geometry.dispose();
        a.material.dispose();
      });
      packetGeom.dispose();
      packetMat.dispose();
      bloomPass.dispose();
      outputPass.dispose();
      rt.dispose();
      composer.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    syncDataRef.current?.();
  }, [
    snapshot,
    scenario,
    layers,
    scopeFilter,
    minBandwidthTbps,
    selectedCountryCode,
    selectedCorridorId,
    hoveredCountryCode,
  ]);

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

  // Render live hover telemetry tooltip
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
              <span className="accent-cyan">{formatTbps(st.totalTbps)}</span>
              <span>{st.utilizationPct.toFixed(0)}% load</span>
              <span>{st.avgRttMs} ms</span>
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
                  {cor.scope === "domestic"
                    ? lang === "ko"
                      ? "국내"
                      : "DOM"
                    : lang === "ko"
                      ? sm.labelKo
                      : sm.labelEn}
                </span>
              </div>
              <div className="tt-grid mono">
                <span className="accent-cyan">{formatTbps(cor.totalTbps)}</span>
                <span>{Math.round(cor.utilizationPct)}% load</span>
                <span>
                  {cor.status === "severed" ? "CUT" : `${cor.rttMs} ms`}
                </span>
              </div>
            </div>
          );
        }
      }
    }
  }

  return (
    <div ref={containerRef} className="globe-stage" id="globe-canvas-stage">
      <div className="globe-labels-layer">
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
            <span className="badge-val">{lbl.tbpsText}</span>
          </button>
        ))}
      </div>
      {tooltipNode}
    </div>
  );
}
