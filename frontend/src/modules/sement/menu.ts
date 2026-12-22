// Sementchi menyusi: guruhlar bo'yicha. `hint` — sahifa tepasida turadigan bir qatorli oddiy izoh.
export type MenuItem = { path: string; latn: string; cyrl: string; roles: string[]; hint?: [string, string] }
export type MenuGroup = { key: string; latn: string; cyrl: string; items: MenuItem[] }

const A = 'admin'
const S = 'sotuvchi'
const O = 'omborchi'

export const MENU_GROUPS: MenuGroup[] = [
  {
    key: 'savdo', latn: 'Savdo', cyrl: 'Савдо', items: [
      { path: '/kassir', latn: 'Kassir', cyrl: 'Кассир', roles: [A, S, 'kassir'], hint: ["Pul oldingiz yoki berdingiz — shu yerga yozing. Kilolab sotish ham shu yerda.", 'Пул олдингиз ёки бердингиз — шу ерга ёзинг. Килолаб сотиш ҳам шу ерда.'] },
      { path: '/distribution', latn: 'Yuk taqsimlash', cyrl: 'Юк тақсимлаш', roles: [A, S, O], hint: ["Tonnalab sotish: mijozni tanlang, tonnani yozing. Pul yoki qarz o'zi yoziladi.", 'Тонналаб сотиш: мижозни танланг, тоннани ёзинг. Пул ёки қарз ўзи ёзилади.'] },
      { path: '/tiketlar', latn: 'Tiketlar', cyrl: 'Тикетлар', roles: [A, S], hint: ['Har tiketdan qancha sement ketdi, qancha qoldi.', 'Ҳар тикетдан қанча цемент кетди, қанча қолди.'] },
    ],
  },
  {
    key: 'sement', latn: 'Sement', cyrl: 'Цемент', items: [
      { path: '/recv_tons', latn: 'Olingan tonna', cyrl: 'Олинган тонна', roles: [A, O], hint: ['Zavoddan kelgan har bir mashina shu yerga yoziladi.', 'Заводдан келган ҳар бир машина шу ерга ёзилади.'] },
      { path: '/egasiz', latn: 'Egasiz yuklar', cyrl: 'Эгасиз юклар', roles: [A, S, O], hint: ["Zavoddan kelgan, lekin hech kimga yozilmagan mashinalar. Bu yer bo'sh turishi kerak.", 'Заводдан келган, лекин ҳеч кимга ёзилмаган машиналар. Бу ер бўш туриши керак.'] },
      { path: '/sanash', latn: 'Ombor sanash', cyrl: 'Омбор санаш', roles: [A, O], hint: ["Omborda haqiqatda qancha sement borligini sanab yozing. Kam yoki ortiq chiqqanini dastur aytadi.", 'Омборда ҳақиқатда қанча цемент борлигини санаб ёзинг. Кам ёки ортиқ чиққанини дастур айтади.'] },
      { path: '/supplier_debts', latn: 'Zavodlarga qarz', cyrl: 'Заводларга қарз', roles: [A], hint: ["Qaysi zavodga qancha qarzimiz bor. Pul to'lasangiz, shu yerdan yozing.", 'Қайси заводга қанча қарзимиз бор. Пул тўласангиз, шу ердан ёзинг.'] },
      { path: '/birja', latn: 'Birja (tiketlar)', cyrl: 'Биржа (тикетлар)', roles: [A, O], hint: ['Birjada sotib olingan sement zavoddan to\'liq keldimi — solishtirish.', 'Биржада сотиб олинган цемент заводдан тўлиқ келдими — солиштириш.'] },
      { path: '/gen_info', latn: 'Qoldiqlar', cyrl: 'Қолдиқлар', roles: [A, S, O], hint: ['Naqd, bank, Click va sement: hozir qancha bor va qayerdan kelgan.', 'Нақд, банк, Click ва цемент: ҳозир қанча бор ва қаердан келган.'] },
      { path: '/day_balance', latn: "Sana bo'yicha qoldiq", cyrl: 'Сана бўйича қолдиқ', roles: [A, S], hint: ["Eski kunni tanlang — o'sha kuni qancha pul bo'lganini ko'rasiz.", 'Эски кунни танланг — ўша куни қанча пул бўлганини кўрасиз.'] },
    ],
  },
  {
    key: 'mijozlar', latn: 'Mijozlar', cyrl: 'Мижозлар', items: [
      { path: '/customers', latn: 'Mijozlar bazasi', cyrl: 'Мижозлар базаси', roles: [A, S], hint: ["Mijoz nomini bossangiz, uning hamma savdosi, qarzi va to'lovi chiqadi.", 'Мижоз номини боссангиз, унинг ҳамма савдоси, қарзи ва тўлови чиқади.'] },
      { path: '/debts', latn: 'Qarzlar', cyrl: 'Қарзлар', roles: [A, S], hint: ['Kim bizga qancha qarz va necha kundan beri.', 'Ким бизга қанча қарз ва неча кундан бери.'] },
      { path: '/advances', latn: 'Avanslar', cyrl: 'Аванслар', roles: [A, S], hint: ["Mijoz oldindan bergan pul. Yuk olganda shundan yechiladi.", 'Мижоз олдиндан берган пул. Юк олганда шундан ечилади.'] },
      { path: '/monitoring', latn: 'Mijoz nazorati', cyrl: 'Мижоз назорати', roles: [A, S], hint: ["Ko'pdan beri yuk olmayotgan mijozlar. Qo'ng'iroq qilib ko'ring.", 'Кўпдан бери юк олмаётган мижозлар. Қўнғироқ қилиб кўринг.'] },
      { path: '/map', latn: 'Xarita', cyrl: 'Харита', roles: [A, S, O], hint: ["Mijozlaringiz qayerda turadi. Joyini shu yerda belgilaysiz.", 'Мижозларингиз қаерда туради. Жойини шу ерда белгилайсиз.'] },
    ],
  },
  {
    key: 'pul', latn: 'Bank va Click', cyrl: 'Банк ва Click', items: [
      { path: '/income_bank', latn: 'Kirim/Chiqim (Bank)', cyrl: 'Кирим/Чиқим (Банк)', roles: [A, S], hint: ['Bankdan kelgan va ketgan pul. Bank faylini ham shu yerdan yuklaysiz.', 'Банкдан келган ва кетган пул. Банк файлини ҳам шу ердан юклайсиз.'] },
      { path: '/income_click', latn: 'Kirim/Chiqim (Click)', cyrl: 'Кирим/Чиқим (Клик)', roles: [A, S], hint: ['Click orqali kelgan va ketgan pul.', 'Click орқали келган ва кетган пул.'] },
    ],
  },
  {
    key: 'xodimlar', latn: 'Xodimlar', cyrl: 'Ходимлар', items: [
      { path: '/drivers', latn: 'Haydovchilar', cyrl: 'Ҳайдовчилар', roles: [A], hint: ['Haydovchi qatnovlari va unga beriladigan pul.', 'Ҳайдовчи қатновлари ва унга бериладиган пул.'] },
      { path: '/worker_salary', latn: 'Ishchilar oyligi', cyrl: 'Ишчилар ойлиги', roles: [A], hint: ['Kimga qancha oylik berildi, qancha qoldi.', 'Кимга қанча ойлик берилди, қанча қолди.'] },
    ],
  },
  {
    key: 'nazorat', latn: 'Nazorat', cyrl: 'Назорат', items: [
      { path: '/robot', latn: 'Robot tahlilchi', cyrl: 'Робот таҳлилчи', roles: [A], hint: ["Robot hamma yozuvni o'zi tekshiradi va nimaga qarash kerakligini aytadi.", 'Робот ҳамма ёзувни ўзи текширади ва нимага қараш кераклигини айтади.'] },
      { path: '/reports', latn: 'Hisobotlar', cyrl: 'Ҳисоботлар', roles: [A], hint: ['Kunni tanlang: qancha sotdik, qancha pul keldi va ketdi.', 'Кунни танланг: қанча сотдик, қанча пул келди ва кетди.'] },
      { path: '/audit', latn: 'Kim nima qildi', cyrl: 'Ким нима қилди', roles: [A], hint: ["Xodimlar nimani qo'shdi, o'zgartirdi yoki o'chirdi.", 'Ходимлар нимани қўшди, ўзгартирди ёки ўчирди.'] },
      { path: '/tekshiruv', latn: 'Xatolarni tekshirish', cyrl: 'Хатоларни текшириш', roles: [A], hint: ["Hisob-kitobda xato bormi — dastur o'zi tekshiradi.", 'Ҳисоб-китобда хато борми — дастур ўзи текширади.'] },
    ],
  },
]

