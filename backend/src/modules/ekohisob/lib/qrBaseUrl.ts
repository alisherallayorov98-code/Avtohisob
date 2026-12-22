// QR kod ochiq tekshiruv sahifasiga BRAUZERDA olib borishi kerak. Android ilova (TWA) va o'rnatilgan
// PWA "avtohisob.uz" dagi barcha havolalarni o'ziga oladi (va login so'raydi), "www." esa ularga kirmaydi.
export function qrBaseUrl(configured?: string | null): string {
  const base = (configured || 'https://avtohisob.uz').replace(/\/+$/, '')
  return base.replace(/^https:\/\/avtohisob\.uz(?=$|\/|:)/i, 'https://www.avtohisob.uz')
}
