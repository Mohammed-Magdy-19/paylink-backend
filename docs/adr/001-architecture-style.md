# ADR-001: Architecture Style and Module Boundaries

| الحقل | القيمة |
|---|---|
| **Status** | Proposed |
| **Date** | 2026-12-13 |
| **Owner** | Mohammed (AR1) |
| **Reviewer** | Adham |
| **Related NFRs & Stories** | NFR-1, NFR-4, NFR-6, US-15, US-29, Hard Case 4, Hard Case 8 |
| **Scope Boundary** | يتم حسم أسلوب التواصل بين الوحدات في ADR-002 (AR2)، وملكية الجداول في ADR-003 (AR3)، واختيار الـ Broker في ADR-004 (AR4). |

---

## 1. Context

يمثل PayLink نظاماً خلفياً (Backend) للدفع الإلكتروني للفواتير والمحافظ الرقمية في مصر، يطوره فريق من أربعة طلاب خلال نافذة تسليم مدتها خمسة أيام في Phase 2 مع تشغيل جميع الخدمات محلياً عبر Docker Compose. يدفع العملاء فواتير الكهرباء (`ElectroCo` عبر JSON)، والمياه (`AquaCo` عبر SOAP/XML)، وشحن المحمول (`TopUpNet` عبر Async Callbacks)، والإنترنت الاختياري (`NetCo` عبر Batch CSV). ونظراً لأن النظام يحتفظ بأموال العملاء، فإن صحة العمليات المالية (Money Correctness) تتقدم على السرعة.

يجب أن يخدم هذا التصميم المعماري أربعة متطلبات أساسية من `docs/requirements.md` و `docs/phase-2-plan.md`:
1. **NFR-1 و Hard Case 4 (Correctness):** كل انتقال في حالة الدفع (`Payment State`) مع قيود دفتر الأستاذ الإضافية فقط (`Append-only Ledger Entries`) يجب أن يُحفظ ذرياً في قاعدة بيانات PostgreSQL 18 داخل Database Transaction واحدة، مع قفل صف المحفظة (`SELECT ... FOR UPDATE`) لمنع السحب على المكشوف أو الخصم المزدوج.
2. **NFR-4 و Hard Case 8 (Modifiability):** إضافة مزود خدمة جديد (`Biller`) يجب أن تقتصر على وحدة `Biller Integration` والإعدادات فقط، دون تسريب تفاصيل البروتوكولات أو وحدات القرش (`piasters`) أو التوقيع الرقمي إلى باقي النظام.
3. **NFR-6 (Testability):** يجب أن تصل تغطية الاختبارات لمنطق النطاق (`Domain Logic`) إلى 70% على الأقل في CI، وأن يكون قابلاً للاختبار دون تشغيل NestJS أو PostgreSQL.
4. **مخاطر التسليم والوزن التشغيلي:** أربعة مطورين خلال 5 أيام باستخدام NestJS 10 و TypeScript 5.7 و PostgreSQL 18 و Prisma 7 (`pg` adapter) و `decimal.js` + `dinero.js` و `cockatiel` 3 و `class-validator` / `class-transformer` داخل Docker Compose.

---

## 2. Options Considered

تمت مقارنة أربعة خيارات معمارية أمام NFR-1 و NFR-4 و NFR-6 ومخاطر التسليم (4 مطورين، 5 أيام) وتعقيد Docker Compose:

### Option A: Layered Modular Monolith (بدون Boundary Ports)
تحتوي كل وحدة من الوحدات الثماني على طبقات `controller → service → repository`، وتستدعي الخدمات مكتبات HTTP/SOAP و Prisma مباشرة دون Port Interfaces.
- **Pros:** أبسط هيكل مجلدات، أسرع بداية كتابة للكود، وقاعدة بيانات واحدة تسهل ACID Transactions (`NFR-1`).
- **Cons:** تتسرب تفاصيل HTTP/SOAP و Prisma إلى منطق النطاق، مما يصعّب Unit Testing دون قواعد بيانات أو NestJS (`NFR-6`) ويرفع خطر تسرب البروتوكولات (`NFR-4`).

