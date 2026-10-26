import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GUIDANCE_LAB_POLICY,
  assignGuidanceProjectSchema,
  guidanceQuestionSchema,
  guidanceVersionContentSchema,
} from '@etra/validators';
import { contentCompletenessIssues } from '../src/modules/guidance/catalog/version-content-validation';
import { publishIssues } from '../src/modules/guidance/packages/package-rules';
// Pure JavaScript fixtures are shared with the local seed CLI.
// @ts-ignore -- The script intentionally has no generated declarations.
import { SKILLS, tracks, PACKAGES, DEMO_PROJECT_TEMPLATES, assertLocalDemoDatabase, createDemoPackageData } from './guidance-demo-content.mjs';
// @ts-ignore -- The script intentionally has no generated declarations.
import { DEMO_QUESTIONS } from './guidance-demo-questions.mjs';

const skillIds = new Map<string, string>(SKILLS.map(([slug]: [string], index: number) => [
  slug,
  `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
]));
const skill = (slug: string) => {
  const id = skillIds.get(slug);
  if (!id) throw new Error(`Unknown fixture skill: ${slug}`);
  return id;
};

describe('R1 local guidance content fixtures', () => {
  it('provides both pilot tracks with complete, valid learning and assessment paths', () => {
    const fixtures = tracks(skill);
    expect(fixtures.map((track: { slug: string }) => track.slug)).toEqual([
      'demo-backend-web', 'demo-data-analysis',
    ]);
    for (const track of fixtures) {
      const content = guidanceVersionContentSchema.parse(track.content);
      expect(contentCompletenessIssues(content), track.slug).toEqual([]);
      expect(content.requirements.length).toBeGreaterThanOrEqual(5);
      for (const milestone of content.milestones) {
        for (const part of ['problem', 'concept', 'demo', 'practice', 'acceptanceCriteria'] as const) {
          expect(milestone[part]?.length, `${track.slug}/${milestone.key}/${part}`).toBeGreaterThan(20);
        }
        expect(milestone.challenges.some((challenge) => !challenge.isBaseline)).toBe(true);
        expect(milestone.skillIds.length).toBeGreaterThan(0);
        expect(milestone.evidenceTypes.length).toBeGreaterThan(0);
      }
      expect(content.milestones.flatMap((milestone) => milestone.challenges)
        .filter((challenge) => challenge.isBaseline)).toHaveLength(1);
      expect(content.rubrics.every((rubric) => rubric.criteria.some((criterion) => criterion.isCritical))).toBe(true);
    }
  });

  it('has validated Basic and Pro project briefs tied to each track rubric', () => {
    for (const track of tracks(skill)) {
      const rubrics = new Set(track.content.rubrics.map((rubric: { key: string }) => rubric.key));
      for (const tier of ['BASIC', 'PRO']) {
        const project = DEMO_PROJECT_TEMPLATES[track.slug][tier];
        expect(rubrics.has(project.rubricKey)).toBe(true);
        expect(assignGuidanceProjectSchema.safeParse({
          title: project.title,
          brief: project.brief,
          deliverables: project.deliverables,
          evidenceTypes: project.evidenceTypes,
          rubricId: '00000000-0000-4000-8000-000000000099',
        }).success).toBe(true);
      }
    }
  });

  it('publishes only Basic and Pro fixture offers with the actual workspace scope', () => {
    const sellable = PACKAGES.filter((pkg: { status: string }) => pkg.status === 'PUBLISHED');
    expect(sellable.map((pkg: { tier: string }) => pkg.tier)).toEqual(['BASIC', 'PRO']);
    for (const pkg of sellable) {
      const data = createDemoPackageData(pkg, 'admin-fixture');
      expect(publishIssues(data.versions.create)).toEqual([]);
      expect(data.versions.create.entitlements).toContainEqual({ key: 'labs.workspace_access', value: 1 });
      expect(data.versions.create.entitlements.some((item: { key: string }) =>
        ['labs.credit_limit', 'labs.concurrent_sessions', 'career.mock_interview', 'mentor.switch_requests'].includes(item.key))).toBe(false);
      expect(data.versions.create.summary).toContain('دون حوسبة مستضافة');
      expect(pkg.labPolicy).toEqual(GUIDANCE_LAB_POLICY);
    }
  });

  it('keeps Ultimate unpublished and rejects attempts to publish its incomplete offer', () => {
    const pkg = PACKAGES.find((entry: { tier: string }) => entry.tier === 'ULTIMATE');
    const data = createDemoPackageData(pkg, 'admin-fixture');
    expect(data.versions.create.status).toBe('DRAFT');
    expect(data.versions.create).not.toHaveProperty('publishedAt');
    expect(data.versions.create).not.toHaveProperty('publishedById');
    expect(() => createDemoPackageData({ ...pkg, status: 'PUBLISHED' }, 'admin-fixture')).toThrow();
  });

  it('validates every assessment fixture against its skill/question contract', () => {
    for (const raw of DEMO_QUESTIONS) {
      const { skill: slug, ...question } = raw;
      expect(guidanceQuestionSchema.safeParse(slug ? { ...question, skillId: skill(slug) } : question).success).toBe(true);
    }
  });

  it('refuses remote databases and production, including IPv6 loopback correctly', () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      expect(() => assertLocalDemoDatabase(`postgresql://fixture:fixture@${host}/etra_test`, 'test')).not.toThrow();
    }
    expect(() => assertLocalDemoDatabase('postgresql://fixture:fixture@db.example/etra_test', 'test')).toThrow();
    expect(() => assertLocalDemoDatabase('postgresql://fixture:fixture@localhost/etra_test', 'production')).toThrow();
  });

  it('does not rewrite published versions or learner entitlement snapshots on reseed', () => {
    const source = readFileSync(new URL('./seed-guidance-demo.mjs', import.meta.url), 'utf8');
    expect(source).not.toMatch(/guidanceTrackVersion\.update/);
    expect(source).not.toMatch(/guidanceEnrollment\.(?:update|delete)/);
    expect(source).toContain('guidanceEnrollment.count({ where })');
    expect(source).toContain('تُركت كما هي');
    expect(source).toContain('تُرك كما هو');
  });
});
