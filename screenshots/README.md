# 앱 등록용 스크린샷 및 아이콘 (`screenshots/`)

**NetPulse 3D** 실제 운영 화면을 주요 앱 스토어 및 웹 플랫폼 제출 규격에 맞게 촬영·정제한 이미지 세트입니다.  
모든 PNG 파일은 Apple App Store Connect·Google Play Console 호환을 위해 **알파 채널이 없는 24-bit RGB PNG**로 저장되어 있습니다.

## 폴더 및 에셋 규격 안내

| 경로 | 해상도 | 비율 | 형식 | 주요 사용처 |
| --- | --- | --- | --- | --- |
| [`app-icon-1024.png`](./app-icon-1024.png) | `1024 × 1024` | `1:1` | 24-bit RGB PNG | Apple App Store Connect 마스터 아이콘 |
| [`app-icon-512.png`](./app-icon-512.png) | `512 × 512` | `1:1` | 24-bit RGB PNG | Google Play Console · PWA · MinaryHub 대표 아이콘 |
| [`feature-graphic.png`](./feature-graphic.png) | `1024 × 500` | `2.05:1` | 24-bit RGB PNG | Google Play 스토어 대표 그래픽 · 소셜 배너 |
| [`desktop/`](./desktop) | `1440 × 900` | `16:10` | 24-bit RGB PNG | Mac App Store · Chrome 웹 스토어 · PWA `wide` · README |
| [`mobile-play/`](./mobile-play) | `1080 × 1920` | `9:16` | 24-bit RGB PNG | Google Play Store · Android (TWA/APK) · PWA `narrow` |
| [`mobile-ios/`](./mobile-ios) | `1290 × 2796` | `9:19.5` | 24-bit RGB PNG | Apple App Store Connect (iPhone 6.7" 디스플레이) |

> 웹·PWA 아이콘(`public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`, `public/favicon-32.png`, `public/manifest.webmanifest`) 및 Next.js App Router 아이콘(`src/app/icon.png`, `src/app/apple-icon.png`, `src/app/favicon.ico`)도 동일 마스터 디자인으로 함께 생성·연결되어 있습니다.

---

## 파일 목록 및 화면 설명

### 1. 대표 그래픽 및 앱 아이콘
- **`app-icon-1024.png` / `app-icon-512.png`** — 딥 네이비 우주 배경 위 사파이어 3D 지구본, 시안 광섬유 아크, 골든 도시 허브 노드, 에메랄드 저궤도(LEO) 레이저 링(무텍스트·라운드 마스크 여백 최적화)
- **`feature-graphic.png`** (`1024×500`) — 글로벌 3D 지구본 배경 위 브랜드 아이콘·핵심 기능 요약과 실제 모바일 주 화면/LEO 궤도 화면 듀얼 목업 배너

### 2. 데스크톱 (`desktop/`, `1440×900`)
| 파일명 | 화면 내용 |
| --- | --- |
| [`01-global-overview.png`](./desktop/01-global-overview.png) | 글로벌 63개 주요 도시·150개 백본·735개 해저 광케이블 3D 오버뷰 및 상단 실시간 KPI |
| [`02-leo-satellite-mesh.png`](./desktop/02-leo-satellite-mesh.png) | 550km 저궤도 위성(LEO 48기) 레이저 메시(ISL) 및 3단 순위(도시 간/주요 도시/국가 합산) 뷰 |
| [`03-traceroute-race.png`](./desktop/03-traceroute-race.png) | 3D 멀티홉 경로 추적 & 광속 패킷 레이스 (도쿄 → 프랑크푸르트 광섬유 vs LEO 레이저 비교) |
| [`04-isochrone-radar.png`](./desktop/04-isochrone-radar.png) | 서울(SEL) 기준 지연시간 등시선 도달성 레이더 (`<40ms` ~ `200ms+` 4단계 히트맵) |
| [`05-red-sea-fault.png`](./desktop/05-red-sea-fault.png) | 홍해·수에즈 해저 광케이블 단선 시뮬레이션 — 적색 단선 노선 및 희망봉·태평양 우회 알림 |
| [`06-ddos-anycast.png`](./desktop/06-ddos-anycast.png) | 볼륨메트릭 DDoS 공격 파동 및 16개 Tier-1 Anycast 분산 스크러빙 방어 모드 |

### 3. Google Play · Android (`mobile-play/`, `1080×1920`)
### 4. Apple App Store iOS 6.7" (`mobile-ios/`, `1290×2796`)
| 파일명 | 화면 내용 |
| --- | --- |
| `01-home-3d.png` | 모바일 첫 화면 — 63개 도시 3D 지구본, 상단 KPI 바, 하단 24h 타임라인 |
| `02-leo-orbit.png` | 모바일 저궤도 위성(LEO) 48기 궤도면 & 위성 간 레이저 메시 뷰 |
| `03-traceroute-lab.png` | 분석랩 확장 시트 — 서울 ↔ 런던 멀티홉 경로 추적 및 광속 패킷 레이스 |
| `04-city-inspector.png` | 부산(PUS) 거점 상세 인스펙터 — TX/RX 밸런스, 자매 도시 전환, 해저 육양 정보 |
| `05-fault-reroute.png` | 홍해 해저 광케이블 단선 경보 및 우회 트래픽 모니터링 모바일 뷰 |

---

## 미리보기

| 앱 아이콘 (`512×512`) | 스토어 대표 그래픽 (`1024×500`) |
| :---: | :---: |
| <img src="./app-icon-512.png" alt="NetPulse 3D App Icon" width="180" /> | ![NetPulse 3D Feature Graphic](./feature-graphic.png) |

| 글로벌 오버뷰 (Desktop) | 3D 경로 추적 · 패킷 레이스 (Desktop) | 홍해 케이블 단선 (Desktop) |
| :---: | :---: | :---: |
| ![글로벌 오버뷰](./desktop/01-global-overview.png) | ![3D 경로 추적 레이스](./desktop/03-traceroute-race.png) | ![홍해 케이블 단선](./desktop/05-red-sea-fault.png) |

| 첫 화면 (Android) | LEO 위성망 (Android) | 분석랩 경로 추적 (Android) |
| :---: | :---: | :---: |
| ![모바일 첫 화면](./mobile-play/01-home-3d.png) | ![모바일 LEO 위성망](./mobile-play/02-leo-orbit.png) | ![모바일 경로 추적](./mobile-play/03-traceroute-lab.png) |