### Option B: Full Hexagonal Modular Monolith Everywhere
تطبيق معمارية Ports and Adapters بالكامل في جميع الوحدات الثماني (Inbound/Outbound Ports و Adapter Mappers لكل تعامل داخلي وخارجي).
- **Pros:** أعلى مستوى من العزل وقابلية الاختبار في كل وحدة (`NFR-4`، `NFR-6`).
- **Cons:** يضيف Boilerplate كبيراً لوحدات بسيطة مثل `Biller Catalog` أو `Accounts`، مما يبطئ فريقاً من 4 طلاب في مدة 5 أيام (مخاطر تسليم عالية) دون عائد إضافي حقيقي مقارنة بـ Option D.

### Option C: Microservices per Module from the Start
تشغيل كل وحدة من الوحدات الثماني كخدمة NestJS مستقلة بقاعدة بيانات خاصة وشبكة تواصل منفصلة.
- **Pros:** عزل فيزيائي كامل وإمكانية نشر مستقلة (`NFR-4` على مستوى العمليات).
- **Cons:** يكسر ميزة ACID Transaction الواحدة في قاعدة البيانات (`NFR-1` يتطلب Distributed Sagas معقدة للحجز والقيود)، ويضيف 8+ حاويات في Docker Compose مع مخاطر تسليم حرجة في مشروع مدته 5 أيام.

### Option D: Pragmatic Hybrid Modular Monolith (المقترح)
تستخدم كل وحدة من الوحدات الثماني بنية من أربع طبقات (`api/`, `application/`, `domain/`, `infrastructure/` + `index.ts`)، مع وضع **Ports and Adapters عند الحدود الخارجية وطبقة التخزين فقط** (مزودو الفواتير عبر `BillerAdapter`، ومزود الإشعارات، وساعة النظام `Clock`، والـ Broker المستقبلي، و Repositories).
- **Pros:** يحافظ على ACID Transaction واحدة (`NFR-1`)؛ يبقي `domain/` بلغة TypeScript خالصة لتحقيق تغطية `>= 70%` دون NestJS أو PostgreSQL (`NFR-6`)؛ يعزل بروتوكولات المزودين خلف `BillerAdapter` كـ Anti-Corruption Layer (`NFR-4`، Hard Case 8)؛ ويتجنب التعقيد الزائد في الوحدات الداخلية البسيطة.
- **Cons:** يتطلب التزام الفريق وقواعد CI Lint (`D1`) لمنع `domain/` من استيراد `infrastructure/` أو تجاوز `index.ts`.

### مصفوفة القرار النوعية (Qualitative Decision Matrix)

*(تقييمات نوعية فقط؛ تقييمات مخاطر التسليم وبساطة Docker Compose هي افتراضات فريق العمل بناءً على `docs/phase-2-plan.md` §4.5 و §5.2.)*

| المعيار | Option A (Layered) | Option B (Full Hexagonal) | Option C (Microservices) | Option D (Hybrid Monolith) |
|---|---|---|---|---|
| **NFR-1** (ذرية القيود والحالة) | High | High | Low | **High** |
| **NFR-4** (عزل المزودين / HC 8) | Medium | High | High | **High** |
| **NFR-6** (قابلية اختبار Domain >= 70%) | Low | High | Medium | **High** |
| **أمان التسليم** *(Assumption: 4 devs, 5 days)* | High | Medium | Low | **High** |
| **بساطة Docker Compose** *(Assumption)* | High | High | Low | **High** |

---

## 3. Patterns Considered (النطاق البنيوي، Plan §6)

