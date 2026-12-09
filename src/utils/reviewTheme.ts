/**
 * Shared distressed-paper obsidian & muted-crimson 90-point score visual styling helpers for Reviews.
 */

export function getScoreVisualStyle(score: number | null | undefined): {
  badgeClass: string;
  textClass: string;
  barClass: string;
  tierRu: string;
  tierEn: string;
} {
  if (typeof score !== 'number' || !Number.isFinite(score)) {
    return {
      badgeClass: 'bg-[#0E0E12] border-[rgba(228,231,236,0.07)] text-[#636975]',
      textClass: 'text-[#636975]',
      barClass: 'bg-white/15',
      tierRu: 'Нет оценок',
      tierEn: 'No ratings',
    };
  }
  if (score >= 82) {
    return {
      badgeClass:
        'bg-[#1D0B0E] border-[#8B1E24]/55 text-[#E4E7EC]',
      textClass: 'text-[#E4E7EC]',
      barClass: 'bg-gradient-to-r from-[#6B1218] via-[#8B1E24] to-[#B0343C]',
      tierRu: 'Культовый релиз',
      tierEn: 'Iconic Release',
    };
  }
  if (score >= 70) {
    return {
      badgeClass:
        'bg-[#170C0E] border-[#7A141A]/45 text-[#E4E7EC]',
      textClass: 'text-[#CFA0A5]',
      barClass: 'bg-gradient-to-r from-[#5A1116] to-[#8B1E24]',
      tierRu: 'Сильная работа',
      tierEn: 'Strong Work',
    };
  }
  if (score >= 55) {
    return {
      badgeClass:
        'bg-[#121216] border-[rgba(228,231,236,0.14)] text-[#E4E7EC]',
      textClass: 'text-[#E4E7EC]',
      barClass: 'bg-gradient-to-r from-[#636975] to-[#C8CDD5]',
      tierRu: 'Достойно',
      tierEn: 'Solid',
    };
  }
  if (score >= 40) {
    return {
      badgeClass:
        'bg-[#0F0F13] border-[rgba(228,231,236,0.09)] text-[#A8AEBA]',
      textClass: 'text-[#A8AEBA]',
      barClass: 'bg-gradient-to-r from-[#454A54] to-[#8B919E]',
      tierRu: 'Неровно',
      tierEn: 'Mixed',
    };
  }
  return {
    badgeClass:
      'bg-[#0B0B0E] border-[rgba(228,231,236,0.07)] text-[#636975]',
    textClass: 'text-[#636975]',
    barClass: 'bg-[#3E434D]',
    tierRu: 'Мимо вайба',
    tierEn: 'Off Vibe',
  };
}

export function formatReviewDate(dateStr?: string | null, lang: 'ru' | 'en' = 'ru'): string {
  if (!dateStr) return '';
  const iso = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T') + 'Z';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
