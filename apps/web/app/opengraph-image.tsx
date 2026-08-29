import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BRAND } from '@etra/constants';
import { ImageResponse } from 'next/og';

/**
 * صورة معاينة الرابط (واتساب، تويتر، لينكدإن). تُولَّد وقت البناء وتخرج ملفاً
 * ثابتاً — لا تُرسم عند الطلب.
 *
 * ١٢٠٠×٦٣٠ لأنه المقاس الذي تتوقّعه المنصّات: الشعار المربّع ١٦٠٠×١٦٠٠ كان
 * يُقصّ أو يُصغَّر إلى مصغّرة جانبية، وهو أسوأ ما يظهر لمنصّة تنتشر بالمشاركة.
 */
// نصّ بديل فقط: لا يمرّ بـSatori فلا يقيّده طول السطر.
export const alt = BRAND.metaDescription;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// إلزامي مع `output: 'export'`: بدونه يعدّها Next مساراً يُرسم عند الطلب
// ويفشل البناء، لأن التصدير الثابت بلا خادم يرسم.
export const dynamic = 'force-static';

/**
 * أول مسار موجود من قائمة مرشّحة — نفس نمط `certificate-pdf.ts::loadFontBytes`،
 * فمجلّد العمل يختلف بين `next build` وأدوات الاختبار.
 */
function readFirst(candidates: string[]): Buffer {
  for (const candidate of candidates) {
    try {
      return readFileSync(candidate);
    } catch {
      continue;
    }
  }
  throw new Error(`لم يُعثر على أيٍّ من: ${candidates.join(' | ')}`);
}

/**
 * Satori لا يقرأ woff2، وكل خطوط `apps/web/fonts` بهذه الصيغة. نعيد استعمال
 * خطّ الشهادات (OTF) بدل تكرار ملفّ خطّ في المستودع.
 */
function loadBrandFont(): Buffer {
  return readFirst([
    join(process.cwd(), '../api/assets/fonts/etra-sans-regular.otf'),
    join(process.cwd(), 'apps/api/assets/fonts/etra-sans-regular.otf'),
    join(process.cwd(), '../../apps/api/assets/fonts/etra-sans-regular.otf'),
  ]);
}

/**
 * Satori (محرّك `ImageResponse`) **لا ينفّذ خوارزمية Unicode ثنائية الاتجاه**:
 * يشكّل حروف كل كلمة عربية صحيحةً، لكنه يرصّ الكلمات من اليسار لليمين، فتُقرأ
 * «التعليمية إترا منصة» بدل «منصة إترا التعليمية». و`direction: 'rtl'` لا
 * يعالجها (جُرّب — بلا أثر) لأنه يرتّب عناصر flex لا الكلمات داخل نصّ واحد.
 *
 * فنعكس ترتيب الكلمات هنا ليخرج الرصّ صحيحاً. مقصور على هذه الصورة: بقيّة
 * الموقع HTML حقيقي يطبّق المتصفّح فيه الاتجاه الصحيح تلقائياً.
 */
function rtl(text: string): string[] {
  return text.trim().split(/\s+/).reverse();
}

/**
 * سطر عربي بترتيب كلمات صحيح.
 *
 * `display: 'block'` لا flex: حاوية flex تجعل Satori يعامل كل كلمة عنصراً
 * ويوزّعها، فتُفتح فجوة في منتصف السطر.
 *
 * ⚠️ وقياس Satori لعرض بعض الكلمات العربية الطويلة يظل غير دقيق فيترك فراغاً
 * زائداً بعدها — لا يعالجه `gap` ولا `whiteSpace` ولا فصل الكلمات لعناصر.
 * لذلك أبقِ سطور هذه الصورة **قصيرة**، وافحص الناتج بصرياً بعد أي تعديل نصّي.
 */
function RtlLine({
  text,
  style,
}: {
  text: string;
  style: Record<string, unknown>;
}) {
  return (
    <div style={{ display: 'block', textAlign: 'center', ...style }}>
      {rtl(text).join(' ')}
    </div>
  );
}

function loadLogo(): Buffer {
  return readFirst([
    join(process.cwd(), 'public/etralogo.png'),
    join(process.cwd(), 'apps/web/public/etralogo.png'),
  ]);
}

export default async function OpengraphImage() {
  const font = loadBrandFont();
  const logo = `data:image/png;base64,${loadLogo().toString('base64')}`;

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#0b0817',
          // وهج بلون الهوية يمنع المساحة الداكنة الميتة
          backgroundImage:
            'radial-gradient(circle at 50% 18%, #2a1364 0%, #0b0817 62%)',
          fontFamily: 'EtraSans',
          padding: 64,
        }}
      >
        {/* الشعار بخلفية بيضاء مدمجة، فيُقدَّم على بطاقة بيضاء مقصودة بدل
            مربّع أبيض يبدو خطأً على الخلفية الداكنة. */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 188,
            height: 188,
            borderRadius: 40,
            background: '#ffffff',
          }}
        >
          {/* Satori يرسم صورة ثابتة وقت البناء ولا يفهم `next/image` — الوسم
              الخام هو الخيار الوحيد هنا، ولا علاقة له بأداء تحميل الصفحة. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logo} width={150} height={150} alt="" />
        </div>
        <RtlLine
          text="منصة إترا"
          style={{
            fontSize: 72,
            fontWeight: 400,
            color: '#ffffff',
            marginTop: 36,
          }}
        />
        {/* ركائز مختصرة لا `BRAND.metaDescription`: التحذير أعلاه يوجب سطوراً
            قصيرة، ووصف الميتا أطول من أن يقيسه Satori بلا فراغات زائدة. */}
        <RtlLine
          text="دورات ومعسكرات وورش وإرشاد"
          style={{ fontSize: 32, color: '#c9b6ff', marginTop: 18 }}
        />
        <div
          style={{
            display: 'flex',
            marginTop: 40,
            height: 6,
            width: 180,
            borderRadius: 999,
            background: '#863bff',
          }}
        />
      </div>
    ),
    {
      ...size,
      fonts: [{ name: 'EtraSans', data: font, style: 'normal', weight: 400 }],
    },
  );
}
