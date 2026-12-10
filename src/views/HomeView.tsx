import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { useI18n } from '../context/I18nContext.js';
import { usePlayer } from '../context/PlayerContext.js';
import { useAuth } from '../context/AuthContext.js';
import {
  Album,
  Single,
  Track,
  ReviewItem,
  LeaderboardEntry,
  Post,
  ReviewCatalogItem,
} from '../types/index.js';
import { CoverArt } from '../components/CoverArt.js';
import { CrimsonRoseMark } from '../components/CrimsonRoseMark.js';
import { ProxiedImage } from '../components/ProxiedMedia.js';
import { safeJson, getEffectiveUserLevel } from '../utils/logic.js';
import {
  formatHandle,
  renderEquippedBadge,
  renderEquippedTitle,
  renderProfileBanner,
} from '../utils/cosmetics.js';
import { getScoreVisualStyle, formatReviewDate } from '../utils/reviewTheme.js';
import {
  Play,
  Pause,
  ChevronRight,
  Crown,
  Star,
  MessageSquare,
  Trophy,
  ShoppingBag,
  Gamepad2,
  Heart,
  BookOpen,
} from 'lucide-react';

interface HomeViewProps {
  onNavigate: (tab: string) => void;
}

interface UnifiedReleaseCard {
  id: string;
  type: 'album' | 'single';
  title: string;
  subtitle: string;
  year: number;
  coverUrl: string;
  avgScore: number | null;
  ratingsCount: number;
  textReviewsCount: number;
  trackCount: number;
  playableTrack: Track | null;
  queueTracks: Track[];
  sortOrder: number;
}

interface HotTrackItem {
  id: string;
  title: string;
  subtitle: string;
  year: number;
  coverUrl: string;
  track: Track;
  queue: Track[];
  avgScore: number | null;
}

const DEFAULT_AVATAR = '/assets/aistudio/photo_2026-09-21_19-56-44_8c854c0f.jpg';

function getAdaptiveShowcaseGridClass(count: number): string {
  if (count <= 1) return 'grid-cols-1 max-w-sm';
  if (count === 2) return 'grid-cols-2 max-w-3xl';
  if (count === 3) return 'grid-cols-2 md:grid-cols-3';
  if (count === 4) return 'grid-cols-2 md:grid-cols-4';
  return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5';
}

function formatTrackCountLabel(count: number, lang: 'ru' | 'en'): string {
  if (lang === 'en') return `${count} tracks`;
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} трек`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} трека`;
  return `${count} треков`;
}

