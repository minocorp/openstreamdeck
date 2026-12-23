/** Sixty-four keys to fill the largest grid: icon, English name, Korean name. */
export const FILLER: [icon: string, en: string, ko: string][] = (
  [
    "camera,Camera,카메라 note-pencil,Notes,메모 palette,Colors,색상 rocket-launch,Deploy,배포 moon,Sleep,잠자기 download-simple,Downloads,다운로드 heart,Like,좋아요 shuffle,Shuffle,셔플",
    "check-circle,Done,완료 git-branch,Branch,브랜치 git-commit,Commit,커밋 microphone,Mic,마이크 video-camera,Video,비디오 hand-palm,Hand,손들기 keyboard,Keys,키보드 app-window,Window,창",
    "terminal-window,Terminal,터미널 folder,Files,파일 magic-wand,Fix,고치기 shield-check,VPN,VPN device-mobile,Phone,폰 lightbulb,Lights,조명 coffee,Break,휴식 calendar,Today,오늘",
    "envelope,Mail,메일 globe,Browser,브라우저 lock,Lock,잠금 bell,Alerts,알림 bookmark,Saved,저장됨 alarm,Alarm,알람 calculator,Math,계산기 cloud,Backup,백업",
    "compass,Explore,탐색 cube,Build,빌드 flag,Flag,깃발 gift,Wishlist,선물 hammer,Tools,도구 house,Home,홈 image,Photos,사진 key,Password,비밀번호",
    "leaf,Focus,집중 lightning,Boost,부스트 link,Link,링크 map-pin,Map,지도 music-note,Music,음악 paper-plane-tilt,Send,보내기 pencil,Draw,그리기 printer,Print,인쇄",
    "puzzle-piece,Plugins,플러그인 robot,Ask AI,AI scissors,Cut,자르기 shopping-cart,Cart,장바구니 star,Star,별표 sun,Bright,밝게 tag,Tag,태그 trash,Trash,휴지통",
    "trophy,Scores,점수 umbrella,Weather,날씨 wrench,Settings,설정 anchor,Docker,도커 bug,Debug,디버그 car,Commute,출퇴근 database,Data,데이터 eye,Preview,미리보기",
  ].join(" ").match(/[a-z-]+,[^,]+,.+?(?= [a-z-]+,|$)/g) ?? []
).map((entry) => entry.split(",") as [string, string, string]);
