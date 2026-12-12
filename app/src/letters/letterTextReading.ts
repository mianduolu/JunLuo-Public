/** Decode only a complete pair left behind by the former JSON-as-lines reader. */
export function readLegacyLetterText(title: string, content: string) {
  const titleToken = /^("(?:[^"\\]|\\.)*")\s*,\s*$/su.exec(title.trim());
  const bodyToken = /^("(?:[^"\\]|\\.)*")\s*[,}\]]+\s*$/su.exec(content.trim());
  if (!titleToken || !bodyToken) return { title, content };
  try {
    const decodedTitle: unknown = JSON.parse(titleToken[1]);
    const decodedBody: unknown = JSON.parse(bodyToken[1]);
    if (typeof decodedTitle === 'string' && typeof decodedBody === 'string' && decodedBody.trim()) {
      return { title: decodedTitle.trim(), content: decodedBody.trim() };
    }
  } catch { /* Incomplete or ambiguous prose remains untouched. */ }
  return { title, content };
}

/** Use a reading copy for display. */
export function getLetterReadingText(letter: { direction: string; title: string; content: string }) {
  return letter.direction === 'ai-to-you' || letter.direction === 'ai-to-future-you'
    ? readLegacyLetterText(letter.title, letter.content)
    : { title: letter.title, content: letter.content };
}
