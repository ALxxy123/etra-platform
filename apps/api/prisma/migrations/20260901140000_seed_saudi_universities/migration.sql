-- بذر الجامعات السعودية ونطاقاتها البريدية.
--
-- كان جدول `universities` يُملأ من لوحة الأدمن وحدها، فبقي فارغاً في الإنتاج:
-- كل بريد جامعي يُصنَّف «جامعة غير مدعومة» ويُدفع صاحبه إلى مسار الإثبات
-- اليدوي. أي أن خصم الطالب كان معطَّلاً بالكامل لا لعطبٍ في الشيفرة بل
-- لغياب البيانات التي تعتمد عليها.
--
-- النطاق يُكتب جذراً بلا `@` وبأحرف صغيرة، والمطابقة في
-- `university-domain.ts` تشمل النطاقات الفرعية على حدّ نقطة — فـ
-- `student.ksu.edu.sa` يُقبل بلا سطر إضافي هنا.
--
-- `ON CONFLICT (slug) DO NOTHING`: الهجرة لا تدهس صفّاً عدّله الأدمن، ولا
-- تفشل إن كان قد أضاف جامعة بنفسه قبل تشغيلها.

INSERT INTO "universities" ("id", "name", "slug", "acceptedDomains", "active", "createdAt", "updatedAt")
VALUES
  -- الجامعات الحكومية
  (gen_random_uuid(), 'جامعة الملك سعود', 'king-saud', ARRAY['ksu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الملك عبدالعزيز', 'king-abdulaziz', ARRAY['kau.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الملك فهد للبترول والمعادن', 'kfupm', ARRAY['kfupm.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الملك خالد', 'king-khalid', ARRAY['kku.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الملك فيصل', 'king-faisal', ARRAY['kfu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الإمام محمد بن سعود الإسلامية', 'imam', ARRAY['imamu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة أم القرى', 'umm-alqura', ARRAY['uqu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'الجامعة الإسلامية بالمدينة المنورة', 'islamic-madinah', ARRAY['iu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الإمام عبدالرحمن بن فيصل', 'iau', ARRAY['iau.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الأميرة نورة بنت عبدالرحمن', 'pnu', ARRAY['pnu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الملك سعود بن عبدالعزيز للعلوم الصحية', 'ksau-hs', ARRAY['ksau-hs.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة طيبة', 'taibah', ARRAY['taibahu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة القصيم', 'qassim', ARRAY['qu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الطائف', 'taif', ARRAY['tu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة حائل', 'hail', ARRAY['uoh.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة جازان', 'jazan', ARRAY['jazanu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الجوف', 'jouf', ARRAY['ju.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الباحة', 'baha', ARRAY['bu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة تبوك', 'tabuk', ARRAY['ut.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة نجران', 'najran', ARRAY['nu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الحدود الشمالية', 'northern-border', ARRAY['nbu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الأمير سطام بن عبدالعزيز', 'psau', ARRAY['psau.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة شقراء', 'shaqra', ARRAY['su.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة المجمعة', 'majmaah', ARRAY['mu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة جدة', 'jeddah', ARRAY['uj.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة حفر الباطن', 'hafr-albatin', ARRAY['uhb.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة بيشة', 'bisha', ARRAY['ub.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الملك عبدالله للعلوم والتقنية', 'kaust', ARRAY['kaust.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'الجامعة السعودية الإلكترونية', 'seu', ARRAY['seu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الأمير سلطان', 'psu', ARRAY['psu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'المؤسسة العامة للتدريب التقني والمهني', 'tvtc', ARRAY['tvtc.gov.sa'], true, now(), now()),
  -- الجامعات والكليات الأهلية
  (gen_random_uuid(), 'جامعة الفيصل', 'alfaisal', ARRAY['alfaisal.edu'], true, now(), now()),
  (gen_random_uuid(), 'جامعة اليمامة', 'yamamah', ARRAY['yu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة دار العلوم', 'dar-aluloom', ARRAY['dau.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الأمير محمد بن فهد', 'pmu', ARRAY['pmu.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة سليمان الراجحي', 'sr', ARRAY['sr.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة عفت', 'effat', ARRAY['effatuniversity.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة دار الحكمة', 'dar-alhekma', ARRAY['dah.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الأعمال والتكنولوجيا', 'ubt', ARRAY['ubt.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة رياض العلم', 'riyadh-elm', ARRAY['riyadh.edu.sa'], true, now(), now()),
  (gen_random_uuid(), 'جامعة الملك سلمان الدولية', 'ksiu', ARRAY['ksiu.edu.sa'], true, now(), now())
ON CONFLICT ("slug") DO NOTHING;
