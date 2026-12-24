# NetPulse 3D — 전 세계 63개 주요 도시 네트워크 트래픽 · 해저 광케이블 3D 지구본

전 세계 **63개 주요 인터넷 거점 도시(IXP·해저케이블 육양국)**, **150개 도시 간 양방향 백본 아크**(국제 해저·장거리 124개 + 국내 도시간 간선 26개), **실제 TeleGeography 해저 광케이블 735개 노선**, 그리고 광섬유 지연시간(RTT) 및 장애 우회 시뮬레이션을 **Three.js WebGL 3D 지구본** 위에서 직관적으로 시각화하는 Next.js App Router 웹 애플리케이션입니다.

## 스크린샷 (Screenshots)

### 글로벌 63개 도시 네트워크 트래픽 오버뷰 (Desktop)
![NetPulse 3D Global Overview](screenshots/01-global-overview.png)

| 부산 ↔ 로스앤젤레스 양방향 백본 (PUS ↔ LAX) | 국내 도시간 간선 필터 (Domestic Only) |
| :---: | :---: |
| ![Busan to LA Bilateral Corridor](screenshots/02-pus-lax-corridor.png) | ![Domestic Backbone Scope Filter](screenshots/03-domestic-scope.png) |

| 홍해 해저 광케이블 단선 · 도시 단위 우회 (EN) | 모바일 반응형 뷰 (`390×844`) |
| :---: | :---: |
| ![Red Sea Cable Cut Fault Reroute](screenshots/04-red-sea-fault-reroute.png) | <img src="screenshots/05-mobile-view.png" alt="Mobile View" width="260" /> |

## 주요 기능

- **전 세계 63개 주요 도시 허브 & 자매 도시 전환**:
  - 대한민국(**서울·부산**), 일본(**도쿄·오사카**), 중국/홍콩/대만(**홍콩·상하이·베이징·타이베이**), 미국(**애슈번·뉴욕·LA·실리콘밸리·시애틀·시카고·댈러스·마이애미**), 유럽(**프랑크푸르트·런던·암스테르담·파리·마르세유·더블린·마드리드·리스본·밀라노·팔레르모·스톡홀름·취리히·바르샤바·이스탄불·모스크바**), 싱가포르·괌·뭄바이·첸나이·벵갈루루·시드니·퍼스·두바이·제다·리야드·카이로·요하네스버그·케이프타운·라고스·몸바사·상파울루·포르탈레자 등 63개 핵심 도시를 정확한 좌표와 IXP 메타데이터로 구현했습니다.
  - 동일 국가 내 복수 도시가 있는 경우 상세 패널에서 **자매 도시 전환 바**(예: `서울 ↔ 부산`, `파리 ↔ 마르세유`, `애슈번 · 뉴욕 · LA · 실리콘밸리 · ...`)로 즉시 이동·비교할 수 있습니다.
- **3D 볼륨 아크 · 3점 방향성 혜성 패킷 & HDR Bloom (`Three.js`)**:
  - `EffectComposer` + `UnrealBloomPass` + `OutputPass`(`ACESFilmicToneMapping`)로 선택적 광채를 구현했으며, 제어 패널 토글로 원본 고선명 모드와 전환 가능합니다.
  - **국제 해저·장거리(시안/블루)** 와 **국내 도시간 간선(틸/에메랄드)** 아크를 색상·고도로 구분하고, 최대 9,000포인트(3,000개 3점 방향성 혜성)가 양방향으로 흐르며 도시 선택 시 **송신(TX, 시안)** / **수신(RX, 골드)** 방향을 명확히 분리합니다.
- **실제 해저 광케이블 735개 노선 & 스마트 도시 피킹**:
  - TeleGeography 해저케이블 GeoJSON(`public/data/submarine-cables.json`, 14,275개 정점)을 해저 구간별로 분류해 렌더링하고, 지구본 표면 클릭 시 국가 폴리곤 내부에서 **클릭 위치와 가장 가까운 거점 도시**를 정확히 선택합니다.
- **노선 범위 필터 · 3단 순위 탭 · 장애/폭주 시뮬레이션**:
  - `전체 (150)` / `국제 해저·장거리` / `국내 도시간` 범위 필터와 연동되는 상단 실시간 KPI(대역폭, 활성 백본, 평균 지연, 혼잡·단선 건수).
  - **도시 간 백본 / 주요 도시 / 국가 합산** 3단 순위 탭과 도시·국가·IXP·코드 통합 검색.
  - **정상 운영**, **홍해 케이블 단선**(마르세유·팔레르모 ↔ 카이로·제다·두바이·뭄바이 9개 백본 차단 → 케이프타운·라고스·태평양 우회), **북태평양 해저 장애**(LA/시애틀 ↔ 도쿄·상하이 차단 → 괌·싱가포르·시드니 우회), **글로벌 트래픽 급증** 시나리오 및 실시간 한·영(`KO / EN`) 전환.

## 기술 스택

- **Framework**: Next.js 16 (App Router, TypeScript), React 19
- **3D / Geo**: Three.js (WebGL Custom GLSL Shaders, UnrealBloomPass, InstancedMesh, OrbitControls), TopoJSON (`topojson-client`), Natural Earth 50m (`world-atlas`)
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
