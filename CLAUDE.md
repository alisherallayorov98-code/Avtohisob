# AutoHisob — loyiha qo'llanmasi

Enterprise avtopark boshqaruvi SaaS. Bitta kod bazasida 3 biznes:
**AutoHisob** (asosiy, avtopark), **Toza Hudud** (`backend/src/modules/toza-hudud`, chiqindi tashish),
**EkoHisob** (`backend/src/modules/ekohisob`, kommunal to'lov/talon).

## Stack
- **Backend**: Node.js + Express + Prisma + PostgreSQL (`backend/`), PM2 bilan deploy
- **Frontend**: React 18 + Vite + TypeScript + Tailwind + react-query (`frontend/`)
- **Test**: jest + ts-jest, `cd backend && npm test` (CI deploy'dan oldin yuritadi)
- **Tekshiruv**: `npx tsc --noEmit` (backend va frontend alohida)
- 4 ta Telegram bot: asosiy, haydovchi, eko-dala, care (`backend/src/services/*Bot.ts`)

## Qat'iy qoidalar
1. **Modul izolatsiyasi** — bitta modulda ishlaganda boshqa modullarga TEGMA.
   Production'da real mijozlar bor (94+ texnika, tashqi mijozlar).
2. **Tenant izolatsiya** — `organizationId: null` OR pattern LEAK qiladi.
   Har doim `backend/src/lib/orgFilter.ts` helperlari: `getOrgFilter`, `applyBranchFilter`, `isBranchAllowed`.
3. **Migratsiyalar** — `ADD COLUMN IF NOT EXISTS`; siniq migratsiya CI'ni va BARCHA deploylarni bloklaydi.
4. **Ma'lumot xavfsizligi** — o'chiruvchi endpointlar faqat aniq scope bilan (id ro'yxati/FK bog'lanish),
   xavfli amallar admin-only + confirmPhrase (namuna: `POST /oil-change/reset`).
5. **Ish tartibi** — avval barcha fayllarni o'qi → o'zgarishlar ro'yxatini ayt → tasdiq ol → bir marta edit → compile+test+commit.
6. **Qonun** — foydalanuvchi ma'lumotlari O'zbekistonda saqlanadi; tashqi SaaS'ga ma'lumot chiqarilmaydi.

## Muhim domenlar
- **Yoqilg'i**: vedomost import (`fuelImports.ts`) — AI parse → qatorlar → confirm'da bulk `FuelRecord`
  (har qator `fuelRecordId` bilan bog'lanadi, `unconfirm` shu bog' orqali xavfsiz bekor qiladi).
  Sarf metodikasi fill-to-fill. Narx tarixi: `fuelPrices.resolvePriceForDate`.
- **GPS**: yagona kanonik yadro `computeDailyTrackKm` — tezlik filtri YO'Q (ataylab), kun chegarasi UTC+5.
  `VehicleDailyKm` kesh + backfill. Xizmat langari (`serviceOdometerKm`) Wialon-shkala farqini yechadi.
- **Moy/xizmat**: `ServiceInterval` (mashina+tur) + `ServiceRecord` tarix; oil uchun `Vehicle.oilIntervalKm` override.
- **Billing**: mashina soniga bog'liq tariflar, `seedDefaultPlans` idempotent.

## Katta fayllar (yangi kod QO'SHILMASIN, alohida faylga yozilsin)
`backend/src/controllers/exports.ts` (~1900), `frontend/src/pages/Settings.tsx` (~1600),
`frontend/src/modules/toza-hudud/pages/MapPage.tsx` (~2150).
Pure hisob mantiqi `backend/src/lib/`ga chiqariladi va test yoziladi. Testlangan yadrolar:
`serviceStatus.ts` (moy/xizmat holati), `vedomostMath.ts` (vedomost narx/sana), `gpsDistance.ts`
(haversine + jitter filtri + kunlik km — yagona kanonik GPS masofa yadrosi, wialonService import qiladi),
`billingMath.ts` (yillik/oylik davr), `opsAlert.ts` (xato hisoblagichi),
`weeklySummaryFormat.ts` (rahbar xulosasi trend foizi),
`fleetKpi/` (AutoHisob KPI: mexanik — ta'mir kiritgan xodim, haydovchi — Telegram parvarish boti;
1-bosqich faqat ball, bonus keyin; EkoHisob kpiMath'dan ATAYLAB alohida nusxa; servis
`services/fleetKpiService.ts`, sahifa `/kpi`, haydovchi balli botda `/ball`),
`branchControl.ts` ("Filial nazorati" — rahbar kabineti `/nazorat`: faqat harakat talab qiladigan
masalalar + xarajat trendi + jamoa KPI + Excel hisobot; filial rahbari/menejer kirganda `/` shu yerga
yo'naltiriladi, eski Dashboard `/overview`da; servis `services/branchControlService.ts`, moy muddati
JONLI `effectiveServiceCurrentKm` bilan),
`insights/` (Tahlil — admin robot yordamchisi: 126 qoida `rules/*.ts`, pure; loader
`services/insightsLoader.ts`, orkestratsiya `services/insightsService.ts`, sahifa `/insights` faqat admin.
Topilmalar saqlanmaydi — jonli hisoblanadi, ma'lumot kiritilsa savol o'zi yo'qoladi; faqat
`insight_dismissals` ("normal holat") va `insight_snapshots` (kunlik trend, cron 06:00) saqlanadi.
Yangi tekshiruv kerak bo'lsa — yangi qoida qo'shiladi, alohida tahlil sahifasi yozilmaydi.
**Xavf radari** `insights/risk/` — OLDINDAGI voqealar sanasi bilan (sahifaning birinchi bo'limi "Oldinda"): `detectors.ts` (tormoz/ko'rik, hujjat, moy-filtr,
qism yeyilishi, shina, dvigatel belgilari, ombor, kafolat, GPS kaliti), `rate.ts` (kunlik km), `lifespan.ts` (qism umri — faqat o'z tarixidan, kam ma'lumotda jim),
`index.ts` (mashina rejasi — bir kirishda hamma ish), `outcomes.ts` (aytilgan xavf qanday tugadi), `askRisk.ts`. Qoidalar: sana hisoblab bo'lmasa xavf AYTILMAYDI, lekin
sikl kaliti `live`ga baribir qo'shiladi (aks holda jurnal uni "tugadi" deb yopadi); taxmin (`guess`) "shu hafta"ga ko'tarilmaydi; ancha o'tib ketgani — `stale`, xavf emas.
Servis `services/insightRiskService.ts`, jurnal `insight_forecasts` (faqat butun tashkilot ko'rinishida yoziladi), adminga kuniga ko'pi bilan BITTA sayt ichidagi xabar,
filialga — faqat admin tugma bossa. Yangi aniqlovchi: `detectors.ts` + `renewedAt` + test),
`workmon/` ("Xodimlar faolligi" — ishxona kompyuterlari, `/monitoring` hozircha FAQAT admin:
`schedule.ts` ish vaqti/tushlik UZT, `classify.ts` dastur/sayt → ish/chalg'ituvchi, `ingest.ts` agent
partiyasini tozalash, `day.ts` kunlik xulosa/jonli holat; servis `services/workmonService.ts`, router
`routes/workmon.ts` — agent qismi umumiy /api limiteridan OLDIN ulanadi. Agent: `agent/windows/` C# 5,
Windows'ning o'z csc.exe bilan `build.cmd` → `frontend/public/downloads/AutoHisobMonitor.exe`.
OCHIQ: xodim kod + rozilik bilan o'zi ulaydi, tray belgisi doim ko'rinadi, o'zi to'xtata oladi.
Yozilmaydi: klaviatura, parol, skrinshot, yozishma, to'liq URL (faqat domen); sarlavha — sozlamada, odatda o'chiq).
EkoHisob yadrolari (`backend/src/modules/ekohisob/lib/`): `chargeMath.ts` (to'lov holati/qarz darajasi),
`debtMath.ts` (uchala to'lov rejimi uchun YAGONA qarz manbai — oy yig'indisi, talon guruhlash,
to'lov qaytarish), `entityImport.ts` (Excel import parse/validatsiya),
`smsTemplate.ts` (shablon render + SMS segment/narx hisobi), `escalation.ts` (qarz darajasi
oshishi va chora qoidalari), `reconciliation.ts` (akt sverka — saldo, xronologiya, summa so'z bilan),
`paymentAllocation.ts` (to'lovni oylarga FIFO taqsimlash — tanlangan oy → eng eski qarz → avans),
`monthlyReport.ts` (oyma-oy jadval: kutilgan/yig'ilgan/qarz),
`entityCompleteness.ts` (tashkilot ma'lumoti to'liqligi — chala tashkilotni faollashtirish sharti),
`kpiMath.ts` (KPI ball/bonus, UZT oy chegarasi — bonus pulga ta'sir qiladi, qoidalar SHU yerda; hisoblash `services/kpiService.ts`).
Savdo yadrolari (`backend/src/modules/savdo/lib/`): `fifoCost.ts` (FIFO tannarx sarfi),
`pricing.ts` (optom/chakana narx), `inventoryAdjust.ts`, `savdoDebtMath.ts`,
`savdoPaymentAllocation.ts`, `kassaSmena.ts`, `productImport.ts` (Excel katalog import
parse/validatsiya), `expenseMath.ts` (xarajat yig'indisi/kategoriya ulushi/sof foyda),
`savdoSmsTemplate.ts` (shablon render + segment/narx + telefon normalizatsiyasi),
`savdoPermissions.ts` (rol→imkoniyat matritsasi, "faqat o'ziniki" doirasi, tannarx yashirish
— YAGONA manba, frontend imkoniyatlar ro'yxatini serverdan oladi, takrorlamaydi),
`dashboardPeriod.ts` (dashboard sana oralig'i),
`customsCalc.ts` (import bojxona kalkulyatori: boj/aksiz/yig'im %, QQS tanlov, utilizatsiya kg — sahifa `/savdo/bojxona`,
frontend hisobni `/import-calcs/preview` orqali oladi, formula nusxasi YO'Q; "Kirimga o'tkazish" → import kirim qoralamasi),
`productSalesReport.ts` (mahsulotlar bo'yicha sotuv: miqdor/summa/foyda),
`productMovements.ts` (mahsulot harakati kartochkasi: kirim/chiqim xronologiyasi + qoldiq — controller `productMovements.ts`).
Kassa kitobi: smena kutilgan qoldig'i = ochilish + naqd sotuv + naqd qarz tushumi − kassadan xarajat
(`kassaSmena.computeKassaExpected`; to'lov/xarajat `kassaSmenaId` bilan bog'lanadi). Qo'lda narx: ro'yxat narxidan
past — `sales.priceOverride` kerak, tannarxdan past — tasdiq (409 `BELOW_COST`) + audit; mijoz `creditLimit` (409 `CREDIT_LIMIT`).
To'lov/ko'chirish/xarajat bekor qilish — sabab majburiy + audit.
`installmentMath.ts` (RASSROCHKA: ustama faqat boshlang'ich to'lovdan keyingi qoldiqqa, oylik grafik — qoldiq oxirgi oyga,
to'lovlar eng eski oydan yopiladi, penya YO'Q; grafik SAQLANMAYDI — `paymentType='credit'` + `SavdoSale.installment*` maydonlaridan
quriladi, `dueDate` = oxirgi oy; boshlang'ich to'lov `down:<saleId>` guruhi; sahifa `/savdo/rassrochka`, controller `installments.ts`),
Eski qarz sotuvini rassrochkaga o'tkazish/shartni tuzatish — `services/installmentService.ts` (to'lov YARATMAYDI,
mavjud to'lovlar grafikni summa bo'yicha yopadi; `sales.priceOverride` + audit).
`savdoReconciliation.ts` (mijoz akt-sverka: debet/kredit/qoldiq, controller `customerReconciliation.ts`, `payments.viewAll`).
**Buxgalteriya** (`backend/src/modules/bux`, frontend `modules/bux`, `/bux/*`, alohida kirish `/bux/login` + AutoHisob admini
soya-kirish, Savdo patternida). Hozircha bitta bo'lim — **ETTN** (desktop AvtoETTN `C:\AVTO T T Y` porti, 1Uz Firebird YO'Q):
yadrolar `lib/`: `invoiceText.ts` (Didox/Roaming PDF matni → faktura; pdf-parse v2 `PDFParse`; tovar nomi — haqiqiy "Маҳсулот номи" (tartib raqami bilan MXIK qatori orasida), MXIK katalog nomi `catalogName`da; PDF qayta yuklansa eski fakturada nomlar yangilanadi), `invoiceDedupe.ts`
(Roaming ID yoki STIR+raqam+sana), `cargoType.ts` (qopli/sochma), `splitter.ts` (`bulkAutoDispatch` — sig'im, kunlik reys
limiti, ta'mir `pausedUntil`, mijoz mashinasi `customerTin`, eng kam reysliga ustunlik), `ettnRows.ts` (reys turlari, masofa SOATO viloyat jadvali, davlat raqami/sana yordamchilari), `didoxRows.ts` (**ETTN Excel = Didox TTN import** — ELEX shabloni 2026-12-15 dan ISHLATILMAYDI: "Лист1" 62 ustun, sarlavha `didoxTemplate.json`, viloyat ID = SOATO oxirgi 2 raqam, tuman ID — `didoxRegions.json` moslik jadvali (Qorasuv Didox'da yo'q), tashuvchi STIR: o'z mashinasi — korxona, yollangan — `carrierTin`, mijoz mashinasi — mijoz; IKPU → o'lchov birligi kodi `bux_settings.unitCodes` (qo'lda > ELEX fakturasi > Soliq tasnifi API `lib/tasnifUnit.ts` avtomatik, faqat IKPU yuboriladi)),
`didoxReconcile.ts` (**Didox bilan solishtirish** — Didox'dan yuklab olingan yuborilgan TTY ro'yxati ↔ fayl reyslari; ustunlar NOMIDAN EMAS, ma'lumotdan topiladi: raqam/sana/xaridor STIR/korxona STIR/holat; begona — boshqa korxona yoki bu faylda yo'q raqam, shubhali — raqam mos-u sana/xaridor boshqa, ikkalasi ham "yuborilgan" qilmaydi; saytning o'z import fayli rad etiladi; Didox hujjatlar ARXIVI (zip → har hujjat zip → TTY JSON `waybillDoc.waybillNo`) ham qabul qilinadi, hisob-faktura JSON'lari o'tkaziladi, har manba alohida solishtirilib `mergeRecon` bilan birlashtiriladi; natija `bux_trips.didoxStatus` (sent/draft/rejected, faqat OSHADI); davr (`coverage`) — FAQAT bizning TTY'larga mos qatorlar sanasidan, shu davrdagi topilmagan TTY `didoxLookedAt` = "o'tmay qolgan"; controller `controllers/didoxCheck.ts` `runDidoxCheck` — bitta fayl ham, butun tashkilot ham),
`ttyControl.ts` (**TTY nazorati** `/bux/ettn/tty` — barcha fayllardagi TTY Didox holati: waiting/missing/draft/rejected/sent, guruh problem/waiting/sent; `fixTarget` xato → tuzatish sahifasi (`?edit=` mashina, `?q=` mijoz); `reverseDidoxAddress` — manzili saqlanmagan eski reys uchun asl fayl AN/AO/AP'dan; controller `controllers/ttyControl.ts`: sabab = HOZIRGI ma'lumot bilan qayta tekshiruv (`freshAllocations`), QAYTA YUBORISH fayli — o'sha TTY raqami/sanasi, yangi ma'lumot (`EttnAllocation.ttnNumber`), `bux_ettn_batches.kind='retry'`, `attempts`+1, qoralama faqat `includeDraft`; qo'lda "yuborilgan" — izoh majburiy, faqat qo'lda belgi olinadi; TTY bekor qilish — faqat yuborilmaganlar, faktura "Kutilmoqda"ga. **Farq tahlili** `lib/ttyAnomaly.ts` (tashqi AI YO'Q, deterministik): o'tmagan TTY ↔ o'tganlar — hech o'tmagan mashina/tashuvchi/haydovchi/mijoz/IKPU/o'lchov kodi/tuman, 14 xonali tashuvchi, bir kunda ikki mashinada haydovchi, matndagi yashirin farq (MIN_SENT=5 dan kam o'tgan bo'lsa statistika yo'q); Didox xato matni `bux_trips.didoxError` (`POST /tty/error`) — o'sha mashina/tashuvchi/mijoz keyingi faylda ogohlantiriladi, xatodan keyin o'tsa o'zi yo'qoladi; generate'da `RISK` bo'limi; Excel'da matn `cleanText`, davlat raqami `latinPlate` (kirill→lotin), ko'p tovarli TTY `splitQty` (qoldiq oxirgi tovarga), brutto/netto `weightTons` (kg→t); controller `controllers/ttyAnalysis.ts`. **Faktura ↔ TTY qamrovi** `lib/invoiceTtyMatch.ts`: Didox arxividagi TTY JSON'ida faktura raqami YO'Q — moslash: raqam (`faktura`/`faktura-N` + xaridor) → fakturadagi `waybillLocalIds` → taxminiy (xaridor + sana 0..10 kun + IKPU, shartnoma mosi ustun); miqdor IKPU bo'yicha; `bux_invoices.ttyStatus` full/partial/none (faqat OSHADI, raqamlar birlashadi), arxivdagi saytda yo'q faktura `source='didox'` bo'lib qo'shiladi, Didox'da to'liq TTY'li faktura (saytda reysi yo'q) `written`; TTY nazoratidagi arxiv yuklash (`checkAllTty`) fakturalarni ham, reyslarni ham bir yo'la yangilaydi (controller `controllers/invoiceTty.ts`); generate: Didox'da to'liq TTY'li faktura bloklanadi, qisman — `DIDOX_HAS_TTY` tasdig'i, yangi TTY raqami band raqamlarni o'tkazadi (`usedTtyNumbers`). **Tayyor fayl tekshiruvi** `lib/didoxFileCheck.ts`: `checkDidoxRows` — yozilgan qatorlarning o'zi tekshiriladi (generate ham, retry ham; xato bo'lsa fayl berilmaydi), kataklar MATN formatida, narx 5 xonagacha; Didox xatolar bilan qaytargan Excel yuklansa — biz yozgan fayl bilan katakma-katak solishtirilib, xabar `didoxError`ga yoziladi (`reportMessage`). **TTY yozish darvozasi** `lib/invoiceStatus.ts` `ttyBlockReason` — YAGONA qoida (generate, retry, reassign): rad / bekor / qoralama / tanilmagan matn = YOZILMAYDI, tasdiq bilan ham o'tmaydi; holati tekshirilmagan yoki 24 soatdan eski — `ttyStatusWarning`, faqat ogohlantirish (foydalanuvchi qarori, 2026-12-25). **Ikki marta ketmasin** `lib/ttyDuplicate.ts`: Didox ro'yxatida topilmagan TTY "yuborilmagan" degani EMAS — rad etilgan yoki oxirgi yuborishdan keyin Didox xato qaytarganidan boshqasini qayta yozish/yuborish faqat "Didox'da yo'qligini tekshirdim" belgisi bilan; `coverageOf` arxivda raqami ko'ringan reysni belgisi "kutilmoqda" bo'lsa ham Didox'da bor deb oladi; bir fakturaning ikki nusxasi — `twinInvoices`. Generate ogohlantirishlari BITTA 409 `CONFIRM` (`sections`, tasdiq `confirmed: [code]`) — yangi ogohlantirish `ask()` orqali shu ro'yxatga qo'shiladi, alohida 409 qilinmaydi. Didox'da bekor qilingan TTY raqami `bux_invoices.ttyVoidNumbers`da (`controllers/ttyVoid.ts`): qamrovga sanalmaydi, qayta berilmaydi. **Ko'p tovarli TTN**: hujjat maydonlari (A..AW, BH..BJ) faqat birinchi qatorda, keyingilarida faqat AX..BG — aks holda Didox har qatorni alohida TTN qiladi (`bux_trips.fileLayout` 1 — eski xato fayl, 2 — to'g'ri). Arxiv yuklanganda miqdor/hujjat soni solishtiriladi (`waybillMismatch` → `didoxMismatch`), farq yoki rad/bekor faktura — `tripGroup` = "Muammoli" (yuborilgan bo'lsa ham). **Mashinani almashtirish** `POST /tty/reassign` (`lib/reassign.ts` tekshiruvlari, `controllers/ttyReassign.ts`): faqat yuborilmagan TTY, raqami/sanasi o'zgarmaydi; eski mashina `bux_vehicles.didoxBlocked` — `isAvailable` taqsimotga olmaydi, Didox tekshiradigan maydon tuzatilsa belgi o'zi olinadi. **Faktura holati** `lib/invoiceStatus.ts`: Didox arxivida holat YO'Q — fakturalar RO'YXATI (Excel) shu yuklashda qabul qilinadi (ustunlar sarlavhadan, "№" tartib raqami emas), `bux_invoices.didoxDocStatus` (oxirgi ro'yxat ustun); rad etilgan/bekor qilingan (`NO_TTY_STATUSES`) — "Kutilmoqda"/"TTY yozilmagan"/bosh sahifadan chiqadi (`ACTIVE_DOC`), TTY'ga bog'lanmaydi, ETTN yaratish bloklanadi; fakturalarda "Rad / bekor" bo'limi. **Fakturalarni ommaviy o'chirish** (`POST /invoices/delete`): faqat ID ro'yxati (5000 tagacha, "filtr bo'yicha hammasi" — `GET /invoices/ids`, yuklangan kun filtri `uploaded`), saytda TTY (reys) yaratilgani o'chmaydi, "yozilgan" belgisi o'chirishga to'sqinlik qilmaydi; 50 tadan ko'p — `confirmPhrase` "O'CHIRISH"; jurnal `bux_audit_logs`; yuklash natijasida "Bu yuklashni bekor qilish". Didox'da yuborilgan TTY'si bor faktura qayta yozilmaydi va fayl butunlay bekor qilinmaydi (raqamlar ikki marta bo'lmasin); reysda tushirish manzili saqlanadi `addr*`; bosh sahifada ogohlantirish, fakturalarda "Didox muammo" filtri),
`ttnReport.ts`, `addressGuess.ts` (manzil matnidan viloyat/tuman — faqat aniq "tumani/shahri/viloyati" bilan), `ttnDate.ts` (TTY sanasi:
bugundan N kalendar kun ortgacha — faktura sanasi, eskiroq — bugun + `lateDays` "Kechikkan" belgisi; qo'lda o'z sanasi — `BACKDATE` ogohlantirishi;
N = `bux_settings.ttnBackdateDays`, odatda 5; reys limiti har TTY sanasi bo'yicha alohida). Tushirish manzili taklifi: saqlangan → Soliq API → fakturadagi xaridor manzili (`buyerAddress`). **Mijozlar**: `lib/customerProfile.ts` — manzil holati (aniq = SOATO kodi haqiqiy + manba Soliq/ELEX/qo'lda/ETTN; faktura matnidan taxmin `verified:false` — "tekshirish kerak"), rekvizitlar `bux_customers.details` (rahbar, telefon, Х/Р, MFO, QQS kodi — PDF va ELEX fakturadan). Yangi/manzili noaniq mijoz fonda avtomatik tekshiriladi (Soliq → ELEX kodi → taxmin, `checkedAt` 24 soat); avtomatik manzil foydalanuvchi tasdiqlaganini HECH QACHON bosmaydi. Nom: Soliq `shortName` ("..." MCHJ) rasmiy — joriy nomda huquqiy shakl bo'lmasa almashtiriladi (`shouldUseOfficialName`); Soliq'dan rahbar F.I.Sh. va QQS kodi. **Manzil 4 maydon** (elektron TTY majburiy): viloyat, tuman, ko'cha, uy — `lib/streetHouse.ts` (eski matndan ajratish, ELEX "Кўча, uy" ustuniga aniq BITTA vergul bilan; ELEX shu vergul bo'yicha bo'ladi). Ko'cha/uy bo'lmasa — "tekshirish kerak" va ETTN fayli yaratilmaydi. Soliq API server `.env`: `https://my.soliq.uz/api/remote-access-api/company/info/%s` (my3 → my.soliq.uz 301, kod redirect'ni qabul qilmaydi). Generate: fayl `bux_ettn_batches`da saqlanadi, reyslar `bux_trips` (kunlik limit shu bo'yicha),
faktura `written`; fayl bekor qilinsa reyslar o'chadi, faktura qayta "kutilmoqda". Mashinalar ro'yxati ALOHIDA
(`bux_vehicles`, AutoHisob avtoparkidan import tugmasi). Desktop `db.json` importi — Sozlamalar.
**Bir nechta korxona** (`/bux/korxonalar`, `controllers/companies.ts`, `lib/companies.ts`): qo'shimcha korxona = `bux_companies` qatori, uning `id`si o'sha korxonaning
hamma `bux_*` jadvallaridagi `orgId`si (asosiy korxona — `homeOrgId`ning o'zi). Joriy korxona `X-Bux-Company` sarlavhasidan, `requireBuxAuth` tegishliligini tekshirib `buxUser.orgId`ni almashtiradi
(topilmasa 403 `COMPANY_NOT_FOUND`, asosiyga jimgina O'TILMAYDI); AutoHisob avtoparki va guruh tekshiruvlari — `homeOrgId`. Tanlov har brauzer oynasida alohida (`lib/company.ts` sessionStorage), almashtirish — to'liq qayta yuklash.
STIR hisob ichida takrorlanmaydi; PDF fakturada sotuvchi STIR'i boshqa bo'lsa qabul qilinmaydi. Mashina boshqa korxonadan qo'lda biriktiriladi (`/vehicles/attach` — nusxa, `sharedId` bilan bog'langan): mashina/haydovchi maydonlari
(`SHARED_FIELDS`) hamma nusxada birga o'zgaradi, egalik/tashuvchi/reys limiti/faollik — alohida; kunlik reyslar ham korxonalar bo'yicha alohida sanaladi. Qo'shimcha korxonada yaratilgan xodim faqat o'shani ko'radi, asosiyniki — hammasini.
**Qoldiq va takrorlanish himoyasi**: `lib/tripItems.ts` — `coverageOf` (faktura miqdoridan saytda YUBORILGAN va Didox'da yozilgan TTY ayiriladi, reja va fayl faqat QOLGANIGA; yuborilgan
reyslar saqlanadi — "topUp"), `assignItems` (ko'p tovarli faktura reyslarga aniq bo'linadi, natija `bux_trips.items`da — qayta yuborish ham shundan). Faktura/reys yozadigan har joy
`controllers/orgLock.ts` `withOrgLock` ichida (ikki marta bosish, ikki oyna, ELEX parallel) va qulf ichida holatni qayta tekshiradi — yangi yozish joyi ham shunday bo'lsin.
**Yagona yuklash** `POST /invoices/upload`: PDF, Didox arxivi (zip) va ro'yxatlar (xlsx/csv) aralash — `isDidoxSource` ajratadi, avval PDF, keyin `runFullCheck`; boshqa korxona PDF'i o'z korxonasiga o'tadi (`routed`).
**ELEX ulanishi** (docs.1uz.uz, rasmiy API YO'Q): Chrome kengaytmasi `agent/elex-extension/` (→ `frontend/public/downloads/AutoHisob-ELEX.zip`)
ELEX'ning o'z gRPC-web so'rovidan sessiya sarlavhasini XOTIRADA oladi (hech qayerga yubormaydi), «Чиқувчи» ro'yxatidan yangi
hujjatlarni `GetDocument` bilan olib, faktura JSON'ini `/api/bux/connector/*`ga (ulash kodi `X-Bux-Connector`, sha256 `elexTokenHash`) yuboradi.
Router global cors'dan OLDIN ulanadi (faqat `chrome-extension://`). Parse — `lib/roamingFactura.ts` (SOATO viloyat/tuman `mapRegion`).
Imzo kerak emas — ELEX'da Excel bilan buxgalter o'zi imzolaydi.
Menyudan olingan (sahifa/route qolgan): Zakazlar (`/savdo/orders`), Smena tarixi (Kassa sahifasidagi tugma orqali).
Jami 2059 test (butun backend), `cd backend && npm test`.
**EkoHisob AI agent** (`modules/ekohisob/ai/`, bot `services/ekoAiBot.ts`, standart O'CHIQ: `EKO_AI_ENABLED=false`, alohida `EKO_AI_BOT_TOKEN`):
inspektor o'zbekcha yozadi → model vositalarni chaqiradi → yozuv FAQAT "taklif" (`ekohisob_ai_logs`, `pending`) bo'ladi →
inspektor "Tasdiqlash" tugmasini bossa KOD (`botCore.handleCallback` → `proposals.executeProposal`) bajaradi.
Qoidalar: agent bazaga tegmaydi — hamma amal foydalanuvchining o'z tokeni bilan EkoHisob API orqali (`ekoApi.ts`),
shuning uchun `ekoScope`/audit/STIR takrori o'zgarishsiz ishlaydi; `policy.ts` yagona ruxsat manbai (boshliq faqat o'qiydi);
o'chirish/bekor/tarif vositasi YO'Q (testda nom bo'yicha tekshiriladi) — yangi yozish vositasi qo'shishdan oldin shu qoidani o'qing;
to'lov idempotentligi `Idempotency-Key: ai-<taklifId>`, tasdiq atomik (`claim`). Model BITTA qator: `EKO_AI_MODEL`
(`claude-*` yoki `gemini-*`). Model sinovi: `cd backend && npx tsx scripts/eko-ai-eval.ts --dry` (pulli: `--yes`).

**To'lov yozish yagona yadrosi**: `modules/ekohisob/services/paymentService.ts` (`recordEkoPayment`) —
veb (`controllers/payments.ts`) ham, Telegram dala-boti (`services/ekoFieldBot.ts`) ham SHU
funksiyani chaqiradi. Ichida: FIFO taqsimot, bitta tranzaksiya, talon yopish, kvitansiya,
takroriy to'lov qorovuli (3 daqiqa, `force` bilan o'tkaziladi). To'lov yozadigan yangi joy
paydo bo'lsa — mustaqil nusxa YOZILMASIN, shu yadro chaqirilsin.
Bir kassa operatsiyasi bir necha oyga taqsimlanadi: yozuvlar `groupId` bilan bog'lanadi,
bekor qilish ham butun guruh bo'yicha.
Frontend dizayn tizimi: `frontend/src/modules/ekohisob/ui/` — tokenlar (`tokens.css`) va
primitivlar. Yangi ekranda Tailwind klasslarini qo'lda yozmang, shu papkadan oling.

**EkoHisob ish xavfsizligi (0A)**: `services/leaderLease.ts` — PM2 cluster'da EkoHisob cron'larini va botlarini (`ekoFieldBot`/`ekoAiBot`: `polling:false` + `pollWhileLeader`)
faqat BITTA jarayon yuritadi (ijara `ekohisob_leader_leases`, 30 s / TTL 90 s; SIGTERM/SIGINT'da ijara bo'shaydi — `holdExitUntil` server.ts'ning `process.exit`ini shu tugaguncha ≤2,5 s ushlaydi; favqulodda `EKO_LEADER_FORCE=1` — ijara tekshirilmaydi, takrorlanish xavfi bor).
Yangi EkoHisob cron `scheduler.ts`da `ekoJob('<nom>', fn)` bilan o'raladi va `services/ekoJobs.ts` `EKO_JOBS`ga yoziladi — aks holda "Tizim holati"da ko'rinmaydi.
Pul yaxlitligi: `lib/integrity.ts` (sof, 9 tekshiruv A1–F) + `services/integrityService.ts`, kechasi 03:00 UZT, natija `ekohisob_integrity_runs` (90 kun); O'ZI HECH NARSANI TUZATMAYDI, faqat ko'rsatadi.
Akt-sverka va tekshiruv BIR yuklovchidan oladi (`services/reconciliationLoader.ts`); yangi pul qoidasi/jadvali qo'shilsa — yangi tekshiruv ham qo'shing.
"Tizim holati" (Sozlamalar tabi, faqat admin): `lib/systemStatus.ts` (sof) + `controllers/system.ts` (`/api/ekohisob/system/status|integrity|integrity/run`); env QIYMATI qaytarilmaydi, qo'lda tekshiruv 10 daqiqada 1 marta + audit.

**EkoHisob staging va E2E (0B)**: `EKO_STAGING=1` — SMS simulyatsiya (`providerMsgId='staging'`), botlar o'chiq; ishga tushirgich `backend/scripts/eko-staging-server.ts` (faqat localhost tarmog'i, `.env.staging`, `server.ts` o'zgarmagan), anonimlashtirish `eko-staging-anonymize.ts` (yangi EkoHisob matn ustuni `lib/anonymize.ts` `FIELD_POLICY`ga qo'shilmasa test yiqiladi).
To'lov taqsimoti fixture `lib/__fixtures__/allocation-cases.json` backend (jest) va frontend (`npx vitest run`) uchun umumiy; E2E `frontend/e2e/` (`npm run e2e`, CI'da YO'Q). Yo'riqnoma `docs/ekohisob-staging.md`.

**Qarzni noldan boshlash** (Sozlamalar → Xavfli amallar): `lib/debtReset.ts` (faqat qolgan qarz qadar kutilgan summa kamayadi, hech narsa o'chirilmaydi), eski qiymatlar `ekohisob_debt_resets`da; `OrgSettings.debtStartMonth`dan oldingi oyga oylik qarz yozilmaydi — yangi hisob yozadigan joy shu maydonni hisobga olsin.

**EkoHisob chop etiladigan hujjatlar**: faqat qora-oq (`lib/printDoc.ts`). "Qarzdorlik yo'q" ma'lumotnomasi: qoida `lib/clearance.ts` (O'TGAN oy oxirigacha; qarz bo'lsa hech kimga berilmaydi; o'zgaruvchan rejim / hujjatsiz — admin tasdig'i), jurnal `ekohisob_clearance_certs` (`MLM-yil-NNNNN`), `controllers/clearance.ts`, QR sahifa `/ekohisob/malumotnoma/:token`. Korxona rekvizitlari FAQAT `services/requisites.ts` orqali (tumanda alohida rekvizit bo'lsa to'liq o'sha, aks holda umumiy — bloklar aralashtirilmaydi; `lib/requisites.ts`, jadval `ekohisob_district_requisites`).

**Sement moduli** (5-biznes: sement savdosi, eski mustaqil SEMENT dasturidan; backend `backend/src/modules/sement`, frontend
`frontend/src/modules/sement`, `/sement/*`, alohida kirish `/sement/login` = tashkilot + xodim + parol, sayt egasi paneli `/sement/sa` —
AutoHisob `super_admin` o'z email/paroli bilan). Modeli ATAYLAB eski: tashkilotning BUTUN holati bitta JSON (`sement_accounts.state`),
client butun holatni PUT qiladi — server `lib/statePut.ts` (sof, testlangan: admin-only bo'limlar, parol hash, tiket `usedTonna`,
`__` xizmat kalitlari, tozalashdan keyingi eski saqlashni 409 bilan rad etish) + `lib/stateMerge.ts` (versiya to'qnashuvida qator/to'lov
ro'yxati/tombstone birlashtirish — PUL YO'QOLMASLIGI) ishlatadi; o'qish→birlashtirish→yozish BITTA tranzaksiyada, qator `FOR UPDATE`
bilan qulflanadi (`store.mutateState`). Audit (`lib/audit.ts`, jadval `sement_audit`): orqaga sana/o'chirish/summa kamaytirish bayroqlari.
Xavfli amallar (`/sa/accounts/:acc/wipe|delete`): confirmPhrase (`TOZALASH` / `O'CHIRISH`) + confirmAccount + OLDINDAN majburiy zaxira
(`sement_backups`). `server.ts`da `/api/sement` umumiy limiter va 1mb json parserdan OLDIN ulanadi (holat 25mb gacha, o'z limiteri).
**Saqlash — faqat o'zgargan yozuv** (`PATCH /state {base, changes}`): brauzer `lib/statePatch.js` serverda bor deb bilgan holat bilan farqni (maydon darajasida) yuboradi,
server `lib/statePatch.ts` uni OXIRGI holatga qo'llaydi va `computePut` qoidalaridan o'tkazadi (`patchNext`); javob — tegilgan qatorlar + `base`dan keyin boshqalar o'zgartirganlari
(`__log`: faqat versiya+id, qiymatsiz; yetmasa `full` → `GET /state`). Ikki nusxa bir xil ishlashi shart: umumiy misollar `lib/__fixtures__/patch-cases.json`. Butun holatli `PUT` faqat
nusxadan tiklash va eski ochiq sahifalar uchun qoldi — yangi joyda ISHLATILMASIN (eski nusxa boshqalarning tuzatishini qaytarib yuboradi).
**Yozuvlar jadvalda** (`sement_rows`: slug+bo'lim+id = bitta qator; `sement_accounts.rowsAt` > 0 bo'lsa shu rejim, qolgan mayda bo'limlar `state`da): bo'lish/yig'ish `lib/rowSplit.ts`
(sof), saqlashda faqat tegilgan qatorlar o'qiladi va yoziladi (`store.mutateState(slug, fn, {changes, since})`). Eski tashkilot o'zi ko'chadi (`ensureRows`: server yurganiga 5 daqiqa bo'lgach
birinchi `GET /state`da; majburiy zaxira → yozish → qayta o'qib solishtirish, bitta farq bo'lsa bekor, eski rejim davom etadi, 1 soatdan keyin qayta urinadi).
**Kodni shundan oldingi versiyaga qaytarishdan OLDIN** har tashkilotga `POST /sa/accounts/:acc/storage {mode:'json', confirmAccount}` — aks holda eski kod yozuvlarni ko'rmaydi.
Brauzer boshqalarning yangi yozuvini 8 soniyada bir so'raydi (o'zgarish bo'lmasa server faqat versiyani tekshiradi). 300 dan katta ro'yxat `localStorage`da saqlanmaydi.
**Robot tahlilchi** (`/sement/robot`, faqat admin): `lib/robot/` — `rules.js` (qoidalar, topilma saqlanmaydi — yozuv tuzatilsa o'zi yo'qoladi),
`answers.js` (tayyor savollar), `base.js` (kelish narxi, foyda); tashqi AI YO'Q, brauzerda hisoblanadi; "Yashirish" 30 kun `appSettings.robotHidden`.
Yangi tekshiruv kerak bo'lsa — yangi qoida + test.
**Egasiz yuklar** (`/sement/egasiz`): `lib/loadControl.js` — zavoddan kelgan yuk mijozga yozilishi (`salesRows.recvId`) yoki `recvRows.toStock` bo'lishi shart
(yuklarning 90% dan ko'pi omborga tushmay to'g'ri mijozga ketadi); bog'lanmagan sotuv avval ombordan ketgan deb olinadi. Shu yerda: zavod fayli solishtiruvi
(`matchImport` — qayta yuklash ikkilantirmaydi, tuzatilgan narx/tonna so'raladi) va zavod narxi tuzatish (`components/PriceFix.jsx`, `fixSalePrice` — to'lovli qarz joyida).
**Ombor sanash** (`/sement/sanash`, admin+omborchi): `lib/stockCount.js` — sanash (`count_rows`) qoldiqni O'ZGARTIRMAYDI, faqat admin `fixTons` bilan to'g'rilaydi
(qoldiq formulalariga `fixSum` orqali qo'shiladi); sanashdan keyin eski sanaga kiritilgan yozuv farqni o'zi kichraytiradi, to'g'rilangan bo'lsa "qayta to'g'rilash" so'raladi.
Server: admin bo'lmagan xodim faqat yangi sanash qo'shadi; client yubormagan bo'lim o'chmaydi (`statePut.ts`).
**Sahifa ruxsati**: YAGONA manba `menu.ts` `canOpen` (menyu, havolalar va `App.jsx` darvozasi shundan so'raydi); yangi sahifa menu.ts'ga yozilmasa hech kimga ochilmaydi
(test `lib/access.test.js`). Ma'lumot himoyasi — serverda, YAGONA manba `lib/roleView.ts`: admin bo'lmaganga oylik, zavod to'lovi, haydovchi puli,
sotuvchi/kassirga yukning kelish narxi, omborchiga kassa/bank/Click puli yuborilmaydi (va u ko'rmagan maydonni o'zgartira olmaydi). Yangi maxfiy maydon qo'shilsa — shu yerga ham.
**Zanjir testlari** (`lib/links.test.js`): bitta yozuv qayerga ta'sir qilsa — hammasi yozish/tuzatish/o'chirishda tekshiriladi (tasodifiy amallar, bir necha xodim,
internet uzilishi ham). `lib/testing/host.js` HAQIQIY `DataContext.jsx` va server qoidalarini brauzersiz yuritadi, `testing/check.js` — hamma qoldiq va sahifalar mosligi.
DataContext'da pul/sement yozadigan har o'zgarish shu testga qo'shilsin. Bir bosishda ketma-ket yozuv — `useRows` ref'lari orqali; matndan sana faqat `excelDate.dayOf` (`new Date(matn)` YO'Q — oy-kun almashadi).
**Olingan pulni bekor qilish** — faqat `cancelPayment` (`lib/cancelPayment.js`): qarz to'lovi + kassa + avans birga qaytadi (`group`), avansi ishlatilgan bo'lsa rad etadi.
**Namuna tashkilot**: `/sement/sa` → Yangi tashkilot → "Sinab ko'rish uchun" (`lib/demo.ts`, `demoState.json`, sanalar bugunga suriladi). JSON qo'lda tuzatilmaydi — `cd frontend && node src/modules/sement/lib/testing/demo.js`.
Frontend — eski JSX o'zgarishsiz ko'chirilgan (`allowJs`), `router.jsx` (absolyut yo'llarga `/sement` qo'shadi), `storage.js`
(localStorage kalitlari `sement:` bilan), CSS `.sement-root` ichida. `lib/*.test.js` — `node --test` bilan (jestda EMAS):
`cd frontend && node --test src/modules/sement/lib/*.test.js src/modules/sement/lib/robot/*.test.js`. 1-versiyada YO'Q: Telegram botlar (zayavka, xabarnoma, haydovchi), SMS,
server resurslari sahifasi — `api.js`da stub; ular har tashkilot uchun alohida bot tokeni talab qiladi (alohida dizayn kerak).
Eski mijozning ma'lumoti KO'CHIRILMAGAN (modul bo'sh boshlanadi); `C:\SEMENT\backend\data` va `.env` repoga/serverga tushmasin.

## Telegram xulosalar
- Haftalik rahbar xulosasi (`telegramCommands.broadcastWeeklySummary`) — dushanba 08:30 UZT.
  Xarajat + o'tgan hafta trendi (formatTrend) + "diqqat talab qiladi" (muddati o'tgan moy/filtr,
  14 kun ichida tugaydigan hujjatlar). "So what?" testi: bo'sh va harakat kerak bo'lmasa yuborilmaydi.
- Ops digest (egaga, mijozga emas) — yuqoridagi "Server" bo'limiga qarang.

## Server
- Production: VPS `vps04527`, foydalanuvchi `alisher`, app yo'li `/home/alisher/Avtohisob`
  (BOSH HARF A — deploy.yml git pull shu yerga; Linux case-sensitive). 2026-04'da root:/var/www'dan ko'chirilgan.
- Backup: `scripts/backup.sh` — kunlik cron 02:30, `/home/alisher/backups` (14 kunlik + 6 oylik rotatsiya).
- Deploy: GitHub Actions (`.github/workflows/deploy.yml`), PM2 `wait_ready`.
- **Ops alert** (`backend/src/lib/opsAlert.ts` + `opsDigest.ts`) — mijozlarga ko'rinmaydigan,
  faqat egaga (siz) Telegram kanali: 5xx xatolar (15 daqiqa dedupe) + kunlik 08:00 xulosa
  (foydalanuvchi/mashina soni, xato hisobi, backup yoshi). `.env`da `OPS_ALERT_BOT_TOKEN`/
  `OPS_ALERT_CHAT_ID` sozlanmasa butunlay jim — mavjud botlardan mustaqil, alohida bot kerak.
  `scripts/backup.sh` ham shu tokenlardan xabar yuboradi (backend o'chgan bo'lsa ham ishlaydi).
