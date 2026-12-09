import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth, authFetch } from '../context/AuthContext.js';
import { useI18n } from '../context/I18nContext.js';
import { usePlayer } from '../context/PlayerContext.js';
import { ReviewCatalogItem, ReviewItem, ReviewTargetType } from '../types/index.js';
import { REVIEW_CRITERIA, safeJson } from '../utils/logic.js';
import { formatHandle, renderEquippedBadge, renderEquippedTitle } from '../utils/cosmetics.js';
import { formatReviewDate, getScoreVisualStyle } from '../utils/reviewTheme.js';
import { ProxiedImage } from '../components/ProxiedMedia.js';
import { ReactionBar } from '../components/ReactionBar.js';
import {
  ExistingUserReview,
  ReviewEditorModal,
  ReviewEditorTarget,
} from '../components/ReviewEditorModal.js';
import {
  Award,
  Edit3,
  FileText,
  Play,
  Plus,
  Sparkles,
  Star,
  TrendingUp,
  Clock,
  Flame,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';

const DEFAULT_AVATAR = '/assets/aistudio/photo_2026-09-21_19-56-44_8c854c0f.jpg';

export const ReviewsView: React.FC = () => {
  const { user, openAuth } = useAuth();
  const { lang } = useI18n();
  const { playTrack, currentTrack, isPlaying } = usePlayer();

  const [catalog, setCatalog] = useState<{
    albums: ReviewCatalogItem[];
    singles: ReviewCatalogItem[];
    tracks: ReviewCatalogItem[];
    my_reviews: Record<string, ExistingUserReview>;
  }>({ albums: [], singles: [], tracks: [], my_reviews: {} });
  const [catalogLoading, setCatalogLoading] = useState(true);

  const [leaderboardTab, setLeaderboardTab] = useState<ReviewTargetType>('album');
  const [feedType, setFeedType] = useState<'all' | ReviewTargetType>('all');
  const [onlyText, setOnlyText] = useState(false);
  const [sortBy, setSortBy] = useState<'popular' | 'newest' | 'top'>('popular');

  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expandedReviewIds, setExpandedReviewIds] = useState<Record<string, boolean>>({});

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorTarget, setEditorTarget] = useState<ReviewEditorTarget | null>(null);
  const [editorExisting, setEditorExisting] = useState<ExistingUserReview | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 4200);
  }, []);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const res = await authFetch('/api/reviews/catalog', {
        cache: 'no-store',
      });
      const data = await safeJson<any>(res, {});
      if (res.ok) {
        setCatalog({
          albums: Array.isArray(data.albums) ? data.albums : [],
          singles: Array.isArray(data.singles) ? data.singles : [],
          tracks: Array.isArray(data.tracks) ? data.tracks : [],
          my_reviews: data.my_reviews || {},
        });
      }
    } catch {
      // Non-fatal
    } finally {
      setCatalogLoading(false);
    }
  }, [user?.id]);

  const loadFeed = useCallback(async () => {
    setFeedLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      if (feedType !== 'all') params.set('target_type', feedType);
      if (onlyText) params.set('only_text', '1');
      params.set('sort', sortBy);
      params.set('limit', '60');

      const res = await authFetch(`/api/reviews?${params.toString()}`, { cache: 'no-store' });
      const data = await safeJson<{ reviews?: ReviewItem[]; error?: string }>(res, { reviews: [] });
      if (res.ok) {
        setReviews(Array.isArray(data.reviews) ? data.reviews : []);
      } else {
        setLoadError(data.error || 'Не удалось загрузить ленту рецензий.');
      }
    } catch {
      setLoadError('Ошибка соединения при загрузке рецензий.');
    } finally {
      setFeedLoading(false);
    }
  }, [feedType, onlyText, sortBy]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  const leaderboardItems = useMemo(() => {
    const raw =
      leaderboardTab === 'album'
        ? catalog.albums
        : leaderboardTab === 'single'
          ? catalog.singles
          : catalog.tracks;

    const rated = raw
      .filter((item) => item.avg_score !== null && item.ratings_count > 0)
      .sort((a, b) => {
        if ((b.avg_score || 0) !== (a.avg_score || 0)) return (b.avg_score || 0) - (a.avg_score || 0);
        if (b.ratings_count !== a.ratings_count) return b.ratings_count - a.ratings_count;
        return a.title.localeCompare(b.title);
      });

    if (rated.length > 0) return { items: rated.slice(0, 8), hasRatings: true };
    return { items: raw.slice(0, 6), hasRatings: false };
  }, [catalog, leaderboardTab]);

  const openNewReview = (target?: ReviewEditorTarget | null, existing?: ExistingUserReview | null) => {
    if (!user) {
      openAuth('login');
      return;
    }
    setEditorTarget(target || null);
    setEditorExisting(existing || null);
    setEditorOpen(true);
  };

  const handleOpenTargetRelease = (params: {
    target_type: ReviewTargetType;
    target_id: string;
    album_id?: string | null;
  }) => {
    if (params.target_type === 'single') {
      window.dispatchEvent(
        new CustomEvent('navigate-notification', {
          detail: { targetType: 'single', targetId: params.target_id, targetLink: `/archive?single=${encodeURIComponent(params.target_id)}` },
        })
      );
      return;
    }
    const albId = params.target_type === 'album' ? params.target_id : params.album_id;
    if (albId) {
      window.dispatchEvent(
        new CustomEvent('navigate-notification', {
          detail: { targetType: 'album', targetId: albId, targetLink: `/archive?album=${encodeURIComponent(albId)}` },
        })
      );
    } else {
      window.dispatchEvent(new CustomEvent('navigate-tab', { detail: 'archive' }));
    }
  };

  const handlePlayAudioTarget = (
    e: React.MouseEvent,
    params: {
      id: string;
      title: string;
      audio_url?: string | null;
      has_local_audio?: boolean;
      cover_url?: string | null;
      duration_seconds?: number;
      subtitle?: string | null;
    }
  ) => {
    e.stopPropagation();
    const hasAudio = Boolean(params.has_local_audio || (params.audio_url && params.audio_url.trim().length > 0));
    if (!hasAudio || !params.audio_url) return;
    playTrack(
      {
        id: params.id,
        title: params.title,
        audio_url: params.audio_url,
        has_local_audio: params.has_local_audio,
        duration_seconds: params.duration_seconds || 0,
        cover_url: params.cover_url || undefined,
        album_title: params.subtitle || 'deathmarried',
      },
      []
    );
  };

  const goToProfile = (nickname?: string) => {
    if (!nickname) return;
    window.dispatchEvent(new CustomEvent('navigate-profile', { detail: nickname }));
  };

  const handleReviewSaved = (payload: {
    status: 'approved' | 'pending';
    xp_awarded: number;
    is_edit: boolean;
    deleted?: boolean;
  }) => {
    if (payload.deleted) {
      showToast(lang === 'ru' ? 'Оценка удалена.' : 'Rating removed.');
    } else if (payload.status === 'pending') {
      showToast(
        lang === 'ru'
          ? 'Рецензия отправлена на модерацию. После одобрения текст появится в ленте и начислится XP.'
          : 'Review sent to moderation. Once approved, it will appear in the feed and grant XP.'
      );
    } else if (payload.xp_awarded > 0) {
      showToast(
        lang === 'ru'
          ? `Оценка опубликована! Начислено +${payload.xp_awarded} XP.`
          : `Rating published! Earned +${payload.xp_awarded} XP.`
      );
    } else {
      showToast(lang === 'ru' ? 'Оценка сохранена и опубликована.' : 'Rating saved and published.');
    }
    loadCatalog();
    loadFeed();
  };

  return (
    <div className="w-full touch-pan-y">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-6 space-y-8 animate-fadeIn">
        <ReviewEditorModal
          isOpen={editorOpen}
          onClose={() => setEditorOpen(false)}
          initialTarget={editorTarget}
          initialExistingReview={editorExisting}
          catalog={catalog}
          onSaved={handleReviewSaved}
        />

        {/* Toast Feedback */}
        {toastMsg && (
          <div className="fixed bottom-32 sm:bottom-24 right-4 sm:right-6 left-4 sm:left-auto z-[90] max-w-md px-4 py-3 rounded-xl bg-[#121216] border border-[#8B1E24]/55 text-xs text-[#E4E7EC] shadow-2xl flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-[#A8242C] shrink-0" />
            <span className="leading-snug">{toastMsg}</span>
          </div>
        )}

        {/* Editorial Header */}
        <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-6 border-b border-[rgba(228,231,236,0.06)]">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.22em] font-medium text-[#A8242C]">
              <Award className="w-3.5 h-3.5" />
              <span>{lang === 'ru' ? 'Рейтинг сообщества · Шкала 90 баллов' : 'Community Rating · 90-Point Scale'}</span>
            </div>
            <h1 className="aod-serif-heading text-2xl sm:text-4xl text-[#E6E8EE] font-normal leading-[1.14]">
              {lang === 'ru' ? 'Рецензии и оценки' : 'Reviews & Ratings'}
            </h1>
            <p className="text-sm text-[#A8AEBA] leading-relaxed">
              {lang === 'ru'
                ? 'Оценивайте альбомы, EP, синглы и треки deathmarried по 5 критериям. Быстрая оценка публикуется сразу (+5 XP), развёрнутая рецензия — после проверки (+35 XP).'
                : 'Rate deathmarried albums, EPs, singles, and tracks across 5 criteria. Quick ratings publish instantly (+5 XP); full reviews earn +35 XP after moderation.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => openNewReview(null, null)}
            className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] rounded-xl bg-[#7A141A] hover:bg-[#8B1E24] border border-[#8B1E24]/60 text-sm font-medium text-[#E6E8EE] transition-colors cursor-pointer w-full sm:w-auto shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'ru' ? 'Оценить релиз или трек' : 'Rate Release / Track'}</span>
          </button>
        </header>

        {/* TOP BLOCK: Community Ratings Leaderboard */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="aod-serif-heading text-lg sm:text-xl font-normal text-[#E6E8EE]">
                {lang === 'ru' ? 'Рейтинг релизов' : 'Community Top Ratings'}
              </h2>
              <p className="text-xs text-[#6E7480] mt-0.5">
                {lang === 'ru'
                  ? 'Средний балл слушателей и средняя оценка по трекам альбома.'
                  : 'Average community scores across releases and tracks.'}
              </p>
            </div>

            <div className="inline-flex items-center p-1 rounded-xl bg-[#0D0D10] border border-[rgba(228,231,236,0.06)] self-start sm:self-auto">
              {(
                [
                  { id: 'album', label: lang === 'ru' ? 'Альбомы / EP' : 'Albums / EP' },
                  { id: 'single', label: lang === 'ru' ? 'Синглы' : 'Singles' },
                  { id: 'track', label: lang === 'ru' ? 'Треки' : 'Tracks' },
                ] as const
              ).map((tab) => {
                const active = leaderboardTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLeaderboardTab(tab.id)}
                    className={`px-3.5 min-h-[34px] rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active ? 'bg-[#7A141A] text-[#E6E8EE]' : 'text-[#8B919E] hover:text-[#E6E8EE]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {catalogLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 animate-pulse">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-36 rounded-2xl aod-liquid-glass" />
              ))}
            </div>
          ) : leaderboardItems.items.length === 0 ? (
            <div className="p-6 rounded-2xl aod-liquid-glass-card text-center text-sm text-[#949BA6]">
              {lang === 'ru' ? 'В этой категории пока нет релизов.' : 'No releases in this category yet.'}
            </div>
          ) : (
            <div
              className={`grid gap-3.5 ${
                leaderboardItems.items.length === 1
                  ? 'grid-cols-1 max-w-md'
                  : leaderboardItems.items.length === 2
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : leaderboardItems.items.length === 3
                      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
              }`}
            >
              {leaderboardItems.items.map((item, idx) => {
                const style = getScoreVisualStyle(item.avg_score);
                const myRev = catalog.my_reviews[`${item.target_type}:${item.target_id}`];
                const playable = Boolean(item.has_local_audio || (item.audio_url && item.audio_url.trim().length > 0));
                const isPlayingThis = Boolean(isPlaying && currentTrack?.id === item.target_id);

                return (
                  <div
                    key={`${item.target_type}:${item.target_id}`}
                    onClick={() =>
                      handleOpenTargetRelease({
                        target_type: item.target_type,
                        target_id: item.target_id,
                        album_id: item.album_id,
                      })
                    }
                    className="group relative flex flex-col justify-between p-4 rounded-2xl aod-liquid-glass-card transition-all cursor-pointer overflow-hidden"
                  >
                    <div className="flex items-start gap-3">
                      <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-[#0A0A0D] border border-[rgba(228,231,236,0.06)] shrink-0">
                        {item.cover_url ? (
                          <ProxiedImage
                            src={item.cover_url}
                            alt={item.title}
                            loading="lazy"
                            fallback={<div className="w-full h-full bg-[#0A0A0D]" />}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full bg-[#0A0A0D]" />
                        )}
                        {leaderboardItems.hasRatings && (
                          <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-medium text-[#E4E7EC] tabular-nums">
                            #{idx + 1}
                          </span>
                        )}
                        {playable && (
                          <button
                            type="button"
                            onClick={(e) =>
                              handlePlayAudioTarget(e, {
                                id: item.target_id,
                                title: item.title,
                                audio_url: item.audio_url,
                                has_local_audio: item.has_local_audio,
                                cover_url: item.cover_url,
                                duration_seconds: item.duration_seconds,
                                subtitle: item.subtitle,
                              })
                            }
                            aria-label={lang === 'ru' ? `Слушать ${item.title}` : `Play ${item.title}`}
                            className={`absolute inset-0 flex items-center justify-center bg-black/55 transition-opacity cursor-pointer ${
                              isPlayingThis ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            <Play className="w-5 h-5 text-white fill-white" />
                          </button>
                        )}
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="text-[11px] text-[#8B919E] truncate">
                          {item.subtitle}
                          {item.release_year ? ` · ${item.release_year}` : ''}
                        </div>
                        <h3 className="font-sans text-[14.5px] font-medium tracking-[-0.01em] text-[#E6E8EE] group-hover:text-white leading-snug truncate">
                          {item.title}
                        </h3>
                        {item.avg_score !== null ? (
                          <div className="flex items-center gap-2 flex-wrap pt-0.5">
                            <span
                              className={`inline-flex items-baseline gap-0.5 px-2 py-0.5 rounded-md border text-xs font-medium tabular-nums ${style.badgeClass}`}
                            >
                              {item.avg_score}
                              <span className="text-[10px] opacity-65 font-normal">/90</span>
                            </span>
                            {item.ratings_count > 0 && (
                              <span className="text-[11px] text-[#8B919E] tabular-nums">
                                {item.ratings_count} {lang === 'ru' ? 'оц.' : 'rat.'}
                              </span>
                            )}
                          </div>
                        ) : myRev ? (
                          <div className="text-[11px] font-medium text-[#C84A52] tabular-nums pt-0.5">
                            {lang === 'ru' ? `Ваша оценка: ${myRev.total_score}/90` : `Your score: ${myRev.total_score}/90`}
                          </div>
                        ) : (
                          <div className="text-[11px] text-[#7A808D] pt-0.5">
                            {lang === 'ru' ? 'Нет оценок' : 'No ratings'}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-[rgba(228,231,236,0.06)] flex items-center justify-between gap-2">
                      {item.target_type === 'album' && item.tracks_avg_score !== null && item.tracks_avg_score !== undefined ? (
                        <span className="text-[11px] text-[#8B919E] tabular-nums truncate">
                          {lang === 'ru' ? 'По трекам' : 'Tracks avg'}:{' '}
                          <span className="font-medium text-[#E4E7EC]">{item.tracks_avg_score}/90</span>
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#8B919E] tabular-nums truncate">
                          {item.text_reviews_count > 0
                            ? `${item.text_reviews_count} ${lang === 'ru' ? 'рец.' : 'rev.'}`
                            : lang === 'ru'
                              ? '+5 XP за оценку'
                              : '+5 XP for rating'}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openNewReview(
                            {
                              target_type: item.target_type,
                              target_id: item.target_id,
                              title: item.title,
                              subtitle: item.subtitle,
                              cover_url: item.cover_url,
                              release_year: item.release_year,
                            },
                            myRev || null
                          );
                        }}
                        className="px-3 min-h-[32px] rounded-lg bg-[#141418] hover:bg-[#7A141A] border border-[rgba(228,231,236,0.08)] hover:border-[#8B1E24] text-xs font-medium text-[#E4E7EC] transition-colors cursor-pointer shrink-0"
                      >
                        {myRev ? (lang === 'ru' ? 'Изменить' : 'Edit') : lang === 'ru' ? 'Оценить' : 'Rate'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <hr className="border-[rgba(228,231,236,0.06)]" />

        {/* FEED SECTION: Filters & Review Cards */}
        <section className="space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Type Sub-Filters */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'all', label: lang === 'ru' ? 'Все' : 'All' },
                  { id: 'album', label: lang === 'ru' ? 'Альбомы и EP' : 'Albums & EP' },
                  { id: 'single', label: lang === 'ru' ? 'Синглы' : 'Singles' },
                  { id: 'track', label: lang === 'ru' ? 'Треки' : 'Tracks' },
                ] as const
              ).map((f) => {
                const active = feedType === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFeedType(f.id)}
                    className={`shrink-0 px-3.5 min-h-[36px] rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'bg-[#7A141A] text-[#E6E8EE] border-[#8B1E24]'
                        : 'aod-glass-btn text-[#8B919E] hover:text-[#E6E8EE]'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setOnlyText((prev) => !prev)}
                aria-pressed={onlyText}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 min-h-[36px] rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                  onlyText
                    ? 'bg-[#7A141A]/25 text-[#E8B3B8] border-[#8B1E24]/60'
                    : 'aod-glass-btn text-[#8B919E] hover:text-[#E6E8EE]'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{lang === 'ru' ? 'Только с текстом' : 'With text only'}</span>
              </button>
            </div>

            {/* Sort Controls */}
            <div className="flex items-center gap-1.5 self-start lg:self-auto overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'popular', label: lang === 'ru' ? 'Популярные' : 'Popular', icon: Flame },
                  { id: 'newest', label: lang === 'ru' ? 'Новые' : 'Newest', icon: Clock },
                  { id: 'top', label: lang === 'ru' ? 'Высший балл' : 'Highest Score', icon: TrendingUp },
                ] as const
              ).map((s) => {
                const Icon = s.icon;
                const active = sortBy === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSortBy(s.id)}
                    className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 min-h-[36px] rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'bg-[#17171D] text-[#E6E8EE] border-[rgba(228,231,236,0.14)]'
                        : 'aod-glass-btn text-[#8B919E] hover:text-[#E6E8EE]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Feed Content */}
          {feedLoading ? (
            <div className="space-y-4 animate-pulse">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-44 rounded-2xl bg-[#0D0D10] border border-[rgba(228,231,236,0.06)]" />
              ))}
            </div>
          ) : loadError ? (
            <div className="p-6 rounded-2xl bg-[#0D0D10] border border-[#8B1E24]/45 text-center space-y-3">
              <p className="text-sm text-[#E8B3B8]">{loadError}</p>
              <button
                type="button"
                onClick={loadFeed}
                className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-xl bg-[#16161B] hover:bg-[#7A141A] text-xs font-medium text-[#E6E8EE] cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{lang === 'ru' ? 'Повторить' : 'Retry'}</span>
              </button>
            </div>
          ) : reviews.length === 0 ? (
            <div className="p-5 sm:p-7 rounded-2xl aod-liquid-glass-card flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="flex items-start gap-4 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-[#7A141A]/18 border border-[#8B1E24]/40 flex items-center justify-center shrink-0">
                  <Star className="w-5 h-5 text-[#B4333C]" />
                </div>
                <div className="space-y-1">
                  <h3 className="aod-serif-heading text-lg font-normal text-[#E6E8EE]">
                    {lang === 'ru' ? 'Лента оценок ждёт первый разбор' : 'Be the first to review this category'}
                  </h3>
                  <p className="text-sm text-[#8B919E] max-w-xl leading-relaxed">
                    {lang === 'ru'
                      ? 'Выберите релиз выше или нажмите кнопку справа — выставите 5 критериев по 90-балльной шкале и получите до +35 XP.'
                      : 'Pick any release above or start a new 90-point rating to earn up to +35 XP.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openNewReview(null, null)}
                className="inline-flex items-center justify-center gap-2 px-5 min-h-[42px] rounded-xl bg-[#7A141A] hover:bg-[#8B1E24] border border-[#8B1E24]/60 text-xs font-medium text-[#E6E8EE] transition-colors cursor-pointer shrink-0 w-full sm:w-auto"
              >
                <Plus className="w-4 h-4" />
                <span>{lang === 'ru' ? 'Оставить первую оценку' : 'Write First Review'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {reviews.map((rev) => (
                <ReviewCard
                  key={rev.id}
                  rev={rev}
                  lang={lang}
                  isOwn={Boolean(user && user.id === rev.user_id)}
                  isExpanded={Boolean(expandedReviewIds[rev.id])}
                  onToggleExpand={() =>
                    setExpandedReviewIds((prev) => ({ ...prev, [rev.id]: !prev[rev.id] }))
                  }
                  onOpenTargetRelease={handleOpenTargetRelease}
                  onPlayAudioTarget={handlePlayAudioTarget}
                  onGoToProfile={goToProfile}
                  onEditReview={openNewReview}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

interface ReviewCardProps {
  rev: ReviewItem;
  lang: 'ru' | 'en';
  isOwn: boolean;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onOpenTargetRelease: (params: {
    target_type: ReviewTargetType;
    target_id: string;
    album_id?: string | null;
  }) => void;
  onPlayAudioTarget: (
    e: React.MouseEvent,
    params: {
      id: string;
      title: string;
      audio_url?: string | null;
      has_local_audio?: boolean;
      cover_url?: string | null;
      duration_seconds?: number;
      subtitle?: string | null;
    }
  ) => void;
  onGoToProfile: (nickname?: string) => void;
  onEditReview: (target?: ReviewEditorTarget | null, existing?: ExistingUserReview | null) => void;
}

const ReviewCard: React.FC<ReviewCardProps> = React.memo(
  ({
    rev,
    lang,
    isOwn,
    isExpanded,
    onToggleExpand,
    onOpenTargetRelease,
    onPlayAudioTarget,
    onGoToProfile,
    onEditReview,
  }) => {
    const style = getScoreVisualStyle(rev.total_score);
    const playable = Boolean(
      rev.target_has_local_audio || (rev.target_audio_url && rev.target_audio_url.trim().length > 0)
    );
    const isLongText = rev.has_text && rev.review_text.length > 480;

    return (
      <article className="relative rounded-2xl p-4 sm:p-6 aod-liquid-glass-card transition-all">
        {/* Top Row: Release/Track Target + Author + Score */}
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0 flex-1">
            <div
              onClick={() =>
                onOpenTargetRelease({
                  target_type: rev.target_type,
                  target_id: rev.target_id,
                  album_id: rev.target_album_id,
                })
              }
              className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden bg-[#0A0A0D] border border-[rgba(228,231,236,0.06)] shrink-0 cursor-pointer group"
            >
              {rev.target_cover_url ? (
                <ProxiedImage
                  src={rev.target_cover_url}
                  alt={rev.target_title}
                  loading="lazy"
                  fallback={<div className="w-full h-full bg-[#0A0A0D]" />}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full bg-[#0A0A0D]" />
              )}
              {playable && (
                <button
                  type="button"
                  onClick={(e) =>
                    onPlayAudioTarget(e, {
                      id: rev.target_id,
                      title: rev.target_title,
                      audio_url: rev.target_audio_url,
                      has_local_audio: rev.target_has_local_audio,
                      cover_url: rev.target_cover_url,
                      duration_seconds: rev.target_duration_seconds,
                      subtitle: rev.target_subtitle,
                    })
                  }
                  aria-label={lang === 'ru' ? `Слушать ${rev.target_title}` : `Play ${rev.target_title}`}
                  className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                >
                  <Play className="w-5 h-5 text-white fill-white" />
                </button>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <div>
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <span className="text-[#D94B54] font-semibold">
                    {rev.target_subtitle || rev.target_type}
                  </span>
                  {rev.target_release_year && (
                    <span className="text-[#949BA6] tabular-nums">
                      · {rev.target_release_year}
                    </span>
                  )}
                  {rev.has_text && (
                    <span className="text-[#949BA6]">
                      · {lang === 'ru' ? 'Рецензия' : 'Review'}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onOpenTargetRelease({
                      target_type: rev.target_type,
                      target_id: rev.target_id,
                      album_id: rev.target_album_id,
                    })
                  }
                  className="group/title inline-flex items-center gap-1.5 text-left cursor-pointer max-w-full"
                >
                  <h3 className="aod-serif-release text-base sm:text-lg font-normal text-[#E6E8EE] group-hover/title:underline underline-offset-4 decoration-[#8B1E24] truncate">
                    {rev.target_title}
                  </h3>
                  <ExternalLink className="w-3.5 h-3.5 text-[#8B919E] group-hover/title:text-[#C84A52] shrink-0 transition-colors" />
                </button>
              </div>

              {/* Author Row */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <button
                  type="button"
                  onClick={() => onGoToProfile(rev.author_nickname)}
                  className={`w-6 h-6 rounded-full overflow-hidden bg-[#09090B] shrink-0 cursor-pointer ${rev.author_frame || 'border border-[rgba(228,231,236,0.14)]'}`}
                >
                  <ProxiedImage
                    src={rev.author_avatar}
                    fallbackSrc={DEFAULT_AVATAR}
                    alt={rev.author_name}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => onGoToProfile(rev.author_nickname)}
                  className={`font-medium hover:underline cursor-pointer ${rev.author_name_style || 'text-[#E6E8EE]'}`}
                >
                  {rev.author_name}
                </button>
                <span className="text-[11px] text-[#8B919E] hidden sm:inline">
                  {formatHandle(rev.author_nickname)}
                </span>
                <span className="text-[11px] text-[#8B919E] tabular-nums">
                  · Ур. {rev.author_level}
                </span>
                {renderEquippedTitle(rev.author_title || undefined, lang, true)}
                {renderEquippedBadge(rev.author_badge || undefined, lang, true)}
                <span className="text-[11px] text-[#8B919E] tabular-nums">
                  · {formatReviewDate(rev.created_at, lang)}
                </span>
              </div>
            </div>
          </div>

          {/* 90-Point Score Badge */}
          <div
            className={`flex md:flex-col items-center md:items-end justify-between gap-1 px-4 py-2.5 rounded-xl border shrink-0 ${style.badgeClass}`}
          >
            <div className="flex items-baseline gap-1">
              <span className="font-sans text-3xl sm:text-4xl font-medium tabular-nums leading-none">
                {rev.total_score}
              </span>
              <span className="text-xs opacity-65">/ 90</span>
            </div>
            <span className="text-[11px] font-medium opacity-80">
              {lang === 'ru' ? style.tierRu : style.tierEn}
            </span>
          </div>
        </div>

        {/* Compact 5-Criteria Breakdown */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-2">
          {REVIEW_CRITERIA.map((crit) => {
            const val = rev[crit.key];
            return (
              <div
                key={crit.key}
                className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${
                  crit.isMultiplier
                    ? 'bg-[#7A141A]/15 border-[#8B1E24]/45'
                    : 'bg-[#101014] border-[rgba(228,231,236,0.06)]'
                }`}
              >
                <span className="text-xs text-[#8B919E] truncate">
                  {lang === 'ru' ? crit.short_ru : crit.short_en}
                </span>
                <span className="text-xs font-medium text-[#E6E8EE] tabular-nums shrink-0">
                  {val}
                </span>
              </div>
            );
          })}
        </div>

        {/* Written Review Text */}
        {rev.has_text && rev.review_text && (
          <div className="mt-4 pt-4 border-t border-[rgba(228,231,236,0.06)] space-y-2">
            <p
              className={`text-sm sm:text-[15px] text-[#C8CDD5] leading-relaxed whitespace-pre-wrap break-words ${
                isLongText && !isExpanded ? 'line-clamp-5' : ''
              }`}
            >
              {rev.review_text}
            </p>
            {isLongText && (
              <button
                type="button"
                onClick={onToggleExpand}
                className="text-xs font-medium text-[#E398A1] hover:text-[#E4E7EC] transition-colors cursor-pointer"
              >
                {isExpanded
                  ? lang === 'ru'
                    ? 'Свернуть'
                    : 'Show less'
                  : lang === 'ru'
                    ? 'Читать полностью'
                    : 'Read full review'}
              </button>
            )}
          </div>
        )}

        {/* Footer: ReactionBar + Edit CTA */}
        <div className="mt-4 pt-3.5 border-t border-[rgba(200,205,213,0.06)] flex flex-wrap items-center justify-between gap-3">
          <ReactionBar
            targetType="review"
            targetId={rev.id}
            initialSummary={rev.reactions}
          />

          {isOwn && (
            <button
              type="button"
              onClick={() =>
                onEditReview(
                  {
                    target_type: rev.target_type,
                    target_id: rev.target_id,
                    title: rev.target_title,
                    subtitle: rev.target_subtitle,
                    cover_url: rev.target_cover_url,
                    release_year: rev.target_release_year,
                  },
                  {
                    id: rev.id,
                    target_type: rev.target_type,
                    target_id: rev.target_id,
                    c_lyrics: rev.c_lyrics,
                    c_structure: rev.c_structure,
                    c_sound: rev.c_sound,
                    c_charisma: rev.c_charisma,
                    c_vibe: rev.c_vibe,
                    total_score: rev.total_score,
                    review_text: rev.review_text,
                    has_text: rev.has_text,
                    status: rev.status,
                    rejection_reason: rev.rejection_reason,
                  }
                )
              }
              className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl bg-[#18181E] hover:bg-[#22222A] border border-[rgba(200,205,213,0.1)] text-xs text-[#C8CDD5] hover:text-[#E4E7EC] transition-colors cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{lang === 'ru' ? 'Изменить' : 'Edit'}</span>
            </button>
          )}
        </div>
      </article>
    );
  }
);

ReviewCard.displayName = 'ReviewCard';
