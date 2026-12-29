"use client";

import React, { useMemo } from "react";
import { Clock, History, Pause, Play, Radio, RotateCcw } from "lucide-react";
import { CITY_BY_CODE } from "@/lib/network/countries";
import { computeDiurnalCurve, formatClock } from "@/lib/network/simulation";
import type {
  Language,
  ScenarioId,
  SubmarineCableRecord,
  TimelineMode,
} from "@/lib/network/types";

interface TimelineBarProps {
  timelineMode: TimelineMode;
  utcHours: number;
  maxRfsYear: number;
  scenario: ScenarioId;
  isPlaying: boolean;
  playSpeed: 1 | 60 | 240;
  isLiveUtc: boolean;
  lang: Language;
  selectedCountryCode: string | null;
  selectedCorridorId: string | null;
  cables: SubmarineCableRecord[];
  activeCorridorCount: number;
  onChangeTimelineMode: (mode: TimelineMode) => void;
  onChangeUtcHours: (h: number) => void;
  onChangeMaxRfsYear: (year: number) => void;
  onTogglePlay: () => void;
  onCycleSpeed: () => void;
  onSyncLive: () => void;
}

function buildNormalizedSvgPoints(curve: number[]): string {
  if (curve.length === 0) return "";
  const minVal = Math.min(...curve) * 0.94;
  const maxVal = Math.max(...curve) * 1.04;
  const span = Math.max(0.1, maxVal - minVal);
  return curve
    .map((v, i) => {
      const x = (i / Math.max(1, curve.length - 1)) * 100;
      const y = 100 - ((v - minVal) / span) * 82 - 9;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function TimelineBar({
  timelineMode,
  utcHours,
  maxRfsYear,
  scenario,
  isPlaying,
  playSpeed,
  isLiveUtc,
  lang,
  selectedCountryCode,
  selectedCorridorId,
  cables,
  activeCorridorCount,
  onChangeTimelineMode,
  onChangeUtcHours,
  onChangeMaxRfsYear,
  onTogglePlay,
  onCycleSpeed,
  onSyncLive,
}: TimelineBarProps) {
  const curves = useMemo(
    () =>
      computeDiurnalCurve(scenario, {
        cityCode: selectedCountryCode,
        corridorId: selectedCorridorId,
      }),
    [scenario, selectedCountryCode, selectedCorridorId]
  );

  const globalSvgPoints = useMemo(
    () => buildNormalizedSvgPoints(curves.global),
    [curves.global]
  );
  const focusSvgPoints = useMemo(
    () => (curves.focus ? buildNormalizedSvgPoints(curves.focus) : null),
    [curves.focus]
  );

  const areaPoints = `0,100 ${globalSvgPoints} 100,100`;
  const cursorPct = ((((utcHours % 24) + 24) % 24) / 24) * 100;
  const kstHours = (utcHours + 9) % 24;

  const selectedHub = selectedCountryCode
    ? CITY_BY_CODE.get(selectedCountryCode) ?? null
    : null;
  const selectedLocalHours = selectedHub
    ? (((utcHours + selectedHub.utcOffset) % 24) + 24) % 24
    : null;

  const activeSubseaCableCount = useMemo(() => {
    if (cables.length === 0) return 0;
    return cables.filter((c) => (c.rfsYear ?? 2018) <= maxRfsYear).length;
  }, [cables, maxRfsYear]);

  const eraPct = ((maxRfsYear - 1996) / (2028 - 1996)) * 100;

  return (
    <footer className="timeline-dock" id="timeline-dock">
      <div className="timeline-controls">
        {/* Mode Switcher: 24h Diurnal vs 1996-2028 Cable Time-Machine (F7) */}
        <div className="tl-mode-switch" role="group" aria-label="Timeline mode">
          <button
            id="tl-mode-diurnal-btn"
            type="button"
            className={`tl-mode-btn ${timelineMode === "diurnal" ? "is-active" : ""}`}
            onClick={() => onChangeTimelineMode("diurnal")}
            title={lang === "ko" ? "24시간 일중 트래픽 파동" : "24h Diurnal Cycle"}
          >
            <Clock size={11} />
            <span>24h</span>
          </button>
          <button
            id="tl-mode-era-btn"
            type="button"
            className={`tl-mode-btn ${timelineMode === "era" ? "is-active" : ""}`}
            onClick={() => onChangeTimelineMode("era")}
            title={
              lang === "ko"
                ? "해저 광케이블 개통 연도 타임머신 (1996–2028)"
                : "Submarine Cable Evolution Time-Machine (1996–2028)"
            }
          >
            <History size={11} />
            <span>{lang === "ko" ? "타임머신" : "Era"}</span>
          </button>
        </div>

        <button
          id="timeline-play-btn"
          type="button"
          className="tl-icon-btn"
          onClick={onTogglePlay}
          aria-label={isPlaying ? "Pause timeline" : "Play timeline"}
        >
          {isPlaying ? <Pause size={14} /> : <Play size={14} />}
        </button>

        {timelineMode === "diurnal" ? (
          <>
            <button
              id="timeline-speed-btn"
              type="button"
              className="tl-speed-btn mono"
              onClick={onCycleSpeed}
              title="Playback speed"
            >
              {playSpeed}x
            </button>

            <button
              id="timeline-live-btn"
              type="button"
              className={`tl-live-btn ${isLiveUtc ? "is-live" : ""}`}
              onClick={onSyncLive}
            >
              <Radio size={12} />
              <span>LIVE</span>
            </button>

            <div className="tl-clocks mono">
              <span>
                <strong>UTC</strong> {formatClock(utcHours)}
              </span>
              <span className="clock-sep clock-desktop-only">·</span>
              <span className="clock-kst clock-desktop-only">
                <strong>KST</strong> {formatClock(kstHours)}
              </span>
              {selectedHub && selectedLocalHours !== null && selectedHub.utcOffset !== 9 && (
                <>
                  <span className="clock-sep clock-desktop-only">·</span>
                  <span className="accent-amber clock-desktop-only">
                    <strong>{selectedHub.code}</strong>{" "}
                    {formatClock(selectedLocalHours)}
                  </span>
                </>
              )}
            </div>
          </>
        ) : (
          <div className="tl-clocks mono">
            <span className="era-year-badge accent-amber">
              <strong>
                {lang === "ko"
                  ? `개통 ~${maxRfsYear}년`
                  : `Up to ${maxRfsYear}`}
              </strong>
            </span>
            <span className="clock-sep clock-desktop-only">·</span>
            <span className="clock-kst clock-desktop-only">
              {lang === "ko"
                ? `백본 ${activeCorridorCount}/150 · 해저망 ${activeSubseaCableCount}/${cables.length || 735}`
                : `${activeCorridorCount}/150 Trunks · ${activeSubseaCableCount} Cables`}
            </span>
            {maxRfsYear < 2028 && (
              <button
                id="era-reset-2028-btn"
                type="button"
                className="tl-speed-btn mono"
                onClick={() => onChangeMaxRfsYear(2028)}
                title={lang === "ko" ? "2028년 전체 노선으로 복귀" : "Reset to 2028"}
              >
                <RotateCcw size={11} />
              </button>
            )}
          </div>
        )}
      </div>

      {timelineMode === "diurnal" ? (
        <div className="timeline-scrubber-wrap">
          <svg
            className="diurnal-svg"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <polygon points={areaPoints} fill="rgba(34, 211, 238, 0.14)" />
            <polyline
              points={globalSvgPoints}
              fill="none"
              stroke="rgba(34, 211, 238, 0.72)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
            {focusSvgPoints && (
              <polyline
                points={focusSvgPoints}
                fill="none"
                stroke="#fbbf24"
                strokeWidth="1.8"
                strokeDasharray="3 2"
                vectorEffect="non-scaling-stroke"
              />
            )}
            <line
              x1={cursorPct}
              y1="0"
              x2={cursorPct}
              y2="100"
              stroke="#fbbf24"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <input
            id="utc-timeline-slider"
            type="range"
            className="timeline-range"
            min={0}
            max={23.95}
            step={0.05}
            value={((utcHours % 24) + 24) % 24}
            onChange={(e) => onChangeUtcHours(Number(e.target.value))}
            aria-label="UTC hour scrubber"
          />
          <div className="timeline-ticks mono" aria-hidden="true">
            <span>00</span>
            <span>06</span>
            <span>12</span>
            <span>18</span>
            <span>24h</span>
          </div>
        </div>
      ) : (
        <div className="timeline-scrubber-wrap">
          <div className="era-progress-track" aria-hidden="true">
            <div
              className="era-progress-fill"
              style={{ width: `${Math.max(2, eraPct)}%` }}
            />
          </div>
          <input
            id="era-year-slider"
            type="range"
            className="timeline-range"
            min={1996}
            max={2028}
            step={1}
            value={maxRfsYear}
            onChange={(e) => onChangeMaxRfsYear(Number(e.target.value))}
            aria-label="Submarine cable RFS year scrubber"
          />
          <div className="timeline-ticks mono" aria-hidden="true">
            <span>1996</span>
            <span>2004</span>
            <span>2012</span>
            <span>2020</span>
            <span>2028</span>
          </div>
        </div>
      )}

      <div className="visual-legend" aria-label="Visual encoding legend">
        {selectedCountryCode ? (
          <>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: "#22d3ee" }} />
              {lang === "ko" ? "송신 (TX)" : "Outbound TX"}
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: "#fbbf24" }} />
              {lang === "ko" ? "수신 · 선택곡선" : "Inbound / Focus"}
            </span>
          </>
        ) : (
          <>
            <span className="legend-item">
              <span
                className="legend-line"
                style={{ height: 2, background: "#3b82f6" }}
              />
              &lt;20T
            </span>
            <span className="legend-item">
              <span
                className="legend-line"
                style={{ height: 3, background: "#22d3ee" }}
              />
              20–50T
            </span>
            <span className="legend-item">
              <span
                className="legend-line"
                style={{ height: 5, background: "#34d399" }}
              />
              50–80T
            </span>
            <span className="legend-item">
              <span
                className="legend-line"
                style={{ height: 7, background: "#fde047" }}
              />
              80T+
            </span>
            <span className="legend-item legend-extra">
              <span className="legend-dot" style={{ background: "#f43f5e" }} />
              {lang === "ko" ? "혼잡·단선" : "Alert"}
            </span>
          </>
        )}
      </div>
    </footer>
  );
}
