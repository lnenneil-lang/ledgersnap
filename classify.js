/* =========================================================================
   프롬프타 택스 — 가맹점 자동 분류 엔진
   국내 카드·은행 내역에 자주 나오는 250여 개 키워드로 카테고리와
   사업경비 가능 여부를 판정합니다. 모든 처리는 브라우저 안에서만 이뤄집니다.
   ========================================================================= */
(function () {
  "use strict";

  /* 색은 보라·형광 계열을 쓰지 않고, 신뢰감 있는 세무·핀테크 톤(오커·스틸·에메랄드·그레이)만
     씁니다. 차트에서 카테고리를 구분하는 용도이며, 브랜드 포인트는 에메랄드 하나입니다. */
  var CATEGORIES = [
    { id: "food",      name: "식비/카페",   color: "#B4741F", expense: "판단필요", note: "사업 관련 식대는 한도·증빙 확인" },
    { id: "transport", name: "교통/주유",   color: "#2E6DA4", expense: "사업경비", note: "업무 이동·차량 유지비" },
    { id: "tech",      name: "통신/구독",   color: "#4C5D73", expense: "사업경비", note: "통신비·AI/SaaS 구독" },
    { id: "office",    name: "사무/비품",   color: "#0B7A57", expense: "사업경비", note: "사무용품·장비" },
    { id: "client",    name: "접대/모임",   color: "#96455B", expense: "판단필요", note: "접대비 한도·적격증빙 확인" },
    { id: "utility",   name: "공과금/세금", color: "#7A8798", expense: "판단필요", note: "월세·세금·보험은 항목별 판단" },
    { id: "shopping",  name: "쇼핑/생활",   color: "#A65B2E", expense: "개인",     note: "개인 사용 성격" },
    { id: "health",    name: "의료/건강",   color: "#A63D3D", expense: "개인",     note: "개인 사용 성격" },
    { id: "edu",       name: "교육/도서",   color: "#2F7D8C", expense: "판단필요", note: "업무 관련 교육만 경비 인정" },
    { id: "cash",      name: "이체/현금",   color: "#9AA7B6", expense: "제외",     note: "자산 이동 — 손익 계산에서 제외" },
    { id: "income",    name: "수입/입금",   color: "#0F8A63", expense: "제외",     note: "입금 거래 — 지출 집계에서 제외" },
    { id: "etc",       name: "기타",        color: "#B3BECB", expense: "판단필요", note: "키워드 미일치 — 직접 확인" }
  ];

  var CAT = {};
  CATEGORIES.forEach(function (c) { CAT[c.id] = c; });

  /* 키워드 규칙.
     문자열이면 해당 카테고리의 기본 경비구분을 따르고,
     { k, exp } 형태면 경비구분을 덮어씁니다. */
  var RULES = {
    food: [
      "스타벅스", "투썸", "투썸플레이스", "이디야", "메가커피", "메가엠지씨", "컴포즈커피", "빽다방",
      "커피", "카페", "베이커리", "파리바게뜨", "뚜레쥬르", "던킨", "크리스피",
      "배달의민족", "배민", "쿠팡이츠", "요기요", "땡겨요",
      "김밥", "김밥천국", "백반", "식당", "한식", "중식", "일식", "양식", "분식", "국밥", "칼국수",
      "냉면", "삼계탕", "찌개", "치킨", "교촌", "비비큐", "bhc", "피자", "도미노",
      "맥도날드", "롯데리아", "버거킹", "서브웨이", "샐러드", "도시락", "한솥", "떡볶이",
      "뷔페", "구내식당", "푸드코트", "스시", "초밥", "돈까스", "우동", "쌀국수"
    ],
    transport: [
      "택시", "카카오t", "카카오택시", "우버", "지하철", "버스", "티머니", "코레일", "srt", "ktx",
      "주유", "주유소", "gs칼텍스", "칼텍스", "sk에너지", "s-oil", "에스오일", "오일뱅크", "셀프주유",
      "하이패스", "통행료", "주차", "파킹", "대리운전", "렌터카", "쏘카", "그린카",
      "자동차정비", "정비소", "타이어", "세차", "검사소"
    ],
    tech: [
      "skt", "sk텔레콤", "kt", "lgu+", "lg유플러스", "유플러스", "알뜰폰", "통신요금", "인터넷요금", "휴대폰",
      "넷플릭스", "netflix", "유튜브", "youtube", "구글", "google", "openai", "chatgpt", "클로드", "claude",
      "anthropic", "커서", "cursor", "notion", "노션", "adobe", "어도비", "canva", "캔바", "figma", "피그마",
      "microsoft", "마이크로소프트", "멜론", "spotify", "왓챠", "티빙", "웨이브", "쿠팡플레이", "디즈니",
      "aws", "아마존웹서비스", "vercel", "github", "깃허브", "slack", "슬랙", "zoom", "줌",
      "dropbox", "드롭박스", "네이버클라우드", "미리캔버스", "브루", "vrew", "elevenlabs", "suno",
      "미드저니", "애플", "앱스토어", "구글플레이", "통신"
    ],
    office: [
      "오피스디포", "알파문구", "문구", "오피스", "프린트", "복사", "인쇄", "토너", "잉크", "사무용품",
      "다나와", "컴퓨존", "아이코다", "모니터", "키보드", "마우스", "노트북", "데스크", "의자", "책상",
      "파일철", "바인더", "명함", "택배", "등기우편", "우체국"
    ],
    client: [
      "회식", "술집", "호프", "이자카야", "삼겹살", "고깃집", "갈비", "노래방", "코인노래방",
      "연회", "접대", "모임", "주류", "와인", "맥주", "소주", "바베큐", "회관", "포차", "pub"
    ],
    utility: [
      "한국전력", "전기요금", "도시가스", "가스요금", "수도요금", "상하수도", "관리비", "아파트관리",
      "국민연금", "건강보험", "4대보험", "국세", "지방세", "세금", "부가세", "재산세", "자동차세",
      "과태료", "범칙금", "등기", "법무사", "세무사", "홈택스", "보험",
      { k: "월세", exp: "사업경비" }, { k: "임대료", exp: "사업경비" }, { k: "세무사", exp: "사업경비" },
      { k: "법무사", exp: "사업경비" }, { k: "세무기장", exp: "사업경비" }
    ],
    shopping: [
      "쿠팡", "네이버쇼핑", "스마트스토어", "11번가", "g마켓", "지마켓", "옥션", "위메프", "티몬",
      "무신사", "올리브영", "다이소", "이마트", "홈플러스", "롯데마트", "코스트코", "하나로마트",
      "편의점", "gs25", "cu", "세븐일레븐", "마트", "생필품", "세탁", "미용실", "헤어", "네일",
      "반려동물", "애견", "펫", "장보기", "쿠팡로켓"
    ],
    health: [
      "병원", "의원", "약국", "치과", "한의원", "클리닉", "건강검진", "필라테스", "헬스", "요가",
      "스포츠", "동물병원", "안경", "치료"
    ],
    edu: [
      "학원", "인강", "클래스101", "클래스101", "탈잉", "밀리의서재", "리디", "교보문고", "예스24", "알라딘",
      "강의", "세미나", "컨퍼런스", "자격증", "도서", "책", "교육", "온라인클래스"
    ],
    cash: [
      "atm", "현금인출", "현금출금", "출금", "이체", "송금", "카드대금", "대출이자", "이자", "상환",
      "자동이체", "계좌이체", "토스송금", "체크카드"
    ],
    income: [
      "급여", "입금", "환급", "매출", "정산", "캐시백", "이자입금", "수익", "환불"
    ]
  };

  /* 자주 쓰는 카드사·은행 이름은 가맹점이 아니라 '금융사' 표기에서 나오므로
     분류 대상에서 제외합니다. */
  var NOISE = /(㈜|\(주\)|주식회사|\s+)/g;

  function normalize(name) {
    return String(name || "")
      .toLowerCase()
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/\(주\)|㈜|주식회사/g, " ")
      .replace(/[^0-9a-z가-힣+&.\- ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /* 미리 평탄화한 규칙 목록 (긴 키워드가 이기도록 정렬, 같은 키워드는 경비구분 지정이 있는 쪽 우선) */
  var FLAT = [];
  var FLAT_INDEX = {};
  Object.keys(RULES).forEach(function (catId) {
    RULES[catId].forEach(function (rule) {
      var kw = typeof rule === "string" ? rule : rule.k;
      var exp = typeof rule === "string" ? null : (rule.exp || null);
      var norm = normalize(kw);
      if (!norm) return;
      var key = catId + "|" + norm;
      if (FLAT_INDEX[key]) {
        if (exp && !FLAT_INDEX[key].exp) FLAT_INDEX[key].exp = exp;
        return;
      }
      var item = { cat: catId, kw: kw, norm: norm, exp: exp };
      FLAT_INDEX[key] = item;
      FLAT.push(item);
    });
  });
  FLAT.sort(function (a, b) { return b.norm.length - a.norm.length; });

  /**
   * 가맹점명 → { category, expense, keyword }
   * @param {string} merchant 가맹점명
   * @param {string} direction "지출" | "입금" | "취소"
   */
  function classify(merchant, direction) {
    var name = normalize(merchant);
    if (!name) {
      return { category: "etc", expense: CAT.etc.expense, keyword: "" };
    }
    if (direction === "입금") {
      // 입금은 수입으로 고정하되, 어떤 키워드로 잡혔는지는 남긴다.
      var hitIncome = match(name);
      return {
        category: "income",
        expense: "제외",
        keyword: hitIncome ? hitIncome.kw : "입금",
        categoryName: CAT.income.name
      };
    }
    var hit = match(name);
    if (!hit) {
      return { category: "etc", expense: CAT.etc.expense, keyword: "" };
    }
    var c = CAT[hit.cat];
    return {
      category: hit.cat,
      expense: hit.exp || c.expense,
      keyword: hit.kw
    };
  }

  function match(name) {
    for (var i = 0; i < FLAT.length; i++) {
      var r = FLAT[i];
      if (!r.norm) continue;
      if (name.indexOf(r.norm) !== -1) return r;
    }
    return null;
  }

  function categoryMeta(id) {
    return CAT[id] || CAT.etc;
  }

  function categoryName(id) {
    return (CAT[id] || CAT.etc).name;
  }

  function allCategories() {
    return CATEGORIES.slice();
  }

  window.LS = window.LS || {};
  window.LS.classify = {
    classify: classify,
    normalize: normalize,
    categories: allCategories,
    meta: categoryMeta,
    name: categoryName,
    ruleCount: FLAT.length
  };
})();
