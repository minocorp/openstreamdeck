import type { Button } from "./generated/Button";

// Korean words people put on keys, and the Phosphor icons that fit them.
const WORDS: Record<string, string> = {
  "빌드": "hammer wrench",
  "실행": "play rocket-launch",
  "테스트": "flask test-tube",
  "배포": "rocket-launch rocket cloud-arrow-up",
  "정리": "broom sparkle",
  "청소": "broom",
  "문서": "book-open file-text article",
  "책": "book books",
  "이슈": "bug warning-circle",
  "버그": "bug",
  "메일": "envelope envelope-simple",
  "이메일": "envelope",
  "캡처": "camera selection crop",
  "스크린샷": "camera selection",
  "음악": "music-notes music-note",
  "노래": "music-notes",
  "볼륨": "speaker-high speaker-low",
  "소리": "speaker-high",
  "음소거": "speaker-slash",
  "설정": "gear gear-six sliders",
  "검색": "magnifying-glass",
  "터미널": "terminal-window terminal",
  "폴더": "folder folder-open",
  "파일": "file file-text",
  "저장": "floppy-disk",
  "복사": "copy",
  "붙여넣기": "clipboard",
  "삭제": "trash",
  "지우기": "trash eraser",
  "잠금": "lock lock-key",
  "잠그기": "lock",
  "홈": "house",
  "집": "house",
  "메모": "note note-pencil",
  "노트": "notebook note",
  "캘린더": "calendar",
  "일정": "calendar calendar-check",
  "달력": "calendar",
  "시계": "clock",
  "시간": "clock",
  "타이머": "timer hourglass",
  "알람": "alarm",
  "사진": "image camera",
  "이미지": "image",
  "카메라": "camera",
  "비디오": "video-camera",
  "영상": "video-camera film-strip",
  "마이크": "microphone microphone-slash",
  "회의": "video-conference users",
  "미팅": "video-conference users",
  "채팅": "chat-circle chats",
  "메시지": "chat-text chat-circle",
  "전화": "phone",
  "웹": "globe browser",
  "브라우저": "browser globe",
  "인터넷": "globe",
  "코드": "code code-block brackets-curly",
  "깃": "git-branch git-commit",
  "커밋": "git-commit",
  "머지": "git-merge",
  "병합": "git-merge",
  "브랜치": "git-branch",
  "풀": "git-pull-request download-simple",
  "푸시": "upload-simple cloud-arrow-up",
  "다운로드": "download-simple",
  "업로드": "upload-simple",
  "새로고침": "arrow-clockwise arrows-clockwise",
  "되돌리기": "arrow-counter-clockwise",
  "시뮬레이터": "device-mobile",
  "폰": "device-mobile phone",
  "아이폰": "device-mobile",
  "컴퓨터": "desktop monitor",
  "모니터": "monitor",
  "노트북": "laptop",
  "와이파이": "wifi-high",
  "블루투스": "bluetooth",
  "밝기": "sun sun-dim",
  "다크": "moon",
  "어둡게": "moon",
  "잠자기": "moon moon-stars",
  "전원": "power",
  "재생": "play play-pause",
  "일시정지": "pause play-pause",
  "정지": "stop",
  "다음": "skip-forward",
  "이전": "skip-back",
  "녹화": "record",
  "녹음": "microphone record",
  "방송": "broadcast",
  "스트림": "broadcast",
  "좋아요": "thumbs-up heart",
  "하트": "heart",
  "별": "star",
  "즐겨찾기": "star bookmark",
  "번역": "translate",
  "계산기": "calculator",
  "계산": "calculator",
  "지도": "map-trifold",
  "쇼핑": "shopping-cart",
  "커피": "coffee",
  "게임": "game-controller",
  "알림": "bell",
  "사람": "user users",
  "친구": "users",
  "차트": "chart-bar chart-line",
  "통계": "chart-bar",
  "데이터": "database",
  "데이터베이스": "database",
  "클라우드": "cloud",
  "서버": "hard-drive cloud",
  "프린트": "printer",
  "인쇄": "printer",
  "헤드폰": "headphones",
  "창": "app-window",
  "앱": "app-window",
  "목록": "list list-bullets",
  "확인": "check",
  "닫기": "x",
  "추가": "plus",
  "링크": "link",
  "아이디어": "lightbulb",
  "불": "fire lightbulb",
  "깃발": "flag",
  "태그": "tag",
  "북마크": "bookmark",
  "첨부": "paperclip",
  "도움말": "question",
  "정보": "info",
  "경고": "warning",
  "돈": "money",
  "결제": "credit-card",
  "카드": "credit-card",
  "지갑": "wallet",
  "은행": "bank",
  "뉴스": "newspaper",
  "학교": "graduation-cap",
  "공부": "graduation-cap book",
  "회사": "buildings briefcase",
  "업무": "briefcase",
  "출근": "briefcase",
  "로그아웃": "sign-out",
  "로그인": "sign-in",
  "도구": "wrench toolbox",
  "로봇": "robot",
  "에이전트": "robot sparkle",
  ai: "sparkle robot",
  "마법": "magic-wand sparkle",
  "단축키": "keyboard command",
  "키보드": "keyboard",
  "입력": "text-t keyboard",
  "텍스트": "text-t",
  "글자": "text-aa text-t",
  "펜": "pen pen-nib",
  "그리기": "paint-brush pencil-simple",
  "수정": "pencil-simple",
  "편집": "pencil-simple",
  "자르기": "scissors crop",
  "레이아웃": "layout squares-four",
  "화면": "monitor frame-corners",
  "전체화면": "corners-out arrows-out",
  "분할": "square-split-horizontal columns",
  "보기": "eye",
  "숨기기": "eye-slash",
  "단축어": "lightning",
  "자동화": "lightning robot",
  "인스타": "instagram-logo",
  "유튜브": "youtube-logo",
  "슬랙": "slack-logo",
  "디스코드": "discord-logo",
  "피그마": "figma-logo",
  "깃허브": "github-logo",
  "노션": "notion-logo",
  "스포티파이": "spotify-logo",
  "트위치": "twitch-logo",
  "구글": "google-logo",
  "애플": "apple-logo",
  "왓츠앱": "whatsapp-logo",
  "텔레그램": "telegram-logo",
  "엑스": "x-logo",
  "트위터": "x-logo",
  "링크드인": "linkedin-logo",
  "피자": "pizza",
  "맥주": "beer-stein",
  "택배": "package",
  "상자": "package archive",
  "보관": "archive",
  "퍼즐": "puzzle-piece",
  "플러그인": "puzzle-piece",
};

