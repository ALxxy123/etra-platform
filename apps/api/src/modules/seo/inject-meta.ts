import { BRAND } from '@etra/constants';
import { jsonLdScript, type PageMeta } from './seo.service';

/** Shell tags the page's own card replaces (always). */
const PAGE_TAGS =
  /<meta\s+(?:property="og:(?:title|description|type|url|site_name|locale)"|name="(?:description|robots|twitter:(?:card|title|description))")[^>]*>/gi;
/** Shell image tags, replaced only when the page brings its own image. */
const IMAGE_TAGS = /<meta\s+(?:property="og:image(?::[a-z_]+)?"|name="twitter:image(?::[a-z_]+)?")[^>]*>/gi;
const CANONICAL = /<link\s+rel="canonical"[^>]*>/gi;

/**
 * Replaces the page's title, description and share card in the exported shell.
 *
 * Replace, never append: the shell (apps/web/app/layout.tsx) already carries the
 * site-wide og:* and twitter:* tags, and crawlers read the first of two same-named
 * tags. Appending made every shared link — bootcamps, live meetings — show the
 * generic «إترا — منصة …» card on WhatsApp.
 */
export function injectMeta(html: string, meta: PageMeta): string {
  const tags = [
    `<meta name="description" content="${escapeAttr(meta.description)}">`,
    `<link rel="canonical" href="${escapeAttr(meta.canonical)}">`,
    `<meta property="og:type" content="${meta.type}">`,
    // Same as `openGraph.siteName` in apps/web/app/layout.tsx.
    `<meta property="og:site_name" content="${escapeAttr(BRAND.legalName)}">`,
    `<meta property="og:locale" content="ar_SA">`,
    `<meta property="og:title" content="${escapeAttr(meta.title)}">`,
    `<meta property="og:description" content="${escapeAttr(meta.description)}">`,
    `<meta property="og:url" content="${escapeAttr(meta.canonical)}">`,
    // The shell's 1200×630 site image stays when the page has none: always large.
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escapeAttr(meta.title)}">`,
    `<meta name="twitter:description" content="${escapeAttr(meta.description)}">`,
  ];
  if (meta.noindex) tags.push('<meta name="robots" content="noindex, nofollow">');
  if (meta.image) {
    tags.push(`<meta property="og:image" content="${escapeAttr(meta.image)}">`);
    if (meta.imageWidth) tags.push(`<meta property="og:image:width" content="${meta.imageWidth}">`);
    if (meta.imageHeight) tags.push(`<meta property="og:image:height" content="${meta.imageHeight}">`);
    if (meta.imageAlt) tags.push(`<meta property="og:image:alt" content="${escapeAttr(meta.imageAlt)}">`);
    tags.push(`<meta name="twitter:image" content="${escapeAttr(meta.image)}">`);
  }
  if (meta.jsonLd) tags.push(jsonLdScript(meta.jsonLd));

  let page = html.replace(PAGE_TAGS, '').replace(CANONICAL, '');
  if (meta.image) page = page.replace(IMAGE_TAGS, '');
  return page
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(meta.title)}</title>`)
    .replace('</head>', `${tags.join('')}</head>`);
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
