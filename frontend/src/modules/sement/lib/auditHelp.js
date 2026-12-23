// "Xatolarni tekshirish" sahifasi: har topilma uchun nima bo'lgani va qayerda tuzatish.
// Kodlar lib/auditState.js bilan bir xil (auditHelp.test.js tekshiradi).
export const AUDIT_HELP = {
  'debt-paid-mismatch':    ["Mijozning to'lovlarini oching va sanab chiqing.", '/debts', 'Qarzlar'],
  'debt-overpaid':         ["Ortiqcha pul hech qayerda ko'rinmay qoladi. To'lov ikki marta yozilmaganini tekshiring.", '/debts', 'Qarzlar'],
  'advance-used-mismatch': ["Avansni oching: qaysi yuklarga ishlatilgani ko'rinadi.", '/advances', 'Avanslar'],
  'advance-overused':      ["Avansdan yechilgan yuklarni ko'rib chiqing.", '/advances', 'Avanslar'],
  'advance-sale-mismatch': ["Shu sotuvni oching va qayta saqlang, avans o'zi qayta hisoblanadi.", '/distribution', 'Yuk taqsimlash'],
  'worker-paid-mismatch':  ["Ishchining nomini bosib, berilgan pullarni tekshiring.", '/worker_salary', 'Ishchilar oyligi'],
  'duplicate-id':          ["Bittasini o'chirsangiz, ikkalasi ketadi. O'chirmang, dastur egasiga ayting."],
  'negative-amount':       ["Bunday yozuv hisobotni teskari qiladi. Topib, to'g'rilang."],
  'payment-cash-mismatch': ["To'lov qarzda bor, kassada yo'q (yoki aksincha). Shu kunlardagi to'lovlarni Kassir yozuvlari bilan solishtiring.", '/debts', 'Qarzlar'],
  'sale-money-mismatch':   ["Shu sotuvni oching va qayta saqlang, puli o'zi qayta hisoblanadi.", '/distribution', 'Yuk taqsimlash'],
  'orphan-auto-row':       ["Kassada kimniki ekani noma'lum pul turibdi. O'zingiz o'chirolmaysiz, dastur egasiga ayting."],
  'negative-balance':      ["Biror kirim yozilmay qolgan yoki boshida bor pul kiritilmagan.", '/gen_info', 'Qoldiqlar'],
  'negative-cement':       ["Zavoddan kelgan yuk yozilmay qolgan yoki turi noto'g'ri tanlangan.", '/recv_tons', 'Olingan tonna'],
  'unknown-customer':      ["Ularni mijozlar ro'yxatiga qo'shing, shunda kartochkasi to'liq chiqadi.", '/customers', 'Mijozlar'],
  'supplier-overpaid':     ["Oldindan to'lagan bo'lsangiz, xavotir olmang. Aks holda yuk yozilmay qolgan.", '/supplier_debts', 'Zavodlarga qarz'],
  'duplicate-customer':    ["Savdosi ikkiga bo'linib ketadi. Bittasini qoldiring.", '/customers', 'Mijozlar'],
  'recv-over-used':        ["Mashinani oching: kimga necha tonna yozilgani ko'rinadi.", '/recv_tons', 'Olingan tonna'],
  'pending-recv-sold':     ["Mashina kelgan bo'lsa, tasdiqlang.", '/recv_tons', 'Olingan tonna'],
  'transfer-unbalanced':   ["Ko'chirishning bir tomoni o'zgargan. Uni bekor qilib, qaytadan yozing.", '/gen_info', 'Qoldiqlar'],
  'bad-date':              ["Bunday yozuvlar hisobotga tushmaydi. Sozlamalarda sanani tuzatish bo'limi bor.", '/settings?tab=import', 'Sozlamalar'],
};