| Pattern | Classification | السبب |
|---|---|---|
| **Anti-Corruption Layer (ACL)** | **Core** | يعزل بروتوكولات المزودين المختلفة (REST/JSON و SOAP/XML و Async Callbacks و CSV Batch والـ piasters والتوقيع) داخل `Biller Integration` خلف `BillerAdapter` لحماية نماذج النطاق (`NFR-4`، Hard Case 8). |
| **Gateway Offloading (in-app)** | **Core** | يجمع التحقق من الصلاحيات و DTO Validation Pipe و Correlation ID و Request Logging كـ Global Guards و Interceptors في NestJS دون تشغيل Gateway Container منفصل. |
| **Backends for Frontends (BFF)** | **Considered** | لم يُبنَ: يخدم PayLink واجهة API موحدة (تطبيق الموبايل/الوكلاء ولوحة الإدارة والدعم)، وإضافة BFF منفصل تزيد عبء التشغيل دون حاجة تجميعية مستقلة. |
| **Gateway Routing and Aggregation** | **Considered** | لم يُبنَ: جميع الوحدات الثماني تعمل داخل عملية Monolith واحدة، لذا يتولى NestJS Routing توجيه الطلبات مباشرة دون API Gateway خارجي. |
| **Sidecar and Ambassador** | **Considered** | لم يُبنَ: تعمل سياسات الصمود (`cockatiel` 3) والتسجيل (`nestjs-pino`) داخل التطبيق؛ إضافة Sidecar لكل حاوية تعقد Docker Compose دون فائدة في 3 أسابيع. |
| **Deployment Stamps** | **Considered** | لم يُبنَ: حمل العمل الجامعي في منطقة واحدة (100 payments/s في `NFR-2`) لا يتطلب نسخاً متعددة عبر Stamps. |

---

## 4. Decision (Proposed)

نقترح اعتماد **Option D: Pragmatic Hybrid Modular Monolith** على NestJS 10 + TypeScript 5.7 + PostgreSQL 18 + **Prisma 7 (`pg` adapter)**:

1. **الوحدات الثماني (`app/src/modules/<module>/`):** `accounts-wallet` (`Accounts and Wallet`)، و `biller-catalog` (`Biller Catalog`)، و `payment-processing` (`Payment Processing`)، و `biller-integration` (`Biller Integration`)، و `fees-commissions` (`Fees and Commissions`)، و `notifications` (`Notifications`)، و `fraud-checks` (`Fraud Checks`)، و `reconciliation` (`Reconciliation`). تملك كل وحدة مدخلاً عاماً وحيداً `index.ts` وأربعة مجلدات داخلية: `api/` و `application/` و `domain/` و `infrastructure/`.
2. **Ports and Adapters عند الحدود الخارجية والتخزين:**
   - تُعرَّف Outbound Ports (`BillerAdapter` و `NotificationSender` و `Clock` و `BrokerPublisher` و Repository Interfaces) كـ TypeScript Interfaces مقترنة بـ NestJS Injection Tokens في `domain/` أو `application/` وتُنفَّذ في `infrastructure/`.
   - تعمل `Biller Integration` كـ Anti-Corruption Layer: تبقى سياسات `cockatiel` 3 (Retry و Circuit Breaker و Bulkhead و Timeout) و Biller DTOs وتحويلات XML/CSV والـ piasters محصورة بالكامل داخل `biller-integration/infrastructure/`.
