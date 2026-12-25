# NetPulse 3D — 전 세계 63개 주요 도시 해저·위성 네트워크 트래픽 3D 지구본

전 세계 **63개 주요 인터넷 거점 도시(IXP·해저케이블 육양국)**, **150개 도시 간 양방향 백본 아크**(국제 해저·장거리 124개 + 국내 도시간 간선 26개), **실제 TeleGeography 해저 광케이블 735개 노선**, **550km 상공 저궤도 위성(LEO) 레이저 통신망(48기)**, 그리고 멀티홉 경로 추적(Virtual Traceroute)·광속 패킷 레이스·지연시간 등시선(Isochrone)·수동 단선(Chaos Cut) 시뮬레이션을 **Three.js WebGL 3D 지구본** 위에서 직관적으로 시각화하는 Next.js App Router 웹 애플리케이션입니다.

## 스크린샷 및 앱 아이콘 (`screenshots/`)

| 앱 아이콘 (`512×512`) | 스토어 대표 그래픽 (`1024×500`) |
| :---: | :---: |
| <img src="screenshots/app-icon-512.png" alt="NetPulse 3D App Icon" width="160" /> | ![NetPulse 3D Feature Graphic](screenshots/feature-graphic.png) |

### 글로벌 63개 도시 네트워크 트래픽 오버뷰 (Desktop `1440×900`)
![NetPulse 3D Global Overview](screenshots/desktop/01-global-overview.png)

| 3D 멀티홉 경로 추적 · 패킷 레이스 (Desktop) | 홍해 해저 광케이블 단선 · 우회 (Desktop) | 모바일 첫 화면 (Android `1080×1920`) |
| :---: | :---: | :---: |
| ![3D Traceroute & Photon Race](screenshots/desktop/03-traceroute-race.png) | ![Red Sea Cable Cut Fault Reroute](screenshots/desktop/05-red-sea-fault.png) | <img src="screenshots/mobile-play/01-home-3d.png" alt="Mobile Home 3D" width="210" /> |

> 전체 스토어 규격 에셋 목록(`desktop/`, `mobile-play/`, `mobile-ios/`, `app-icon-1024.png`, `app-icon-512.png`, `feature-graphic.png`)은 [screenshots/README.md](screenshots/README.md)에서 확인할 수 있습니다.

## 주요 기능

- **전 세계 63개 주요 도시 허브 & 자매 도시 전환**:
  - 서울·부산, 도쿄·오사카, 홍콩·상하이·베이징·타이베이, 싱가포르·괌, 애슈번·뉴욕·LA·실리콘밸리·시애틀·시카고·댈러스·마이애미, 프랑크푸르트·런던·암스테르담·파리·마르세유·팔레르모, 두바이·제다·카이로, 케이프타운·라고스·몸바사, 상파울루·포르탈레자 등 63개 거점을 구현했습니다.
- **고성능 단일 배칭 3D 아크 · 혜성 스트림 & 저궤도 위성(LEO) 레이저 메시 (`Three.js`)**:
  - 150개 아크를 단일 `BufferGeometry`로 배칭(`Draw Call 150 → 1`)하고, 4K 주·야간 기본 텍스처와 1K 동적 히트맵/등시선 텍스처를 분리해 60fps 성능을 확보했습니다.
  - 550km 경사 궤도(53°)를 공전하는 **48기 저궤도 위성 군집(LEO)과 위성 간 진공 레이저 링크(ISL)**, 지상 Tier-1 게이트웨이 업/다운링크 빔을 시각화합니다.
- **분석랩 (`Lab`) — 3D 멀티홉 경로 추적 · 패킷 레이스 · 등시선 레이더 · 스토리 투어**:
  - **Virtual Traceroute & Photon Race**: 임의의 출발·도착 도시 간 **최단 광섬유 경로**, **여유 대역폭 경로**, **분리 우회 경로**, **LEO 우주 레이저 경로**를 동시에 탐색하고 실제 RTT(`ms`) 비율 속도로 광패킷 레이스를 실행합니다.
  - **Ping Isochrone Reachability Radar**: 기준 도시로부터 전 세계 62개 도시까지의 도달 지연을 4단계 등시선(`<40ms` 초저지연 ~ `200ms+` 초장거리) 히트맵으로 시각화합니다.
  - **Guided Story Tours & NOC Kiosk Mode**: 내러티브 브리핑 자막과 함께 주요 인프라 스토리를 자동 순항하는 투어 모드 및 대형 모니터용 키오스크 월보드(`K` 단축키)를 지원합니다.
- **인터랙티브 Chaos 단선 · DDoS & Anycast 방어 · 빅테크 망 필터 · 1996–2028 타임머신**:
  - **수동 백본 단선(Chaos Cut)**: 원하는 도시간 백본을 직접 클릭해 단선시키면 Dijkstra 최단 광케이블 알고리즘이 실시간 다중 홉 우회 경로와 추가 지연(`+Δms`)을 재계산합니다.
  - **DDoS 파동 & Anycast 스크러빙**: 특정 타깃 도시로의 볼륨메트릭 DDoS 수렴과 16개 Tier-1 Anycast 거점 분산 흡수 방어를 비교합니다.
  - **빅테크 해저망 필터 & 개별 해저케이블 발광**: `Google` · `Meta` · `Microsoft` · `AWS` 컨소시엄 해저망 필터 및 735개 개별 해저 광케이블 호버·클릭·검색(`/`) 발광 하이라이트를 제공합니다.
  - **해저 광케이블 개통 타임머신 (`1996–2028`)**: 연도 슬라이더로 글로벌 해저케이블 물리망의 30년 확장 과정을 타임랩스로 재생합니다.
- **하이브리드 실시간 관측(PeeringDB · IODA) · URL 딥링크 · PNG/CSV 내보내기 · Web Audio**:
  - `/api/live-telemetry`를 통해 공개 PeeringDB IX 디렉터리 및 Georgia Tech IODA 글로벌 인터넷 장애 경보를 결합(오프라인 시 물리 모델 자동 폴백)하며, URL 쿼리 공유, 워터마크 포함 3D PNG 캡처, 150개 백본 CSV 다운로드, Web Audio 신디사이저 피드백을 지원합니다.

## 기술 스택

- **Framework**: Next.js 16 (App Router, TypeScript), React 19
- **3D / Geo**: Three.js (Custom GLSL Shaders, Batched Geometry, UnrealBloomPass, InstancedMesh, OrbitControls), TopoJSON (`topojson-client`), Natural Earth 50m (`world-atlas`)
- **Testing & CI**: Vitest, ESLint, GitHub Actions CI

## 로컬 실행 및 검증

```bash
npm install

# 개발 서버 실행
npm run dev

# ESLint, Vitest 단위 테스트 및 프로덕션 빌드 검증
npm run lint
npm test
npm run build
npm run start
```
