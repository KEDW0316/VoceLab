# VoceLab — 보컬 셀프 피드백 스튜디오 설계서

목소리는 단일 숫자로 평가할 수 없다. 보컬 실력이 실제로 향상되는 핵심 루프는 **짧게 발성해 녹음하고 → 멈추는 즉시 내 귀로 들어보고 → 방금 감각을 점검해 바로 다시 불러보는 것**이다. VoceLab은 이 셀프 피드백 루프를 가장 빠르고 쾌적하게 만드는 데 집중한 데스크톱 앱이다.

## 1. 핵심 설계 원칙

1. **즉각적인 녹음 → 청취 루프**: 오디오 인터페이스로 녹음하고 멈추는 즉시(분석 대기 없이) 재생되어야 하며, `Space` 키 하나로 끊김 없이 반복 연습할 수 있어야 한다.
2. **연습 현실에 맞춘 테이크 관리**: 발성 연습 중 녹음하는 수십 개의 짧은 테이크 중 실제로 영구 보관할 만한 것은 극소수다. 기본 녹음은 디스크를 더럽히지 않는 **메모리 내 임시 테이크(최근 5개 비교용)** 로 유지하고, 사용자가 선택한 테이크만 이름과 ★ 즐겨찾기를 붙여 로컬 보관함에 저장한다.
3. **실전적인 청취 도구**: 재생 볼륨(`0~200%`), 작은 발성용 자동 음량 보정(Auto-Level), 음정이 변하지 않는 느린 재생(`0.75×` / `0.5×`), 파형 드래그 구간 반복(A–B Loop), 가이드 톤 개별 볼륨을 제공한다.
4. **업계 표준 수준의 시각 피드백**: 거친 막대 그래프 대신 프로 오디오 EQ/RTA 플러그인(FabFilter Pro-Q, Voxengo SPAN 등) 스타일의 **고해상도 연속 스펙트럼 곡선 + Peak Hold + 스펙트럼 틸트 + 주파수/음이름 크로스헤어**와 **실시간 음정(한국식 옥타브/과학적 표기)** 을 제공한다.

## 2. 기술 스택

| 영역 | 선택 | 근거 |
|---|---|---|
| 언어 | Python 3.11+ | 신호 처리 및 오디오 I/O 생태계 |
| 오디오 I/O | `sounddevice` (PortAudio) | 오디오 인터페이스 저지연 녹음/재생, 실시간 볼륨·구간반복 콜백 제어 |
| 신호 처리 / 피치 | `numpy`, `scipy`, `parselmouth` | 8192 FFT 고해상도 스펙트럼, WSOLA 타임스트레치, 옥타브 오류에 강한 Praat 피치 |
| UI | `pywebview` + React/TypeScript | 고프레임레이트 Canvas RTA/파형 렌더링, 한/영 다국어 |
| 패키징 | `PyInstaller` + Inno Setup / hdiutil | Windows `.exe` 설치 프로그램 · macOS `.dmg` |

## 3. 아키텍처

```
src/vocelab/
  audio/        # 오디오 인터페이스 I/O (sounddevice)
    devices.py    # 입출력 장치 열거/선택
    engine.py     # 녹음·재생·실시간 볼륨·A-B 구간반복·모니터 엔진 (UI 비의존)
  dsp.py        # 고해상도 로그 스펙트럼, WSOLA 속도 변환, 파형 엔벨로프
  scales.py     # 보컬 워밍업 스케일 17종
  synth.py      # 가이드 톤 합성 및 음이름/옥타브 변환
  sessions.py   # 선택 저장된 보관함 테이크(이름·즐겨찾기·오디오) 영속 관리
  analysis/     # 보조 음향 분석 (백엔드 모듈 유지)
  webapp.py     # pywebview 진입점 + 임시 테이크 링버퍼 & JS Api 노출
frontend/       # React + TypeScript + Tailwind 웹 UI (한/영 i18n)
  src/
    components/ # Waveform(A-B 루프), SpectrumView(프로 RTA), Transport(볼륨/배속), SessionBar(보관함/임시테이크) 등
    lib/        # api 브리지, i18n, mock
```
