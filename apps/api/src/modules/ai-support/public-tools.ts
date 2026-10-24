import { z } from 'zod';
import type { BootcampView } from '../courses/bootcamps.service';
import { detectContentFlags } from '../knowledge/knowledge-content';
import type { AiToolDeclaration } from './openrouter.client';
import { POLICY_TOPICS, policyToolSchema, type PolicyTopic } from './policy-tools';
import { publicText } from './privacy';
import { riyadhTime } from './riyadh-time';

const slugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,119}$/);
const listSchema = z.object({}).strict();
const detailSchema = z.object({ slug: slugSchema }).strict();
export type ToolInput =
  | { name: 'list_public_bootcamps' }
  | { name: 'get_public_bootcamp_by_slug'; slug: string }
  | { name: 'get_approved_policy'; topic: PolicyTopic };
export function toolInput(name: string, json: string): ToolInput {
  if (json.length > 2000) throw new Error('invalid_tool');
  const input: unknown = JSON.parse(json);
  if (name === 'list_public_bootcamps') {
    listSchema.parse(input);
    return { name };
  }
  if (name === 'get_public_bootcamp_by_slug')
    return { name, ...detailSchema.parse(input) };
  if (name === 'get_approved_policy')
    return { name, ...policyToolSchema.parse(input) };
  throw new Error('invalid_tool');
}
export const toolDeclarations: AiToolDeclaration[] = [
  {
    type: 'function',
    function: {
      name: 'list_public_bootcamps',
      description:
        'List up to 15 published public bootcamps. The result says whether the list is complete; a capped list is not the complete catalog.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_public_bootcamp_by_slug',
      description:
        'Read one published public bootcamp by slug, including its public FAQs.',
      parameters: {
        type: 'object',
        properties: {
          slug: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,119}$' },
        },
        required: ['slug'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_approved_policy',
      description:
        'Read the approved, verified text of one ETRA policy topic (refund, terms, privacy or about). The reply language selects the locale; the result says plainly when no approved text exists.',
      parameters: {
        type: 'object',
        properties: {
          topic: { type: 'string', enum: Object.keys(POLICY_TOPICS) },
        },
        required: ['topic'],
        additionalProperties: false,
      },
    },
  },
];

/** The most bootcamps one listing returns; also the bound on model context growth from the catalog. */
export const MAX_LISTED_BOOTCAMPS = 15;
/** Per-bootcamp FAQ bounds. Oversized items are dropped (never truncated: half an answer can invert its meaning). */
const MAX_FAQ_ITEMS = 10;
const MAX_FAQ_QUESTION = 200;
const MAX_FAQ_ANSWER = 800;

const DELIVERY_MODES = ['LIVE', 'RECORDED'] as const;
const PROGRAM_STATES = [
  'UNSCHEDULED',
  'AVAILABLE',
  'UPCOMING',
  'RUNNING',
  'ENDED',
] as const;
const ENROLLMENT_STATUSES = ['open', 'sold_out', 'enrollment_closed'] as const;

/** Fields whose value was present but unusable (or inconsistent), named so the model never reads null as a fact. */
const UNAVAILABLE_FIELDS = [
  'title',
  'shortDescription',
  'priceSAR',
  'startsAt',
  'endsAt',
  'enrollmentClosesAt',
  'deliveryMode',
  'programState',
  'enrollmentOpen',
  'enrollmentStatus',
  'seatsLeft',
  'faqs',
] as const;
type UnavailableField = (typeof UNAVAILABLE_FIELDS)[number];

const faqItemSchema = z
  .object({ question: z.string().min(1), answer: z.string().min(1) })
  .strict();

const publicBootcampShape = {
  title: z.string().max(200).nullable(),
  slug: slugSchema,
  shortDescription: z.string().max(1200).nullable(),
  priceSAR: z.number().nonnegative().nullable(),
  currency: z.literal('SAR'),
  // Asia/Riyadh local time with +03:00; never a UTC instant (see riyadh-time.ts).
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  enrollmentClosesAt: z.string().nullable(),
  deliveryMode: z.enum(DELIVERY_MODES).nullable(),
  programState: z.enum(PROGRAM_STATES).nullable(),
  enrollmentOpen: z.boolean().nullable(),
  enrollmentStatus: z.enum(ENROLLMENT_STATUSES).nullable(),
  /** null with seatsLimited=false means "no seat limit"; null with seatsLimited=null means unknown. */
  seatsLeft: z.number().int().nonnegative().nullable(),
  seatsLimited: z.boolean().nullable(),
  url: z.url(),
};
const publicBootcampSchema = z
  .object({
    ...publicBootcampShape,
    unavailable: z.array(z.enum(UNAVAILABLE_FIELDS)).optional(),
  })
  .strict();
const publicBootcampDetailSchema = z
  .object({
    ...publicBootcampShape,
    faqs: z.array(faqItemSchema).max(MAX_FAQ_ITEMS),
    unavailable: z.array(z.enum(UNAVAILABLE_FIELDS)).optional(),
  })
  .strict();

export type PublicBootcamp = z.infer<typeof publicBootcampSchema>;
export type PublicBootcampDetail = z.infer<typeof publicBootcampDetailSchema>;
/** The complete positive allowlist of the list/summary shape (everything except the optional `unavailable`). */
export const PUBLIC_BOOTCAMP_KEYS = Object.keys(publicBootcampShape);

/** Prompt-injection wording in public text is withheld rather than forwarded; the data envelope remains the primary defence. */
function looksLikeInstruction(text: string): boolean {
  return detectContentFlags(text, '').includes('instruction_like');
}

function safeText(
  field: UnavailableField,
  value: unknown,
  max: number,
  unavailable: Set<UnavailableField>,
): string | null {
  if (value == null) return null;
  if (typeof value !== 'string') {
    unavailable.add(field);
    return null;
  }
  if (looksLikeInstruction(value.slice(0, max))) {
    unavailable.add(field);
    return null;
  }
  return publicText(value, max);
}

function localTime(
  field: UnavailableField,
  value: unknown,
  unavailable: Set<UnavailableField>,
): string | null {
  if (value == null) return null;
  const formatted =
    value instanceof Date || typeof value === 'string'
      ? riyadhTime(value)
      : null;
  if (formatted === null) unavailable.add(field);
  return formatted;
}

function listPrice(
  course: BootcampView['course'],
  unavailable: Set<UnavailableField>,
): number | null {
  if (course.isFree === true) return 0;
  const raw: unknown = course.price;
  const price =
    raw == null || (typeof raw === 'string' && raw.trim() === '')
      ? Number.NaN
      : Number(raw);
  if (Number.isFinite(price) && price >= 0) return price;
  unavailable.add('priceSAR');
  return null;
}

function enrollmentStatus(
  view: BootcampView,
  unavailable: Set<UnavailableField>,
): (typeof ENROLLMENT_STATUSES)[number] | null {
  if (view.enrollmentOpen === true) return 'open';
  if (view.enrollmentOpen === false) {
    if (view.closedReason === 'SOLD_OUT') return 'sold_out';
    if (view.closedReason === 'ENROLLMENT_CLOSED') return 'enrollment_closed';
  }
  unavailable.add('enrollmentStatus');
  return null;
}

function faqsOf(
  raw: unknown,
  unavailable: Set<UnavailableField>,
): Array<{ question: string; answer: string }> {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    unavailable.add('faqs');
    return [];
  }
  const kept: Array<{ question: string; answer: string }> = [];
  for (const item of raw) {
    const parsed = z
      .object({
        question: z.string().trim().min(3).max(MAX_FAQ_QUESTION),
        answer: z.string().trim().min(2).max(MAX_FAQ_ANSWER),
      })
      .safeParse(item);
    if (
      !parsed.success ||
      looksLikeInstruction(parsed.data.question) ||
      looksLikeInstruction(parsed.data.answer) ||
      kept.length >= MAX_FAQ_ITEMS
    ) {
      unavailable.add('faqs');
      continue;
    }
    kept.push({
      question: publicText(parsed.data.question, MAX_FAQ_QUESTION) ?? '',
      answer: publicText(parsed.data.answer, MAX_FAQ_ANSWER) ?? '',
    });
  }
  return kept;
}

