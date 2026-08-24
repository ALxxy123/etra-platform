export const ALL_TOPICS = 'الكل'

/** تصنيف المقال كما سُجّل في الباكند. غائب حتى يُسنده الأدمن. */
export type BlogTopic = string

/**
 * قائمة التصنيفات تُبنى من المقالات المنشورة فعلاً، بدل ثلاثة أسماء ثابتة
 * في الكود كانت تعرض فلاتر لا يطابقها مقال واحد.
 */
export function blogTopicFilters(): string[] {
  const topics = Array.from(
    new Set(BLOG_POSTS.map((post) => post.topic).filter((t): t is string => Boolean(t))),
  )
  return [ALL_TOPICS, ...topics]
}

export type BlogContentBlock =
  | { type: 'p'; text: string }
  | { type: 'h2'; text: string }
  | { type: 'figure'; alt: string; caption?: string }

export type BlogAuthor = {
  name: string
  /** لا يُختلق منصب ولا سيرة لكاتب حقيقي — يُخفيان حين يغيبان. */
  role?: string
  bio?: string
}

export type BlogPost = {
  slug: string
  title: string
  topic?: BlogTopic
  gradient: 'a' | 'b' | 'c' | 'd'
  date: string
  readMin: string
  excerpt: string
  seoTitle: string
  seoDescription: string
  author: BlogAuthor
  content: BlogContentBlock[]
  isFeatured?: boolean
}

export const BLOG_POSTS: BlogPost[] = []

export function replaceBlogPosts(posts: BlogPost[]) {
  BLOG_POSTS.splice(0, BLOG_POSTS.length, ...posts)
}

export function getFeaturedPost(): BlogPost | undefined {
  return BLOG_POSTS.find((post) => post.isFeatured) ?? BLOG_POSTS[0]
}

export function getPostBySlug(slug?: string): BlogPost | undefined {
  return BLOG_POSTS.find((post) => post.slug === slug)
}

export function getRelatedPosts(post: BlogPost, limit = 3): BlogPost[] {
  return BLOG_POSTS.filter((candidate) => candidate.slug !== post.slug)
    .sort((a, b) => Number(b.topic === post.topic) - Number(a.topic === post.topic))
    .slice(0, limit)
}