export const HomeView: React.FC<HomeViewProps> = ({ onNavigate }) => {
  const { lang } = useI18n();
  const { playTrack, currentTrack, isPlaying, togglePlay } = usePlayer();
  const { user, openAuth } = useAuth();

  const [albums, setAlbums] = useState<Album[]>([]);
  const [singles, setSingles] = useState<Single[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [leaders, setLeaders] = useState<LeaderboardEntry[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [creationsCount, setCreationsCount] = useState<number>(0);
  const [catalogMeta, setCatalogMeta] = useState<{
    albums: ReviewCatalogItem[];
    singles: ReviewCatalogItem[];
    tracks: ReviewCatalogItem[];
  }>({ albums: [], singles: [], tracks: [] });
  const [loading, setLoading] = useState(true);
  const [expandedReviews, setExpandedReviews] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      try {
        const [albRes, sngRes, revRes, lbRes, postRes, crRes, catRes] = await Promise.all([
          fetch('/api/archive/albums', { cache: 'no-store' }),
          fetch('/api/archive/singles', { cache: 'no-store' }),
          fetch('/api/reviews?sort=newest&limit=9', { cache: 'no-store' }),
          fetch('/api/games/leaderboard?timeframe=all&game=all', { cache: 'no-store' }),
          fetch('/api/community/posts?sort=new&limit=30', { cache: 'no-store' }),
          fetch('/api/creations?limit=30', { cache: 'no-store' }),
          fetch('/api/reviews/catalog', { cache: 'no-store' }),
        ]);

        const [albJson, sngJson, revJson, lbJson, postJson, crJson, catJson] = await Promise.all([
          albRes.ok ? safeJson<{ albums?: Album[] }>(albRes, { albums: [] }) : { albums: [] },
          sngRes.ok ? safeJson<{ singles?: Single[] }>(sngRes, { singles: [] }) : { singles: [] },
          revRes.ok ? safeJson<{ reviews?: ReviewItem[] }>(revRes, { reviews: [] }) : { reviews: [] },
          lbRes.ok ? safeJson<{ leaders?: LeaderboardEntry[] }>(lbRes, { leaders: [] }) : { leaders: [] },
          postRes.ok ? safeJson<{ posts?: Post[] }>(postRes, { posts: [] }) : { posts: [] },
          crRes.ok ? safeJson<{ creations?: any[] }>(crRes, { creations: [] }) : { creations: [] },
          catRes.ok
            ? safeJson<{
                albums?: ReviewCatalogItem[];
                singles?: ReviewCatalogItem[];
                tracks?: ReviewCatalogItem[];
              }>(catRes, { albums: [], singles: [], tracks: [] })
            : {
                albums: [] as ReviewCatalogItem[],
                singles: [] as ReviewCatalogItem[],
                tracks: [] as ReviewCatalogItem[],
              },
        ]);

        if (!active) return;
        setAlbums(Array.isArray(albJson.albums) ? albJson.albums : []);
        setSingles(Array.isArray(sngJson.singles) ? sngJson.singles : []);
        setReviews(Array.isArray(revJson.reviews) ? revJson.reviews : []);
        setLeaders(Array.isArray(lbJson.leaders) ? lbJson.leaders : []);
        setPosts(Array.isArray(postJson.posts) ? postJson.posts : []);
        setCreationsCount(Array.isArray(crJson.creations) ? crJson.creations.length : 0);
        setCatalogMeta({
          albums: Array.isArray(catJson.albums) ? catJson.albums : [],
          singles: Array.isArray(catJson.singles) ? catJson.singles : [],
          tracks: Array.isArray(catJson.tracks) ? catJson.tracks : [],
        });
      } catch (err) {
        console.error('Home load error:', err);
      } finally {
        if (active) setLoading(false);
      }
    };
    loadAll();
    return () => {
      active = false;
    };
  }, []);

  // Unified list of releases (albums + singles) sorted newest/curated first
  const allReleases = useMemo<UnifiedReleaseCard[]>(() => {
    const albumCards: UnifiedReleaseCard[] = albums.map((alb) => {
      const tracks = (alb.tracks || []).map((tr) => ({
        ...tr,
        album_id: alb.id,
        album_title: alb.title,
        cover_url: tr.cover_url || alb.cover_url,
      }));
      const firstPlayable =
        tracks.find((tr) => tr.has_local_audio || Boolean(tr.audio_url?.trim())) || tracks[0] || null;
      return {
        id: alb.id,
        type: 'album',
        title: alb.title,
        subtitle: alb.format_type === 'ep' ? 'EP' : lang === 'ru' ? 'Альбом' : 'Album',
        year: Number(alb.release_year || 0),
        coverUrl: alb.cover_url || '',
        avgScore: alb.rating_summary?.avg_score ?? null,
        ratingsCount: alb.rating_summary?.ratings_count ?? 0,
        textReviewsCount: alb.rating_summary?.text_reviews_count ?? 0,
        trackCount: tracks.length || Number(alb.track_count || 0),
        playableTrack: firstPlayable,
        queueTracks: tracks,
        sortOrder: Number(alb.sort_order ?? 999),
      };
    });

    const singleCards: UnifiedReleaseCard[] = singles.map((sng) => {
      const asTrack: Track = {
        id: `single:${sng.id}`,
        single_id: sng.id,
        title: sng.title,
        duration_seconds: Number(sng.duration_seconds || 0),
        audio_url: sng.audio_url || '',
        has_local_audio: sng.has_local_audio,
        cover_url: sng.cover_url || '',
        album_title: lang === 'ru' ? 'Сингл' : 'Single',
      };
      return {
        id: sng.id,
        type: 'single',
        title: sng.title,
        subtitle: lang === 'ru' ? 'Сингл' : 'Single',
        year: Number(sng.release_year || 0),
        coverUrl: sng.cover_url || '',
        avgScore: sng.rating_summary?.avg_score ?? null,
        ratingsCount: sng.rating_summary?.ratings_count ?? 0,
        textReviewsCount: sng.rating_summary?.text_reviews_count ?? 0,
        trackCount: 1,
        playableTrack: sng.has_local_audio || Boolean(sng.audio_url?.trim()) ? asTrack : null,
        queueTracks: [asTrack],
        sortOrder: Number(sng.sort_order ?? 999),
      };
    });

    return [...albumCards, ...singleCards].sort((a, b) => {
      if (b.year !== a.year) return b.year - a.year;
      return a.sortOrder - b.sortOrder;
    });
  }, [albums, singles, lang]);

  // Hot Tracks horizontal showcase (wide cards with full legible title + album)
  const hotTracks = useMemo<HotTrackItem[]>(() => {
    const scoreByTrackId = new Map<string, number | null>();
    for (const ct of catalogMeta.tracks) {
      scoreByTrackId.set(ct.target_id, ct.avg_score);
    }

    const items: HotTrackItem[] = [];
    for (const alb of albums) {
      const albTracks = (alb.tracks || []).map((tr) => ({
        ...tr,
        album_id: alb.id,
        album_title: alb.title,
        cover_url: tr.cover_url || alb.cover_url,
      }));
      for (const tr of albTracks) {
        if (!tr.has_local_audio && !tr.audio_url?.trim()) continue;
        items.push({
          id: tr.id,
          title: tr.title,
          subtitle: alb.title,
          year: Number(alb.release_year || 0),
          coverUrl: tr.cover_url || alb.cover_url || '',
          track: tr,
          queue: albTracks,
          avgScore: tr.rating_summary?.avg_score ?? scoreByTrackId.get(tr.id) ?? null,
        });
      }
    }
    for (const sng of singles) {
      if (!sng.has_local_audio && !sng.audio_url?.trim()) continue;
      const trackObj: Track = {
        id: `single:${sng.id}`,
        single_id: sng.id,
        title: sng.title,
        duration_seconds: Number(sng.duration_seconds || 0),
        audio_url: sng.audio_url || '',
        has_local_audio: sng.has_local_audio,
        cover_url: sng.cover_url || '',
        album_title: lang === 'ru' ? 'Сингл' : 'Single',
      };
      items.push({
        id: trackObj.id,
        title: sng.title,
        subtitle: lang === 'ru' ? 'Сингл' : 'Single',
        year: Number(sng.release_year || 0),
        coverUrl: sng.cover_url || '',
        track: trackObj,
        queue: [trackObj],
        avgScore: sng.rating_summary?.avg_score ?? null,
      });
    }

    return items
      .sort((a, b) => (b.avgScore ?? -1) - (a.avgScore ?? -1))
      .slice(0, 12);
  }, [albums, singles, catalogMeta.tracks, lang]);

  // Real Archive Statistics (strictly real numbers from backend responses)
  const archiveStats = useMemo(() => {
    const albumTracksTotal = albums.reduce(
      (sum, a) => sum + (a.tracks?.length || a.track_count || 0),
      0
    );
    const totalTracks = Math.max(catalogMeta.tracks.length, albumTracksTotal) + singles.length;
    const allCatalogItems = [...catalogMeta.albums, ...catalogMeta.singles, ...catalogMeta.tracks];
    const totalRatings = allCatalogItems.reduce((sum, it) => sum + Number(it.ratings_count || 0), 0);
    const totalTextReviews = allCatalogItems.reduce(
      (sum, it) => sum + Number(it.text_reviews_count || 0),
      0
    );

    return {
      membersCount: leaders.length,
      albumsCount: albums.length,
      singlesCount: singles.length,
      tracksCount: totalTracks,
      ratingsCount: Math.max(totalRatings, reviews.length),
      textReviewsCount: Math.max(
        totalTextReviews,
        reviews.filter((r) => r.has_text && r.review_text?.trim()).length
      ),
      postsCount: posts.length,
      creationsCount,
    };
  }, [albums, singles, leaders.length, catalogMeta, reviews, posts.length, creationsCount]);

  const openReleaseInArchive = useCallback((type: 'album' | 'single', id: string) => {
    const link =
      type === 'single'
        ? `/archive?single=${encodeURIComponent(id)}`
        : `/archive?album=${encodeURIComponent(id)}`;
    window.dispatchEvent(
      new CustomEvent('navigate-notification', {
        detail: { targetType: type, targetId: id, targetLink: link },
      })
    );
  }, []);

  const openLeaderboardTab = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent('navigate-notification', {
        detail: { targetLink: '/games?tab=leaderboard' },
      })
    );
  }, []);

  const openMemberProfile = useCallback((nickname?: string) => {
    if (!nickname) return;
    window.dispatchEvent(new CustomEvent('navigate-profile', { detail: nickname }));
  }, []);

  const handlePlayRelease = useCallback(
    (rel: UnifiedReleaseCard, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      if (!rel.playableTrack) {
        openReleaseInArchive(rel.type, rel.id);
        return;
      }
      const isSameReleasePlaying =
        currentTrack &&
        (currentTrack.id === rel.playableTrack.id ||
          (rel.type === 'album' && currentTrack.album_id === rel.id) ||
          (rel.type === 'single' && currentTrack.single_id === rel.id));

      if (isSameReleasePlaying) {
        togglePlay();
      } else {
        playTrack(rel.playableTrack, rel.queueTracks);
      }
    },
    [currentTrack, playTrack, togglePlay, openReleaseInArchive]
  );

  // Single unified release showcase (no duplication!)
  const showcaseReleases = allReleases.slice(0, 10);
  const featuredReviews = reviews.slice(0, 6);
  const topThree = leaders.slice(0, 3);
  const runnersUp = leaders.slice(3, 6);

  // Visual podium ordering: [#2 left, #1 center elevated, #3 right] when >= 3 leaders
  const podiumOrder = useMemo(() => {
    if (topThree.length >= 3) {
      return [
        { entry: topThree[1], rank: 2 },
        { entry: topThree[0], rank: 1 },
        { entry: topThree[2], rank: 3 },
      ];
    }
    return topThree.map((entry, idx) => ({ entry, rank: idx + 1 }));
  }, [topThree]);

  if (loading) {
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10 animate-pulse">
        <div className="flex flex-col items-center gap-3 py-4">
          <div className="w-24 h-24 rounded-full bg-[#0E0E12]" />
          <div className="h-6 w-72 rounded bg-[#0E0E12]" />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="aspect-square rounded-2xl bg-[#0D0D10] border border-[rgba(228,231,236,0.06)]" />
          ))}
        </div>
        <div className="flex gap-3.5 overflow-hidden">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="w-[260px] h-[74px] rounded-xl bg-[#0D0D10] border border-[rgba(228,231,236,0.06)] shrink-0" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-6 sm:pt-9 pb-12 space-y-12 sm:space-y-14">
      {/* ==================================================================== */}
      {/* MINIMALIST GOTHIC CREST — OFFICIAL ROSE & CINZEL DECORATIVE WORDMARK */}
      {/* ==================================================================== */}
      <header className="flex flex-col items-center text-center pt-1 pb-2 space-y-4">
        <CrimsonRoseMark size="hero" />
        <div className="flex items-center justify-center gap-4 sm:gap-6 w-full max-w-2xl">
          <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[rgba(228,231,236,0.12)] to-[rgba(228,231,236,0.05)]" />
          <h1 className="aod-serif-brand text-base sm:text-2xl md:text-[28px] text-[#E4E7EC] leading-none">
            APOSTLES OF DEATHMARRIED
          </h1>
          <div className="h-px flex-1 bg-gradient-to-l from-transparent via-[rgba(228,231,236,0.12)] to-[rgba(228,231,236,0.05)]" />
        </div>
        <p data-nosnippet="" className="text-xs sm:text-[13px] tracking-[0.14em] text-[#7E8591] font-light">
          {lang === 'ru'
            ? 'Музыкальный архив и фан-сообщество deathmarried'
            : 'Music archive & fan community of deathmarried'}
        </p>
      </header>

      {/* ==================================================================== */}
      {/* BLOCK 1: UNIFIED RELEASE SHOWCASE (LARGE SQUARE COVERS + PLAY + YEAR) */}
      {/* ==================================================================== */}
      <section data-nosnippet="" aria-label={lang === 'ru' ? 'Дискография' : 'Discography'} className="space-y-5">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[rgba(228,231,236,0.06)]">
          <div className="flex items-baseline gap-3">
            <h2 className="aod-serif-heading text-xl sm:text-2xl text-[#E4E7EC]">
              {lang === 'ru' ? 'Дискография' : 'Discography'}
            </h2>
            <span className="text-xs text-[#636975] tabular-nums">
              {allReleases.length}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('archive')}
            className="h-9 px-4 rounded-xl aod-glass-btn text-xs font-medium text-[#A8AEBA] hover:text-[#E4E7EC] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>{lang === 'ru' ? 'Весь архив' : 'Full Archive'}</span>
            <ChevronRight className="w-3.5 h-3.5 text-[#636975]" />
          </button>
        </div>

        {showcaseReleases.length > 0 ? (
          <div className={`grid gap-4 sm:gap-5 ${getAdaptiveShowcaseGridClass(showcaseReleases.length)}`}>
            {showcaseReleases.map((rel) => {
              const isRelActive =
                Boolean(currentTrack) &&
                ((rel.type === 'album' && currentTrack?.album_id === rel.id) ||
                  (rel.type === 'single' && currentTrack?.single_id === rel.id) ||
                  currentTrack?.id === rel.playableTrack?.id);

              return (
                <article
                  key={`showcase:${rel.type}:${rel.id}`}
                  onClick={() => openReleaseInArchive(rel.type, rel.id)}
                  className="group relative cursor-pointer select-none"
                >
                  <div
                    className={`relative aspect-square rounded-2xl overflow-hidden border transition-all duration-300 bg-[#0A0A0D] shadow-[0_14px_34px_rgba(0,0,0,0.68)] ${
                      isRelActive
                        ? 'border-[#8B1E24]/70 ring-1 ring-[#8B1E24]/30'
                        : 'border-[rgba(228,231,236,0.07)] group-hover:border-[rgba(228,231,236,0.16)] group-hover:-translate-y-0.5'
                    }`}
                  >
                    <CoverArt
                      title={rel.title}
                      coverUrl={rel.coverUrl}
                      size="lg"
                      hideBottomMeta
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />

                    {/* Measured bottom scrim for crisp typography */}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#060608]/95 via-[#060608]/25 to-transparent" />

                    {/* Top metadata strip: clean unboxed year/format + optional rating */}
                    <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded bg-[#060608]/78 border border-[rgba(228,231,236,0.08)] text-[10.5px] font-medium text-[#A8AEBA] tabular-nums">
                        {rel.subtitle}
                        {rel.year > 0 ? ` · ${rel.year}` : ''}
                      </span>

                      {rel.avgScore !== null && rel.ratingsCount > 0 && (
                        <span className="px-2 py-0.5 rounded bg-[#060608]/82 border border-[rgba(228,231,236,0.1)] text-[11px] font-medium text-[#E4E7EC] tabular-nums inline-flex items-center gap-1">
                          <Star className="w-3 h-3 text-[#8B1E24] fill-[#8B1E24]" />
                          {rel.avgScore}
                        </span>
                      )}
                    </div>

                    {/* Instant Play floating button */}
                    <button
                      type="button"
                      onClick={(e) => handlePlayRelease(rel, e)}
                      aria-label={isRelActive && isPlaying ? 'Pause' : `Play ${rel.title}`}
                      className={`absolute right-3 bottom-14 w-10 h-10 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer shadow-[0_8px_20px_rgba(0,0,0,0.72)] ${
                        isRelActive
                          ? 'bg-[#7A141A] text-[#E4E7EC] opacity-100 scale-100 border border-[#A8242C]/50'
                          : 'bg-[#0D0D10]/90 hover:bg-[#7A141A] text-[#E4E7EC] border border-[rgba(228,231,236,0.14)] hover:border-[#8B1E24] opacity-95 sm:opacity-0 sm:group-hover:opacity-100 sm:translate-y-1 sm:group-hover:translate-y-0'
                      }`}
                    >
                      {isRelActive && isPlaying ? (
                        <Pause className="w-4 h-4 fill-current" />
                      ) : (
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      )}
                    </button>

                    {/* Bottom release title & quiet metadata */}
                    <div className="absolute inset-x-3.5 bottom-3.5 text-left space-y-0.5">
                      <h3 className="aod-serif-release text-[13.5px] sm:text-[15px] text-[#E4E7EC] leading-snug truncate">
                        {rel.title}
                      </h3>
                      <p className="text-[11px] font-normal text-[#A8AEBA]/80 truncate tabular-nums">
                        deathmarried
                        {rel.type === 'album' && rel.trackCount > 1
                          ? ` · ${formatTrackCountLabel(rel.trackCount, lang)}`
                          : ''}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl aod-liquid-glass-card p-10 text-center space-y-3">
            <h3 className="aod-serif-brand text-lg sm:text-xl text-[#E4E7EC]">
              APOSTLES OF DEATHMARRIED
            </h3>
            <p className="text-sm text-[#636975] max-w-md mx-auto">
              {lang === 'ru'
                ? 'Музыкальный архив и закрытое сообщество слушателей. Релизы появятся здесь сразу после добавления в каталог.'
                : 'Music archive and listener community. Releases will appear here once added to the catalog.'}
            </p>
          </div>
        )}
      </section>

      {/* ==================================================================== */}
      {/* BLOCK 2: «ГОРЯЧИЕ ТРЕКИ · ТОП ДНЯ» — WIDE HORIZONTAL TRACK CARDS     */}
      {/* ==================================================================== */}
      {hotTracks.length > 0 && (
        <section data-nosnippet="" aria-label={lang === 'ru' ? 'Горячие треки дня' : 'Hot tracks'} className="space-y-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[rgba(228,231,236,0.06)]">
            <h2 className="aod-serif-heading text-lg sm:text-xl text-[#E4E7EC]">
              {lang === 'ru' ? 'Горячие треки · Топ дня' : 'Hot Tracks · Top of the Day'}
            </h2>
            <span className="text-xs text-[#636975] tabular-nums">
              {hotTracks.length} {lang === 'ru' ? 'треков' : 'tracks'}
            </span>
          </div>

          <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1.5 -mx-1 px-1">
            {hotTracks.map((item, idx) => {
              const isCurrent = currentTrack?.id === item.track.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => (isCurrent ? togglePlay() : playTrack(item.track, item.queue))}
                  className={`group w-[252px] sm:w-[278px] shrink-0 rounded-xl p-2.5 flex items-center gap-3 text-left transition-all duration-200 cursor-pointer border ${
                    isCurrent
                      ? 'bg-[#140B0D] border-[#8B1E24]/55'
                      : 'aod-gothic-card hover:border-[rgba(228,231,236,0.14)]'
                  }`}
                  title={`${item.title} — ${item.subtitle}`}
                >
                  {/* Square cover on left with hover/active equalizer */}
                  <div className="relative w-[54px] h-[54px] rounded-lg overflow-hidden bg-[#0A0A0D] shrink-0 border border-[rgba(228,231,236,0.06)]">
                    <CoverArt
                      title={item.title}
                      coverUrl={item.coverUrl}
                      size="sm"
                      hideBottomMeta
                      className="w-full h-full object-cover"
                    />
                    <div
                      className={`absolute inset-0 flex items-center justify-center bg-[#060608]/55 transition-opacity ${
                        isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {isCurrent && isPlaying ? (
                        <span className="inline-flex items-end gap-[2.5px] h-3.5">
                          <span className="w-[2px] h-full bg-[#E4E7EC] rounded-full aod-eq-bar" />
                          <span className="w-[2px] h-full bg-[#E4E7EC] rounded-full aod-eq-bar-2" />
                          <span className="w-[2px] h-full bg-[#E4E7EC] rounded-full aod-eq-bar-3" />
                        </span>
                      ) : (
                        <span className="w-7 h-7 rounded-full bg-[#7A141A] text-[#E4E7EC] flex items-center justify-center">
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Full readable track title + album/year */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10.5px] text-[#636975] tabular-nums shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="text-[13.5px] font-medium text-[#E4E7EC] group-hover:text-white truncate leading-snug">
                        {item.title}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#636975]">
                      <span className="truncate">
                        {item.subtitle}
                        {item.year > 0 ? ` · ${item.year}` : ''}
                      </span>
                      {item.avgScore !== null && (
                        <span className="text-[11px] text-[#A8AEBA] tabular-nums shrink-0">
                          {item.avgScore}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* ==================================================================== */}
      {/* BLOCK 3: «НОВЫЕ РЕЦЕНЗИИ И ОБСУЖДЕНИЯ» (MATTE ARCHIVAL CARDS)        */}
      {/* ==================================================================== */}
      <section data-nosnippet="" aria-label={lang === 'ru' ? 'Новые рецензии и обсуждения' : 'Latest reviews'} className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[rgba(228,231,236,0.06)]">
          <h2 className="aod-serif-heading text-lg sm:text-xl text-[#E4E7EC]">
            {lang === 'ru' ? 'Новые рецензии и обсуждения' : 'New Reviews & Discussions'}
          </h2>

          <button
            type="button"
            onClick={() => onNavigate('reviews')}
            className="h-9 px-4 rounded-xl aod-glass-btn text-xs font-medium text-[#A8AEBA] hover:text-[#E4E7EC] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span>{lang === 'ru' ? 'Все рецензии' : 'All reviews'}</span>
            <ChevronRight className="w-3.5 h-3.5 text-[#636975]" />
          </button>
        </div>

        {featuredReviews.length > 0 ? (
          <div
            className={`grid gap-4 ${
              featuredReviews.length === 1
                ? 'grid-cols-1 max-w-xl'
                : featuredReviews.length === 2
                  ? 'grid-cols-1 md:grid-cols-2'
                  : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
            }`}
          >
            {featuredReviews.map((rev) => {
              const scoreStyle = getScoreVisualStyle(rev.total_score);
              const isExpanded = Boolean(expandedReviews[rev.id]);
              const reactionTotal = rev.reactions?.total ?? rev.likes_count ?? 0;

              return (
                <article
                  key={rev.id}
                  className="aod-liquid-glass-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3.5">
                    {/* Top Row: Author Avatar + Nickname + Level/Date | Score /90 */}
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => openMemberProfile(rev.author_nickname)}
                        className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
                      >
                        <div
                          className={`w-10 h-10 rounded-full overflow-hidden shrink-0 ${
                            rev.author_frame || 'border border-[rgba(228,231,236,0.12)]'
                          }`}
                        >
                          <ProxiedImage
                            src={rev.author_avatar || DEFAULT_AVATAR}
                            alt={rev.author_name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-sm font-medium truncate group-hover:underline ${
                                rev.author_name_style || 'text-[#E4E7EC]'
                              }`}
                            >
                              {rev.author_name || rev.author_nickname}
                            </span>
                            {renderEquippedBadge(rev.author_badge, lang, true)}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-[#636975] tabular-nums">
                            <span>
                              {lang === 'ru' ? `Ур. ${rev.author_level || 1}` : `Lv. ${rev.author_level || 1}`}
                            </span>
                            <span>·</span>
                            <span>{formatReviewDate(rev.created_at, lang)}</span>
                          </div>
                        </div>
                      </button>

                      {/* Clean Score Block */}
                      <div className="text-right shrink-0">
                        <div className="flex items-baseline justify-end gap-0.5 tabular-nums">
                          <span className="text-2xl font-medium text-[#E4E7EC] leading-none">
                            {rev.total_score}
                          </span>
                          <span className="text-[11px] font-normal text-[#636975]">/90</span>
                        </div>
                        <span
                          className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[9.5px] font-medium border tabular-nums ${scoreStyle.badgeClass}`}
                        >
                          {rev.c_lyrics}·{rev.c_structure}·{rev.c_sound}·{rev.c_charisma}·{rev.c_vibe}
                        </span>
                      </div>
                    </div>

                    {/* Embedded Release Mini-Row */}
                    <div
                      onClick={() =>
                        openReleaseInArchive(
                          rev.target_type === 'single' ? 'single' : 'album',
                          rev.target_type === 'track'
                            ? rev.target_album_id || rev.target_id
                            : rev.target_id
                        )
                      }
                      className="flex items-center gap-3 p-2.5 rounded-xl bg-[#0A0A0D] hover:bg-[#111116] border border-[rgba(228,231,236,0.06)] transition-colors cursor-pointer"
                    >
                      <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#0E0E12] shrink-0">
                        <CoverArt
                          title={rev.target_title}
                          coverUrl={rev.target_cover_url || ''}
                          size="sm"
                          hideBottomMeta
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-[#E4E7EC] truncate">
                          {rev.target_title}
                        </div>
                        <div className="text-[11px] text-[#636975] truncate tabular-nums">
                          {rev.target_subtitle || 'deathmarried'}
                          {rev.target_release_year ? ` · ${rev.target_release_year}` : ''}
                        </div>
                      </div>
                      {renderEquippedTitle(rev.author_title, lang, true)}
                    </div>

                    {/* Review Excerpt */}
                    {rev.review_text?.trim() ? (
                      <p
                        className={`text-[13px] leading-relaxed text-[#A8AEBA] safe-text-wrap ${
                          isExpanded ? '' : 'line-clamp-4'
                        }`}
                      >
                        {rev.review_text}
                      </p>
                    ) : (
                      <p className="text-[12.5px] text-[#636975] italic">
                        {lang === 'ru'
                          ? 'Оценка без текстовой рецензии по 5 критериям.'
                          : 'Quick 5-criteria rating without text review.'}
                      </p>
                    )}
                  </div>

                  {/* Footer: Reactions + Read Full */}
                  <div className="pt-3 border-t border-[rgba(228,231,236,0.06)] flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-xs text-[#636975] tabular-nums">
                      <Heart className="w-3.5 h-3.5 text-[#8B1E24]" />
                      <span>{reactionTotal}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (rev.review_text?.trim() && rev.review_text.length > 140) {
                          setExpandedReviews((prev) => ({ ...prev, [rev.id]: !prev[rev.id] }));
                        } else {
                          onNavigate('reviews');
                        }
                      }}
                      className="h-8 px-3 rounded-lg aod-glass-btn text-[11.5px] font-medium text-[#A8AEBA] hover:text-[#E4E7EC] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <BookOpen className="w-3 h-3 text-[#636975]" />
                      <span>
                        {isExpanded
                          ? lang === 'ru'
                            ? 'Свернуть'
                            : 'Collapse'
                          : lang === 'ru'
                            ? 'Читать целиком'
                            : 'Read full'}
                      </span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : posts.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {posts.slice(0, 3).map((post) => (
              <article
                key={post.id}
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('navigate-notification', {
                      detail: { targetType: 'post', targetId: post.id, targetLink: `/community?post=${post.id}` },
                    })
                  )
                }
                className="aod-liquid-glass-card rounded-2xl p-5 flex flex-col justify-between gap-3.5 cursor-pointer"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <ProxiedImage
                      src={post.author_avatar || DEFAULT_AVATAR}
                      alt={post.author_name}
                      className="w-8 h-8 rounded-full object-cover border border-[rgba(228,231,236,0.1)]"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#E4E7EC] truncate">{post.author_name}</div>
                      <div className="text-[11px] text-[#636975] truncate">
                        {lang === 'ru' ? post.category_name_ru : post.category_name_en}
                      </div>
                    </div>
                  </div>
                  <h3 className="text-sm font-medium text-[#E4E7EC] line-clamp-2">{post.title}</h3>
                  <p className="text-xs text-[#A8AEBA] line-clamp-3 leading-relaxed">{post.content}</p>
                </div>
                <div className="pt-3 border-t border-[rgba(228,231,236,0.06)] flex items-center justify-between text-xs text-[#636975]">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <MessageSquare className="w-3.5 h-3.5" />
                    {post.comments_count}
                  </span>
                  <span className="text-[#A8AEBA] font-medium">
                    {lang === 'ru' ? 'Открыть тему →' : 'Open thread →'}
                  </span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="aod-liquid-glass-card rounded-2xl p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="space-y-1 text-center sm:text-left">
              <h3 className="text-base font-medium text-[#E4E7EC]">
                {lang === 'ru' ? 'Станьте первым рецензентом архива' : 'Be the first reviewer'}
              </h3>
              <p className="text-xs text-[#636975]">
                {lang === 'ru'
                  ? 'Оцените любой альбом или сингл по 90-балльной системе и получите опыт в профиль.'
                  : 'Rate any album or single on the 90-point scale and earn XP.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reviews')}
              className="aod-crimson-sheen h-10 px-5 rounded-xl bg-[#7A141A] hover:bg-[#8B1E24] text-xs font-medium text-[#E4E7EC] cursor-pointer shrink-0 transition-colors"
            >
              {lang === 'ru' ? 'Перейти к рецензиям' : 'Open Reviews'}
            </button>
          </div>
        )}
      </section>

      {/* ==================================================================== */}
      {/* BLOCK 4: SPLIT — ПОДИУМ ЛИДЕРОВ (#1-#3 + #4-#6) + СТАТИСТИКА АРХИВА  */}
      {/* ==================================================================== */}
      <section data-nosnippet="" aria-label={lang === 'ru' ? 'Подиум лидеров и статистика' : 'Leaders podium and stats'}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: ПОДИУМ ЛИДЕРОВ */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[rgba(228,231,236,0.06)]">
              <h2 className="aod-serif-heading text-lg sm:text-xl text-[#E4E7EC]">
                {lang === 'ru' ? 'Подиум лидеров' : 'Top Leaders'}
              </h2>
              <button
                type="button"
                onClick={openLeaderboardTab}
                className="h-9 px-4 rounded-xl aod-glass-btn text-xs font-medium text-[#A8AEBA] hover:text-[#E4E7EC] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <span>{lang === 'ru' ? 'Весь рейтинг' : 'Full ranking'}</span>
                <ChevronRight className="w-3.5 h-3.5 text-[#636975]" />
              </button>
            </div>

            {topThree.length > 0 ? (
              <div className="space-y-3">
                {/* TOP-3 VERTICAL PODIUM CARDS (RESTRAINED DARK CRIMSON / SILVER) */}
                <div
                  className={`grid gap-3.5 items-end ${
                    podiumOrder.length === 1
                      ? 'grid-cols-1 max-w-xs'
                      : podiumOrder.length === 2
                        ? 'grid-cols-2'
                        : 'grid-cols-1 sm:grid-cols-3'
                  }`}
                >
                  {podiumOrder.map(({ entry, rank }) => {
                    const isFirst = rank === 1;
                    const lvl = getEffectiveUserLevel(entry);
                    const totalXp = Number(entry.total_xp ?? entry.xp ?? 0);

                    return (
                      <button
                        key={entry.id || entry.nickname}
                        type="button"
                        onClick={() => openMemberProfile(entry.nickname)}
                        className={`group relative rounded-2xl overflow-hidden text-center p-4 flex flex-col items-center justify-between transition-all duration-200 cursor-pointer border ${
                          isFirst
                            ? 'sm:min-h-[250px] border-[#8B1E24]/50 shadow-[0_14px_34px_rgba(0,0,0,0.65)] order-first sm:order-none'
                            : 'sm:min-h-[222px] border-[rgba(228,231,236,0.06)] hover:border-[rgba(228,231,236,0.14)]'
                        }`}
                      >
                        {/* Player's Real Equipped Shop Banner Backdrop */}
                        <div className="absolute inset-0 z-0 opacity-45 group-hover:opacity-60 transition-opacity">
                          {renderProfileBanner(entry.equipped_banner)}
                        </div>
                        <div
                          className={`absolute inset-0 z-[1] ${
                            isFirst
                              ? 'bg-gradient-to-b from-[#17090B]/70 via-[#0C0C0F]/86 to-[#09090C]/97'
                              : 'bg-gradient-to-b from-[#0D0D10]/72 via-[#0C0C0F]/88 to-[#09090C]/97'
                          }`}
                        />

                        {/* Top Rank Index */}
                        <div className="relative z-10 w-full flex items-center justify-between">
                          <span
                            className={`text-xs font-medium tabular-nums px-2 py-0.5 rounded border ${
                              isFirst
                                ? 'bg-[#1D0B0E] border-[#8B1E24]/55 text-[#E4E7EC]'
                                : 'bg-[#0E0E12] border-[rgba(228,231,236,0.09)] text-[#A8AEBA]'
                            }`}
                          >
                            #{rank}
                          </span>

                          {isFirst ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A8AEBA]">
                              <Crown className="w-3.5 h-3.5 text-[#8B1E24]" />
                              {lang === 'ru' ? 'Лидер' : 'Leader'}
                            </span>
                          ) : (
                            <span className="text-[11px] font-normal text-[#636975] tabular-nums">
                              {lang === 'ru' ? `Ур. ${lvl}` : `Lv. ${lvl}`}
                            </span>
                          )}
                        </div>

                        {/* Avatar + Name + Cosmetics */}
                        <div className="relative z-10 flex flex-col items-center gap-2.5 my-3 w-full">
                          <div
                            className={`rounded-full overflow-hidden shrink-0 ${
                              isFirst ? 'w-16 h-16' : 'w-14 h-14'
                            } ${entry.equipped_frame || 'border border-[rgba(228,231,236,0.14)]'}`}
                          >
                            <ProxiedImage
                              src={entry.avatar_url || DEFAULT_AVATAR}
                              alt={entry.display_name || entry.nickname}
                              className="w-full h-full object-cover"
                            />
                          </div>

                          <div className="w-full px-1 space-y-1">
                            <div className="flex items-center justify-center gap-1 min-w-0">
                              <span
                                className={`text-sm font-medium truncate ${
                                  entry.equipped_name_style || 'text-[#E4E7EC]'
                                }`}
                              >
                                {entry.display_name || entry.nickname}
                              </span>
                              {renderEquippedBadge(entry.equipped_badge, lang, true)}
                            </div>
                            <div className="flex items-center justify-center">
                              {renderEquippedTitle(entry.equipped_title, lang, true) || (
                                <span className="text-[11px] text-[#636975] truncate">
                                  {formatHandle(entry.nickname)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Bottom XP & Level */}
                        <div className="relative z-10 w-full pt-2.5 border-t border-[rgba(228,231,236,0.06)] flex items-center justify-between text-xs tabular-nums">
                          <span className="text-[#636975]">
                            {lang === 'ru' ? `Ур. ${lvl}` : `Lv. ${lvl}`}
                          </span>
                          <span className="font-medium text-[#E4E7EC]">
                            {totalXp.toLocaleString()} XP
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* RUNNERS-UP ROWS #4, #5, #6 */}
                {runnersUp.length > 0 && (
                  <div className="space-y-2">
                    {runnersUp.map((entry, idx) => {
                      const rank = idx + 4;
                      const lvl = getEffectiveUserLevel(entry);
                      const totalXp = Number(entry.total_xp ?? entry.xp ?? 0);

                      return (
                        <button
                          key={entry.id || entry.nickname}
                          type="button"
                          onClick={() => openMemberProfile(entry.nickname)}
                          className="w-full aod-liquid-glass-card rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer group"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <span className="w-6 text-xs text-[#636975] tabular-nums shrink-0">
                              #{rank}
                            </span>
                            <div
                              className={`w-9 h-9 rounded-full overflow-hidden shrink-0 ${
                                entry.equipped_frame || 'border border-[rgba(228,231,236,0.12)]'
                              }`}
                            >
                              <ProxiedImage
                                src={entry.avatar_url || DEFAULT_AVATAR}
                                alt={entry.display_name || entry.nickname}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`text-sm font-medium truncate group-hover:text-white ${
                                    entry.equipped_name_style || 'text-[#E4E7EC]'
                                  }`}
                                >
                                  {entry.display_name || entry.nickname}
                                </span>
                                {renderEquippedBadge(entry.equipped_badge, lang, true)}
                                <span className="hidden sm:inline-flex">
                                  {renderEquippedTitle(entry.equipped_title, lang, true)}
                                </span>
                              </div>
                              <div className="text-[11px] text-[#636975] truncate">
                                {formatHandle(entry.nickname)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-4 shrink-0 tabular-nums">
                            <span className="hidden sm:inline text-xs text-[#636975]">
                              {lang === 'ru' ? `Ур. ${lvl}` : `Lv. ${lvl}`}
                            </span>
                            <span className="text-sm font-medium text-[#E4E7EC]">
                              {totalXp.toLocaleString()} XP
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="aod-liquid-glass-card rounded-2xl p-6 text-center space-y-2">
                <Trophy className="w-6 h-6 text-[#636975] mx-auto" />
                <p className="text-sm font-medium text-[#E4E7EC]">
                  {lang === 'ru' ? 'Рейтинг формируется' : 'Leaderboard is warming up'}
                </p>
                <p className="text-xs text-[#636975]">
                  {lang === 'ru'
                    ? 'Сыграйте в ежедневные испытания, чтобы занять первое место на подиуме.'
                    : 'Play daily challenges to claim #1 on the podium.'}
                </p>
              </div>
            )}
          </div>

          {/* RIGHT: СТАТИСТИКА АРХИВА (CLEAN SILVER NUMERALS ON HAIRLINE ROWS) */}
          <div className="lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[rgba(228,231,236,0.06)]">
              <h2 className="aod-serif-heading text-lg sm:text-xl text-[#E4E7EC]">
                {lang === 'ru' ? 'Статистика архива' : 'Archive Statistics'}
              </h2>
              <span className="text-xs text-[#636975]">
                {lang === 'ru' ? 'За всё время' : 'All time'}
              </span>
            </div>

            <div className="aod-liquid-glass-card rounded-2xl p-5 space-y-5">
              <div className="divide-y divide-[rgba(228,231,236,0.06)]">
                {[
                  {
                    label: lang === 'ru' ? 'Участников в рейтинге' : 'Ranked members',
                    value: archiveStats.membersCount,
                  },
                  {
                    label: lang === 'ru' ? 'Альбомов и EP' : 'Albums & EPs',
                    value: archiveStats.albumsCount,
                  },
                  {
                    label: lang === 'ru' ? 'Синглов в архиве' : 'Singles',
                    value: archiveStats.singlesCount,
                  },
                  {
                    label: lang === 'ru' ? 'Всего треков в каталоге' : 'Total tracks',
                    value: archiveStats.tracksCount,
                  },
                  {
                    label: lang === 'ru' ? 'Оценок релизов' : 'Release ratings',
                    value: archiveStats.ratingsCount,
                  },
                  {
                    label: lang === 'ru' ? 'Рецензий с текстом' : 'Written reviews',
                    value: archiveStats.textReviewsCount,
                  },
                  {
                    label: lang === 'ru' ? 'Тем на форуме' : 'Forum discussions',
                    value: archiveStats.postsCount,
                  },
                  {
                    label: lang === 'ru' ? 'Работ в галерее творчества' : 'Community creations',
                    value: archiveStats.creationsCount,
                  },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <span className="text-[13px] font-normal text-[#A8AEBA] truncate">
                      {row.label}
                    </span>
                    <span className="text-[15px] font-medium text-[#E4E7EC] tabular-nums shrink-0">
                      {row.value.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>

              {/* Quick Portal Actions Footer */}
              <div className="pt-4 border-t border-[rgba(228,231,236,0.06)] grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('games')}
                  className="aod-crimson-sheen min-h-[42px] px-3 rounded-xl bg-[#7A141A] hover:bg-[#8B1E24] text-xs font-medium text-[#E4E7EC] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Gamepad2 className="w-4 h-4" />
                  <span>{lang === 'ru' ? 'Испытания' : 'Daily Games'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!user) {
                      openAuth('register');
                    } else {
                      window.dispatchEvent(new CustomEvent('open-global-shop'));
                    }
                  }}
                  className="min-h-[42px] px-3 rounded-xl aod-glass-btn text-xs font-medium text-[#A8AEBA] hover:text-[#E4E7EC] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ShoppingBag className="w-4 h-4 text-[#8B1E24]" />
                  <span>
                    {user
                      ? lang === 'ru'
                        ? 'Магазин XP'
                        : 'XP Shop'
                      : lang === 'ru'
                        ? 'Создать профиль'
                        : 'Join Portal'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
