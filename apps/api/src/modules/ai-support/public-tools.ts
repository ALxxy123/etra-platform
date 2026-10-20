import { z } from 'zod';
import type { BootcampView } from '../courses/bootcamps.service';
import type { AiToolDeclaration } from './openrouter.client';
import { publicText } from './privacy';
import { riyadhTime } from './riyadh-time';

const slugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,119}$/);
const listSchema = z.object({}).strict();
const detailSchema = z.object({ slug: slugSchema }).strict();
export function toolInput(
  name: string,
  json: string,
):
  | { name: 'list_public_bootcamps' }
  | { name: 'get_public_bootcamp_by_slug'; slug: string } {
  if (json.length > 2000) throw new Error('invalid_tool');
  const input: unknown = JSON.parse(json);
  if (name === 'list_public_bootcamps') {
    listSchema.parse(input);
    return { name };
  }
  if (name === 'get_public_bootcamp_by_slug')
    return { name, ...detailSchema.parse(input) };
  throw new Error('invalid_tool');
}
export const toolDeclarations: AiToolDeclaration[] = [
  {
    type: 'function',
    function: {
      name: 'list_public_bootcamps',
      description:
        'List up to 15 published public bootcamps. A capped list is not the complete catalog.',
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
      description: 'Read one published public bootcamp by slug.',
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
];
/** Positive projection even if a future public service adds private fields. No viewer identity. */
export function publicBootcamp(view: BootcampView) {
  const course = view.course;
  if (
    course.kind !== 'BOOTCAMP' ||
    course.status !== 'PUBLISHED' ||
    course.deletedAt != null ||
    !slugSchema.safeParse(course.slug).success
  )
    return null;
  const price = Number(course.price);
  return {
    title: publicText(course.title, 200),
    slug: course.slug,
    shortDescription: publicText(course.shortDescription, 1200),
    priceSAR: course.isFree
      ? 0
      : Number.isFinite(price) && price >= 0
        ? price
        : null,
    currency: 'SAR',
    // Asia/Riyadh local time with +03:00; never a UTC instant (see riyadh-time.ts).
    startsAt: riyadhTime(course.startsAt),
    endsAt: riyadhTime(course.endsAt),
    deliveryMode: course.deliveryMode,
    enrollmentOpen: view.enrollmentOpen,
    seatsLeft: view.seatsLeft,
    url: `https://etra.sa/bootcamps/${encodeURIComponent(course.slug)}`,
  };
}
