# NetPulse 3D — 전 세계 국가 간 네트워크 트래픽 · 해저 광케이블 3D 지구본

42개 주요 거점국(IXP·육양국), 97개 양방향 백본 아크, **실제 TeleGeography 해저 광케이블 735개 노선**, 그리고 광섬유 지연시간(RTT) 및 장애 우회 시뮬레이션을 **Three.js WebGL 3D 지구본** 위에서 직관적으로 시각화하는 Next.js App Router 웹 애플리케이션입니다.

## 스크린샷 (Screenshots)

### 글로벌 네트워크 트래픽 오버뷰 (Desktop)
![NetPulse 3D Global Overview](screenshots/01-global-overview.png)

| 한국 허브 상세 · TX/RX 양방향 흐름 | 한-미 양방향 백본 상세 분석 (KR ↔ US) |
| :---: | :---: |
| ![Korea Hub Inspector](screenshots/02-korea-hub-inspector.png) | ![Bilateral Corridor Inspector](screenshots/03-bilateral-corridor.png) |

| 홍해 해저 광케이블 단선 · 우회 시뮬레이션 (EN) | 모바일 반응형 뷰 (`390×844`) |
| :---: | :---: |
| ![Red Sea Cable Cut Fault Reroute](screenshots/04-red-sea-fault-reroute.png) | <img src="screenshots/05-mobile-view.png" alt="Mobile View" width="260" /> |

## 주요 기능

- **3D 볼륨 트래픽 아크 & 양방향 GPU 광자 패킷 (`Three.js`)**:
  - WebGL `1px` 선 제한을 우회하기 위해 사전 할당된 3D 튜브 메쉬로 대역폭(Tbps)에 비례하는 굵기와 대권 거리 기반 아치 고도를 구현했습니다.
  - 최대 5,200개의 커스텀 GLSL 광자 패킷이 정방향·역방향 복선 레인으로 흐르며, 국가 선택 시 **송신(TX, 시안)** 과 **수신(RX, 골드)** 흐름을 즉시 분리해 보여줍니다.
- **실제 해저 광케이블 735개 노선 & 국가별 3D 볼륨 기둥**:
  - TeleGeography 해저케이블 GeoJSON을 전처리한 정적 번들(`public/data/submarine-cables.json`, 14,275개 정점)을 해저 구간별(`red_sea`, `transpacific`, `transatlantic`, `intra_asia` 등)로 분류해 렌더링합니다.
  - 6개 대륙 42개 주요 거점국 위로 총 처리량(`√Tbps`)에 비례하는 3D 육각 볼륨 기둥(`InstancedMesh`), `world-atlas` 50m 기반 4K/2K 국가 표면 히트맵, 선택 국가 3D 국경선 하이라이트를 제공합니다.
- **국가 및 양방향 백본 상세 인스펙터**:
  - 지구본의 국가·기둥·아크 클릭, 검색, 빠른 이동(`🇰🇷 한국`, `🇺🇸 미국`, `🇯🇵 일본`, `🇩🇪 독일`, `🇸🇬 싱가포르`, `🇬🇧 영국`, `🇧🇷 브라질`) 시 카메라가 부드럽게 이동합니다.
  - 총 대역폭(Tbps), 글로벌 점유율(%), 연결 백본 합산 용량 기준 가동률(%), 광섬유 물리 거리 기반 왕복 지연(`RTT ms`), **4대 트래픽 유형 구성비(영상·CDN / 클라우드·웹 / AI·연산 / 금융·초저지연)**, 연결 상대국별 `TX/RX` 정렬 목록 및 경유 해저케이블 시스템을 확인할 수 있습니다.
- **UTC 24시간 주·야간 타임라인 & 장애·폭주 시뮬레이션**:
  - 각 국가 로컬 시간대의 주간 업무·클라우드 피크와 야간 스트리밍 피크를 실시간 태양 주·야간 조명 경계선과 동기화하고, `LIVE` / `1x` / `60x` / `240x` 타임랩스 스크러빙을 지원합니다.
  - **정상 운영**, **홍해 케이블 단선**(36개 해저케이블 점멸·9개 백본 차단 → 희망봉 `2Africa`/태평양 우회, `+92 ms`), **북태평양 해저 장애**, **글로벌 트래픽 급증** 4종 시나리오와 한·영(`KO / EN`) 실시간 전환 및 모바일 반응형 UI를 지원합니다.

## 데이터 참고

- 해저 광케이블 노선 좌표는 [TeleGeography Submarine Cable Map](https://www.submarinecablemap.com/) 공개 GeoJSON 데이터를 전처리해 내장했습니다.
- 국가 간 트래픽 대역폭(Tbps), 유형 구성비 및 장애 우회 지연시간은 실제 주요 IXP·백본 토폴로지와 광섬유 전파 물리식을 기반으로 한 시뮬레이션 모델입니다.

## 기술 스택

- **Framework**: Next.js 16 (App Router, TypeScript), React 19
- **3D / Geo**: Three.js (WebGL Custom GLSL Shaders, InstancedMesh, OrbitControls), TopoJSON (`topojson-client`), Natural Earth 50m (`world-atlas`)
- **Styling & Icons**: Vanilla CSS (Responsive Desktop & Mobile Bottom Sheet), `lucide-react`

## 로컬 실행 및 빌드

```bash
npm install

# (선택) 최신 TeleGeography 해저 광케이블 데이터 재생성
node scripts/prepare-cables.mjs

# 개발 서버 실행
npm run dev

# 린트 및 프로덕션 빌드
npm run lint
npm run build
npm run start
```