const BY_ACTION: Record<string, string> = {
  hotkey: "keyboard command",
  url: "globe link browser",
  app: "app-window",
  file: "file folder-open",
  text: "text-t chat-text",
  shell: "terminal-window terminal code",
  macos_shortcut: "lightning magic-wand",
  folder: "folder folders",
  play_pause: "play-pause",
  previous_track: "skip-back",
  next_track: "skip-forward",
  volume_down: "speaker-low",
  volume_up: "speaker-high",
  mute: "speaker-slash",
};

const LIMIT = 14;

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? [];
}

function fromKorean(text: string): string[] {
  const lower = text.toLowerCase();
  return Object.entries(WORDS).flatMap(([word, icons]) => (lower.includes(word) ? icons.split(" ") : []));
}

function fromEnglish(word: string, names: string[]): string[] {
  const exact = names.filter((name) => name === word || name === word + "-logo" || name.split("-").includes(word));
  return exact.length > 0 ? exact : names.filter((name) => name.startsWith(word));
}

function actionKey(button: Button): string | undefined {
  if (button.folder) return "folder";
  const action = button.action;
  if (!action) return undefined;
  if (action.type === "media") return action.key;
  if (action.type === "open") return action.target.includes("://") ? "url" : action.target.endsWith(".app") ? "app" : "file";
  return action.type;
}

// Icons worth showing first for this key: from its name, then from what it does.
export function suggestIcons(button: Button, all: string[]): string[] {
  const known = new Set(all);
  const picked = [
    ...fromKorean(button.title),
    ...words(button.title).flatMap((word) => fromEnglish(word, all).slice(0, 4)),
    ...(BY_ACTION[actionKey(button) ?? ""]?.split(" ") ?? []),
  ];
  return [...new Set(picked)].filter((name) => known.has(name)).slice(0, LIMIT);
}

// Finds icons by English name or by the Korean words above.
export function searchIcons(query: string, all: string[]): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return all;
  const known = new Set(all);
  const korean = Object.entries(WORDS).flatMap(([word, icons]) => (word.includes(needle) || needle.includes(word) ? icons.split(" ") : []));
  const english = needle.replaceAll(" ", "-");
  const named = all.filter((name) => name.includes(english));
  named.sort((a, b) => Number(!a.startsWith(english)) - Number(!b.startsWith(english)) || a.localeCompare(b));
  return [...new Set([...korean.filter((name) => known.has(name)), ...named])];
}
