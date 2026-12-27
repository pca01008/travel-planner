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
    swVersion: 'v7',
    iconVersion: 'canyon',
    headerArt: 'canyon',
    slides: {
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
    slides: {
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
