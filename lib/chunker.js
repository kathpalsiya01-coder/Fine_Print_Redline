// Splits policy text into chunks small enough for the LLM context window,
// with slight overlap so a clause split across a boundary isn't missed.

function chunkText(text, maxChars = 3800, overlapChars = 700) {
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    const end = Math.min(start + maxChars, text.length);
    chunks.push(text.slice(start, end));
    if (end === text.length) break;
    start = end - overlapChars;
  }
  return chunks;
}

window.chunkText = chunkText;