3. **طبقة Domain نقية:** يحتوي مجلد `domain/` على Entities و Value Objects و Domain Services وقواعد الحالة والرسوم والاحتيال فقط، مع منع أي استيراد من `@nestjs/*` أو `@prisma/client` أو `axios` أو `cockatiel`.
4. **Shared Kernel (`app/src/shared/`):** يضم فقط `money/` و `errors/` و `config/` و `validation/` و `db/`، دون أي منطق أعمال:
   - يستخدم مجلد `money/` مكتبة `decimal.js` (مغلفة داخل `Money` Value Object، وبالتكامل مع `dinero.js` للتخزين والعرض الآمن للعملة) لإجراء الحسابات العشرية الدقيقة وتجنب أخطاء JavaScript Float، مع تقريب صريح (`ROUND_HALF_UP`) قبل التحويل إلى minor units (piasters).
   - **Prisma 7 (`pg` adapter)** هو الـ ORM النهائي المعتمد (وليس TypeORM)، ويُدار عبر Client واحد في `shared/db/`. تتولى مستودعات `infrastructure/` وحدها التعامل مع Prisma، وتُنفَّذ أقفال الصفوف (`SELECT ... FOR UPDATE`) و Advisory Locks عبر `$queryRaw` داخل `infrastructure/` Repositories فقط.
5. **حدود Database Transaction:** تدير Application Services العمليات الذرية (تغيير الحالة + قيود دفتر الأستاذ + سجل التدقيق) عبر Transaction Runner مشترك (`prisma.$transaction(...)`)، ولا تُنفَّذ أي مكالمات HTTP/SOAP للمزودين داخل Database Transaction أبداً.
6. **توحيد مخطط المكونات (Diagram Replacement):** سيتم حذف المخطط القديم `docs/design/diagrams/component-modules.mmd` واستبداله بالمخطط الجديد `docs/design/diagrams/arch-component-layers.mmd` لتجنب وجود مخططي مكونات مكررين (تنفيذاً لقرار Q4).

**الخيارات المرفوضة:** Option A (ضعف عزل الـ Domain لاختبارات `NFR-6`)، و Option B (تكلفة Boilerplate مرتفعة لجدول 5 أيام)، و Option C (مخاطر Distributed Transactions على `NFR-1` وتعقيد Docker Compose).

---

## 5. Module Dependency Rules and CI Enforcement (للمهمة D1)

### مصفوفة الاعتماديات المسموحة عبر الواجهات العامة

يمثل كل سهم علاقة `"يجوز استدعاء الواجهة العامة (@modules/<name>) لـ"` (يُحسم أسلوب التواصل — استدعاء متزامن أم أحداث أم Broker — في **ADR-002 / AR2**):

| المصدر | الواجهات العامة المسموح باستدعائها (`@modules/<name>`) |
|---|---|
| `API Boundary / Controllers` | `payment-processing`, `accounts-wallet`, `biller-catalog`, `reconciliation`, `shared/config` |
| `payment-processing` | `accounts-wallet`, `biller-catalog`, `fees-commissions`, `fraud-checks`, `biller-integration`, `notifications` |
| `biller-integration` | `payment-processing` *(تسليم Async Callbacks فقط)* |
| `reconciliation` | `biller-integration`, `payment-processing` |
| `fraud-checks` | `accounts-wallet` *(مستوى الحساب وحالته)*, `payment-processing` *(استعلام الإجمالي اليومي، أو عبر AR2/AR3)* |
| `accounts-wallet`, `biller-catalog`, `fees-commissions`, `notifications` | لا يوجد *(وحدات طرفية تعتمد على `shared/` فقط)* |

*(ملاحظة مهمة: `Audit Log` ليس وحدة نطاق مستقلة؛ بل تكتب كل وحدة سجلات التدقيق عبر Repository مشترك في `shared/db/`، بينما تبقى `Configuration` خدمة مشتركة تحت `shared/config/`.)*

