export type ContentType = 'article';

export interface Article {
  id: string;
  slug: string;
  contentType: ContentType;
  title: string;
  subtitle: string;
  abstract: string;
  practiceArea: string;
  status: 'published';
  category: string;
  featured: boolean;
  authorId: string;
  authorName: string;
  authorTitle: string;
  authorAffiliation: string;
  coverImage: string | null;
  coverCaption: string;
  seoTitle: string;
  metaDescription: string;
  publishedAt: string;
  updatedAt: string;
  year: number;
  readTimeMinutes: number;
  views: number;
  keywords: string[];
  authorities: string[];
  hashtags: string[];
  doi: string;
  contentHtml: string;
  featuredImageAlt: string;
  isFallback: boolean;
}

export interface AuthorProfile {
  id: string;
  name: string;
  initials: string;
  title: string;
  articleCount: number;
  latestPublishedAt: string | null;
  totalViews: number;
}

export type PortalRoute =
  | { name: 'home' }
  | { name: 'authors' }
  | { name: 'article'; slug: string };

export type CitationStyle = 'OSCOLA' | 'APA' | 'Bluebook';
