// Saving a publication also puts it in the Fire Counsel Library. An article is
// stored as readable text; a PDF edition is stored as the file itself, so the
// library can open it, read it aloud and keep it on the device with no connection.
import type { Article } from '../types';
import {
  libraryDocumentExists,
  libraryDocumentId,
  libraryReaderUrl,
  removeLibraryDocument,
  saveLibraryDocument,
} from '../../../library-bridge.mjs';

/** The library id of a saved publication: stable, so saving again keeps notes. */
export function publicationLibraryId(article: Pick<Article, 'id' | 'slug'>): string {
  return libraryDocumentId('publication', article.slug || article.id);
}

export function publicationLibraryReaderUrl(article: Pick<Article, 'id' | 'slug'>): string {
  return libraryReaderUrl(publicationLibraryId(article));
}

/** The article as the library reader shows it: headings, quotes, lists, notes. */
export function articleLibraryText(article: Article): string {
  const head = [`# ${article.title}`];
  if (article.subtitle) head.push(`*${article.subtitle}*`);
  const issueLine = [article.volume, article.issue].filter(Boolean).join(', ');
  const meta = [
    article.authorName,
    article.authorAffiliation,
    article.practiceArea,
    [issueLine, article.year ? `(${article.year})` : ''].filter(Boolean).join(' '),
    article.pages ? `pp. ${article.pages}` : '',
    article.doi ? `DOI ${article.doi}` : '',
  ].filter(Boolean).join(' · ');
  if (meta) head.push(meta);
  if (article.abstract) head.push(`## Abstract\n\n${article.abstract}`);

  const blocks = (article.bodyBlocks || []).map((block) => {
    const text = String(block.text || '').trim();
    if (block.type === 'list') {
      const items = (block.items || []).map((item) => `- ${String(item).trim()}`).filter((item) => item !== '-');
      if (!items.length && !text) return '';
      return `${text ? `${text}\n\n` : ''}${items.join('\n')}`;
    }
    if (!text) return '';
    if (block.type === 'heading') return `## ${text}`;
    if (block.type === 'subheading') return `### ${text}`;
    if (block.type === 'quote') return `> ${text}`;
    return text;
  }).filter(Boolean);
  if (blocks.length) head.push(blocks.join('\n\n'));

  if (article.keywords?.length) head.push(`## Keywords\n\n${article.keywords.map((word) => `- ${word}`).join('\n')}`);
  if (article.keyAuthorities?.length) head.push(`## Key authorities\n\n${article.keyAuthorities.map((authority) => `- ${authority}`).join('\n')}`);
  if (article.footnotes?.length) {
    head.push(`## Notes\n\n${article.footnotes.map((note) => `${note.number}. ${note.text}`).join('\n')}`);
  }
  return `${head.join('\n\n')}\n`;
}

export interface SavePublicationResult {
  id: string;
  readerUrl: string;
}

/**
 * Puts a publication in the library. A written article is stored as text; a PDF
 * edition is downloaded once and kept as the file, so it reads and speaks offline.
 * Throws only when the browser's own storage refuses the document, so the reader
 * can tell the student.
 */
export async function savePublicationToLibrary(
  article: Article,
  options: { pdfUrl?: string | null } = {},
): Promise<SavePublicationResult> {
  const id = publicationLibraryId(article);
  if (article.contentType === 'pdf') {
    if (!options.pdfUrl) throw new Error('This PDF is not ready yet. Open it once, then save it.');
    const response = await fetch(options.pdfUrl);
    if (!response.ok) throw new Error('The PDF could not be downloaded for your library.');
    const bytes = await response.blob();
    const fileName = article.pdf?.fileName || `${article.slug || article.id}.pdf`;
    const file = new File([bytes], fileName, { type: 'application/pdf' });
    await saveLibraryDocument({
      id,
      title: article.title,
      author: article.authorName,
      format: 'pdf',
      blob: file,
      text: '',
      pageCount: article.pdf?.pageCount || 0,
      savedFrom: 'publications',
      sourceUrl: `/publications/${article.slug || article.id}`,
    });
  } else {
    await saveLibraryDocument({
      id,
      title: article.title,
      author: article.authorName,
      format: 'md',
      text: articleLibraryText(article),
      savedFrom: 'publications',
      sourceUrl: `/publications/${article.slug || article.id}`,
    });
  }
  return { id, readerUrl: libraryReaderUrl(id) };
}

/** True when this publication is already in the shelf. */
export function publicationInLibrary(article: Pick<Article, 'id' | 'slug'>): Promise<boolean> {
  return libraryDocumentExists(publicationLibraryId(article));
}

/** Takes the publication out of the shelf, keeping anything written in it. */
export async function removePublicationFromLibrary(article: Pick<Article, 'id' | 'slug'>): Promise<void> {
  await removeLibraryDocument(publicationLibraryId(article));
}
