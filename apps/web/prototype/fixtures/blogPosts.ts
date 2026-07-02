export const BLOG_TOPIC_FILTERS = ['الكل', 'برمجية', 'تصميم', 'تقنية'] as const
export type BlogTopicFilter = (typeof BLOG_TOPIC_FILTERS)[number]

export type BlogTopic = 'برمجية' | 'تصميم' | 'تقنية'

export type BlogContentBlock =
  | { type: 'p'; text: string }
  | { type: 'h2'; text: string }
  | { type: 'figure'; alt: string; caption?: string }

export type BlogAuthor = {
  name: string
  role: string
  bio: string
}

export type BlogPost = {
  slug: string
  title: string
  topic: BlogTopic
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
