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
  title: "NetPulse 3D — 전 세계 국가 간 네트워크 트래픽 3D 시각화",
  description:
    "42개 주요 거점국, 97개 양방향 백본 아크, 실제 해저 광케이블 735개 노선 및 장애 우회 시뮬레이션을 3D WebGL 지구본 위에서 실시간으로 탐색합니다.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
