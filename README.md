# 데스크탑 대학생활 비서

싸가지 없는 K박사가 화면을 날아다녀요. 누르면 **상담(AI 채팅) · 오늘 · 할 일 · 메모** 진료 차트가 열려요.
일정을 안 지키면 화면 한가운데로 날아와서 **"잘못했어 안했어"** 라고 혼내요.

## 실행 방법
1. [Node.js](https://nodejs.org) (LTS)를 설치해요.
2. 이 폴더에서 터미널(명령 프롬프트)을 열고:
   ```bash
   npm install
   npm start
   ```

## 사용법
| 동작 | 하는 일 |
|---|---|
| 클릭 | 수첩 열기/닫기 (Esc로도 닫힘) |
| 드래그 | 원하는 위치로 옮기기 (20초 동안 그 자리에 있음) |
| 우클릭 | 메뉴: 날아다니기 켜고 끄기, 시작 시 자동 실행, 백업 폴더, 종료 |

- 할 일: 입력 후 Enter. 옆 시계칸에 시간을 넣으면 마감이 생겨요 (이미 지난 시간이면 내일로).
- 마감 지난 할 일이 있으면: 화면 가운데로 날아와 화내며 "잘못했어 안했어" + 알림. 안 하면 15분마다 다시 와요. 다 하면 표정이 풀려요.
- 메모: 자동 저장, 색깔 랜덤
- 가끔 말풍선으로 말을 걸어요 (90초마다)

데이터 저장 위치: Windows `%APPDATA%\fairy-assistant\fairy-data.json`,
macOS `~/Library/Application Support/fairy-assistant/`, Linux `~/.config/fairy-assistant/`

## 실행 파일로 만들기 (선택)
```bash
npm run dist
```
`dist/` 폴더에 Windows는 portable `.exe`, macOS는 `.dmg`가 생겨요 (각 OS에서 실행).

## 자동 업데이트
앱은 켤 때와 3시간마다 이 저장소의 `update.json`을 확인해서, 버전이 올라가 있으면 `src/` 화면 파일을 받아 적용해요.

화면 업데이트 올리는 법:
1. `src/` 수정
2. `node scripts/release-ui.js "바뀐 내용"` (update.json 버전 +1, 파일 목록 갱신)
3. 커밋하고 `main`에 push

`main.js`·`preload.js`·`updater.js`를 바꾸는 경우엔 `updater.js`의 `SHELL_VERSION`과 `update.json`의 `minShell`을 같이 올리고 앱을 새로 빌드해야 해요.

## 상담 탭 (K박사와 대화)

맥에 설치된 **Claude Code**를 통해 내 Claude 구독(Pro/Max)으로 대답해요. API 키는 필요 없어요.

1. 터미널에서 Claude Code 설치: `curl -fsSL https://claude.ai/install.sh | bash`
2. 터미널에서 `claude`를 한 번 실행해서 Claude 계정으로 로그인
3. K박사 상담 탭에서 말 걸기

대화는 Claude Code가 맥에 저장하고, 상담 기록은 앱 안에만 있어요.
