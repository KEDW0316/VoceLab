<div align="center">

<img src="branding/VoceLab-1024.png" alt="VoceLab" width="116" />

# VoceLab

**짧게 부르고, 멈추는 즉시 들어보고, 내 귀로 직접 피드백하는 보컬 연습 스튜디오.**

숫자 점수가 아니라 **내 귀와 감각**을 맞추기 위한 데스크톱 보컬 트레이닝 앱입니다. 오디오 인터페이스로 깔끔하게 녹음하고, 멈추자마자 볼륨·구간반복·배속 조절로 바로 들어보며, 업계 표준 RTA 스펙트럼으로 배음과 공명을 확인하세요. 흘려보낼 연습은 메모리에만 두고, 정말 남겨둘 테이크만 이름 붙여 즐겨찾기할 수 있습니다.

[English](README.md) · [**한국어**](README.ko.md)

[![Release](https://img.shields.io/github/v/release/kedw0316/vocelab?include_prereleases&sort=semver&label=download&color=14b8a6)](https://github.com/kedw0316/vocelab/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-2dd4bf)](https://github.com/kedw0316/vocelab/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Website](https://img.shields.io/badge/website-kedw0316.github.io%2FVoceLab-6b7280)](https://kedw0316.github.io/VoceLab/)

<img src="docs/img/screenshot-ko.png" alt="VoceLab 화면" width="840" />

</div>

---

## 왜 VoceLab인가 — 핵심 루프

목소리는 숫자 하나로 점수를 매길 수 없습니다. 발성이 느는 순간은 짧은 스케일이나 한 소절을 부르고, **실제로 밖으로 나온 내 소리를 즉시 귀로 확인**한 뒤, 몸 안의 감각과 맞춰보며 바로 다시 불러볼 때입니다:

> ### 🎙 짧게 녹음 → ▶️ 멈추자마자 재생 → 👂 내 귀로 확인 → 🎚 감각 교정 → 🔁 바로 재시도

`Space`를 눌러 부르고 다시 `Space`를 누르면 **멈추는 즉시 방금 테이크가 재생**됩니다. 발성 연습 중 수십 번 부르고 흘려보내는 테이크가 디스크에 쓰레기처럼 쌓이지 않도록 **임시 테이크(메모리)** 로만 가볍게 유지하고, 직전 테이크와 방금 테이크를 원클릭으로 비교해 들어볼 수 있습니다. 정말 감각이 좋았던 테이크만 이름을 적어 **보관함에 저장하거나 ★ 즐겨찾기**로 남겨두세요.

## 주요 기능

- 🎙 **녹음 → 즉시 재생 셀프 피드백** — 녹음을 멈추면 자동으로 바로 재생(1회 재생 또는 무한 반복 선택)됩니다. 재생 중에도 `Space`만 누르면 즉시 다음 녹음으로 넘어갑니다.
- 🎚 **세밀한 볼륨 & 음정 유지 배속 재생** — 재생 볼륨(`0~200%`), 작은 발성도 잘 들리게 해주는 **자동 음량 보정**, 음정이 낮아지지 않는 **느린 재생(`0.75×` / `0.5×`)**, 스케일 가이드 톤 전용 볼륨을 지원합니다.
- ✂️ **파형 클릭 시킹 & 드래그 구간 반복(A–B)** — 파형을 클릭해 원하는 위치부터 듣거나, 고음/브릿지 구간만 드래그해서 그 구간만 집중 반복해 들을 수 있습니다.
- 🗂 **임시 테이크 비교 & 깔끔한 보관함** — 연습 중 녹음이 자동 저장되어 목록을 어지럽히지 않습니다. 최근 임시 테이크(최대 5개)를 바로 비교해 듣고, 남길 만한 테이크만 **이름 지정 · 인라인 이름 수정 · ★ 즐겨찾기**로 깔끔하게 관리합니다.
- 📈 **프로 오디오급 RTA 스펙트럼 분석기** — 단순 막대 그래프가 아닌 고해상도 연속 스펙트럼 곡선(8192 FFT 기반), **Peak Hold(피크 잔상)**, **스펙트럼 틸트(`Flat` / `+3` / `+4.5 dB/oct`)**, 마우스 호버 **주파수·음이름·dB 크로스헤어**를 제공합니다.
- 🎵 **실시간 음정 튜너** — 한국 보컬 옥타브 표기(`2옥 라`)와 과학적 표기(`A4`) 지원, 센트 편차 실시간 표시.
- 🎹 **스케일 연습** — 워밍업 스케일 17종 + 반음 키 조절(`[`, `]`) + 가이드 톤 볼륨 조절.
- 🔒 **한국어 / English & 100% 로컬 동작** — 모든 오디오는 내 PC 안에서만 처리됩니다.

## 다운로드

[**Releases**](https://github.com/kedw0316/vocelab/releases/latest) 페이지에서 최신 설치 파일을 받으세요:

- **Windows** — `VoceLab-Setup.exe` → 실행하면 설치됩니다.
- **macOS** — `VoceLab.dmg` → 열어서 VoceLab을 Applications로 드래그하세요.

> macOS 빌드는 코드 서명이 없어 처음 열 때 차단될 수 있습니다. 앱을 **우클릭 → 열기**로 한 번 실행하면 그 다음부터는 정상적으로 열립니다.

## 소스에서 실행

사전 준비: **Python 3.11+**, **Node 18+**.

```bash
# 1) 웹 UI 빌드 (프론트엔드 변경 시마다)
cd frontend && npm install && npm run build && cd ..

# 2) 백엔드 설치 후 실행
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\Activate.ps1
pip install -e .
python -m vocelab
```

프론트엔드 단독 개발: `cd frontend && npm run dev` (백엔드 없으면 목 데이터로 동작).
디버그(개발자도구): `VOCELAB_DEBUG=1 python -m vocelab`.

```bash
# 테스트 (오디오 하드웨어 불필요)
pip install pytest && PYTHONPATH=src pytest
```

## 아키텍처

- **백엔드(Python)** — 오디오 I/O(`sounddevice` / PortAudio), 고해상도 FFT·음정 유지 타임스트레치(`numpy` / `scipy`), 피치 검출(`praat-parselmouth`). UI 비의존 설계로 하드웨어 없이 단위 테스트 가능.
- **프론트엔드(웹)** — React + TypeScript + Tailwind. `pywebview` 네이티브 창 위에서 `window.pywebview.api`로 통신.

```
src/vocelab/   # Python: audio / dsp / scales / synth / sessions / analysis / webapp
frontend/      # React 웹 UI (Vite), 한/영 i18n
packaging/     # PyInstaller(.spec) + Inno Setup(.iss) 설치파일
site/          # 랜딩 페이지(GitHub Pages)
docs/          # 발성 연습 · 참고 문헌 정리
```

## 후원

VoceLab이 연습에 도움이 됐다면 [**Ko‑fi에서 커피 한 잔 ☕**](https://ko-fi.com/pongtuna) 사주셔도 좋아요.

## 라이선스

[MIT](./LICENSE)
