import { Article, ArticleBlock, CitationStyle } from '../types';

export function formatCitation(article: Article, style: CitationStyle): string {
  const authorParts = article.authorName.trim().split(/\s+/);
  const surname = authorParts.length > 1 ? authorParts[authorParts.length - 1] : article.authorName;
  const initials = authorParts
    .slice(0, -1)
    .map((n) => `${n[0]}.`)
    .join(' ');
  const volNum = article.volume.replace(/^Volume\s+/i, '').trim() || 'XII';
  const issueNum = article.issue.replace(/^Issue\s+/i, '').trim() || '2';

  switch (style) {
    case 'OSCOLA':
      return `${article.authorName}, '${article.title}' (${article.year}) ${volNum}(${issueNum}) Fire Counsel Law Review ${article.pages}`;
    case 'APA':
      return `${surname}${initials ? `, ${initials}` : ''} (${article.year}). ${article.title}. Fire Counsel Law Review, ${volNum}(${issueNum}), ${article.pages}. https://doi.org/${article.doi}`;
    case 'Bluebook':
      return `${article.authorName}, ${article.title}, ${volNum} Fire Counsel L. Rev. ${article.pages} (${article.year}).`;
  }
}

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

export function estimateReadTime(wordCount: number): number {
  return Math.max(1, Math.round(wordCount / 210));
}

export function parseRawBodyToBlocks(rawBody: string): ArticleBlock[] {
  const lines = rawBody.split(/\r?\n/);
  const blocks: ArticleBlock[] = [];
  let buffer: string[] = [];
  let listBuffer: string[] = [];
  let counter = 1;

  const flushParagraph = () => {
    if (buffer.length > 0) {
      const text = buffer.join(' ').trim();
      if (text) {
        blocks.push({ id: `blk-${counter++}`, type: 'paragraph', text });
      }
      buffer = [];
    }
  };

  const flushList = () => {
    if (listBuffer.length > 0) {
      blocks.push({
        id: `blk-${counter++}`,
        type: 'list',
        text: '',
        items: [...listBuffer],
      });
      listBuffer = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }

    if (line.startsWith('### ')) {
      flushParagraph();
      flushList();
      blocks.push({
        id: `blk-${counter++}`,
        type: 'subheading',
        text: line.slice(4).trim(),
      });
      continue;
    }

    if (line.startsWith('## ')) {
      flushParagraph();
      flushList();
      blocks.push({
        id: `blk-${counter++}`,
        type: 'heading',
        text: line.slice(3).trim(),
      });
      continue;
    }

    if (line.startsWith('> ')) {
      flushParagraph();
      flushList();
      blocks.push({
        id: `blk-${counter++}`,
        type: 'quote',
        text: line.slice(2).trim(),
      });
      continue;
    }

    if (line.startsWith('- ') || line.startsWith('* ')) {
      flushParagraph();
      listBuffer.push(line.slice(2).trim());
      continue;
    }

    flushList();
    buffer.push(line);
  }

  flushParagraph();
  flushList();
  return blocks;
}

export function serializeBlocksToRawBody(blocks: ArticleBlock[]): string {
  return blocks
    .map((block) => {
      switch (block.type) {
        case 'heading':
          return `## ${block.text}`;
        case 'subheading':
          return `### ${block.text}`;
        case 'quote':
          return `> ${block.text}`;
        case 'list':
          return (block.items || []).map((item) => `- ${item}`).join('\n');
        default:
          return block.text;
      }
    })
    .join('\n\n');
}

export function formatReadableDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getStatusLabel(status: Article['status']): string {
  switch (status) {
    case 'published':
      return 'Published';
    case 'under_review':
      return 'Under Review';
    case 'revisions':
      return 'Revisions Requested';
    case 'draft':
      return 'Draft';
    case 'declined':
      return 'Declined';
  }
}

export function getStatusColorClass(status: Article['status']): string {
  switch (status) {
    case 'published':
      return 'text-[#22C55E]';
    case 'under_review':
      return 'text-[#FFB02E]';
    case 'revisions':
      return 'text-[#FF8A00]';
    case 'draft':
      return 'text-[#A1A1AA]';
    case 'declined':
      return 'text-[#EF4444]';
  }
}

export function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

export function getBlockWordCount(blocks: ArticleBlock[]): number {
  const text = blocks
    .map((b) => (b.type === 'list' ? (b.items || []).join(' ') : b.text))
    .join(' ');
  return countWords(text);
}