export const HOME_ITEM: MenuItem = { path: '/', latn: 'Bosh sahifa', cyrl: 'Бош саҳифа', roles: [A, S, O] }
export const SETTINGS_ITEM: MenuItem = { path: '/settings', latn: 'Sozlamalar', cyrl: 'Созламалар', roles: [A] }

export const ALL_ITEMS: MenuItem[] = [HOME_ITEM, SETTINGS_ITEM, ...MENU_GROUPS.flatMap(g => g.items)]

// Menyuda yo'q, faqat eski yozuvga havola orqali ochiladigan sahifalar
const HIDDEN_PAGES: Record<string, string[]> = { '/sold_tons': [A, S], '/income': [A], '/expense': [A] }

const clean = (path: string) => path.split('?')[0].replace(/\/+$/, '') || '/'

// Bunday sahifa umuman bormi
export const pageExists = (path: string): boolean => {
  const p = clean(path)
  return p === '/login' || p in HIDDEN_PAGES || ALL_ITEMS.some(i => i.path === p)
}

// Sahifa ruxsati — YAGONA manba: menyu ham, havolalar ham, manzilni qo'lda yozish ham (App.jsx) shundan so'raydi.
// "kassir" = sotuvchi. Bosh sahifa hammaga ochiq, aks holda xodim hech qayerga kira olmay qoladi.
export function canOpen(path: string, role: string): boolean {
  const p = clean(path)
  if (p === '/' || p === '/login') return true
  const eff = role === 'kassir' ? 'sotuvchi' : role
  const roles = HIDDEN_PAGES[p] || ALL_ITEMS.find(i => i.path === p)?.roles || []
  return roles.includes(eff) || roles.includes(role)
}
