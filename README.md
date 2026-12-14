# 데스크탑 대학생활 비서

요정 옷 입은 근육맨이 화면을 날아다녀요. 누르면 **오늘 · 할 일 · 메모** 수첩이 열려요.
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
