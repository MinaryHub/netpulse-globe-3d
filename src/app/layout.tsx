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
      <body>{children}</body>
    </html>
  );
}
