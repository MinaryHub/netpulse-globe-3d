"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import * as topojson from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import countriesAtlas from "world-atlas/countries-50m.json";
import { COUNTRY_BY_CODE, COUNTRY_BY_ISO_NUMERIC, COUNTRY_HUBS } from "@/lib/network/countries";
import { CORRIDOR_DEFINITIONS } from "@/lib/network/corridors";
import type {
  CountryHub,
  GlobalNetworkSnapshot,
  Language,
  LayerVisibility,
  ScenarioId,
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
const ARC_SEGMENTS = 40; // 41 rings
const ARC_RADIAL_SIDES = 6;
const MAX_PACKETS = 5200;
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

export function vector3ToLatLng(point: THREE.Vector3): { lat: number; lng: number } {
  const n = point.clone().normalize();
  const lat = 90 - (Math.acos(THREE.MathUtils.clamp(n.y, -1, 1)) * 180) / Math.PI;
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
    // Antipodal fallback
    const perp = new THREE.Vector3(0, 1, 0).cross(va);
    if (perp.lengthSq() < 1e-5) perp.set(1, 0, 0);
    return vector3ToLatLng(perp.normalize());
  }
  return vector3ToLatLng(sum.normalize());
}

/**
 * Computes approximate subsolar unit vector from simulated UTC hour.
 */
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
  const norm = Math.min(1, Math.pow(totalTbps / 380, 0.58));
  // Teal -> Cyan -> Amber/Coral
  let r: number;
  let g: number;
  let b: number;
  if (norm < 0.5) {
    const t = norm * 2;
    r = Math.round(10 + t * 24);
    g = Math.round(92 + t * 119);
    b = Math.round(138 + t * 100);
  } else {
    const t = (norm - 0.5) * 2;
    r = Math.round(34 + t * 211);
    g = Math.round(211 - t * 53);
    b = Math.round(238 - t * 227);
  }
  const alpha = isNight ? 0.25 + norm * 0.42 : 0.28 + norm * 0.46;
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

interface PrecomputedArc {
  id: string;
  from: string;
  to: string;
  points: THREE.Vector3[];
  normals: THREE.Vector3[];
  binormals: THREE.Vector3[];
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshBasicMaterial;
  vertexCount: number;
  angularDist: number;
}

interface PacketSlot {
  corridorIndex: number;
  direction: 1 | -1; // 1 = forward, -1 = reverse
  progress: number;
  speed: number;
  size: number;
  color: THREE.Color;
  active: boolean;
}

