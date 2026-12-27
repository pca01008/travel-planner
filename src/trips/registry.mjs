// Single source of truth for multi-trip builds, validation, CLI and Pages checks.
export const SITE_TITLE = 'Travel Planner';
export const SITE_URL = 'https://pca01008.github.io/travel-planner/';
export const HUB_SHARE = {
  image: 'planner.jpg',
  alt: '협곡과 야자수 풍경을 나란히 담은 Travel Planner 앨범',
  description: '여행별 일정과 준비물, 경비를 확인하고 사진으로 여행 코스를 둘러보세요.'
};
export const DEFAULT_TRIP_SLUG = 'us-west-2027';

export const SHARED_FONT_ASSETS = [
  'PretendardVariable-1.3.9.woff2',
  'OFL-Pretendard.txt'
];

export const ICON_FILES = [
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png'
];

export const TRIPS = [
  {
    slug: 'us-west-2027',
    tripId: 'us-west-2027',
    schemaVersion: 6,
    configEntry: 'trips/us-west-2027/config.js',
    palette: 'styles/palettes/us-west.css',
    swVersion: 'v7',
    iconVersion: 'canyon',
    headerArt: 'canyon',
    share: { image: 'us-west.jpg', alt: '노을이 붉게 물든 미국 서부의 협곡' },
    slides: {
      share: {
        image: 'out-west.jpg',
        alt: '그랜드캐니언 전경을 담은 Out West 표지',
        title: 'Out West · 미국 서부 여행',
        description: '라스베이거스에서 LA까지, 사진으로 보는 여정'
      },
      assets: [],
      thumbnails: ['antelope.webp', 'las-vegas.webp', 'grand-canyon.webp']
    },
    chrome: {
      lightThemeColor: '#142b3d',
      darkThemeColor: '#101923',
      backgroundColor: '#f3f6fa'
    },
    manifest: {
      name: '미국 서부 2027',
      short_name: '미국 서부 2027',
      description: '라스베이거스와 로스앤젤레스 여행 일정, 준비물, 경비',
      appleTitle: '미국 서부 2027'
    },
    assets: [
      'airbnb.webp',
      'canyon-sunset.webp',
      'map-airbnb.9f74cd61fac3.webp',
      'map-alexis-park.bb487c54e63d.webp',
      'map-waldorf-astoria.40158ebf193c.webp'
    ]
  },
  {
    slug: 'bali-2027',
    tripId: 'bali-2027',
    schemaVersion: 7,
    configEntry: 'trips/bali-2027/config.js',
    palette: 'styles/palettes/bali.css',
    swVersion: 'v5',
    iconVersion: 'ubud2',
    headerArt: 'ubud',
    share: { image: 'bali.jpg', alt: '아침 햇살이 비치는 발리 우붓의 계단식 논과 야자수' },
    slides: {
      share: {
        image: 'dear-bali.jpg',
        alt: '발리 해안의 노을을 담은 Dear Bali 표지',
        title: 'Dear Bali · 발리 신혼여행',
        description: '발리의 바다와 노을로 시작하는 신혼여행'
      },
      assets: [],
      thumbnails: ['coast.webp']
    },
    chrome: {
      lightThemeColor: '#133128',
      darkThemeColor: '#0f1a16',
      backgroundColor: '#f4f6f1'
    },
    manifest: {
      name: '발리 신혼여행',
      short_name: '발리 신혼여행',
      description: '발리 신혼여행 일정, 준비물, 경비',
      appleTitle: '발리 신혼여행'
    },
    assets: ['ubud-morning.webp']
  }
];

export function findTrip(slug = DEFAULT_TRIP_SLUG) {
  const trip = TRIPS.find(item => item.slug === slug);
  if (!trip) throw new Error(`Unknown trip slug: ${slug}`);
  return trip;
}
