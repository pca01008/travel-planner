/*
 * 발리 여행 설정 파일
 *
 * Editable trip settings. Initial events are in src/trips/bali-2027/days.js.
 * Schema 7 binds the KRW/IDR currency pair for this trip.
 */
window.TRIP_CONFIG = {
  schemaVersion: 7,
  tripId: 'bali-2027',
  cacheNamespace: 'bali2027',
  locale: 'ko-KR',
  pageTitle: 'BALI 2027 · Ubud & Uluwatu',
  title: '발리 여행',
  kicker: 'BALI · 2027',
  travelDatesLabel: '2027. 10. 02 - 10. 07',
  routeLabel: 'Ubud → Uluwatu',
  tripStart: '2027-10-02T09:00:00+09:00',
  tripEnd: '2027-10-07T22:00:00+09:00',
  progress: {
    before: '인천 출발까지',
    during: '여행 중',
    after: '2027. 10. 07 귀국 완료'
  },
  clocks: {
    home: { label: 'SEOUL', timeZone: 'Asia/Seoul' },
    destination: { label: 'BALI / DENPASAR', timeZone: 'Asia/Makassar' },
    differenceLabel: '발리',
    homeReferenceLabel: '한국'
  },
  exportBaseName: 'Bali_2027',
  editorEmail: 'pca01008@gmail.com',
  supabase: {
    url: 'https://xuzhcogshnjqtunkbsuo.supabase.co',
    publishableKey: 'sb_publishable_sRNvVZicFSgjcDph5KPJBQ_e8i-cxAp',
    mediaBucket: 'trip-media'
  },
  prep: {
    title: 'PREP',
    subtitle: '출발 전 체크리스트',
    heading: 'Departure checklist',
    items: [
      { id: 'bali-check-passport', text: '여권 유효기간(6개월 이상)·항공권 확인' },
      { id: 'bali-check-evoa', text: '인도네시아 도착비자(e-VOA) 및 세관신고(e-CD) 등록' },
      { id: 'bali-check-tourism-levy', text: '발리 관광세(Love Bali) 사전 납부 및 바우처 저장' },
      { id: 'bali-check-grab', text: '그랩(Grab)·고젝(Gojek) 앱 카드 등록 및 테스트' },
      { id: 'bali-check-money', text: '트래블 카드 IDR 충전 및 소액 루피아 현금 준비' },
      { id: 'bali-check-essentials', text: '수영복·선크림·모기기피제·샤워기 필터 준비' }
    ]
  },
  ledger: {
    currencies: { base: 'KRW', quote: 'IDR' },
    defaultExchangeRate: 0.09,
    defaultBudgetKrw: 0,
    categories: [
      { id: 'flight', name: '항공', icon: '✈️' },
      { id: 'hotel', name: '숙박', icon: '🏨' },
      { id: 'food', name: '식비', icon: '🍽️' },
      { id: 'cafe', name: '카페·간식', icon: '☕' },
      { id: 'transport', name: '교통·픽업', icon: '🚗' },
      { id: 'spa', name: '스파·마사지', icon: '💆' },
      { id: 'ticket', name: '투어·티켓', icon: '🎟️' },
      { id: 'shopping', name: '쇼핑', icon: '🛍️' },
      { id: 'misc', name: '기타', icon: '📦', system: true },
      { id: 'deleted', name: '삭제된 카테고리', icon: '🗑️', system: true }
    ]
  },
// @include trips/bali-2027/days.js
};