// Ray-casting point-in-polygon for Earth surface picking
function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    // Skip antimeridian wrap edges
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
  rings: number[][][][]; // polygons -> rings -> [lng, lat]
  bbox: [number, number, number, number]; // minLng, minLat, maxLng, maxLat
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
      convertMultiLineToPositions(interiorBorders.coordinates, GLOBE_RADIUS + 0.0015),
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
                const p1 = latLngToVector3(prevLat, prevLng, GLOBE_RADIUS + 0.0033);
                const p2 = latLngToVector3(lat, lng, GLOBE_RADIUS + 0.0033);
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

      if (COUNTRY_BY_ISO_NUMERIC.has(isoNumeric)) {
        const existing = countryBorderMap.get(isoNumeric);
        if (existing) {
          const merged = new Float32Array(existing.length + borderPositions.length);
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

  const px = (lng: number) => ((lng + 180) / 360) * width;
  const py = (lat: number) => ((90 - lat) / 180) * height;

  const traceRing = (ctx: CanvasRenderingContext2D, ring: number[][]) => {
    if (ring.length === 0) return;
    ctx.moveTo(px(ring[0][0]), py(ring[0][1]));
    for (let i = 1; i < ring.length; i++) {
      const prevLng = ring[i - 1][0];
      const currLng = ring[i][0];
      const x = px(currLng);
      const y = py(ring[i][1]);
      if (Math.abs(currLng - prevLng) > 180) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  };

  // Pre-build Path2D city glow points for deterministic crisp painting
  const paintBase = (
    tbpsByIso: Map<string, number> | null,
    selectedIso: string | null
  ) => {
    // DAY ocean
    const oceanDay = dctx.createLinearGradient(0, 0, 0, height);
    oceanDay.addColorStop(0, "#0b223d");
    oceanDay.addColorStop(0.5, "#07182c");
    oceanDay.addColorStop(1, "#0b223d");
    dctx.fillStyle = oceanDay;
    dctx.fillRect(0, 0, width, height);

    // Subtle graticule
    dctx.strokeStyle = "rgba(125, 195, 240, 0.08)";
    dctx.lineWidth = 0.85 * scale;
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
    // Equator
    dctx.strokeStyle = "rgba(56, 189, 248, 0.16)";
    dctx.beginPath();
    dctx.moveTo(0, height / 2);
    dctx.lineTo(width, height / 2);
    dctx.stroke();

    // NIGHT ocean
    const oceanNight = nctx.createLinearGradient(0, 0, 0, height);
    oceanNight.addColorStop(0, "#05101f");
    oceanNight.addColorStop(0.5, "#030a16");
    oceanNight.addColorStop(1, "#05101f");
    nctx.fillStyle = oceanNight;
    nctx.fillRect(0, 0, width, height);

    nctx.strokeStyle = "rgba(96, 165, 220, 0.045)";
    nctx.lineWidth = 0.85 * scale;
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

    // Draw country landmasses
    if (featureCollection.type === "FeatureCollection") {
      dctx.save();
      dctx.shadowColor = "rgba(14, 165, 233, 0.25)";
      dctx.shadowBlur = 5 * scale;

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

        // Day land
        traceGeom(dctx);
        dctx.fillStyle = "#19304b";
        dctx.fill();

        if (tbpsByIso && tbpsByIso.has(isoId)) {
          dctx.fillStyle = getHeatmapColor(tbpsByIso.get(isoId)!, false);
          dctx.fill();
        }
        if (selectedIso && isoId === selectedIso) {
          dctx.fillStyle = "rgba(56, 189, 248, 0.34)";
          dctx.fill();
        }

        // Night land
        traceGeom(nctx);
        nctx.fillStyle = "#0b1727";
        nctx.fill();

        if (tbpsByIso && tbpsByIso.has(isoId)) {
          nctx.fillStyle = getHeatmapColor(tbpsByIso.get(isoId)!, true);
          nctx.fill();
        }
        if (selectedIso && isoId === selectedIso) {
          nctx.fillStyle = "rgba(34, 211, 238, 0.26)";
          nctx.fill();
        }
      }
      dctx.restore();
    }

    // Night-side city light blooms around the 42 major hubs + deterministic micro dots
    nctx.save();
    for (let i = 0; i < COUNTRY_HUBS.length; i++) {
      const hub = COUNTRY_HUBS[i];
      const cx = px(hub.lng);
      const cy = py(hub.lat);
      const rad = (10 + Math.sqrt(hub.peakCapacityTbps / 680) * 18) * scale;
      const g = nctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      g.addColorStop(0, "rgba(255, 226, 148, 0.85)");
      g.addColorStop(0.28, "rgba(251, 191, 36, 0.32)");
      g.addColorStop(1, "rgba(251, 191, 36, 0)");
      nctx.fillStyle = g;
      nctx.beginPath();
      nctx.arc(cx, cy, rad, 0, Math.PI * 2);
      nctx.fill();

      // Secondary urban cluster speckles
      const count = 8 + Math.round(hub.submarineLandings * 0.25);
      for (let k = 0; k < count; k++) {
        const angle = (i * 1.7 + k * 2.39996) % (Math.PI * 2);
        const dist = ((k + 1) / count) * rad * 0.92;
        const sx = cx + Math.cos(angle) * dist;
        const sy = cy + Math.sin(angle) * dist * 0.72;
        nctx.fillStyle =
          k % 3 === 0 ? "rgba(186, 230, 253, 0.65)" : "rgba(253, 224, 71, 0.62)";
        nctx.beginPath();
        nctx.arc(sx, sy, (0.9 + (k % 2) * 0.45) * scale, 0, Math.PI * 2);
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

  return {
    dayMap,
    nightMap,
    repaint: (tbpsByIso: Map<string, number> | null, selectedIso: string | null) => {
      paintBase(tbpsByIso, selectedIso);
      dayMap.needsUpdate = true;
      nightMap.needsUpdate = true;
    },
    dispose: () => {
      dayMap.dispose();
      nightMap.dispose();
    },
  };
}

function buildArcGeometryAndFrames(
  fromHub: CountryHub,
  toHub: CountryHub
): {
  points: THREE.Vector3[];
  normals: THREE.Vector3[];
  binormals: THREE.Vector3[];
  geometry: THREE.BufferGeometry;
  vertexCount: number;
  angularDist: number;
} {
  const va = latLngToVector3(fromHub.lat, fromHub.lng, 1).normalize();
  const vb = latLngToVector3(toHub.lat, toHub.lng, 1).normalize();
  const dot = THREE.MathUtils.clamp(va.dot(vb), -1, 1);
  const angularDist = Math.acos(dot);

  // Safe rotation axis (handles antipodal pairs without NaN)
  const axis = new THREE.Vector3().crossVectors(va, vb);
  if (axis.lengthSq() < 1e-6) {
    axis.crossVectors(va, UP_VEC);
    if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
  }
  axis.normalize();

  const peakAlt = 0.042 + Math.pow(angularDist / Math.PI, 0.82) * 0.34;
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
    const normal = new THREE.Vector3().crossVectors(binormal, tangent).normalize();
    normals.push(normal);
    binormals.push(binormal);
  }

  const ringCount = ARC_SEGMENTS + 1;
  const vertexCount = ringCount * ARC_RADIAL_SIDES;
  const positions = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const indices: number[] = [];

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
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);

  return { points, normals, binormals, geometry, vertexCount, angularDist };
}

function updateArcTubeVertices(
  arc: PrecomputedArc,
  baseRadius: number,
  colorA: THREE.Color,
  colorB: THREE.Color,
  severed: boolean
) {
  const posAttr = arc.geometry.getAttribute("position") as THREE.BufferAttribute;
  const colAttr = arc.geometry.getAttribute("color") as THREE.BufferAttribute;
  const pos = posAttr.array as Float32Array;
  const col = colAttr.array as Float32Array;

  const tmpColor = new THREE.Color();

  for (let i = 0; i <= ARC_SEGMENTS; i++) {
    const t = i / ARC_SEGMENTS;
    const taper = 0.42 + 0.58 * Math.sin(Math.PI * t);
    const radius = baseRadius * taper;
    const center = arc.points[i];
    const normal = arc.normals[i];
    const binormal = arc.binormals[i];

    if (severed) {
      // Crimson dashed appearance
      const isGap = Math.floor(i / 2) % 2 === 1;
      if (isGap) {
        tmpColor.setHex(0x3b0a14);
      } else {
        tmpColor.setHex(0xf43f5e);
      }
    } else {
      tmpColor.lerpColors(colorA, colorB, t);
    }

    for (let j = 0; j < ARC_RADIAL_SIDES; j++) {
      const theta = (j / ARC_RADIAL_SIDES) * Math.PI * 2;
      const cosT = Math.cos(theta) * radius;
      const sinT = Math.sin(theta) * radius;
      const idx = (i * ARC_RADIAL_SIDES + j) * 3;
      pos[idx] = center.x + normal.x * cosT + binormal.x * sinT;
      pos[idx + 1] = center.y + normal.y * cosT + binormal.y * sinT;
      pos[idx + 2] = center.z + normal.z * cosT + binormal.z * sinT;

      col[idx] = tmpColor.r;
      col[idx + 1] = tmpColor.g;
      col[idx + 2] = tmpColor.b;
    }
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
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
  const [webglError, setWebglError] = useState<string | null>(null);

  // Refs for latest props inside Three.js animation loop without recreating scene
  const propsRef = useRef({
    snapshot,
    scenario,
    lang,
    layers,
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
        alpha: true,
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
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 50);
    // Start facing East Asia / Pacific / Korea slightly elevated (pulled back on portrait mobile)
    const initialDist = width / height < 0.78 ? 4.05 : 2.75;
    const initialPos = latLngToVector3(24, 118, initialDist);
    camera.position.copy(initialPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.minDistance = 1.32;
    controls.maxDistance = 5.4;
    controls.rotateSpeed = 0.62;
    controls.zoomSpeed = 0.85;
    controls.autoRotate = propsRef.current.layers.autoRotate;
    controls.autoRotateSpeed = 0.28;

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

    // 1. Subtle deep-space starfield
    const starCount = 1200;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = ((i * 73.17) % 1000) / 1000;
      const v = ((i * 31.91) % 1000) / 1000;
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = 10 + (i % 7) * 1.6;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const brightness = 0.45 + (i % 10) * 0.055;
      starColors[i * 3] = brightness * 0.82;
      starColors[i * 3 + 1] = brightness * 0.92;
      starColors[i * 3 + 2] = brightness;
    }
    const starGeom = new THREE.BufferGeometry();
    starGeom.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    starGeom.setAttribute("color", new THREE.BufferAttribute(starColors, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.055,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const stars = new THREE.Points(starGeom, starMat);
    scene.add(stars);

    // 2. Country topology, 4K/2K textures & Day/Night shader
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
        uSunDir: { value: getSubsolarVectorFromUtcHour(propsRef.current.snapshot.utcHours) },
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
        uniform vec3 uSunDir;
        uniform float uShowDayNight;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 dayCol = texture2D(uDayMap, vUv).rgb;
          vec3 nightCol = texture2D(uNightMap, vUv).rgb;

          float ndl = dot(N, normalize(uSunDir));
          float dayBlend = smoothstep(-0.22, 0.28, ndl);
          float effectiveBlend = mix(0.86, dayBlend, uShowDayNight);

          vec3 baseColor = mix(nightCol, dayCol, effectiveBlend);

          // Subtle twilight band & oceanic Fresnel rim sheen
          float twilight = exp(-pow(ndl * 4.5, 2.0)) * uShowDayNight;
          baseColor += vec3(0.06, 0.14, 0.22) * twilight * 0.45;

          float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.6);
          baseColor += vec3(0.09, 0.45, 0.72) * fresnel * 0.48;

          gl_FragColor = vec4(baseColor, 1.0);
        }
      `,
    });
    const earthMesh = new THREE.Mesh(earthGeom, earthMat);
    scene.add(earthMesh);

    // Atmosphere glow (outer shell, BackSide additive cyan-blue)
    const atmosGeom = new THREE.SphereGeometry(GLOBE_RADIUS * 1.08, 64, 48);
    const atmosMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float rim = pow(clamp(0.64 - dot(vNormal, -vViewDir), 0.0, 1.0), 3.4);
          gl_FragColor = vec4(0.11, 0.56, 0.90, rim * 0.58);
        }
      `,
    });
    const atmosMesh = new THREE.Mesh(atmosGeom, atmosMat);
    scene.add(atmosMesh);

    // 3D Coastlines & Borders
    const coastMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    const coastLines = new THREE.LineSegments(coastlineGeom, coastMat);
    scene.add(coastLines);

    const borderMat = new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    });
    const borderLines = new THREE.LineSegments(borderGeom, borderMat);
    scene.add(borderLines);

    // Selected/Hovered Country 3D Border Highlight
    const highlightBorderGeom = new THREE.BufferGeometry();
    const highlightBorderMat = new THREE.LineBasicMaterial({
      color: 0x22d3ee,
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

    // 3. Submarine Cable Mesh Group (loaded async from /data/submarine-cables.json)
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
              const p1 = latLngToVector3(lat1, lng1, GLOBE_RADIUS + 0.002);
              const p2 = latLngToVector3(lat2, lng2, GLOBE_RADIUS + 0.002);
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
            color: region === "red_sea" || region === "transpacific" ? 0x0ea5e9 : 0x0284c7,
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
          });
          cableRegionMaterials.set(region, mat);
          cablesGroup.add(new THREE.LineSegments(geom, mat));
        });
      })
      .catch(() => {
        // Submarine cable layer gracefully remains empty if unavailable
      });

    // 4. 3D Country Traffic Volume Pillars (InstancedMesh) + Hub Rings
    const pillarBaseGeom = new THREE.CylinderGeometry(0.0075, 0.0115, 1.0, 6);
    pillarBaseGeom.translate(0, 0.5, 0); // Base at origin so scale.y extrudes radially outward
    const pillarMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.92,
    });
    const pillarMesh = new THREE.InstancedMesh(
      pillarBaseGeom,
      pillarMat,
      COUNTRY_HUBS.length
    );
    pillarMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(pillarMesh);

    const ringGeom = new THREE.RingGeometry(0.012, 0.0185, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    const hubRings = new THREE.InstancedMesh(
      ringGeom,
      ringMat,
      COUNTRY_HUBS.length
    );
    hubRings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(hubRings);

    // Precompute hub transforms & positions
    const hubNormals = COUNTRY_HUBS.map((h) =>
      latLngToVector3(h.lat, h.lng, 1).normalize()
    );
    const hubBaseQuats = hubNormals.map((n) =>
      new THREE.Quaternion().setFromUnitVectors(UP_VEC, n)
    );
    const hubRingQuats = hubNormals.map((n) =>
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)
    );
    const hubBasePositions = COUNTRY_HUBS.map((h) =>
      latLngToVector3(h.lat, h.lng, GLOBE_RADIUS + 0.002)
    );

    // 5. Dynamic 3D Volumetric Traffic Arc Tubes (pre-allocated)
    const arcsGroup = new THREE.Group();
    scene.add(arcsGroup);
    const arcs: PrecomputedArc[] = [];
    const arcMeshes: THREE.Mesh[] = [];
    const arcIndexById = new Map<string, number>();

    for (let i = 0; i < CORRIDOR_DEFINITIONS.length; i++) {
      const def = CORRIDOR_DEFINITIONS[i];
      const hubA = COUNTRY_BY_CODE.get(def.from);
      const hubB = COUNTRY_BY_CODE.get(def.to);
      if (!hubA || !hubB) continue;

      const built = buildArcGeometryAndFrames(hubA, hubB);
      const mat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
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

    // 6. Bidirectional GPU Photon Packet Streams (THREE.Points)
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
          gl_PointSize = clamp(aSize * (180.0 / -mvPos.z), 1.5, 22.0);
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
          float glow = pow(1.0 - d * 2.0, 2.0);
          float core = smoothstep(0.28, 0.0, d);
          vec3 col = mix(vColor, vec3(1.0), core * 0.65);
          gl_FragColor = vec4(col, (glow * 0.85 + core * 0.35) * vAlpha);
        }
      `,
    });

    const packetPoints = new THREE.Points(packetGeom, packetMat);
    scene.add(packetPoints);

    const packetSlots: PacketSlot[] = Array.from({ length: MAX_PACKETS }, () => ({
      corridorIndex: 0,
      direction: 1,
      progress: Math.random(),
      speed: 0.25,
      size: 0.08,
      color: new THREE.Color(0x22d3ee),
      active: false,
    }));

    // Reusable temporary objects to eliminate GC churn
    const dummyObj = new THREE.Object3D();
    const tmpColorA = new THREE.Color();
    const tmpColorB = new THREE.Color();
    const tmpVec = new THREE.Vector3();
    const tmpProj = new THREE.Vector3();
    const tmpCamDir = new THREE.Vector3();

    // Synchronize Three.js scene with latest React props
    const syncData = () => {
      const {
        snapshot: snap,
        layers: curLayers,
        minBandwidthTbps: minBw,
        selectedCountryCode: selCountry,
        selectedCorridorId: selCorridor,
        hoveredCountryCode: hovCountry,
      } = propsRef.current;

      controls.autoRotate = curLayers.autoRotate && !selCorridor && !isUserInteracting;
      earthMat.uniforms.uShowDayNight.value = curLayers.dayNight ? 1.0 : 0.0;
      earthMat.uniforms.uSunDir.value.copy(getSubsolarVectorFromUtcHour(snap.utcHours));

      pillarMesh.visible = curLayers.pillars;
      hubRings.visible = curLayers.pillars;
      cablesGroup.visible = curLayers.cables;
      arcsGroup.visible = curLayers.arcs;
      packetPoints.visible = curLayers.arcs;

      // Update Choropleth heatmap texture only when bucket changes
      const selHub = selCountry ? COUNTRY_BY_CODE.get(selCountry) : null;
      const hmBucket = Math.floor(snap.utcHours * 2);
      const hmKey = `${curLayers.heatmap ? 1 : 0}|${snap.scenario}|${hmBucket}|${selCountry ?? ""}`;
      if (hmKey !== lastHeatmapKeyRef.current) {
        lastHeatmapKeyRef.current = hmKey;
        if (curLayers.heatmap) {
          const isoMap = new Map<string, number>();
          for (const hub of COUNTRY_HUBS) {
            const st = snap.countryStats.get(hub.code);
            if (st) isoMap.set(hub.isoNumeric.padStart(3, "0"), st.totalTbps);
          }
          earthPainter.repaint(isoMap, selHub ? selHub.isoNumeric.padStart(3, "0") : null);
        } else {
          earthPainter.repaint(null, selHub ? selHub.isoNumeric.padStart(3, "0") : null);
        }
      }

      // Highlight 3D border for selected or hovered country
      const borderCode = hovCountry || selCountry;
      const borderHub = borderCode ? COUNTRY_BY_CODE.get(borderCode) : null;
      if (borderHub) {
        const bPos = countryBorderMap.get(borderHub.isoNumeric.padStart(3, "0"));
        if (bPos && bPos.length > 0) {
          highlightBorderGeom.setAttribute("position", new THREE.BufferAttribute(bPos, 3));
          highlightBorderMat.color.setHex(borderCode === selCountry ? 0xfbbf24 : 0x22d3ee);
          highlightBorderLines.visible = true;
        } else {
          highlightBorderLines.visible = false;
        }
      } else {
        highlightBorderLines.visible = false;
      }

      // Update Pillars & Hub Base Rings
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

      for (let i = 0; i < COUNTRY_HUBS.length; i++) {
        const hub = COUNTRY_HUBS[i];
        const st = snap.countryStats.get(hub.code);
        const total = st?.totalTbps ?? 0;
        const heightScale = 0.022 + Math.sqrt(Math.max(0, total) / 560) * 0.29;
        const isFocus =
          hub.code === selCountry ||
          hub.code === hovCountry ||
          activePeers.has(hub.code);
        const dimmed = (selCountry !== null || selCorridor !== null) && !isFocus;
        const thickness = hub.code === selCountry || hub.code === hovCountry ? 1.55 : dimmed ? 0.72 : 1.05;

        dummyObj.position.copy(hubBasePositions[i]);
        dummyObj.quaternion.copy(hubBaseQuats[i]);
        dummyObj.scale.set(thickness, heightScale, thickness);
        dummyObj.updateMatrix();
        pillarMesh.setMatrixAt(i, dummyObj.matrix);

        if (hub.code === selCountry) {
          tmpColorA.setHex(0xfbbf24);
        } else if (hub.code === hovCountry) {
          tmpColorA.setHex(0x67e8f9);
        } else if (dimmed) {
          tmpColorA.setHex(0x1e3a5f);
        } else if (st?.status === "congested" || st?.status === "severed") {
          tmpColorA.setHex(0xf43f5e);
        } else if (st?.status === "rerouted") {
          tmpColorA.setHex(0xf59e0b);
        } else if (total >= 180) {
          tmpColorA.setHex(0x38bdf8);
        } else {
          tmpColorA.setHex(0x06b6d4);
        }
        pillarMesh.setColorAt(i, tmpColorA);

        // Ring base
        dummyObj.position.copy(hubBasePositions[i]);
        dummyObj.quaternion.copy(hubRingQuats[i]);
        const ringScale = isFocus ? 1.35 + Math.sqrt(total / 600) * 0.9 : 0.95;
        dummyObj.scale.set(ringScale, ringScale, 1);
        dummyObj.updateMatrix();
        hubRings.setMatrixAt(i, dummyObj.matrix);
        hubRings.setColorAt(i, tmpColorA);
      }
      pillarMesh.instanceMatrix.needsUpdate = true;
      if (pillarMesh.instanceColor) pillarMesh.instanceColor.needsUpdate = true;
      hubRings.instanceMatrix.needsUpdate = true;
      if (hubRings.instanceColor) hubRings.instanceColor.needsUpdate = true;

      // Update Arc Tubes and allocate Photon Packet Lanes
      let packetCursor = 0;

      for (let i = 0; i < snap.corridors.length; i++) {
        const cor = snap.corridors[i];
        const arcIdx = arcIndexById.get(cor.id);
        if (arcIdx === undefined) continue;
        const arc = arcs[arcIdx];

        const isCorSelected = selCorridor === cor.id;
        const isConnectedToSelCountry =
          selCountry !== null && (cor.from === selCountry || cor.to === selCountry);
        const isSevered = cor.status === "severed";

        const passesFilter =
          cor.filteredTbps >= minBw ||
          isCorSelected ||
          isConnectedToSelCountry ||
          isSevered;

        arc.mesh.visible = passesFilter;
        if (!passesFilter) continue;

        const focusMode = selCountry !== null || selCorridor !== null;
        const isHighlighted = isCorSelected || (selCorridor === null && isConnectedToSelCountry);

        const baseRadius = isSevered
          ? 0.0022
          : (0.0012 + Math.sqrt(Math.max(0.5, cor.filteredTbps) / 135) * 0.0076) *
            (isHighlighted ? 1.24 : 1.0);

        if (isHighlighted && selCountry) {
          // Outbound TX (Cyan) vs Inbound RX (Warm Gold) directional split!
          const fromIsSelected = cor.from === selCountry;
          if (fromIsSelected) {
            tmpColorA.setHex(0x22d3ee); // outgoing start
            tmpColorB.setHex(cor.status === "congested" ? 0xf43f5e : 0xfbbf24);
          } else {
            tmpColorA.setHex(cor.status === "congested" ? 0xf43f5e : 0xfbbf24);
            tmpColorB.setHex(0x22d3ee);
          }
        } else {
          getStatusColor(cor.status, cor.utilizationPct, tmpColorA);
          tmpColorB.copy(tmpColorA);
        }

        updateArcTubeVertices(arc, baseRadius, tmpColorA, tmpColorB, isSevered);

        if (focusMode) {
          arc.material.opacity = isHighlighted
            ? 0.94
            : isSevered
              ? 0.45
              : 0.075;
        } else {
          arc.material.opacity = isSevered
            ? 0.85
            : cor.status === "congested" || cor.status === "rerouted"
              ? 0.88
              : 0.56 + Math.min(0.28, cor.filteredTbps / 160);
        }

        // Allocate bidirectional packets if corridor is active and not hidden/dimmed out
        if (isSevered || (!isHighlighted && focusMode)) continue;

        const maxCountPerLane = isHighlighted ? 42 : 24;
        const fwdCount = Math.min(
          maxCountPerLane,
          Math.max(2, Math.round(Math.sqrt(cor.filteredForwardTbps) * (isHighlighted ? 4.4 : 2.3)))
        );
        const revCount = Math.min(
          maxCountPerLane,
          Math.max(2, Math.round(Math.sqrt(cor.filteredReverseTbps) * (isHighlighted ? 4.4 : 2.3)))
        );

        const speedFactor =
          0.11 +
          Math.min(0.32, 22 / Math.max(28, cor.rttMs)) +
          (cor.status === "congested" ? 0.14 : 0);

        const sizeBase = 0.058 + Math.min(0.08, Math.sqrt(cor.filteredTbps) * 0.0085);

        // Forward lane (from -> to)
        let fwdHex = 0x38bdf8;
        if (selCountry) {
          fwdHex = cor.from === selCountry ? 0x22d3ee : 0xfbbf24;
        } else if (cor.status === "congested") {
          fwdHex = 0xfb7185;
        } else if (cor.status === "rerouted") {
          fwdHex = 0xfbbf24;
        } else {
          fwdHex = 0x22d3ee;
        }

        for (let p = 0; p < fwdCount && packetCursor < MAX_PACKETS; p++) {
          const slot = packetSlots[packetCursor++];
          slot.corridorIndex = arcIdx;
          slot.direction = 1;
          slot.progress = (p / fwdCount + (arcIdx * 0.17) % 1) % 1;
          slot.speed = speedFactor * (0.94 + (p % 3) * 0.06);
          slot.size = sizeBase * (isHighlighted ? 1.28 : 1.0);
          slot.color.setHex(fwdHex);
          slot.active = true;
        }

        // Reverse lane (to -> from)
        let revHex = 0x10b981;
        if (selCountry) {
          revHex = cor.to === selCountry ? 0x22d3ee : 0xfbbf24;
        } else if (cor.status === "congested") {
          revHex = 0xf43f5e;
        } else if (cor.status === "rerouted") {
          revHex = 0xf59e0b;
        } else {
          revHex = 0x34d399;
        }

        for (let p = 0; p < revCount && packetCursor < MAX_PACKETS; p++) {
          const slot = packetSlots[packetCursor++];
          slot.corridorIndex = arcIdx;
          slot.direction = -1;
          slot.progress = (p / revCount + (arcIdx * 0.31) % 1) % 1;
          slot.speed = speedFactor * (0.9 + (p % 4) * 0.05);
          slot.size = sizeBase * (isHighlighted ? 1.28 : 1.0);
          slot.color.setHex(revHex);
          slot.active = true;
        }
      }

      // Deactivate remaining particle slots
      for (let i = packetCursor; i < MAX_PACKETS; i++) {
        packetSlots[i].active = false;
        packetAlphas[i] = 0;
      }
      const alphaAttr = packetGeom.getAttribute("aAlpha") as THREE.BufferAttribute;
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
      flyAnim.endDist = THREE.MathUtils.clamp(target.distance ?? 2.15, 1.45, 3.6);
    };

    zoomRef.current = (delta: number) => {
      const dist = camera.position.length();
      const targetDist = THREE.MathUtils.clamp(dist + delta, 1.35, 4.2);
      camera.position.setLength(targetDist);
      controls.update();
    };

    // Raycasting & click/hover interaction
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let lastHoverTs = 0;

    const getPointerNDC = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const resolveCountryFromLatLng = (lat: number, lng: number): string | null => {
      // Exact polygon match among our 42 hub countries
      for (const poly of countryPolys) {
        if (!COUNTRY_BY_ISO_NUMERIC.has(poly.isoNumeric)) continue;
        const [minLng, minLat, maxLng, maxLat] = poly.bbox;
        if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) continue;
        for (const p of poly.rings) {
          if (p.length > 0 && pointInRing(lng, lat, p[0])) {
            return COUNTRY_BY_ISO_NUMERIC.get(poly.isoNumeric)!.code;
          }
        }
      }
      // Fallback nearest hub within 8 degrees (for small island states like Singapore)
      let bestCode: string | null = null;
      let bestDist = 8.0;
      for (const hub of COUNTRY_HUBS) {
        const dLat = hub.lat - lat;
        const dLng = Math.min(Math.abs(hub.lng - lng), 360 - Math.abs(hub.lng - lng));
        const d = Math.hypot(dLat, dLng);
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
      if (now - lastHoverTs < 45) return;
      lastHoverTs = now;
      getPointerNDC(ev);
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObject(pillarMesh, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const hub = COUNTRY_HUBS[hits[0].instanceId];
        if (hub) {
          renderer.domElement.style.cursor = "pointer";
          if (propsRef.current.hoveredCountryCode !== hub.code) {
            propsRef.current.onHoverCountry(hub.code);
          }
          return;
        }
      }

      const visibleArcs = arcMeshes.filter((m) => m.visible);
      if (propsRef.current.layers.arcs && visibleArcs.length > 0) {
        const arcHits = raycaster.intersectObjects(visibleArcs, false);
        if (arcHits.length > 0) {
          renderer.domElement.style.cursor = "pointer";
          if (propsRef.current.hoveredCountryCode !== null) {
            propsRef.current.onHoverCountry(null);
          }
          return;
        }
      }

      renderer.domElement.style.cursor = isUserInteracting ? "grabbing" : "grab";
      if (propsRef.current.hoveredCountryCode !== null) {
        propsRef.current.onHoverCountry(null);
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - downX, ev.clientY - downY);
      if (dist >= 5) return; // Ignore orbit drags

      getPointerNDC(ev);
      raycaster.setFromCamera(pointer, camera);

      // 1) Pillars
      if (propsRef.current.layers.pillars) {
        const pillarHits = raycaster.intersectObject(pillarMesh, false);
        if (pillarHits.length > 0 && pillarHits[0].instanceId !== undefined) {
          const hub = COUNTRY_HUBS[pillarHits[0].instanceId];
          if (hub) {
            propsRef.current.onSelectCountry(hub.code);
            return;
          }
        }
      }

      // 2) Arc tubes
      if (propsRef.current.layers.arcs) {
        const visibleArcs = arcMeshes.filter((m) => m.visible);
        const arcHits = raycaster.intersectObjects(visibleArcs, false);
        if (arcHits.length > 0) {
          const cid = arcHits[0].object.userData.corridorId as string | undefined;
          if (cid) {
            propsRef.current.onSelectCorridor(cid);
            return;
          }
        }
      }

      // 3) Earth surface polygon picking
      const earthHits = raycaster.intersectObject(earthMesh, false);
      if (earthHits.length > 0) {
        const { lat, lng } = vector3ToLatLng(earthHits[0].point);
        const found = resolveCountryFromLatLng(lat, lng);
        if (found) {
          propsRef.current.onSelectCountry(found);
          return;
        }
      }

      // Empty sky/ocean click clears selection
      propsRef.current.onSelectCountry(null);
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    // Resize observer
    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    // Animation loop
    let animFrame = 0;
    let prevTime = performance.now();
    let labelTimer = 0;

    const animate = (now: number) => {
      animFrame = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - prevTime) / 1000);
      prevTime = now;

      // Smooth camera fly-to
      if (flyAnim.active) {
        const elapsed = now - flyAnim.startTime;
        const rawT = Math.min(1, elapsed / flyAnim.duration);
        const eased = 1 - Math.pow(1 - rawT, 3);
        const qStart = new THREE.Quaternion().setFromUnitVectors(UP_VEC, flyAnim.startPos);
        const qEnd = new THREE.Quaternion().setFromUnitVectors(UP_VEC, flyAnim.endDir);
        qStart.slerp(qEnd, eased);
        const dir = UP_VEC.clone().applyQuaternion(qStart).normalize();
        const dist = THREE.MathUtils.lerp(flyAnim.startDist, flyAnim.endDist, eased);
        camera.position.copy(dir.multiplyScalar(dist));
        if (rawT >= 1) flyAnim.active = false;
      }

      controls.update();

      // Pulse submarine cables during fault scenarios
      const curScenario = propsRef.current.scenario;
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.0055);
      cableRegionMaterials.forEach((mat, region) => {
        if (curScenario === "red_sea_cut" && region === "red_sea") {
          mat.color.setHex(0xf43f5e);
          mat.opacity = 0.5 + pulse * 0.45;
        } else if (curScenario === "transpacific_cut" && region === "transpacific") {
          mat.color.setHex(0xf43f5e);
          mat.opacity = 0.5 + pulse * 0.45;
        } else {
          mat.color.setHex(region === "red_sea" || region === "transpacific" ? 0x0ea5e9 : 0x0284c7);
          mat.opacity = propsRef.current.layers.arcs ? 0.28 : 0.58;
        }
      });

      // Animate Photon Packets along bidirectional lanes
      if (propsRef.current.layers.arcs) {
        const pAttr = packetGeom.getAttribute("position") as THREE.BufferAttribute;
        const cAttr = packetGeom.getAttribute("aColor") as THREE.BufferAttribute;
        const sAttr = packetGeom.getAttribute("aSize") as THREE.BufferAttribute;
        const aAttr = packetGeom.getAttribute("aAlpha") as THREE.BufferAttribute;

        const pArr = pAttr.array as Float32Array;
        const cArr = cAttr.array as Float32Array;
        const sArr = sAttr.array as Float32Array;
        const aArr = aAttr.array as Float32Array;

        for (let i = 0; i < MAX_PACKETS; i++) {
          const slot = packetSlots[i];
          if (!slot.active) {
            aArr[i] = 0;
            continue;
          }
          slot.progress = (slot.progress + dt * slot.speed) % 1;
          const arc = arcs[slot.corridorIndex];
          const t = slot.direction === 1 ? slot.progress : 1 - slot.progress;
          const altOffset = slot.direction === 1 ? 0.004 : -0.004;
          sampleArcPosition(arc, t, altOffset, tmpVec);

          pArr[i * 3] = tmpVec.x;
          pArr[i * 3 + 1] = tmpVec.y;
          pArr[i * 3 + 2] = tmpVec.z;

          cArr[i * 3] = slot.color.r;
          cArr[i * 3 + 1] = slot.color.g;
          cArr[i * 3 + 2] = slot.color.b;

          sArr[i] = slot.size;
          // Smooth fade in/out near landing hubs
          const edgeFade = Math.sin(Math.PI * slot.progress);
          aArr[i] = 0.25 + 0.75 * Math.min(1, edgeFade * 2.5);
        }

        pAttr.needsUpdate = true;
        cAttr.needsUpdate = true;
        sAttr.needsUpdate = true;
        aAttr.needsUpdate = true;
      }

      // Render 3D frame
      renderer.render(scene, camera);

      // Update projected 2D country hub labels (~14 Hz for crisp low-overhead React sync)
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

        const ranked = [...COUNTRY_HUBS]
          .map((h) => ({ hub: h, st: snap.countryStats.get(h.code) }))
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
            r < (curW < 640 ? 7 : 13) ||
            hub.code === "KR";
          if (!showCandidate) continue;

          const n = hubNormals[COUNTRY_HUBS.findIndex((x) => x.code === hub.code)];
          if (n.dot(tmpCamDir) < 0.22) continue;

          const tipHeight = 0.032 + Math.sqrt(Math.max(0, st.totalTbps) / 560) * 0.29;
          tmpProj.copy(n).multiplyScalar(GLOBE_RADIUS + tipHeight + 0.025);
          tmpProj.project(camera);

          const x = (tmpProj.x * 0.5 + 0.5) * curW;
          const y = (-tmpProj.y * 0.5 + 0.5) * curH;
          const leftPad = curW >= 960 ? 314 : 44;
          const rightPad = curW >= 960 ? 344 : 44;
          if (x < leftPad || x > curW - rightPad || y < 92 || y > curH - 86) continue;

          // Avoid label overlap unless selected/hovered
          if (!isSelected && !isHovered) {
            const overlaps = occupied.some(
              (o) => Math.abs(o.x - x) < 76 && Math.abs(o.y - y) < 26
            );
            if (overlaps) continue;
          }

          occupied.push({ x, y });
          nextLabels.push({
            code: hub.code,
            flag: hub.flag,
            name: curLang === "ko" ? hub.nameKo : hub.nameEn,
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
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();

      starGeom.dispose();
      starMat.dispose();
      earthGeom.dispose();
      earthMat.dispose();
      earthPainter.dispose();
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
      ringGeom.dispose();
      ringMat.dispose();
      arcs.forEach((a) => {
        a.geometry.dispose();
        a.material.dispose();
      });
      packetGeom.dispose();
      packetMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Re-sync dynamic scene buffers on state change
  useEffect(() => {
    syncDataRef.current?.();
  }, [
    snapshot,
    scenario,
    layers,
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
    </div>
  );
}