### قواعد CI Lint وقت الترجمة (Compile-Time Rules لـ `D1`)
1. **المدخل العام فقط:** يُمنع استيراد وحدة من وحدة أخرى إلا عبر `@modules/<name>` (`app/src/modules/<name>/index.ts`).
2. **عزل Biller DTOs:** يُمنع استيراد أي ملف ضمن `app/src/modules/biller-integration/**/*.dto.ts` خارج مجلد `app/src/modules/biller-integration/`.
3. **نقاء طبقة Domain (`TODO(AR1)`):** يُمنع استيراد `@nestjs/*` أو `@prisma/client` أو `@prisma/*` أو `axios` أو `cockatiel` أو `../infrastructure/**` داخل `app/src/modules/*/domain/**`.
4. **عزل Prisma 7:** يُحصر استيراد `@prisma/client` و `@prisma/adapter-pg` داخل `app/src/shared/db/**` و `app/src/modules/*/infrastructure/**/*.repository.ts`، ويُحصر استخدام `$queryRaw` في الـ Repositories فقط.
5. **عزل مكتبات المال:** يُحصر استيراد `decimal.js` و `dinero.js` داخل `app/src/shared/money/**` فقط، ولا يُستدعى `.toNumber()` إلا داخل `Money` بعد التقريب إلى minor units صحيحة (`piasters`).

---

## 6. Consequences

### الإيجابيات
- إمكانية اختبار منطق النطاق (`Fee Strategy` و `Payment State Machine` و `Fraud Chain` و `Money`) بسرعة عالية دون الحاجة إلى NestJS أو PostgreSQL (`NFR-6`).
- إضافة مزود فواتير جديد تقتصر على Adapter واحد داخل `biller-integration/infrastructure/` والإعدادات (`NFR-4`، Hard Case 8).
- ضمان ذرية المال في قاعدة بيانات واحدة (`NFR-1`) دون Distributed Two-Phase Commit.
- التخلص من الازدواجية في المخططات عبر استبدال `component-modules.mmd` بالمخطط المعتمد `arch-component-layers.mmd`.

### التحديات والتكاليف
- التزام الـ Repositories بتحويل حقول Prisma `Decimal` إلى `Money` عبر النصوص (`string`) وليس الأرقام العائمة.
- ضرورة صيانة ملف `index.ts` لكل وحدة والالتزام بقواعد الحدود في المراجعات والـ CI.

### المخاطر والافتراضات غير المتحققة
1. **اختبار `@modules/<name>`:** لم يُتحقق بعد من عمل Alias `@modules/<name>` معاً في `nest build` و `ts-jest` و `dependency-cruiser`.
2. **حدود Prisma 7 في المعاملات والأقفال:** يفتقر Prisma 7 إلى واجهة أصلية لـ `SELECT ... FOR UPDATE` ويفرض مهلة 5 ثوانٍ افتراضياً على Interactive `$transaction` (بحسب الوثائق، غير مختبر محلياً بعد).
3. **التحويل بين Prisma `Decimal` و `decimal.js`:** يُفترض عدم توافقهما المباشر، لذا يتم التحويل عبر `.toString()` داخل Repository Mappers.

---

## 7. Open Questions for the Team Meeting

1. **اعتماد Option D:** تأكيد اختيار `Pragmatic Hybrid Modular Monolith` وتحويل حالة ADR-001 إلى `Accepted`.
2. **اصطلاح المدخل العام:** تأكيد `@modules/<name>` بعد التحقق منه مع `nest build` و `ts-jest` و `dependency-cruiser` في `A1`/`D1` (البديل: مسارات نسبية `../<module>`).
3. **تمرير سياق Transaction:** تحديد هل يُمرَّر Prisma `tx` client صراحةً إلى دوال الـ Repository أم عبر `AsyncLocalStorage` (`nestjs-cls`) قبل بدء `A4` و `B4a`.
4. **حد استعلام الإجمالي اليومي في `Fraud Checks`:** الحسم في `AR2`/`AR3` هل يستعلم `Fraud Checks` عن إجمالي اليوم من `Payment Processing` أم يتسلمه كمعامل.
5. **التحقق من إعداد Prisma 7:** اختبار إعداد Prisma 7 مع `@prisma/adapter-pg` عملياً (مهلة Interactive Transaction، واستخدام `$queryRaw` لأقفال `SELECT ... FOR UPDATE` و Advisory Locks، وتحويل Prisma `Decimal` إلى `Money` عبر النصوص) قبل بدء `A2` و `A5`.
