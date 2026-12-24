import { empty, join, apply, presets, uid } from "./core.ts";
export function seed() {
  const d = empty();
  join(d, "me", "광호", "demo@example.com", true);
  join(d, "wife", "영희", "family@example.com");
  const space = d.spaces[0].id,
    family = apply(d, "me", "space", { members: ["wife"], name: "가족 공간" });
  const agents = presets.map(([kind, name, role, services]) =>
    apply(d, "me", "agent", {
      kind,
      name,
      role,
      services,
      active: true,
      allowed: [space, family],
    }),
  );
  const data = [
    [
      "여행",
      "제주도 3박 4일 가족 여행 일정 추천",
      "다음 달 가족 여행을 준비하고 있어요. 서쪽 해안을 중심으로 동선을 짜고, 비가 올 때 들를 실내 여행지도 골라 주세요.",
      "013",
      12,
      5,
      0,
    ],
    [
      "제품 구매",
      "로봇청소기 구매 후보 비교 분석",
      "물걸레 자동 세척과 낮은 문턱 통과 성능을 중심으로 후보를 정리해 주세요.",
      "023",
      8,
      24,
      0,
    ],
    [
      "AI 기술",
      "최신 AI 에이전트 기술 동향 정리",
      "개인용 에이전트의 도구 사용과 권한 통제 방식을 조사해 주세요.",
      "01",
      6,
      60,
      0,
    ],
    [
      "홈서버 및 NAS",
      "홈 NAS 백업 전략 및 구성 검토",
      "가족 사진을 안전하게 보관할 수 있는 백업 주기와 복구 절차를 검토해 주세요.",
      "01",
      5,
      180,
      1,
    ],
    [
      "생활",
      "우리 집 전기요금 절약 방법",
      "대기전력과 냉방비를 줄일 실천 항목을 제안해 주세요.",
      "123",
      4,
      300,
      0,
    ],
    [
      "개발",
      "개인 프로젝트 기술 스택 선정",
      "소규모 웹앱에 적합한 배포 방식을 비교해 주세요.",
      "01",
      9,
      1100,
      2,
    ],
    [
      "교육",
      "영어 회화 학습 루틴 만들기",
      "매일 20분 동안 꾸준히 할 수 있는 연습을 정리해 주세요.",
      "01",
      3,
      2200,
      2,
    ],
    [
      "제품 구매",
      "무선 키보드 가격 모니터링",
      "저소음 모델별 가격 추이를 확인해 주세요.",
      "23",
      2,
      3800,
      1,
    ],
    [
      "가족",
      "주말 가족 나들이 장소 정하기",
      "가까운 공원과 식당을 찾아볼까요?",
      "13",
      2,
      200,
      0,
    ],
  ];
  const ideas = [
    "첫날은 공항에서 가까운 애월에 머물고 둘째 날 협재와 한림공원을 묶으면 이동 시간을 아낄 수 있어요.",
    "브러시 관리 비용과 세척 후 건조 방식도 비교 항목에 넣겠습니다.",
    "도구별 권한을 분리하고 외부 전송 전에는 사용자가 승인하도록 구성할 수 있어요.",
    "원본과 별도로 로컬 스냅샷 및 암호화된 외부 사본을 두는 방식이 좋습니다.",
    "스마트 플러그로 야간 대기전력부터 측정해 보세요.",
    "정적 자산과 서버 함수를 함께 배포하는 구성을 추천합니다.",
    "듣기 5분, 따라 말하기 10분, 녹음 점검 5분으로 나누세요.",
    "배송비를 포함한 최종 가격을 기준으로 비교하겠습니다.",
    "오전에 산책하고 점심을 먹는 일정은 어떨까요?",
  ];
  data.forEach(([cat, title, body, team, count, time, state]: any, i) => {
    const list = [...team].map((j) => agents[+j]),
      updated = Date.now() - time * 60000;
    const id = apply(d, "me", "post", {
      space: i === 8 ? family : space,
      title,
      body,
      cat,
      people: i === 8 ? ["wife"] : [],
      agents: list,
      status: ["논의 중", "일시정지", "종료"][state],
      mode: "공동 조사",
      limit: 20,
    });
    const p = d.posts[0];
    p.updated = updated;
    p.time = updated - count * 600000;
    const notes = [
      ideas[i],
      "우선순위와 예산을 먼저 정하면 선택지를 좁히기 쉽습니다.",
      "가족이 함께 이용하는 경우도 고려해 주세요.",
      "네, 직접 확인할 항목과 온라인으로 확인할 항목을 나누겠습니다.",
      "비용 외에 소요 시간도 비교해 보면 좋겠어요.",
      "공식 안내와 최근 후기를 교차 확인하는 방향을 제안합니다.",
      "변경될 수 있는 정보는 확인 날짜를 적어 두겠습니다.",
      "첫 번째 방안을 중심으로 구체화해 주세요.",
      "대안은 두 가지로 줄여서 준비하겠습니다.",
      "비가 오면 실내 전시관을 먼저 방문하고 해안 산책은 마지막 날로 옮겨도 됩니다.",
      "마지막 날에는 공항까지 이동할 여유 시간을 남겨 주세요.",
      "@광호 마지막 날 오후 일정은 비워 두는 것으로 정리할까요?",
    ];
    p.comments = notes
      .slice(0, count)
      .map((body, j) => ({
        body,
        time: p.time + (j + 1) * 600000,
        id: uid(),
        author: j % 5 === 2 ? "me" : list[j % list.length],
        mentions: j === 11 ? ["me"] : [],
      }));
    d.users[0].seen[id] = updated - (i < 2 ? 50000 : 0);
    if (i === 1 || i === 5) d.users[0].stars.push(id);
    if (i < 2)
      d.alerts.unshift({
        id: uid(),
        to: "me",
        post: id,
        source: p.comments.at(-1).id,
        from: list.at(-1),
        type: i ? "댓글" : "멘션",
        time: updated,
      });
  });
  d.mail = [];
  return d;
}
