// The words and keys of every frame, in both languages. Colors are the site's (apps/site/src/colors.ts).
export const C = { red: "#C35047", orange: "#B95B09", mustard: "#956F03", green: "#178739", teal: "#158283", blue: "#2E75CB", purple: "#8861C4", pink: "#B95087", brand: "#1E6EF4", ink: "#171719", black: "#000000" };

const names = {
  en: { reply: "Reply", undo: "Undo", shot: "Screenshot", notes: "Notes", colors: "Colors", deploy: "Deploy", prev: "Previous", play: "Play", next: "Next", mute: "Mute", in: "Zoom in", out: "Zoom out", lights: "Lights", close: "Close", get: "Download", quieter: "Quieter", louder: "Louder", comment: "Comment", test: "New test", run: "Run tests", commit: "Commit", mic: "Mic", cam: "Camera", hand: "Hand", share: "Share", way: "On my way", leave: "Leave", coffee: "Coffee" },
  ko: { reply: "답장", undo: "실행 취소", shot: "스크린샷", notes: "메모", colors: "색상", deploy: "배포", prev: "이전", play: "재생", next: "다음", mute: "음소거", in: "확대", out: "축소", lights: "조명", close: "닫기", get: "다운로드", quieter: "작게", louder: "크게", comment: "주석", test: "새 테스트", run: "테스트", commit: "커밋", mic: "마이크", cam: "카메라", hand: "손들기", share: "공유", way: "가는 중", leave: "나가기", coffee: "커피" },
};
const key = (name, icon, color, more) => ({ name, icon, color, ...more });
const home = [
  key("reply", "chat-circle-text", C.pink), key("undo", "arrow-u-up-left"), key("shot", "camera"), key("notes", "note-pencil", C.mustard), key("colors", "", "", { nest: [C.red, C.orange, C.mustard, C.green] }),
  key("deploy", "rocket-launch", C.red), key("prev", "skip-back"), key("play", "play-pause", C.brand), key("next", "skip-forward"), key("mute", "speaker-slash"),
  key("in", "magnifying-glass-plus"), key("out", "magnifying-glass-minus"), key("lights", "lightbulb"), key("close", "x-square"), key("get", "download-simple", C.green),
];
const many = "heart star flag sun cloud bell lock globe key leaf gift cube flask bug robot trophy camera scissors wrench hammer anchor compass umbrella calendar envelope bookmark alarm calculator image link pencil printer trash tag car database eye user house lightning moon shuffle folder coffee".split(" ");
const hues = [C.brand, "", C.pink, "", C.mustard, "", "", C.red, "", C.green, C.purple, "", C.orange];

/** A deck is what the phone shows. `down` is the key being pressed. */
export const DECKS = {
  one: { cols: 1, rows: 1, keys: [key("play", "play-pause", C.brand)] },
  home: { cols: 5, rows: 3, keys: home, down: 7 },
  reply: { cols: 5, rows: 3, keys: home, down: 0 },
  deploy: { cols: 5, rows: 3, keys: home.map((k) => (k.name === "deploy" ? { ...k, ok: true } : k)) },
  shot: { cols: 5, rows: 3, keys: home, down: 2 },
  undo: { cols: 5, rows: 3, keys: home, down: 1 },
  music: { cols: 3, rows: 2, down: 1, keys: [key("prev", "skip-back"), key("play", "play-pause", C.brand), key("next", "skip-forward"), key("quieter", "speaker-low"), key("mute", "speaker-slash"), key("louder", "speaker-high")] },
  code: { cols: 3, rows: 2, down: 2, keys: [key("comment", "text-align-left"), key("test", "magic-wand", C.purple), key("run", "check-circle", C.green), key("commit", "git-commit", C.blue), key("play", "play-pause", C.brand), key("mute", "speaker-slash")] },
  call: { cols: 3, rows: 2, down: 0, keys: [key("mic", "microphone", C.brand), key("cam", "video-camera"), key("hand", "hand-palm", C.mustard), key("share", "monitor-arrow-up", C.green), key("way", "chat-text"), key("leave", "phone-disconnect", C.red)] },
  grid: { cols: 8, rows: 8, tablet: true, keys: Array.from({ length: 64 }, (_, i) => key("", many[i % many.length], hues[(i * 5 + (i >> 3)) % hues.length])) },
  make: { cols: 3, rows: 2, keys: [key("shot", "camera", C.blue), key("notes", "note-pencil", C.mustard), key("way", "chat-text", C.pink), key("coffee", "coffee", C.orange), key("deploy", "rocket-launch", C.red), key("play", "play-pause", C.purple)] },
  wall: { cols: 5, rows: 3, down: 7, keys: home.map((k, i) => ({ ...k, color: k.color || [0, C.teal, C.purple, 0, C.ink, 0, C.orange, 0, C.teal, C.purple, C.mustard, C.pink, C.orange, C.red][i] })) },
  tall: { cols: 3, rows: 5, tall: true, down: 0, keys: home },
};
export const label = (locale, name) => names[locale][name] ?? "";
