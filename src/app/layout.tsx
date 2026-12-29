import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "NetPulse 3D — 전 세계 63개 주요 도시 해저·위성 네트워크 트래픽 3D 시각화",
  description:
    "전 세계 63개 주요 IXP·해저케이블 육양 도시, 150개 도시간 양방향 백본 아크, 실제 해저 광케이블 735개 노선, LEO 저궤도 위성 레이저망 및 멀티홉 경로 추적·장애 우회 시뮬레이션을 3D WebGL 지구본 위에서 탐색합니다.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body>
        {children}
        <a
          id="minary-hub-back"
          href="https://minary.studio/web/?utm_source=netpulse-globe-3d"
          rel="noopener"
          aria-label="Back to Minary Studio"
          style={{
            position: "fixed",
            left: "12px",
            bottom: "calc(12px + env(safe-area-inset-bottom, 0px))",
            zIndex: 2147483000,
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "6px 11px",
            borderRadius: "999px",
            background: "rgba(15,20,32,.76)",
            color: "#eef2fa",
            border: "1px solid rgba(255,255,255,.18)",
            backdropFilter: "blur(8px)",
            WebkitBackdropFilter: "blur(8px)",
            font: '600 12px/1 system-ui, -apple-system, "Noto Sans KR", sans-serif',
            textDecoration: "none",
            boxShadow: "0 4px 14px rgba(0,0,0,.28)",
            opacity: 0.82,
            touchAction: "manipulation",
          }}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            style={{ width: "13px", height: "13px", flex: "none" }}
          >
            <path d="M19 12H5" />
            <path d="m12 19-7-7 7-7" />
          </svg>
          <span>Minary Studio</span>
        </a>
      </body>
    </html>
  );
}
