# 함께 쓰는 것들

| 이름 | 버전 | 라이선스 | 쓰는 곳 |
| --- | --- | --- | --- |
| [Preact](https://preactjs.com) | 11.3.0 | MIT | 화면 (`web/vendor/preact.js`, `web/vendor/hooks.js`) |
| [htm](https://github.com/developit/htm) | 3.1.1 | Apache-2.0 | 화면 (`web/vendor/htm.js`) |
| [IBM Plex Sans KR](https://github.com/IBM/plex) | Fontsource 배포본 | SIL OFL 1.1 | 화면의 글꼴 (`web/fonts`) |
| [Pretendard](https://github.com/orioncactus/pretendard) Bold, ExtraBold, Black | 1.3.9 | SIL OFL 1.1 | 영상의 자막과 제목 (`assets/fonts`) |
| [Black Han Sans](https://github.com/zesstype/Black-Han-Sans), [Do Hyeon](https://fonts.google.com/specimen/Do+Hyeon), [Jua](https://fonts.google.com/specimen/Jua), [Nanum Myeongjo](https://fonts.google.com/specimen/Nanum+Myeongjo) ExtraBold | Google Fonts 배포본 | SIL OFL 1.1 | 영상의 자막과 제목 (`assets/fonts`) |
| [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) (Skia) | 1.2.1 | MIT (Skia는 BSD-3-Clause) | 완성본의 화면을 그린다 (`node_modules`) |
| [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) | 5.3.0 | GPL-3.0-or-later | FFmpeg 실행 파일을 설치할 때 받아 오는 패키지 (`node_modules/ffmpeg-static`) |
| [FFmpeg](https://ffmpeg.org) | 6.1.1 (윈도우 x64, gyan.dev essentials 빌드) | GPL-3.0-or-later | 영상을 풀고 묶고 소리를 섞는다 (`node_modules/ffmpeg-static/ffmpeg.exe`) |
| [onnxruntime-node](https://github.com/microsoft/onnxruntime) | 1.31.1 | MIT | 받아쓰기 모델을 돌리는 실행기 (`node_modules/onnxruntime-node`). 설치 파일에는 윈도우 x64용만 넣습니다 |
| Microsoft Visual C++ 실행 파일 (`msvcp140*.dll`, `vcruntime140*.dll`) | 빌드하는 컴퓨터의 Visual Studio | Visual Studio 재배포 조건 | `onnxruntime.dll`이 여는 파일. 설치 파일에만 들어갑니다 |
| [SenseVoiceSmall](https://huggingface.co/FunAudioLLM/SenseVoiceSmall) (FunAudioLLM, Alibaba), [sherpa-onnx가 ONNX로 바꾼 것](https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17) | 커밋 2365baea | FunASR Model Open Source License 1.1 | 받아쓰기 모델. 설치 파일에 넣지 않고, 처음 쓸 때 Hugging Face에서 받습니다 |
| [Node.js](https://nodejs.org) | 26.15.1 | MIT와 그 밖 | 설치 파일에 함께 들어가는 실행기 (`runtime/node.exe`) |
| [playwright-core](https://github.com/microsoft/playwright) | 1.66.1 | Apache-2.0 | 시험할 때만 쓴다. 설치 파일에는 들어가지 않습니다 |
| 녹음한 효과음: [Pop sounds](https://opengameart.org/content/pop-sounds)(cogitollc), [37 hits/punches](https://opengameart.org/content/37-hitspunches)(Independent.nu), [Door open, door close](https://opengameart.org/content/door-open-door-close)(Iwan Gabovitch), [BOING!](https://opengameart.org/content/boing)(Aeva), [bubbles 'pop'](https://opengameart.org/content/bubbles-pop)(farfadet46), [Various Sound Effects](https://opengameart.org/content/various-sound-effects)(laleksic), [Interface Sounds](https://opengameart.org/content/interface-sounds)(Kenney) | OpenGameArt 배포본 | CC0 | 효과음 가운데 뿅, 문, 때리는 소리, 물건 소리 (`assets/sfx`). 나머지는 계산으로 만든 소리입니다 |
| [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) (Supertone) | 커밋 3cadd1ee | OpenRAIL-M | 연습용 영상(`assets/sample`)의 목소리를 만들 때 썼습니다. 모델은 들어 있지 않습니다. 이 목소리는 기계가 만든 것입니다 |

`hooks.js`는 브라우저에서 바로 불러오려고 `from"preact"`를 `from"./preact.js"`로 바꿨습니다. 나머지는 배포된 파일 그대로입니다.

라이선스 전문은 `web/vendor`, `web/fonts`, `assets/fonts`, 각 패키지 폴더, 설치된 `runtime/LICENSE.txt`에 있습니다.

## FFmpeg

FFmpeg는 youtubeEdit와 따로 도는 프로그램입니다. 그 실행 파일을 고치지 않고 그대로 넣어서, 영상을 다룰 때 다른 프로그램으로 실행합니다.

- 실행 파일은 `ffmpeg-static`이 [b6.1.1 배포](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1)에서 받아 옵니다. 윈도우용은 [gyan.dev](https://www.gyan.dev/ffmpeg/builds/)가 만든 6.1.1 essentials 빌드이고, libx264 같은 GPL 부품이 들어 있어 GPL 버전 3을 따릅니다.
- 라이선스 전문과 빌드에 들어간 부품의 목록은 실행 파일 옆의 `ffmpeg.exe.LICENSE`와 `ffmpeg.exe.README`에 있습니다.
- 소스는 [FFmpeg 저장소의 이 커밋](https://github.com/FFmpeg/FFmpeg/commit/e38092ef93)이고, 함께 묶인 부품의 소스 위치는 `ffmpeg.exe.README`에 적혀 있습니다.
- 다른 FFmpeg을 쓰고 싶으면 환경 변수 `YOUTUBEEDIT_FFMPEG`에 그 실행 파일의 위치를 적습니다.