/**
 * Positive projection of one bootcamp: only the keys below leave this function, whatever the source object carries
 * (a future public-service field never reaches the model by accident). No viewer identity. Unknown, private, draft and
 * deleted records yield `null`, exactly like a record that fails the final strict schema check.
 */
function projectBase(view: BootcampView, unavailable: Set<UnavailableField>) {
  const course = view.course;
  if (
    course.kind !== 'BOOTCAMP' ||
    course.status !== 'PUBLISHED' ||
    course.deletedAt != null ||
    !slugSchema.safeParse(course.slug).success
  )
    return null;
  const seats: unknown = view.seatsLeft;
  const seatsValid = Number.isInteger(seats) && (seats as number) >= 0;
  if (seats !== null && !seatsValid) unavailable.add('seatsLeft');
  const deliveryMode = DELIVERY_MODES.find(
    (mode) => mode === course.deliveryMode,
  );
  if (course.deliveryMode != null && !deliveryMode)
    unavailable.add('deliveryMode');
  else if (course.deliveryMode == null) unavailable.add('deliveryMode');
  const programState = PROGRAM_STATES.find((state) => state === view.state);
  if (!programState) unavailable.add('programState');
  const open: unknown = view.enrollmentOpen;
  if (typeof open !== 'boolean') unavailable.add('enrollmentOpen');
  return {
    title: safeText('title', course.title, 200, unavailable),
    slug: course.slug,
    shortDescription: safeText(
      'shortDescription',
      course.shortDescription,
      1200,
      unavailable,
    ),
    priceSAR: listPrice(course, unavailable),
    currency: 'SAR' as const,
    startsAt: localTime('startsAt', course.startsAt, unavailable),
    endsAt: localTime('endsAt', course.endsAt, unavailable),
    enrollmentClosesAt: localTime(
      'enrollmentClosesAt',
      course.enrollmentClosesAt,
      unavailable,
    ),
    deliveryMode: deliveryMode ?? null,
    programState: programState ?? null,
    enrollmentOpen: typeof open === 'boolean' ? open : null,
    enrollmentStatus: enrollmentStatus(view, unavailable),
    seatsLeft: seatsValid ? (seats as number) : null,
    seatsLimited: seatsValid ? true : seats === null ? false : null,
    url: `https://etra.sa/bootcamps/${encodeURIComponent(course.slug)}`,
  };
}

