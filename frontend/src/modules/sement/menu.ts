// Sementchi menyusi: guruhlar bo'yicha. Rollar eski FULL_MENU bilan bir xil.
export type MenuItem = { path: string; latn: string; cyrl: string; roles: string[] }
export type MenuGroup = { key: string; latn: string; cyrl: string; items: MenuItem[] }

const A = 'admin'
const S = 'sotuvchi'
const O = 'omborchi'

export const MENU_GROUPS: MenuGroup[] = [
  {
    key: 'savdo', latn: 'Savdo', cyrl: 'Савдо', items: [
      { path: '/kassir', latn: 'Kassir', cyrl: 'Кассир', roles: [A, S, 'kassir'] },
      { path: '/distribution', latn: 'Yuk taqsimlash', cyrl: 'Юк тақсимлаш', roles: [A, S, O] },
      { path: '/tiketlar', latn: 'Tiketlar', cyrl: 'Тикетлар', roles: [A, S] },
    ],
  },
  {
    key: 'sement', latn: 'Sement', cyrl: 'Цемент', items: [
      { path: '/recv_tons', latn: 'Olingan tonna', cyrl: 'Олинган тонна', roles: [A, O] },
      { path: '/birja', latn: 'Birja (tiketlar)', cyrl: 'Биржа (тикетлар)', roles: [A, O] },
      { path: '/gen_info', latn: "Umumiy ma'lumot", cyrl: 'Умумий маълумот', roles: [A, S, O] },
      { path: '/day_balance', latn: "Sana bo'yicha qoldiq", cyrl: 'Сана бўйича қолдиқ', roles: [A, S] },
    ],
  },
  {
    key: 'mijozlar', latn: 'Mijozlar', cyrl: 'Мижозлар', items: [
      { path: '/customers', latn: 'Mijozlar bazasi', cyrl: 'Мижозлар базаси', roles: [A, S] },
      { path: '/debts', latn: 'Qarzlar', cyrl: 'Қарзлар', roles: [A, S] },
      { path: '/advances', latn: 'Avanslar', cyrl: 'Аванслар', roles: [A, S] },
      { path: '/monitoring', latn: 'Mijoz nazorati', cyrl: 'Мижоз назорати', roles: [A, S] },
      { path: '/map', latn: 'Xarita', cyrl: 'Харита', roles: [A, S, O] },
    ],
  },
  {
    key: 'pul', latn: 'Pul', cyrl: 'Пул', items: [
      { path: '/income_bank', latn: 'Kirim/Chiqim (Bank)', cyrl: 'Кирим/Чиқим (Банк)', roles: [A, S] },
      { path: '/income_click', latn: 'Kirim/Chiqim (Click)', cyrl: 'Кирим/Чиқим (Клик)', roles: [A, S] },
    ],
  },
  {
    key: 'xodimlar', latn: 'Xodimlar', cyrl: 'Ходимлар', items: [
      { path: '/drivers', latn: 'Haydovchilar', cyrl: 'Ҳайдовчилар', roles: [A] },
      { path: '/worker_salary', latn: 'Ishchilar oyligi', cyrl: 'Ишчилар ойлиги', roles: [A] },
    ],
  },
  {
    key: 'nazorat', latn: 'Nazorat', cyrl: 'Назорат', items: [
      { path: '/reports', latn: 'Hisobotlar', cyrl: 'Ҳисоботлар', roles: [A] },
      { path: '/audit', latn: 'Nazorat (Audit)', cyrl: 'Назорат (Аудит)', roles: [A] },
      { path: '/tekshiruv', latn: 'Tekshiruv', cyrl: 'Текширув', roles: [A] },
    ],
  },
]

export const HOME_ITEM: MenuItem = { path: '/', latn: 'Bosh sahifa', cyrl: 'Бош саҳифа', roles: [A, S, O] }
export const SETTINGS_ITEM: MenuItem = { path: '/settings', latn: 'Sozlamalar', cyrl: 'Созламалар', roles: [A] }

// Sarlavha uchun: yo'l bo'yicha nom
export function titleFor(pathname: string, lang: 'latn' | 'cyrl'): string {
  const all = [HOME_ITEM, SETTINGS_ITEM, ...MENU_GROUPS.flatMap(g => g.items)]
  const hit = all.find(i => i.path === pathname)
  return hit ? hit[lang] : ''
}
