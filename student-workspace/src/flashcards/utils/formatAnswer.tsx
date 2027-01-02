import type { ReactNode } from "react";

const SECTION_HEADING_RE =
  /^(issue|rule|principle|elements?|application|analysis|holding|ratio|conclusion|exception|exceptions|authority|note|remedy|remedies|holding\/ratio)\s*:/i;

const NUMBERED_RE = /^\s*(?:\d+[.)]|\([a-zA-Z0-9]{1,3}\)|[-•*])\s+(.+)/;

function renderInlineEmphasis(text: string): ReactNode {
  // Highlight short bold markers (**...**) safely without dangerouslySetInnerHTML
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-[#140a00]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

/**
 * Formats legal card backs cleanly so multi-element rules, IRAC sections,
 * and numbered tests are scannable on the orange card face.
 */
export function renderStructuredLegalAnswer(text: string): ReactNode {
  const cleaned = text.trim();
  if (!cleaned) return null;

  // Split inline numbered clauses if written on one paragraph (e.g. "1) ... 2) ... 3) ...")
  const expanded = cleaned
    .replace(/\s+(?=\(\s*[a-d]\s*\)\s+[A-Z])/g, "\n")
    .replace(/([;:.])\s+(?=(?:[1-9]\.)\s+[A-Z])/g, "$1\n");

  const lines = expanded
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length <= 1) {
    return <p className="leading-[1.56]">{renderInlineEmphasis(cleaned)}</p>;
  }

  const blocks: ReactNode[] = [];
  let currentList: Array<{ marker: string; content: string }> = [];

  const flushList = (keyBase: number) => {
    if (currentList.length === 0) return;
    blocks.push(
      <ol key={`list-${keyBase}`} className="fc-v-ans-list">
        {currentList.map((item, idx) => (
          <li key={idx} className="fc-v-ans-item">
            <span className="fc-v-ans-marker">{item.marker}</span>
            <span>{renderInlineEmphasis(item.content)}</span>
          </li>
        ))}
      </ol>
    );
    currentList = [];
  };

  lines.forEach((line, idx) => {
    const numMatch = line.match(/^(\d+[.)]|\([a-zA-Z0-9]{1,3}\)|[-•*])\s+(.+)/);
    if (numMatch && NUMBERED_RE.test(line)) {
      currentList.push({
        marker: numMatch[1].replace(/^[-•*]$/, "•"),
        content: numMatch[2],
      });
      return;
    }

    flushList(idx);

    const headingMatch = line.match(SECTION_HEADING_RE);
    if (headingMatch) {
      const label = headingMatch[1];
      const rest = line.slice(headingMatch[0].length).trim();
      blocks.push(
        <div key={`sec-${idx}`} className="fc-v-ans-sec">
          <span className="fc-v-ans-tag">{label}</span>
          {rest && <span className="ml-1.5">{renderInlineEmphasis(rest)}</span>}
        </div>
      );
      return;
    }

    blocks.push(
      <p key={`p-${idx}`} className="fc-v-ans-para">
        {renderInlineEmphasis(line)}
      </p>
    );
  });

  flushList(lines.length);

  return <div className="fc-v-ans-structured">{blocks}</div>;
}
