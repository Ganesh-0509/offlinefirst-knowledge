/**
 * Calculate estimated reading time for text content
 * Based on average reading speed of 200 words per minute
 */

export function estimateReadingTime(text: string): number {
  // Remove markdown formatting for accurate word count
  const plainText = text
    .replace(/```[\s\S]*?```/g, "") // Remove code blocks
    .replace(/`[^`]+`/g, "") // Remove inline code
    .replace(/#{1,6}\s/g, "") // Remove headings
    .replace(/[*_~`]/g, "") // Remove formatting
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") // Keep link text only
    .trim();

  // Count words (split on whitespace and filter empty strings)
  const wordCount = plainText.split(/\s+/).filter((word) => word.length > 0).length;

  // Calculate minutes (200 words per minute, minimum 1 minute)
  const minutes = Math.max(1, Math.ceil(wordCount / 200));

  return minutes;
}

/**
 * Format reading time for display
 */
export function formatReadingTime(minutes: number): string {
  if (minutes === 1) return "1 min read";
  if (minutes < 60) return `${minutes} min read`;

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;

  if (remainingMinutes === 0) {
    return hours === 1 ? "1 hour read" : `${hours} hours read`;
  }

  return `${hours}h ${remainingMinutes}m read`;
}

/**
 * Get total reading time for a lesson
 */
export function getLessonReadingTime(sections: Array<{ markdown: string }>): number {
  const combined = sections.map((section) => section.markdown).join("\n\n");
  return estimateReadingTime(combined);
}
