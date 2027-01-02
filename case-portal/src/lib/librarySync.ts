// Saving a case from the case portal also puts it in the Fire Counsel Library.
// The library is the browser's own store, so the judgment the student saved is
// there in the shelf, opens in the reader, can be listened to, and works with no
// connection. This module turns a published case into the document the reader
// understands.
import type { LegalCase } from '../data/cases';
import {
  libraryDocumentId,
  markdownSections,
  removeLibraryDocument,
  saveLibraryDocument,
} from '../../../library-bridge.mjs';

/** The library id of a saved case: stable, so saving again keeps the notes. */
export function savedCaseLibraryId(legalCase: { id?: string; slug?: string; title?: string }): string {
  return libraryDocumentId('case', legalCase.slug || legalCase.id || legalCase.title || 'untitled');
}

/** The whole judgment as readable markdown: facts, issue, held, ratio, dicta. */
export function caseLibraryText(legalCase: LegalCase): string {
  const head = [`# ${legalCase.title}`];
  if (legalCase.citation) head.push(`**${legalCase.citation}**`);
  const line = [
    legalCase.court,
    legalCase.year ? String(legalCase.year) : '',
    legalCase.subject,
    legalCase.jurisdiction,
  ].filter(Boolean).join(' · ');
  if (line) head.push(line);
  if (legalCase.judges) head.push(`Judges: ${legalCase.judges}`);
  if (legalCase.headlinePrinciple) head.push(`**Principle:** ${legalCase.headlinePrinciple}`);
  if (legalCase.summaryHook) head.push(legalCase.summaryHook);

  const body = markdownSections([
    { heading: 'Facts', body: legalCase.facts },
    { heading: 'Issues', body: legalCase.issues },
    { heading: 'Held', body: legalCase.held },
    // The reasoning and the judgment are read as prose; the lists above stay lists.
    { heading: 'Ratio decidendi', body: legalCase.ratio },
    { heading: 'Obiter dicta', body: legalCase.obiterDicta || '' },
    { heading: 'Statutes considered', body: legalCase.statutes },
    { heading: 'Exam keywords', body: legalCase.examKeywords },
    { heading: 'Exam focus', body: legalCase.application?.examFocus || '' },
    { heading: 'How to apply it', body: legalCase.application?.examSteps || [] },
    {
      heading: 'In real life',
      body: (legalCase.application?.realLife || [])
        .filter((scenario) => scenario?.title || scenario?.description)
        .map((scenario) => `${scenario.title}: ${scenario.description}`),
    },
    { heading: 'Distinguish it', body: legalCase.application?.distinguishWith || '' },
    { heading: 'Judgment', body: legalCase.fullText || '' },
  ]);

  return `${head.join('\n\n')}\n\n${body}\n`;
}

/**
 * Puts a saved case in the library. Resolves to true when it is stored. A browser
 * that refuses its own storage (private windows, a full disk) must never stop a
 * student from saving the case to their study list, so failures are reported, not
 * thrown.
 */
export async function saveCaseToLibrary(legalCase: LegalCase): Promise<boolean> {
  try {
    await saveLibraryDocument({
      id: savedCaseLibraryId(legalCase),
      title: legalCase.title,
      author: legalCase.court || 'Fire Counsel Law Library',
      format: 'md',
      text: caseLibraryText(legalCase),
      pageCount: 0,
      savedFrom: 'case-portal',
      sourceUrl: legalCase.officialUrl || legalCase.pdfUrl || '',
    });
    return true;
  } catch (error) {
    console.warn('The case could not be added to the library', error);
    return false;
  }
}

/** Un-saving a case takes it out of the shelf, keeping anything written in it. */
export async function removeCaseFromLibrary(legalCase: LegalCase): Promise<void> {
  try {
    await removeLibraryDocument(savedCaseLibraryId(legalCase));
  } catch (error) {
    console.warn('The case could not be removed from the library', error);
  }
}