function withUnavailable<T extends object>(
  value: T,
  unavailable: Set<UnavailableField>,
): T & { unavailable?: UnavailableField[] } {
  return unavailable.size ? { ...value, unavailable: [...unavailable] } : value;
}

export function publicBootcamp(view: BootcampView): PublicBootcamp | null {
  const unavailable = new Set<UnavailableField>();
  const base = projectBase(view, unavailable);
  if (!base) return null;
  const checked = publicBootcampSchema.safeParse(
    withUnavailable(base, unavailable),
  );
  return checked.success ? checked.data : null;
}

/** Detail view for one slug: the summary plus the bootcamp's own public FAQs. Same allowlist discipline. */
export function publicBootcampDetail(
  view: BootcampView,
): PublicBootcampDetail | null {
  const unavailable = new Set<UnavailableField>();
  const base = projectBase(view, unavailable);
  if (!base) return null;
  const faqs = faqsOf((view.course as { faqs?: unknown }).faqs, unavailable);
  const checked = publicBootcampDetailSchema.safeParse(
    withUnavailable({ ...base, faqs }, unavailable),
  );
  return checked.success ? checked.data : null;
}

export interface CatalogListing {
  returned: number;
  complete: boolean;
  note?: string;
}

/**
 * The catalog the model sees: capped, filtered through the positive projection, and honest about the cap. `views` may
 * hold one record more than the cap; that single extra record is how "more exist" is known without a second query.
 */
export function projectCatalog(
  views: readonly BootcampView[],
  max = MAX_LISTED_BOOTCAMPS,
): { publishedBootcamps: PublicBootcamp[]; listing: CatalogListing } {
  const publishedBootcamps = views
    .slice(0, max)
    .map(publicBootcamp)
    .filter((item): item is PublicBootcamp => item !== null);
  const complete = views.length <= max;
  return {
    publishedBootcamps,
    listing: complete
      ? { returned: publishedBootcamps.length, complete }
      : {
          returned: publishedBootcamps.length,
          complete,
          note: 'More published bootcamps exist than are listed here. This list is not the complete catalog.',
        },
  };
}
