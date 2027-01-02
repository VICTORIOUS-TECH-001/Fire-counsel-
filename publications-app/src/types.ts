export type ArticleStatus =
  | 'published'
  | 'under_review'
  | 'revisions'
  | 'draft'
  | 'declined';

export type ContentType = 'article' | 'pdf';

export type PracticeArea =
  | 'Constitution'
  | 'Contract'
  | 'Criminal'
  | 'Arbitration'
  | 'Corporate'
  | 'Energy'
  | 'Digital Law'
  | 'Taxation';

export interface ArticleBlock {
  id: string;
  type: 'paragraph' | 'heading' | 'subheading' | 'quote' | 'list';
  text: string;
  items?: string[];
  citationRef?: string;
}

export interface Footnote {
  number: number;
  text: string;
}

export interface PdfAttachmentMeta {
  fileName: string;
  fileSize: number;
  pageCount?: number;
  storageKey?: string;
  externalUrl?: string;
  isSeedDemo?: boolean;
}

export interface Article {
  id: string;
  slug: string;
  contentType: ContentType;
  pdf?: PdfAttachmentMeta;
  title: string;
  subtitle: string;
  abstract: string;
  practiceArea: PracticeArea;
  status: ArticleStatus;
  volume: string;
  issue: string;
  year: number;
  pages: string;
  doi: string;
  authorId: string;
  authorName: string;
  authorTitle: string;
  authorAffiliation: string;
  coAuthors?: string[];
  coverImage?: string;
  coverCaption?: string;
  publishedAt: string;
  submittedAt: string;
  updatedAt: string;
  readTimeMinutes: number;
  wordCount: number;
  citationsCount: number;
  keywords: string[];
  keyAuthorities: string[];
  bodyBlocks: ArticleBlock[];
  rawBody?: string;
  footnotes: Footnote[];
  featured?: 'lead' | 'secondary' | null;
  editorNotes?: string;
  reviewerName?: string;
}

export interface AuthorProfile {
  id: string;
  name: string;
  initials: string;
  // Derived from the published articles: no author record exists in the
  // store, so the metadata below is optional and only shown when present.
  title?: string;
  affiliation?: string;
  specialty?: PracticeArea | string;
  location?: string;
  bio?: string;
  barYear?: number;
  isEditor?: boolean;
  emailPublic?: string;
}

export interface JournalIssue {
  id: string;
  volume: string;
  issue: string;
  season: string;
  year: number;
  theme: string;
  editorialNote: string;
  publishedDate: string;
  issn: string;
  coverImage?: string;
}

export type PortalRoute =
  | { name: 'home' }
  | { name: 'issues' }
  | { name: 'authors' }
  | { name: 'article'; slug: string };

export type CitationStyle = 'OSCOLA' | 'APA' | 'Bluebook';
