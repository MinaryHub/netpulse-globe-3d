"use client";

import React, { useMemo } from "react";
import { Pause, Play, Radio } from "lucide-react";
import { computeDiurnalCurve, formatClock } from "@/lib/network/simulation";
import type { Language, ScenarioId } from "@/lib/network/types";

interface TimelineBarProps {
  utcHours: number;
  scenario: ScenarioId;
  isPlaying: boolean;
  playSpeed: 1 | 60 | 240;
  isLiveUtc: boolean;
  lang: Language;
  selectedCountryCode: string | null;
  onChangeUtcHours: (h: number) => void;
  onTogglePlay: () => void;
  onCycleSpeed: () => void;
  onSyncLive: () => void;
}

export function TimelineBar({
  utcHours,
  scenario,
  isPlaying,
  playSpeed,
  isLiveUtc,
  lang,
  selectedCountryCode,
  onChangeUtcHours,
  onTogglePlay,
  onCycleSpeed,
  onSyncLive,
}: TimelineBarProps) {
  const curve = useMemo(() => computeDiurnalCurve(scenario), [scenario]);
  const minVal = Math.min(...curve) * 0.94;
  const maxVal = Math.max(...curve) * 1.04;
  const span = Math.max(1, maxVal - minVal);

  const svgPoints = curve
    .map((v, i) => {
      const x = (i / 23) * 100;
      const y = 100 - ((v - minVal) / span) * 84 - 8;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const areaPoints = `0,100 ${svgPoints} 100,100`;
  const cursorPct = (((utcHours % 24) + 24) % 24) / 24 * 100;
  const kstHours = (utcHours + 9) % 24;

  return (
    <footer className="timeline-dock" id="timeline-dock">
      <div className="timeline-controls">
        <button
          id="timeline-play-btn"
          type="button"
          className="tl-icon-btn"
          onClick={onTogglePlay}
          aria-label={isPlaying ? "Pause timeline" : "Play timeline"}
        >
          {isPlaying ? <Pause size={14} /> : <Play size={14} />}
        </button>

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
          <span className="clock-sep">·</span>
          <span className="clock-kst">
            <strong>KST</strong> {formatClock(kstHours)}
          </span>
        </div>
      </div>

      <div className="timeline-scrubber-wrap">
        <svg
          className="diurnal-svg"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polygon points={areaPoints} fill="rgba(34, 211, 238, 0.14)" />
          <polyline
            points={svgPoints}
            fill="none"
            stroke="rgba(34, 211, 238, 0.72)"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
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

      <div className="visual-legend" aria-label="Visual encoding legend">
        {selectedCountryCode ? (
          <>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: "#22d3ee" }} />
              {lang === "ko" ? "송신 (TX)" : "Outbound TX"}
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: "#fbbf24" }} />
              {lang === "ko" ? "수신 (RX)" : "Inbound RX"}
            </span>
          </>
        ) : (
          <>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: "#0ea5e9" }} />
              {lang === "ko" ? "정상 (<70%)" : "Normal"}
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: "#f59e0b" }} />
              {lang === "ko" ? "우회 / 주의" : "Rerouted"}
            </span>
            <span className="legend-item">
              <span className="legend-dot" style={{ background: "#f43f5e" }} />
              {lang === "ko" ? "혼잡 / 단선" : "Congested / Cut"}
            </span>
          </>
        )}
        <span className="legend-item legend-extra">
          {lang === "ko" ? "굵기·높이 = Tbps" : "Width/Height = Tbps"}
        </span>
      </div>
    </footer>
  );
}
