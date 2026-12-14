// Single source of truth for multi-trip builds, validation, CLI and Pages checks.
export const SITE_TITLE = 'Travel Planner';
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
    swVersion: 'v5',
    iconVersion: 'canyon',
    headerArt: 'canyon',
    chrome: {
      lightThemeColor: '#142b3d',
      darkThemeColor: '#101923',
      backgroundColor: '#f3f6fa'
    },
    manifest: {
      name: '미국 서부 여행 2027',
      short_name: '서부여행 2027',
      description: '라스베이거스와 로스앤젤레스 여행 일정, 준비물, 경비',
      appleTitle: '서부여행 2027'
    },
    hub: {
      kicker: 'WESTBOUND · 2027',
      title: '미국 서부 여행',
      dates: '2027. 01. 21 - 01. 31',
      route: 'Las Vegas → Los Angeles',
      currency: 'KRW / USD',
      headerGradient: 'linear-gradient(145deg, #10243a 0%, #183a55 58%, #24526c 100%)',
      kickerColor: '#ffb69e',
      accent: '#a93f35',
      onAccent: '#ffffff'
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
    swVersion: 'v1',
    chrome: {
      lightThemeColor: '#133128',
      darkThemeColor: '#0f1a16',
      backgroundColor: '#f4f6f1'
    },
    manifest: {
      name: '발리 여행 2027',
      short_name: '발리여행 2027',
      description: '우붓과 울루와뚜 발리 여행 일정, 준비물, 경비',
      appleTitle: '발리여행 2027'
    },
    hub: {
      kicker: 'BALI · 2027',
      title: '발리 여행',
      dates: '2027. 10. 02 - 10. 07',
      route: 'Ubud → Uluwatu',
      currency: 'KRW / IDR',
      headerGradient: 'linear-gradient(145deg, #133128 0%, #1d4a3c 58%, #2a6350 100%)',
      kickerColor: '#f6b99c',
      accent: '#b2492a',
      onAccent: '#ffffff'
    },
    assets: []
  }
];

export function findTrip(slug = DEFAULT_TRIP_SLUG) {
  const trip = TRIPS.find(item => item.slug === slug);
  if (!trip) throw new Error(`Unknown trip slug: ${slug}`);
  return trip;
}
