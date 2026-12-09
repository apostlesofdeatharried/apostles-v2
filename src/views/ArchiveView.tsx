import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useI18n } from '../context/I18nContext.js';
import { usePlayer } from '../context/PlayerContext.js';
import { useAuth, authFetch } from '../context/AuthContext.js';
import { Album, Single, Track, StreamingLinks } from '../types/index.js';
import { fetchWithTimeout, formatDuration, safeJson } from '../utils/logic.js';
import { CoverArt } from '../components/CoverArt.js';
import { ReleaseComments } from '../components/ReleaseComments.js';
import { ShareCardModal } from '../components/ShareCardModal.js';
import { ReviewEditorModal, ReviewEditorTarget } from '../components/ReviewEditorModal.js';
import { ModalPortal } from '../components/ModalPortal.js';
import { dispatchAchievementUnlocked } from '../components/AchievementToast.js';
import { getScoreVisualStyle } from '../utils/reviewTheme.js';
import type { ShareCardContext } from '../utils/shareCardGenerator.js';
import {
  Play,
  Pause,
  ChevronLeft,
  Plus,
  X,
  ExternalLink,
  Search,
  Radio,
  Share2,
  AlertCircle,
  RotateCcw,
  Star,
  FileText,
  ArrowRight,
} from 'lucide-react';

const ARCHIVE_CACHE_TTL_MS = 60000;
let archiveCache: { albums: Album[]; singles: Single[]; fetchedAt: number } | null = null;

export function invalidateArchiveCache(): void {
  archiveCache = null;
}

/**
 * Splits raw lyrics cleanly, including slash-separated compact lyric formats ("line A / line B"),
 * while preserving blank stanzas and [Section] headers.
 */
function formatLyricsLines(rawLyrics: string): string[] {
  const raw = rawLyrics.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of raw) {
    const trimmed = line.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      out.push(trimmed);
      continue;
    }
    if (trimmed.includes(' / ')) {
      const parts = trimmed.split(/\s+\/\s+/).map((p) => p.trim()).filter(Boolean);
      out.push(...parts);
    } else if (raw.length <= 2 && trimmed.includes('/')) {
      const parts = trimmed.split(/\s*\/\s*/).map((p) => p.trim()).filter(Boolean);
      out.push(...parts);
    } else {
      out.push(trimmed);
    }
  }
  return out;
}

const AlbumTrackRow = React.memo<{
  track: Track;
  index: number;
  isCurrent: boolean;
  isPlaying: boolean;
  onPlay: () => void;
  onViewLyrics: () => void;
  onRate: () => void;
  playLabel: string;
  streamLabel: string;
  lyricsLabel: string;
  rateLabel: string;
}>(({ track, index, isCurrent, isPlaying, onPlay, onViewLyrics, onRate, playLabel, streamLabel, lyricsLabel, rateLabel }) => {
  const hasAudio = track.has_local_audio || Boolean(track.audio_url && track.audio_url.trim().length > 0);
  const trRating = track.rating_summary;
  const trStyle = trRating && trRating.ratings_count > 0 ? getScoreVisualStyle(trRating.avg_score) : null;

  return (
    <div
      className={`py-2.5 px-2 sm:px-3.5 flex items-center justify-between gap-2 sm:gap-4 transition-colors rounded-xl ${
        isCurrent ? 'bg-[#8B1E24]/20' : 'hover:bg-white/[0.04]'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <span className="text-xs text-[#949BA6] w-5 text-right shrink-0 tabular-nums flex items-center justify-end">
          {isCurrent && isPlaying ? (
            <span aria-hidden="true" className="inline-flex items-end gap-[2px] h-3.5">
              <span className="w-[2px] h-full bg-[#A8242C] rounded-full aod-eq-bar" />
              <span className="w-[2px] h-full bg-[#A8242C] rounded-full aod-eq-bar-2" />
              <span className="w-[2px] h-full bg-[#A8242C] rounded-full aod-eq-bar-3" />
            </span>
          ) : (
            track.track_number || index + 1
          )}
        </span>

        <button
          type="button"
          onClick={onPlay}
          className={`min-w-[40px] min-h-[40px] sm:w-9 sm:h-9 sm:min-w-[36px] sm:min-h-[36px] rounded-full flex items-center justify-center transition-all cursor-pointer shrink-0 ${
            isCurrent
              ? 'bg-[#8B1E24] text-[#F1F3F6] shadow-[0_0_16px_rgba(139,30,36,0.45)]'
              : hasAudio
                ? 'bg-[#1D1D26] text-[#F1F3F6] hover:bg-[#8B1E24] border border-white/[0.12]'
                : 'bg-transparent text-[#949BA6] hover:text-[#F1F3F6] border border-white/[0.1]'
          }`}
          title={hasAudio ? playLabel : streamLabel}
          aria-label={hasAudio ? `${playLabel}: ${track.title}` : `${streamLabel}: ${track.title}`}
        >
          {isCurrent && isPlaying ? (
            <Pause className="w-3.5 h-3.5 fill-current" />
          ) : hasAudio ? (
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          ) : (
            <Radio className="w-3.5 h-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={onPlay}
          className="min-w-0 flex-1 text-left cursor-pointer"
        >
          <span className={`text-sm sm:text-[15px] block truncate ${isCurrent ? 'text-[#F1F3F6] font-semibold' : 'text-[#D6DAE2] font-medium hover:text-white'}`}>
            {track.title}
          </span>
        </button>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        {trStyle && trRating && (
          <span
            title={`${trRating.avg_score}/90 (${trRating.ratings_count})`}
            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border tabular-nums ${trStyle.badgeClass}`}
          >
            {trRating.avg_score}/90
          </span>
        )}
        <button
          type="button"
          onClick={onRate}
          className="inline-flex items-center justify-center gap-1.5 min-h-[38px] min-w-[38px] sm:min-w-0 sm:px-2.5 rounded-lg text-xs font-medium text-[#D2D6DE] hover:text-white bg-white/[0.04] hover:bg-[#8B1E24]/35 border border-white/[0.11] hover:border-[#A8242C]/65 transition-colors cursor-pointer"
          title={rateLabel}
        >
          <Star className="w-3.5 h-3.5 text-[#D94B54]" />
          <span className="hidden sm:inline">{rateLabel}</span>
        </button>
        {track.lyrics && (
          <button
            type="button"
            onClick={onViewLyrics}
            className="inline-flex items-center justify-center gap-1 min-h-[38px] min-w-[38px] sm:min-w-0 sm:px-2.5 rounded-lg text-xs font-medium text-[#949BA6] hover:text-[#F1F3F6] border border-white/[0.1] hover:border-white/[0.2] transition-colors cursor-pointer"
            title={lyricsLabel}
          >
            <FileText className="w-3.5 h-3.5 sm:hidden" />
            <span className="hidden sm:inline">{lyricsLabel}</span>
          </button>
        )}
        <span className="text-xs text-[#949BA6] tabular-nums hidden min-[420px]:inline w-10 text-right">
          {formatDuration(track.duration_seconds)}
        </span>
      </div>
    </div>
  );
});
AlbumTrackRow.displayName = 'AlbumTrackRow';

export const StreamingBadges: React.FC<{ links?: StreamingLinks; compact?: boolean; titleLabel?: string }> = ({
  links,
  compact,
  titleLabel,
}) => {
  if (!links) return null;

  const platforms = [
    { key: 'spotify', label: 'Spotify', url: links.spotify, color: 'hover:text-[#1db954]' },
    { key: 'apple_music', label: 'Apple Music', url: links.apple_music, color: 'hover:text-[#fa586a]' },
    { key: 'yandex_music', label: 'Яндекс Музыка', url: links.yandex_music, color: 'hover:text-[#ffcc00]' },
    { key: 'vk_music', label: 'VK Музыка', url: links.vk_music, color: 'hover:text-[#3b93ff]' },
    { key: 'youtube_music', label: 'YouTube Music', url: links.youtube_music, color: 'hover:text-[#ff4444]' },
    { key: 'soundcloud', label: 'SoundCloud', url: links.soundcloud, color: 'hover:text-[#ff6a00]' },
  ].filter((p) => Boolean(p.url));

  if (platforms.length === 0) return null;

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#7E8591]">
        {platforms.map((p) => (
          <a
            key={p.key}
            href={p.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className={`inline-flex items-center gap-1 transition-colors ${p.color}`}
            title={`Open on ${p.label}`}
          >
            <span>{p.label}</span>
            <ExternalLink className="w-2.5 h-2.5 opacity-60" />
          </a>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-2 pt-1">
      <div className="text-xs font-medium text-[#949BA6]">
        {titleLabel || 'Стриминговые платформы'}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {platforms.map((p) => (
          <a
            key={p.key}
            href={p.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 min-h-[38px] rounded-lg border border-white/[0.11] bg-[#131318] hover:bg-[#1B1B22] text-[#D2D6DE] transition-colors ${p.color}`}
          >
            <span>{p.label}</span>
            <ExternalLink className="w-3 h-3 opacity-65" />
          </a>
        ))}
      </div>
    </div>
  );
};

export const ArchiveView: React.FC = () => {
  const { t, lang } = useI18n();
  const { playTrack, currentTrack, isPlaying, togglePlay } = usePlayer();
  const { user, refresh } = useAuth();
  const lyricsEventTrackedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!user?.id) return;
    const mskDayKey = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const storageKey = `aod_archive_visit_${user.id}_${mskDayKey}`;
    try {
      if (sessionStorage.getItem(storageKey)) return;
      sessionStorage.setItem(storageKey, '1');
    } catch {}
    authFetch('/api/quests/archive-visit', { method: 'POST' })
      .then((res) => (res.ok ? safeJson<any>(res, null) : null))
      .then((data) => {
        if (typeof data?.claimable_quests_count === 'number') {
          window.dispatchEvent(
            new CustomEvent('aod-quests-refresh', {
              detail: { claimableCount: data.claimable_quests_count },
            })
          );
        }
      })
      .catch(() => {});
  }, [user?.id]);

  const [albums, setAlbums] = useState<Album[]>(() => archiveCache?.albums || []);
  const [singles, setSingles] = useState<Single[]>(() => archiveCache?.singles || []);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [selectedSingle, setSelectedSingle] = useState<Single | null>(null);
  const [selectedLyricsTrack, setSelectedLyricsTrack] = useState<Track | null>(null);
  const [filterType, setFilterType] = useState<'all' | 'albums' | 'eps' | 'singles'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'rating' | 'title'>('newest');
  const [onlyRated, setOnlyRated] = useState(false);
  const [page, setPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(() => !(archiveCache && Date.now() - archiveCache.fetchedAt < ARCHIVE_CACHE_TTL_MS));
  const [archiveError, setArchiveError] = useState<string | null>(null);

  // Admin new album modal
  const [newAlbumModal, setNewAlbumModal] = useState(false);
  const [newAlbumTitle, setNewAlbumTitle] = useState('');
  const [newAlbumYear, setNewAlbumYear] = useState('2025');
  const [newAlbumDate, setNewAlbumDate] = useState('');
  const [newAlbumFormat, setNewAlbumFormat] = useState<'album' | 'ep'>('album');
  const [newAlbumDesc, setNewAlbumDesc] = useState('');
  const [newAlbumSource, setNewAlbumSource] = useState('https://music.apple.com/us/artist/deathmarried/1769850125');
  const [newAlbumError, setNewAlbumError] = useState<string | null>(null);
  const [creatingAlbum, setCreatingAlbum] = useState(false);

  const [streamingToast, setStreamingToast] = useState<{ title: string; links?: StreamingLinks } | null>(null);
  const [selectedLyricIndices, setSelectedLyricIndices] = useState<number[]>([]);
  const [shareContext, setShareContext] = useState<ShareCardContext | null>(null);
  const [reviewModalTarget, setReviewModalTarget] = useState<ReviewEditorTarget | null>(null);

  const fetchArchive = useCallback(async (force = false) => {
    if (!force && archiveCache && Date.now() - archiveCache.fetchedAt < ARCHIVE_CACHE_TTL_MS) {
      setAlbums(archiveCache.albums);
      setSingles(archiveCache.singles);
      setArchiveError(null);
      setLoading(false);
      return;
    }
    setLoading((prev) => prev || !archiveCache);
    setArchiveError(null);
    try {
      const [resAlb, resSng] = await Promise.all([
        fetchWithTimeout('/api/archive/albums', { cache: 'no-store' }),
        fetchWithTimeout('/api/archive/singles', { cache: 'no-store' }),
      ]);
      if (!resAlb.ok || !resSng.ok) throw new Error('Failed to load discography');
      const dataAlb = await safeJson<{ albums?: Album[] }>(resAlb, { albums: [] });
      const dataSng = await safeJson<{ singles?: Single[] }>(resSng, { singles: [] });
      const nextAlbums = dataAlb.albums || [];
      const nextSingles = dataSng.singles || [];
      archiveCache = { albums: nextAlbums, singles: nextSingles, fetchedAt: Date.now() };
      setAlbums(nextAlbums);
      setSingles(nextSingles);
      setSelectedAlbum((prev) => (prev ? nextAlbums.find((a) => a.id === prev.id) || prev : null));
      setSelectedSingle((prev) => (prev ? nextSingles.find((s) => s.id === prev.id) || prev : null));
    } catch (e: any) {
      console.error('Failed to load archive', e);
      if (!archiveCache) {
        setArchiveError(e?.message || (lang === 'ru' ? 'Не удалось загрузить дискографию.' : 'Failed to load archive.'));
      }
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    fetchArchive(false);
  }, [fetchArchive]);

  useEffect(() => {
    setSelectedLyricIndices([]);
  }, [selectedLyricsTrack?.id, selectedSingle?.id]);

  // Track lyrics_open achievement
  useEffect(() => {
    if (!user?.id) return;
    const targetId = selectedLyricsTrack?.lyrics
      ? selectedLyricsTrack.id
      : selectedSingle?.lyrics
        ? selectedSingle.id
        : '';
    if (!targetId) return;

    const dedupeKey = `${user.id}:${targetId}`;
    if (lyricsEventTrackedRef.current.has(dedupeKey)) return;
    lyricsEventTrackedRef.current.add(dedupeKey);

    authFetch('/api/achievements/track-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'lyrics_open', target_id: targetId }),
    })
      .then((res) => safeJson<any>(res, {}))
      .then((data) => {
        if (data?.newly_unlocked_achievements?.length) {
          dispatchAchievementUnlocked(data.newly_unlocked_achievements);
          refresh().catch(() => {});
        }
      })
      .catch(() => {});
  }, [user?.id, selectedLyricsTrack?.id, selectedLyricsTrack?.lyrics, selectedSingle?.id, selectedSingle?.lyrics, refresh]);

  // Deep-link from URL query or notification click
  useEffect(() => {
    if (albums.length === 0 && singles.length === 0) return;
    const openTarget = (releaseType: string, releaseId: string) => {
      if (releaseType === 'album') {
        const found = albums.find((a) => a.id === releaseId);
        if (found) {
          setSelectedSingle(null);
          setSelectedAlbum(found);
        }
      } else if (releaseType === 'single') {
        const found = singles.find((s) => s.id === releaseId);
        if (found) setSelectedSingle(found);
      }
    };

    const params = new URLSearchParams(window.location.search);
    const qAlbum = params.get('album');
    const qSingle = params.get('single');
    if (qAlbum) openTarget('album', qAlbum);
    else if (qSingle) openTarget('single', qSingle);

    const handleOpenReleaseEvent = (e: CustomEvent<{ releaseType?: string; releaseId?: string }>) => {
      if (e.detail?.releaseType && e.detail?.releaseId) {
        openTarget(e.detail.releaseType, e.detail.releaseId);
      }
    };
    const handleApplySearch = (e: CustomEvent<string>) => {
      if (typeof e.detail === 'string') {
        setSelectedAlbum(null);
        setSelectedSingle(null);
        setSearchQuery(e.detail);
        setPage(1);
      }
    };
    window.addEventListener('open-archive-release', handleOpenReleaseEvent as EventListener);
    window.addEventListener('archive-apply-search', handleApplySearch as EventListener);
    return () => {
      window.removeEventListener('open-archive-release', handleOpenReleaseEvent as EventListener);
      window.removeEventListener('archive-apply-search', handleApplySearch as EventListener);
    };
  }, [albums, singles]);

  useEffect(() => {
    setPage(1);
  }, [filterType, sortBy, onlyRated, searchQuery]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (shareContext) setShareContext(null);
      else if (streamingToast) setStreamingToast(null);
      else if (selectedLyricsTrack) setSelectedLyricsTrack(null);
      else if (selectedSingle) setSelectedSingle(null);
      else if (newAlbumModal) setNewAlbumModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shareContext, streamingToast, selectedLyricsTrack, selectedSingle, newAlbumModal]);

  const toggleLyricLine = (idx: number) => {
    setSelectedLyricIndices((prev) => {
      if (prev.includes(idx)) return prev.filter((n) => n !== idx);
      if (prev.length >= 4) return prev;
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const renderInteractiveLyrics = (
    rawLyrics: string,
    meta: {
      trackTitle: string;
      releaseTitle?: string;
      coverUrl?: string | null;
      shareUrl: string;
      compact?: boolean;
    }
  ) => {
    const lines = formatLyricsLines(rawLyrics);
    const selectedTexts = selectedLyricIndices
      .map((i) => (lines[i] || '').trim())
      .filter((s) => s.length > 0);

    const handleShareQuote = () => {
      const picked =
        selectedTexts.length > 0
          ? selectedTexts
          : lines
              .map((l) => l.trim())
              .filter((l) => l.length > 0 && !l.startsWith('['))
              .slice(0, 2);
      if (picked.length === 0) return;
      setShareContext({
        type: 'lyrics',
        trackTitle: meta.trackTitle,
        releaseTitle: meta.releaseTitle,
        coverUrl: meta.coverUrl,
        lines: picked,
        shareUrl: meta.shareUrl,
      });
    };

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#121216] border border-[rgba(200,205,213,0.08)] text-xs text-[#7E8591]">
          <span>
            {selectedTexts.length > 0
              ? lang === 'ru'
                ? `Выбрано строк: ${selectedTexts.length}/4`
                : `Selected lines: ${selectedTexts.length}/4`
              : lang === 'ru'
                ? 'Нажмите на 1–4 строчки для карточки'
                : 'Tap 1–4 lines to create a quote card'}
          </span>
          <div className="flex items-center gap-2">
            {selectedTexts.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedLyricIndices([])}
                className="text-[#7E8591] hover:text-[#E4E7EC] cursor-pointer px-1.5 py-1"
              >
                {lang === 'ru' ? 'Сбросить' : 'Reset'}
              </button>
            )}
            <button
              type="button"
              onClick={handleShareQuote}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#8B1E24] hover:bg-[#A8242C] text-[#E4E7EC] text-xs font-medium transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{lang === 'ru' ? 'Поделиться' : 'Share'}</span>
            </button>
          </div>
        </div>

        <div
          className={`${
            meta.compact
              ? 'max-h-60 text-sm text-left p-3 bg-[#09090B] rounded-xl border border-[rgba(200,205,213,0.08)]'
              : 'text-sm sm:text-base text-center'
          } overflow-y-auto space-y-1`}
        >
          {lines.map((line, idx) => {
            const trimmed = line.trim();
            if (!trimmed) return <div key={idx} className="h-3" />;
            const isSectionHeader = trimmed.startsWith('[') && trimmed.endsWith(']');
            if (isSectionHeader) {
              return (
                <div
                  key={idx}
                  className="text-xs font-semibold text-[#949BA6] pt-3 pb-1 select-none"
                >
                  {trimmed}
                </div>
              );
            }
            const isSelected = selectedLyricIndices.includes(idx);
            const limitReached = !isSelected && selectedLyricIndices.length >= 4;
            return (
              <button
                key={idx}
                type="button"
                disabled={limitReached}
                onClick={() => toggleLyricLine(idx)}
                className={`block w-full px-3 py-1.5 rounded-lg transition-colors cursor-pointer leading-relaxed ${
                  meta.compact ? 'text-left' : 'text-center'
                } ${
                  isSelected
                    ? 'bg-[#8B1E24]/30 border border-[#A8242C]/60 text-[#E4E7EC] font-medium'
                    : limitReached
                      ? 'text-[#7E8591]/50 cursor-not-allowed'
                      : 'text-[#C8CDD5] hover:bg-white/[0.04] hover:text-[#E4E7EC] border border-transparent'
                }`}
              >
                {line}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const handlePlayAlbum = (album: Album) => {
    if (!album.tracks || album.tracks.length === 0) return;
    const playable = album.tracks.filter((tr) => tr.has_local_audio || (tr.audio_url && tr.audio_url.trim().length > 0));
    if (playable.length === 0) {
      setStreamingToast({ title: album.title, links: album.streaming_links });
      return;
    }
    const formattedTracks = playable.map((trk) => ({
      ...trk,
      album_title: album.title,
      cover_url: album.cover_url,
    }));
    if (currentTrack && formattedTracks.some((x) => x.id === currentTrack.id)) {
      togglePlay();
    } else {
      playTrack(formattedTracks[0], formattedTracks);
    }
  };

  const handlePlayTrack = (track: Track, album?: Album) => {
    const hasAudio = track.has_local_audio || (track.audio_url && track.audio_url.trim().length > 0);
    if (!hasAudio) {
      setStreamingToast({ title: track.title, links: album?.streaming_links });
      return;
    }
    if (currentTrack?.id === track.id) {
      togglePlay();
      return;
    }
    const albumQueue = album?.tracks
      ?.filter((tr) => tr.has_local_audio || tr.audio_url?.trim())
      .map((tr) => ({ ...tr, album_title: album.title, cover_url: album.cover_url }));
    playTrack(
      {
        ...track,
        album_title: album ? album.title : 'deathmarried',
        cover_url: album ? album.cover_url : undefined,
      },
      albumQueue && albumQueue.length > 0 ? albumQueue : undefined
    );
  };

  const handlePlaySingle = (single: Single) => {
    const hasAudio = single.has_local_audio || (single.audio_url && single.audio_url.trim().length > 0);
    if (!hasAudio) {
      setStreamingToast({ title: single.title, links: single.streaming_links });
      return;
    }
    if (currentTrack?.id === single.id) {
      togglePlay();
      return;
    }
    playTrack({
      id: single.id,
      title: single.title,
      duration_seconds: single.duration_seconds,
      audio_url: single.audio_url,
      album_title: 'Single',
      cover_url: single.cover_url,
      lyrics: single.lyrics,
      has_local_audio: true,
    });
  };

  const handleCreateAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAlbumTitle.trim() || creatingAlbum) return;
    setNewAlbumError(null);
    setCreatingAlbum(true);
    try {
      const yr = parseInt(newAlbumYear, 10) || new Date().getFullYear();
      const res = await authFetch('/api/archive/albums', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newAlbumTitle.trim(),
          release_year: yr,
          release_date: newAlbumDate.trim() || `${yr}-01-01`,
          format_type: newAlbumFormat,
          description: newAlbumDesc.trim(),
          source_url: newAlbumSource.trim(),
        }),
      });
      const data = await safeJson(res, {});
      if (res.ok) {
        invalidateArchiveCache();
        setNewAlbumModal(false);
        setNewAlbumTitle('');
        setNewAlbumDate('');
        setNewAlbumDesc('');
        await fetchArchive(true);
      } else {
        setNewAlbumError(data.error || 'Failed to create release');
      }
    } catch (e: any) {
      setNewAlbumError(e.message || 'Connection error');
    } finally {
      setCreatingAlbum(false);
    }
  };

  const isAdminOrMod = user?.role_id === 'admin' || user?.role_id === 'moderator';

  const studioAlbums = useMemo(() => albums.filter((a) => a.format_type === 'album' || !a.format_type), [albums]);
  const eps = useMemo(() => albums.filter((a) => a.format_type === 'ep'), [albums]);

  const q = searchQuery.toLowerCase().trim();
  const filteredStudioAlbums = useMemo(
    () =>
      studioAlbums.filter(
        (a) => !q || a.title.toLowerCase().includes(q) || a.tracks?.some((tr) => tr.title.toLowerCase().includes(q))
      ),
    [studioAlbums, q]
  );
  const filteredEps = useMemo(
    () =>
      eps.filter(
        (a) => !q || a.title.toLowerCase().includes(q) || a.tracks?.some((tr) => tr.title.toLowerCase().includes(q))
      ),
    [eps, q]
  );
  const filteredSingles = useMemo(
    () => singles.filter((s) => !q || s.title.toLowerCase().includes(q)),
    [singles, q]
  );

  // Adaptive release card / horizontal showcase so 1-2 releases never leave 2/3 of desktop empty
  const renderReleaseCollection = (list: Album[], formatLabel: string, formatCode: 'LP' | 'EP') => {
    if (list.length === 0) return null;

    if (list.length === 1) {
      const item = list[0];
      const isPlayingThis = Boolean(isPlaying && currentTrack && item.tracks?.some((tr) => tr.id === currentTrack.id));
      return (
        <div
          onClick={() => setSelectedAlbum(item)}
          className="group relative rounded-2xl bg-[#131318] hover:bg-[#1B1B22] border border-white/[0.11] hover:border-white/[0.2] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] p-5 sm:p-7 flex flex-col md:flex-row items-center md:items-start gap-6 sm:gap-8 cursor-pointer transition-colors overflow-hidden"
        >
          <div className="relative w-52 h-52 sm:w-60 sm:h-60 shrink-0">
            <div
              aria-hidden="true"
              className="absolute -inset-4 rounded-full aod-crimson-ambient blur-2xl opacity-65 pointer-events-none"
            />
            <CoverArt
              title={item.title}
              coverUrl={item.cover_url}
              format={formatCode}
              year={item.release_year}
              size="lg"
              hideBottomMeta
              className="relative z-10 w-full h-full rounded-xl shadow-2xl"
            />
          </div>

          <div className="flex-1 min-w-0 space-y-4 text-center md:text-left">
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs text-[#949BA6]">
              <span className="text-[#D94B54] font-semibold">{formatLabel}</span>
              <span>·</span>
              <span className="tabular-nums">{item.release_date || item.release_year}</span>
              <span>·</span>
              <span className="tabular-nums">
                {item.track_count || item.tracks?.length || 0} {t('tracksCount')}
              </span>
              {item.rating_summary && item.rating_summary.ratings_count > 0 && (
                <>
                  <span>·</span>
                  <span className="text-[#F1F3F6] font-semibold tabular-nums">
                    {item.rating_summary.avg_score}/90
                  </span>
                </>
              )}
            </div>

            <h3 className="font-sans text-2xl sm:text-3xl text-[#F1F3F6] group-hover:text-white font-bold tracking-[-0.025em] leading-tight">
              {item.title}
            </h3>

            {item.description && (
              <p className="text-sm text-[#C8CDD5] leading-relaxed max-w-2xl line-clamp-3">
                {item.description}
              </p>
            )}

            <StreamingBadges links={item.streaming_links} compact />

            <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-2.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlePlayAlbum(item);
                }}
                className="aod-crimson-sheen inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl bg-[#8B1E24] hover:bg-[#A8242C] text-xs font-semibold text-[#F1F3F6] cursor-pointer"
              >
                {isPlayingThis ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                <span>{isPlayingThis ? (lang === 'ru' ? 'Пауза' : 'Pause') : t('playAll')}</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedAlbum(item);
                }}
                className="inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-xl bg-[#1A1A22] hover:bg-[#23232E] border border-white/[0.12] text-xs font-semibold text-[#F1F3F6] cursor-pointer"
              >
                <span>{lang === 'ru' ? 'Треклист' : 'Tracklist'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setReviewModalTarget({
                    target_type: 'album',
                    target_id: item.id,
                    title: item.title,
                    subtitle: `${formatLabel} · ${item.release_year}`,
                    cover_url: item.cover_url,
                    release_year: item.release_year,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-xl border border-white/[0.12] hover:border-[#A8242C]/65 text-xs font-semibold text-[#D2D6DE] hover:text-white cursor-pointer"
              >
                <Star className="w-3.5 h-3.5 text-[#D94B54]" />
                <span>{lang === 'ru' ? 'Оценить' : 'Rate'}</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    const gridCols =
      list.length === 2
        ? 'grid-cols-1 md:grid-cols-2'
        : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

    return (
      <div className={`grid ${gridCols} gap-6`}>
        {list.map((album) => {
          const isPlayingThis = Boolean(isPlaying && currentTrack && album.tracks?.some((tr) => tr.id === currentTrack.id));
          return (
            <div
              key={album.id}
              onClick={() => setSelectedAlbum(album)}
              className="group rounded-2xl bg-[#131318] hover:bg-[#1B1B22] border border-white/[0.11] hover:border-white/[0.2] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] overflow-hidden cursor-pointer flex flex-col transition-colors"
            >
              <div className="relative aspect-square overflow-hidden bg-[#17171E]">
                <CoverArt
                  title={album.title}
                  coverUrl={album.cover_url}
                  format={formatCode}
                  year={album.release_year}
                  size="lg"
                  hideBottomMeta
                  className="w-full h-full aspect-square"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#09090B]/75 via-transparent to-transparent pointer-events-none" />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePlayAlbum(album);
                  }}
                  className="absolute bottom-3.5 right-3.5 w-11 h-11 rounded-full bg-[#8B1E24] hover:bg-[#A8242C] text-[#F1F3F6] flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.65)] transition-transform hover:scale-105 cursor-pointer"
                  aria-label={`Play ${album.title}`}
                >
                  {isPlayingThis ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                </button>
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-[#949BA6] tabular-nums">
                    <span>{album.release_date || album.release_year}</span>
                    <span>·</span>
                    <span>
                      {album.track_count || album.tracks?.length || 0} {t('tracksCount')}
                    </span>
                  </div>
                  <h3 className="aod-serif-release text-lg font-semibold text-[#E6E8EE] group-hover:text-white leading-snug truncate">
                    {album.title}
                  </h3>
                  {album.description && (
                    <p className="text-xs text-[#949BA6] line-clamp-2 leading-relaxed">
                      {album.description}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-2">
                  {album.rating_summary && album.rating_summary.ratings_count > 0 ? (
                    <span
                      className={`px-2 py-0.5 rounded-md border text-xs font-bold tabular-nums ${
                        getScoreVisualStyle(album.rating_summary.avg_score).badgeClass
                      }`}
                    >
                      {album.rating_summary.avg_score}/90
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-[#949BA6]">{formatLabel}</span>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setReviewModalTarget({
                        target_type: 'album',
                        target_id: album.id,
                        title: album.title,
                        subtitle: `${formatLabel} · ${album.release_year}`,
                        cover_url: album.cover_url,
                        release_year: album.release_year,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D2D6DE] hover:text-white px-3 min-h-[36px] rounded-lg bg-white/[0.04] hover:bg-[#8B1E24]/30 border border-white/[0.11] hover:border-[#A8242C]/65 cursor-pointer transition-colors"
                  >
                    <Star className="w-3.5 h-3.5 text-[#D94B54]" />
                    <span>{lang === 'ru' ? 'Оценить' : 'Rate'}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-8 space-y-8">
      {/* SELECTED ALBUM VIEW */}
      {selectedAlbum ? (
        <div className="space-y-8 animate-fadeIn">
          <button
            type="button"
            onClick={() => setSelectedAlbum(null)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#949BA6] hover:text-[#F1F3F6] min-h-[44px] pr-3 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>{t('backToDiscography')}</span>
          </button>

          {/* Editorial Album Hero */}
          <div className="relative flex flex-col md:flex-row items-center md:items-start gap-8 rounded-2xl aod-liquid-glass-card p-5 sm:p-8">
            <div className="relative w-60 h-60 sm:w-72 sm:h-72 shrink-0">
              <div
                aria-hidden="true"
                className="absolute -inset-5 rounded-full aod-crimson-ambient blur-3xl opacity-70 pointer-events-none"
              />
              <CoverArt
                title={selectedAlbum.title}
                coverUrl={selectedAlbum.cover_url}
                format={selectedAlbum.format_type === 'ep' ? 'EP' : 'LP'}
                year={selectedAlbum.release_year}
                size="lg"
                hideBottomMeta
                className="relative z-10 w-full h-full rounded-2xl shadow-2xl aspect-square"
              />
            </div>

            <div className="flex-1 text-center md:text-left space-y-4 min-w-0">
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs text-[#949BA6]">
                <span className="text-[#D94B54] font-semibold">
                  {lang === 'ru'
                    ? selectedAlbum.format_type === 'ep'
                      ? 'Мини-альбом'
                      : 'Альбом'
                    : selectedAlbum.format_type === 'ep'
                      ? 'EP'
                      : 'Album'}
                </span>
                <span>·</span>
                <span className="tabular-nums">{selectedAlbum.release_date || selectedAlbum.release_year}</span>
                <span>·</span>
                <span className="tabular-nums">
                  {selectedAlbum.tracks?.length || 0} {t('tracksCount')}
                </span>
                <span>·</span>
                <span className="tabular-nums">{formatDuration(selectedAlbum.duration_seconds)}</span>
              </div>

              <h1 className="aod-serif-release text-2xl sm:text-4xl text-[#E6E8EE] font-normal leading-tight">
                {selectedAlbum.title}
              </h1>

              {selectedAlbum.description && (
                <p className="text-sm sm:text-[15px] text-[#C8CDD5] leading-relaxed max-w-2xl">
                  {selectedAlbum.description}
                </p>
              )}

              {/* Community 90-point Rating Summary */}
              {selectedAlbum.rating_summary &&
                (selectedAlbum.rating_summary.ratings_count > 0 ||
                  (selectedAlbum.rating_summary.tracks_ratings_count ?? 0) > 0) && (
                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5 text-xs">
                    {selectedAlbum.rating_summary.ratings_count > 0 && (() => {
                      const st = getScoreVisualStyle(selectedAlbum.rating_summary!.avg_score);
                      return (
                        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border tabular-nums ${st.badgeClass}`}>
                          <Star className="w-3.5 h-3.5 fill-current" />
                          <span className="font-medium">{selectedAlbum.rating_summary!.avg_score}/90</span>
                          <span className="opacity-75">
                            ({selectedAlbum.rating_summary!.ratings_count}{' '}
                            {lang === 'ru' ? 'оцен.' : 'ratings'})
                          </span>
                        </span>
                      );
                    })()}
                    {selectedAlbum.rating_summary.tracks_avg_score != null &&
                      (selectedAlbum.rating_summary.tracks_ratings_count ?? 0) > 0 && (
                        <span className="text-[#8B919E] tabular-nums">
                          {lang === 'ru' ? 'Средняя по трекам:' : 'Tracks avg:'}{' '}
                          <span className="font-medium text-[#E6E8EE]">{selectedAlbum.rating_summary.tracks_avg_score}/90</span>
                        </span>
                      )}
                  </div>
                )}

              <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-3">
                <button
                  type="button"
                  onClick={() => handlePlayAlbum(selectedAlbum)}
                  className="inline-flex items-center gap-2 text-sm font-medium px-6 min-h-[44px] bg-[#7A141A] hover:bg-[#8B1E24] border border-[#8B1E24]/60 text-[#E6E8EE] rounded-xl transition-colors cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>{t('playAll')}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setReviewModalTarget({
                      target_type: 'album',
                      target_id: selectedAlbum.id,
                      title: selectedAlbum.title,
                      subtitle: `${selectedAlbum.format_type === 'ep' ? 'EP' : 'Альбом'} · ${selectedAlbum.release_year}`,
                      cover_url: selectedAlbum.cover_url,
                      release_year: selectedAlbum.release_year,
                    })
                  }
                  className="inline-flex items-center gap-2 text-sm font-medium px-5 min-h-[44px] aod-glass-btn text-[#E6E8EE] rounded-xl transition-colors cursor-pointer"
                >
                  <Star className="w-4 h-4 text-[#B4333C]" />
                  <span>{lang === 'ru' ? 'Оценить релиз' : 'Rate Release'}</span>
                </button>
              </div>

              <StreamingBadges links={selectedAlbum.streaming_links} titleLabel={t('streamingPlatforms')} />
            </div>
          </div>

          {/* Tracklist */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="aod-serif-heading text-lg sm:text-xl text-[#E6E8EE] font-normal">
                {t('tracklist')}
              </h2>
              <span className="text-xs text-[#6E7480] tabular-nums">
                {selectedAlbum.tracks?.length || 0} {t('tracksCount')}
              </span>
            </div>

            <div className="rounded-2xl aod-liquid-glass-card p-2 sm:p-3 divide-y divide-[rgba(228,231,236,0.06)]">
              {selectedAlbum.tracks && selectedAlbum.tracks.length > 0 ? (
                selectedAlbum.tracks.map((trk, idx) => (
                  <AlbumTrackRow
                    key={trk.id}
                    track={trk}
                    index={idx}
                    isCurrent={currentTrack?.id === trk.id}
                    isPlaying={isPlaying}
                    onPlay={() => handlePlayTrack(trk, selectedAlbum)}
                    onViewLyrics={() => setSelectedLyricsTrack(trk)}
                    onRate={() =>
                      setReviewModalTarget({
                        target_type: 'track',
                        target_id: trk.id,
                        title: trk.title,
                        subtitle: `${selectedAlbum.title} · #${trk.track_number || idx + 1}`,
                        cover_url: selectedAlbum.cover_url,
                        release_year: selectedAlbum.release_year,
                      })
                    }
                    playLabel={t('playTrack')}
                    streamLabel={t('streamTrack')}
                    lyricsLabel={t('viewLyrics')}
                    rateLabel={lang === 'ru' ? 'Оценить' : 'Rate'}
                  />
                ))
              ) : (
                <div className="text-center py-10 text-sm text-[#949BA6]">{t('noReleasesFound')}</div>
              )}
            </div>
          </div>

          <ReleaseComments releaseType="album" releaseId={selectedAlbum.id} />
        </div>
      ) : (
        /* MAIN ARCHIVE CATALOG (RZT 2-COLUMN LIQUID GLASS SIDEBAR + ADAPTIVE COVER GRID) */
        (() => {
          type CatalogCard =
            | { kind: 'album'; data: Album; formatLabel: string; formatCode: 'LP' | 'EP'; year: number; avgScore: number | null; ratingsCount: number; sortOrder: number }
            | { kind: 'single'; data: Single; formatLabel: string; formatCode: 'SINGLE'; year: number; avgScore: number | null; ratingsCount: number; sortOrder: number };

          const rawCards: CatalogCard[] = [];
          if (filterType === 'all' || filterType === 'albums') {
            for (const alb of filteredStudioAlbums) {
              rawCards.push({
                kind: 'album',
                data: alb,
                formatLabel: lang === 'ru' ? 'Альбом' : 'Album',
                formatCode: 'LP',
                year: Number(alb.release_year || 0),
                avgScore: alb.rating_summary?.avg_score ?? null,
                ratingsCount: alb.rating_summary?.ratings_count ?? 0,
                sortOrder: Number(alb.sort_order ?? 999),
              });
            }
          }
          if (filterType === 'all' || filterType === 'eps') {
            for (const ep of filteredEps) {
              rawCards.push({
                kind: 'album',
                data: ep,
                formatLabel: lang === 'ru' ? 'Мини-альбом' : 'EP',
                formatCode: 'EP',
                year: Number(ep.release_year || 0),
                avgScore: ep.rating_summary?.avg_score ?? null,
                ratingsCount: ep.rating_summary?.ratings_count ?? 0,
                sortOrder: Number(ep.sort_order ?? 999),
              });
            }
          }
          if (filterType === 'all' || filterType === 'singles') {
            for (const sng of filteredSingles) {
              rawCards.push({
                kind: 'single',
                data: sng,
                formatLabel: lang === 'ru' ? 'Сингл' : 'Single',
                formatCode: 'SINGLE',
                year: Number(sng.release_year || 0),
                avgScore: sng.rating_summary?.avg_score ?? null,
                ratingsCount: sng.rating_summary?.ratings_count ?? 0,
                sortOrder: Number(sng.sort_order ?? 999),
              });
            }
          }

          const visibleCards = rawCards
            .filter((c) => (!onlyRated ? true : c.ratingsCount > 0 && c.avgScore !== null))
            .sort((a, b) => {
              if (sortBy === 'oldest') {
                if (a.year !== b.year) return a.year - b.year;
                return a.sortOrder - b.sortOrder;
              }
              if (sortBy === 'rating') {
                const sa = a.avgScore ?? -1;
                const sb = b.avgScore ?? -1;
                if (sb !== sa) return sb - sa;
                return b.ratingsCount - a.ratingsCount;
              }
              if (sortBy === 'title') {
                return a.data.title.localeCompare(b.data.title);
              }
              if (b.year !== a.year) return b.year - a.year;
              return a.sortOrder - b.sortOrder;
            });

          const PAGE_SIZE = 12;
          const totalPages = Math.max(1, Math.ceil(visibleCards.length / PAGE_SIZE));
          const safePage = Math.min(page, totalPages);
          const pagedCards = visibleCards.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

          // Adaptive columns so 1–4 releases expand smoothly with zero awkward black void on the right
          const adaptiveColsClass =
            pagedCards.length <= 1
              ? 'grid-cols-1'
              : pagedCards.length === 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : pagedCards.length === 3
                  ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                  : 'grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';

          return (
            <div className="space-y-6">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[rgba(228,231,236,0.06)]">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <h1 className="aod-serif-heading text-2xl sm:text-3xl text-[#E6E8EE] font-normal">
                      {t('archiveTitle')}
                    </h1>
                    <span className="px-2.5 py-0.5 rounded-lg bg-[#0D0D10] border border-[rgba(228,231,236,0.08)] text-xs font-medium text-[#A8AEBA] tabular-nums">
                      {visibleCards.length}
                    </span>
                  </div>
                  <p className="text-sm text-[#7E8591] max-w-xl leading-relaxed">
                    {t('archiveSubtitle')}
                  </p>
                </div>

                {isAdminOrMod && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewAlbumError(null);
                      setNewAlbumModal(true);
                    }}
                    className="inline-flex items-center gap-2 text-xs font-medium px-4 min-h-[40px] rounded-xl aod-glass-btn text-[#E6E8EE] hover:border-[#8B1E24]/60 shrink-0 cursor-pointer self-start sm:self-auto"
                  >
                    <Plus className="w-4 h-4 text-[#B4333C]" />
                    <span>{t('newReleaseBtn')}</span>
                  </button>
                )}
              </div>

              {archiveError && (
                <div className="p-4 rounded-2xl bg-[#240D11] border border-[#8B1E24]/55 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-[#E4E7EC]">
                  <span className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-[#A8242C]" />
                    <span>{archiveError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => fetchArchive(true)}
                    className="inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{lang === 'ru' ? 'Повторить' : 'Retry'}</span>
                  </button>
                </div>
              )}

              {/* RZT 2-COLUMN WORKSPACE: LEFT LIQUID GLASS FILTER SIDEBAR + RIGHT ADAPTIVE COVER GRID */}
              <div className="flex flex-col lg:flex-row items-start gap-6">
                {/* LEFT GLASS FILTER & SORT SIDEBAR */}
                <aside className="w-full lg:w-[272px] shrink-0 lg:sticky lg:top-20 space-y-4">
                  <div className="aod-liquid-glass-card rounded-2xl p-4 space-y-4">
                    {/* Search */}
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-[#7E8591] uppercase tracking-[0.14em]">
                        {lang === 'ru' ? 'Поиск в каталоге' : 'Catalog search'}
                      </label>
                      <div className="relative">
                        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7E8591]" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder={t('searchArchive')}
                          className="w-full pl-9 pr-8 h-10 bg-[#0A0A0D] border border-[rgba(228,231,236,0.08)] rounded-xl text-xs text-[#E4E7EC] placeholder-[#6E7480] focus:outline-none focus:border-[#8B1E24]"
                        />
                        {searchQuery && (
                          <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7E8591] hover:text-white cursor-pointer"
                            aria-label="Clear search"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Format Radio / Filter List */}
                    <div className="space-y-1.5 pt-2 border-t border-[rgba(228,231,236,0.06)]">
                      <div className="text-[11px] font-medium text-[#7E8591] uppercase tracking-[0.14em] mb-1">
                        {lang === 'ru' ? 'Формат релиза' : 'Release format'}
                      </div>
                      {(
                        [
                          { id: 'all', label: lang === 'ru' ? 'Все релизы' : 'All releases', count: albums.length + singles.length },
                          { id: 'albums', label: lang === 'ru' ? 'Студийные альбомы' : 'Albums', count: studioAlbums.length },
                          { id: 'eps', label: lang === 'ru' ? 'Мини-альбомы (EP)' : 'EPs', count: eps.length },
                          { id: 'singles', label: lang === 'ru' ? 'Синглы' : 'Singles', count: singles.length },
                        ] as const
                      ).map((opt) => {
                        const active = filterType === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setFilterType(opt.id)}
                            className={`w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#7A141A]/25 text-[#E6E8EE] border border-[#8B1E24]/55'
                                : 'text-[#8B919E] hover:text-[#E6E8EE] hover:bg-white/[0.03] border border-transparent'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2">
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  active ? 'bg-[#C84A52]' : 'bg-white/[0.16]'
                                }`}
                              />
                              <span>{opt.label}</span>
                            </span>
                            <span className="tabular-nums text-[11px] opacity-75">{opt.count}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Rating Toggle */}
                    <div className="pt-2 border-t border-[rgba(228,231,236,0.06)]">
                      <button
                        type="button"
                        onClick={() => setOnlyRated((v) => !v)}
                        className={`w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                          onlyRated
                            ? 'bg-white/[0.06] text-[#E6E8EE] border border-[rgba(228,231,236,0.12)]'
                            : 'text-[#8B919E] hover:text-[#E6E8EE] hover:bg-white/[0.03] border border-transparent'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Star className={`w-3.5 h-3.5 ${onlyRated ? 'text-[#C84A52] fill-[#C84A52]' : 'text-[#7E8591]'}`} />
                          <span>{lang === 'ru' ? 'Только с оценками' : 'Rated only'}</span>
                        </span>
                        <span className="text-[10px] font-medium uppercase">
                          {onlyRated ? (lang === 'ru' ? 'ВКЛ' : 'ON') : (lang === 'ru' ? 'ВСЕ' : 'ALL')}
                        </span>
                      </button>
                    </div>

                    {/* Sort Select */}
                    <div className="space-y-1.5 pt-2 border-t border-[rgba(228,231,236,0.06)]">
                      <label className="text-[11px] font-medium text-[#7E8591] uppercase tracking-[0.14em]">
                        {lang === 'ru' ? 'Сортировка' : 'Sort order'}
                      </label>
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as any)}
                        className="w-full h-10 px-3 rounded-xl bg-[#0A0A0D] border border-[rgba(228,231,236,0.08)] text-xs font-medium text-[#E4E7EC] focus:outline-none focus:border-[#8B1E24] cursor-pointer"
                      >
                        <option value="newest">{lang === 'ru' ? 'Сначала новые' : 'Newest first'}</option>
                        <option value="oldest">{lang === 'ru' ? 'Сначала старые' : 'Oldest first'}</option>
                        <option value="rating">{lang === 'ru' ? 'По оценке сообщества' : 'Highest rated'}</option>
                        <option value="title">{lang === 'ru' ? 'По алфавиту (А–Я)' : 'Alphabetical'}</option>
                      </select>
                    </div>

                    {(filterType !== 'all' || onlyRated || searchQuery || sortBy !== 'newest') && (
                      <button
                        type="button"
                        onClick={() => {
                          setFilterType('all');
                          setOnlyRated(false);
                          setSearchQuery('');
                          setSortBy('newest');
                        }}
                        className="w-full h-9 rounded-xl aod-glass-btn text-xs font-medium text-[#8B919E] hover:text-white cursor-pointer"
                      >
                        {lang === 'ru' ? 'Сбросить фильтры' : 'Reset filters'}
                      </button>
                    )}
                  </div>
                </aside>

                {/* RIGHT MAIN ADAPTIVE COVER GRID */}
                <div className="flex-1 min-w-0 w-full space-y-6">
                  {loading && albums.length === 0 && singles.length === 0 && !archiveError ? (
                    <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 animate-pulse">
                      {Array.from({ length: 8 }).map((_, i) => (
                        <div key={i} className="h-72 rounded-2xl border border-white/[0.08] bg-white/[0.03]" />
                      ))}
                    </div>
                  ) : pagedCards.length === 0 ? (
                    <div className="py-16 px-6 text-center rounded-2xl aod-liquid-glass-card space-y-2">
                      <p className="text-base font-bold text-[#E4E7EC]">{t('noReleasesFound')}</p>
                      <p className="text-xs text-[#7E8591]">
                        {lang === 'ru'
                          ? 'Попробуйте изменить фильтры или очистить поисковый запрос.'
                          : 'Try adjusting your filters or search query.'}
                      </p>
                    </div>
                  ) : pagedCards.length === 1 && pagedCards[0].kind === 'album' ? (
                    /* Single matching album renders as a rich full-width showcase card */
                    renderReleaseCollection(
                      [pagedCards[0].data],
                      pagedCards[0].formatLabel,
                      pagedCards[0].formatCode
                    )
                  ) : (
                    <div className={`grid gap-4 ${adaptiveColsClass}`}>
                      {pagedCards.map((card) => {
                        if (card.kind === 'album') {
                          const album = card.data;
                          const isPlayingThis = Boolean(
                            isPlaying && currentTrack && album.tracks?.some((tr) => tr.id === currentTrack.id)
                          );
                          const scoreStyle =
                            card.avgScore !== null && card.ratingsCount > 0
                              ? getScoreVisualStyle(card.avgScore)
                              : null;

                          return (
                            <article
                              key={`alb:${album.id}`}
                              onClick={() => setSelectedAlbum(album)}
                              className="group aod-gothic-card rounded-2xl p-2.5 flex flex-col justify-between gap-3 cursor-pointer"
                            >
                              <div className="space-y-2.5">
                                <div className="relative aspect-square rounded-xl overflow-hidden bg-[#0A0A0D] border border-[rgba(228,231,236,0.06)]">
                                  <CoverArt
                                    title={album.title}
                                    coverUrl={album.cover_url}
                                    format={card.formatCode}
                                    year={album.release_year}
                                    size="lg"
                                    hideBottomMeta
                                    className="w-full h-full object-cover transition-transform duration-400 group-hover:scale-[1.03]"
                                  />
                                  <div className="absolute top-2 left-2 flex items-center gap-1.5">
                                    {card.avgScore !== null && scoreStyle ? (
                                      <span className="px-2 py-0.5 rounded-md bg-[#09090B]/85 border border-[rgba(228,231,236,0.12)] text-[11px] font-medium text-[#E4E7EC] tabular-nums inline-flex items-center gap-1">
                                        <Star className="w-3 h-3 text-[#C84A52] fill-[#C84A52]" />
                                        {card.avgScore}/90
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-md bg-[#09090B]/80 border border-[rgba(228,231,236,0.1)] text-[10.5px] font-medium text-[#B4B9C4]">
                                        {card.formatLabel}
                                      </span>
                                    )}
                                  </div>
                                  <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-[#09090B]/80 border border-[rgba(228,231,236,0.08)] text-[10px] font-medium text-[#B4B9C4] tabular-nums">
                                    {album.release_year}
                                  </span>
                                </div>

                                <div className="px-0.5 space-y-0.5">
                                  <h3 className="aod-serif-release text-[14.5px] font-normal text-[#E6E8EE] group-hover:text-white truncate leading-snug">
                                    {album.title}
                                  </h3>
                                  <div className="flex items-center justify-between text-[11.5px] text-[#7E8591] tabular-nums">
                                    <span className="truncate">
                                      {(() => {
                                        const cnt = Number(album.tracks?.length || album.track_count || 0);
                                        return cnt > 1 ? `${cnt} ${t('tracksCount')}` : card.formatLabel;
                                      })()}
                                    </span>
                                    {card.ratingsCount > 0 && <span>{card.ratingsCount} оц.</span>}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 pt-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handlePlayAlbum(album);
                                  }}
                                  className={`flex-1 min-h-[36px] rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                    isPlayingThis
                                      ? 'bg-[#7A141A] text-[#E6E8EE] border border-[#8B1E24]'
                                      : 'bg-[#121216] hover:bg-[#7A141A] text-[#E4E7EC] border border-[rgba(228,231,236,0.08)] hover:border-[#8B1E24]'
                                  }`}
                                >
                                  {isPlayingThis ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                                  <span>{isPlayingThis ? (lang === 'ru' ? 'Пауза' : 'Pause') : (lang === 'ru' ? 'Слушать' : 'Listen')}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setReviewModalTarget({
                                      target_type: 'album',
                                      target_id: album.id,
                                      title: album.title,
                                      subtitle: `${card.formatLabel} · ${album.release_year}`,
                                      cover_url: album.cover_url,
                                      release_year: album.release_year,
                                    });
                                  }}
                                  className="w-9 h-9 rounded-xl aod-glass-btn flex items-center justify-center text-[#B4333C] hover:text-white hover:bg-[#7A141A]/35 cursor-pointer shrink-0"
                                  title={lang === 'ru' ? 'Оценить релиз' : 'Rate release'}
                                  aria-label={`Rate ${album.title}`}
                                >
                                  <Star className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </article>
                          );
                        }

                        // Single card in unified cover grid
                        const single = card.data;
                        const isCur = currentTrack?.id === single.id || currentTrack?.single_id === single.id;
                        const scoreStyle =
                          card.avgScore !== null && card.ratingsCount > 0
                            ? getScoreVisualStyle(card.avgScore)
                            : null;

                        return (
                          <article
                            key={`sng:${single.id}`}
                            onClick={() => setSelectedSingle(single)}
                            className="group aod-gothic-card rounded-2xl p-2.5 flex flex-col justify-between gap-3 cursor-pointer"
                          >
                            <div className="space-y-2.5">
                              <div className="relative aspect-square rounded-xl overflow-hidden bg-[#0A0A0D] border border-[rgba(228,231,236,0.06)]">
                                <CoverArt
                                  title={single.title}
                                  coverUrl={single.cover_url}
                                  format="SINGLE"
                                  year={single.release_year}
                                  size="lg"
                                  hideBottomMeta
                                  className="w-full h-full object-cover transition-transform duration-400 group-hover:scale-[1.03]"
                                />
                                <div className="absolute top-2 left-2 flex items-center gap-1.5">
                                  {card.avgScore !== null && scoreStyle ? (
                                    <span className="px-2 py-0.5 rounded-md bg-[#09090B]/85 border border-[rgba(228,231,236,0.12)] text-[11px] font-medium text-[#E4E7EC] tabular-nums inline-flex items-center gap-1">
                                      <Star className="w-3 h-3 text-[#C84A52] fill-[#C84A52]" />
                                      {card.avgScore}/90
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-md bg-[#09090B]/80 border border-[rgba(228,231,236,0.1)] text-[10.5px] font-medium text-[#B4B9C4]">
                                      {card.formatLabel}
                                    </span>
                                  )}
                                </div>
                                <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-[#09090B]/80 border border-[rgba(228,231,236,0.08)] text-[10px] font-medium text-[#B4B9C4] tabular-nums">
                                  {single.release_year}
                                </span>
                              </div>

                              <div className="px-0.5 space-y-0.5">
                                <h3 className="aod-serif-release text-[14.5px] font-normal text-[#E6E8EE] group-hover:text-white truncate leading-snug">
                                  {single.title}
                                </h3>
                                <div className="flex items-center justify-between text-[11.5px] text-[#7E8591] tabular-nums">
                                  <span className="truncate">
                                    {single.duration_seconds ? formatDuration(single.duration_seconds) : card.formatLabel}
                                  </span>
                                  {card.ratingsCount > 0 && <span>{card.ratingsCount} оц.</span>}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 pt-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handlePlaySingle(single);
                                }}
                                className={`flex-1 min-h-[36px] rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                  isCur && isPlaying
                                    ? 'bg-[#7A141A] text-[#E6E8EE] border border-[#8B1E24]'
                                    : 'bg-[#121216] hover:bg-[#7A141A] text-[#E4E7EC] border border-[rgba(228,231,236,0.08)] hover:border-[#8B1E24]'
                                }`}
                              >
                                {isCur && isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                                <span>{isCur && isPlaying ? (lang === 'ru' ? 'Пауза' : 'Pause') : (lang === 'ru' ? 'Слушать' : 'Listen')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setReviewModalTarget({
                                    target_type: 'single',
                                    target_id: single.id,
                                    title: single.title,
                                    subtitle: `Сингл · ${single.release_year}`,
                                    cover_url: single.cover_url,
                                    release_year: single.release_year,
                                  });
                                }}
                                className="w-9 h-9 rounded-xl aod-glass-btn flex items-center justify-center text-[#B4333C] hover:text-white hover:bg-[#7A141A]/35 cursor-pointer shrink-0"
                                title={lang === 'ru' ? 'Оценить сингл' : 'Rate single'}
                                aria-label={`Rate ${single.title}`}
                              >
                                <Star className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}

                  {/* Pagination */}
                  {totalPages > 1 && (
                    <div className="pt-2 flex items-center justify-center gap-2">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="h-9 px-3.5 rounded-full aod-glass-btn text-xs font-semibold text-[#E4E7EC] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        ← {lang === 'ru' ? 'Назад' : 'Prev'}
                      </button>
                      <span className="px-3 text-xs font-bold text-[#949BA6] tabular-nums">
                        {safePage} / {totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="h-9 px-3.5 rounded-full aod-glass-btn text-xs font-semibold text-[#E4E7EC] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        {lang === 'ru' ? 'Следующая' : 'Next'} →
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()
      )}

      {/* SELECTED SINGLE DETAIL MODAL */}
      {selectedSingle && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/82 backdrop-blur-md overflow-y-auto overscroll-contain animate-fadeIn"
            role="dialog"
            aria-modal="true"
            aria-label={selectedSingle.title}
          >
            <div className="relative my-auto w-full max-w-lg aod-liquid-glass-modal aod-modal-panel rounded-2xl p-5 sm:p-7 max-h-[90dvh] overflow-y-auto space-y-6">
              <button
                type="button"
                onClick={() => setSelectedSingle(null)}
                className="absolute top-3.5 right-3.5 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#7E8591] hover:text-[#E4E7EC] hover:bg-white/[0.06] cursor-pointer"
                aria-label={t('closeBtn')}
              >
                <X className="w-5 h-5" />
              </button>

              <div className="text-center space-y-4">
                <div className="relative w-48 h-48 sm:w-56 sm:h-56 mx-auto">
                  <CoverArt
                    title={selectedSingle.title}
                    coverUrl={selectedSingle.cover_url}
                    format="SINGLE"
                    year={selectedSingle.release_year}
                    hideBottomMeta
                    className="relative z-10 w-full h-full rounded-2xl border border-[rgba(228,231,236,0.08)] shadow-2xl aspect-square"
                  />
                </div>

                <div className="space-y-1">
                  <span className="text-xs text-[#8B919E] tabular-nums">
                    deathmarried · {selectedSingle.release_date || selectedSingle.release_year}
                  </span>
                  <h3 className="aod-serif-release text-2xl sm:text-3xl text-[#E6E8EE] font-normal">
                    {selectedSingle.title}
                  </h3>
                </div>

                {selectedSingle.description && (
                  <p className="text-sm text-[#C8CDD5] leading-relaxed max-w-md mx-auto">
                    {selectedSingle.description}
                  </p>
                )}

                {selectedSingle.rating_summary && selectedSingle.rating_summary.ratings_count > 0 && (
                  <div className="flex justify-center">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-lg border tabular-nums ${
                        getScoreVisualStyle(selectedSingle.rating_summary.avg_score).badgeClass
                      }`}
                    >
                      <Star className="w-3.5 h-3.5 fill-current" />
                      <strong>{selectedSingle.rating_summary.avg_score}/90</strong>
                      <span className="opacity-75">
                        ({selectedSingle.rating_summary.ratings_count}{' '}
                        {lang === 'ru' ? 'оцен.' : 'ratings'})
                      </span>
                    </span>
                  </div>
                )}

                <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
                  {selectedSingle.has_local_audio || (selectedSingle.audio_url && selectedSingle.audio_url.trim().length > 0) ? (
                    <button
                      type="button"
                      onClick={() => handlePlaySingle(selectedSingle)}
                      className="aod-crimson-sheen inline-flex items-center gap-2 text-sm font-semibold px-5 min-h-[44px] rounded-xl bg-[#8B1E24] hover:bg-[#A8242C] text-[#F1F3F6] transition-colors cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>{t('playTrack')}</span>
                    </button>
                  ) : (
                    <span className="text-xs text-[#949BA6]">{t('noAudioNotice')}</span>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setReviewModalTarget({
                        target_type: 'single',
                        target_id: selectedSingle.id,
                        title: selectedSingle.title,
                        subtitle: `Сингл · ${selectedSingle.release_year}`,
                        cover_url: selectedSingle.cover_url,
                        release_year: selectedSingle.release_year,
                      })
                    }
                    className="inline-flex items-center gap-1.5 text-sm font-semibold px-4 min-h-[44px] rounded-xl bg-[#1A1A22] hover:bg-[#23232E] text-[#F1F3F6] border border-white/[0.12] transition-colors cursor-pointer"
                  >
                    <Star className="w-4 h-4 text-[#D94B54]" />
                    <span>{lang === 'ru' ? 'Оценить' : 'Rate'}</span>
                  </button>
                </div>

                <div className="pt-4 border-t border-white/[0.1]">
                  <StreamingBadges links={selectedSingle.streaming_links} titleLabel={t('streamingPlatforms')} />
                </div>

                {selectedSingle.lyrics && (
                  <div className="pt-4 border-t border-white/[0.1] text-left space-y-2.5">
                    <div className="text-xs font-semibold text-[#949BA6]">
                      {t('lyricsFor')}
                    </div>
                    {renderInteractiveLyrics(selectedSingle.lyrics, {
                      trackTitle: selectedSingle.title,
                      releaseTitle: `Сингл · ${selectedSingle.release_year}`,
                      coverUrl: selectedSingle.cover_url,
                      shareUrl: `${window.location.origin}/archive?single=${encodeURIComponent(selectedSingle.id)}`,
                      compact: true,
                    })}
                  </div>
                )}

                <div className="pt-3 border-t border-white/[0.1] text-left">
                  <ReleaseComments releaseType="single" releaseId={selectedSingle.id} compact defaultOpen={false} />
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* LYRICS MODAL */}
      {selectedLyricsTrack && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/82 backdrop-blur-md overflow-y-auto overscroll-contain animate-fadeIn"
            role="dialog"
            aria-modal="true"
            aria-label={selectedLyricsTrack.title}
          >
            <div className="relative my-auto w-full max-w-lg aod-liquid-glass-modal aod-modal-panel rounded-2xl p-5 sm:p-7 max-h-[88dvh] overflow-y-auto space-y-5">
              <button
                type="button"
                onClick={() => setSelectedLyricsTrack(null)}
                className="absolute top-3.5 right-3.5 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#949BA6] hover:text-[#F1F3F6] cursor-pointer"
                aria-label={t('closeBtn')}
              >
                <X className="w-5 h-5" />
              </button>
              <div className="text-center space-y-1">
                <span className="text-xs font-medium text-[#8B919E]">{t('lyricsFor')}</span>
                <h3 className="aod-serif-release text-2xl text-[#E6E8EE] font-normal">
                  {selectedLyricsTrack.title}
                </h3>
                <div className="text-xs text-[#8B919E]">deathmarried</div>
              </div>
              <div className="border-t border-white/[0.1] pt-4">
                {selectedLyricsTrack.lyrics ? (
                  renderInteractiveLyrics(selectedLyricsTrack.lyrics, {
                    trackTitle: selectedLyricsTrack.title,
                    releaseTitle: selectedAlbum?.title || 'deathmarried',
                    coverUrl: selectedAlbum?.cover_url || null,
                    shareUrl: selectedAlbum
                      ? `${window.location.origin}/archive?album=${encodeURIComponent(selectedAlbum.id)}`
                      : `${window.location.origin}/archive`,
                  })
                ) : (
                  <div className="text-sm text-[#7E8591] text-center py-6">{t('noLyrics')}</div>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* ADMIN ADD ALBUM MODAL */}
      {newAlbumModal && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/82 backdrop-blur-md overflow-y-auto overscroll-contain animate-fadeIn"
            role="dialog"
            aria-modal="true"
            aria-label={t('newAlbumBtn')}
          >
            <div className="relative my-auto w-full max-w-md max-h-[90dvh] overflow-y-auto aod-liquid-glass-modal aod-modal-panel rounded-2xl p-5 sm:p-6 space-y-4">
              <button
                type="button"
                onClick={() => setNewAlbumModal(false)}
                className="absolute top-3.5 right-3.5 min-w-[40px] min-h-[40px] flex items-center justify-center text-[#7E8591] hover:text-[#E4E7EC] cursor-pointer"
                aria-label={t('closeBtn')}
              >
                <X className="w-5 h-5" />
              </button>
              <h3 className="font-display text-2xl text-[#E4E7EC] font-medium">{t('newAlbumBtn')}</h3>
              {newAlbumError && (
                <div className="p-3 rounded-xl bg-[#240D11] border border-[#8B1E24]/60 text-xs text-[#E4E7EC]">
                  {newAlbumError}
                </div>
              )}
              <form onSubmit={handleCreateAlbum} className="space-y-4 text-xs">
                <div>
                  <label className="block text-[#7E8591] mb-1.5">{t('workTitle')}</label>
                  <input
                    type="text"
                    required
                    value={newAlbumTitle}
                    onChange={(e) => setNewAlbumTitle(e.target.value)}
                    placeholder="nightmortan"
                    className="w-full px-3.5 h-11 bg-[#121216] border border-[rgba(200,205,213,0.1)] rounded-xl text-sm text-[#E4E7EC] focus:outline-none focus:border-[#8B1E24]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#7E8591] mb-1.5">{lang === 'ru' ? 'Формат' : 'Format'}</label>
                    <select
                      value={newAlbumFormat}
                      onChange={(e) => setNewAlbumFormat(e.target.value as any)}
                      className="w-full px-3 h-11 bg-[#121216] border border-[rgba(200,205,213,0.1)] rounded-xl text-sm text-[#E4E7EC] focus:outline-none"
                    >
                      <option value="album">{lang === 'ru' ? 'Студийный альбом' : 'Studio Album'}</option>
                      <option value="ep">{lang === 'ru' ? 'Мини-альбом (EP)' : 'EP / Mini-Album'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#7E8591] mb-1.5">{t('year')}</label>
                    <input
                      type="number"
                      value={newAlbumYear}
                      onChange={(e) => setNewAlbumYear(e.target.value)}
                      className="w-full px-3.5 h-11 bg-[#121216] border border-[rgba(200,205,213,0.1)] rounded-xl text-sm text-[#E4E7EC] focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[#7E8591] mb-1.5">{t('releaseDate')}</label>
                  <input
                    type="text"
                    value={newAlbumDate}
                    onChange={(e) => setNewAlbumDate(e.target.value)}
                    placeholder="2025-10-10"
                    className="w-full px-3.5 h-11 bg-[#121216] border border-[rgba(200,205,213,0.1)] rounded-xl text-sm text-[#E4E7EC] focus:outline-none focus:border-[#8B1E24]"
                  />
                </div>
                <div>
                  <label className="block text-[#7E8591] mb-1.5">{t('officialSourceBtn')}</label>
                  <input
                    type="text"
                    value={newAlbumSource}
                    onChange={(e) => setNewAlbumSource(e.target.value)}
                    placeholder="https://music.apple.com/..."
                    className="w-full px-3.5 h-11 bg-[#121216] border border-[rgba(200,205,213,0.1)] rounded-xl text-sm text-[#E4E7EC] focus:outline-none focus:border-[#8B1E24]"
                  />
                </div>
                <div>
                  <label className="block text-[#7E8591] mb-1.5">{t('workDescription')}</label>
                  <textarea
                    rows={3}
                    value={newAlbumDesc}
                    onChange={(e) => setNewAlbumDesc(e.target.value)}
                    placeholder={lang === 'ru' ? 'История и звучание релиза...' : 'Release background...'}
                    className="w-full px-3.5 py-2.5 bg-[#121216] border border-[rgba(200,205,213,0.1)] rounded-xl text-sm text-[#E4E7EC] focus:outline-none focus:border-[#8B1E24]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingAlbum}
                  className="w-full min-h-[46px] text-sm font-medium bg-[#8B1E24] hover:bg-[#A8242C] disabled:opacity-50 text-[#E4E7EC] rounded-xl transition-colors cursor-pointer"
                >
                  {creatingAlbum ? (lang === 'ru' ? 'Сохранение...' : 'Saving...') : t('saveBtn')}
                </button>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* STREAMING NOTICE MODAL */}
      {streamingToast && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/82 backdrop-blur-md overflow-y-auto overscroll-contain animate-fadeIn"
            role="dialog"
            aria-modal="true"
            aria-label={streamingToast.title}
          >
            <div className="my-auto aod-liquid-glass-modal aod-modal-panel rounded-2xl max-w-md w-full p-6 space-y-4 relative">
              <button
                type="button"
                onClick={() => setStreamingToast(null)}
                className="absolute top-3.5 right-3.5 min-w-[40px] min-h-[40px] flex items-center justify-center text-[#7E8591] hover:text-[#E4E7EC] cursor-pointer"
                aria-label={t('closeBtn')}
              >
                <X className="w-5 h-5" />
              </button>
              <div className="space-y-1">
                <span className="text-xs font-medium text-[#8B919E]">{t('streamNoticeHeader')}</span>
                <h3 className="aod-serif-release text-xl text-[#E6E8EE] font-normal">{streamingToast.title}</h3>
              </div>
              <p className="text-sm text-[#C8CDD5] leading-relaxed">{t('noAudioNotice')}</p>
              <StreamingBadges links={streamingToast.links} titleLabel={t('streamingPlatforms')} />
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setStreamingToast(null)}
                  className="px-4 min-h-[40px] rounded-xl bg-[#1A1A22] hover:bg-[#23232E] border border-white/[0.12] text-xs font-semibold text-[#F1F3F6] cursor-pointer"
                >
                  {t('closeBtn')}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      <ShareCardModal isOpen={shareContext !== null} context={shareContext} onClose={() => setShareContext(null)} />

      <ReviewEditorModal
        isOpen={reviewModalTarget !== null}
        onClose={() => setReviewModalTarget(null)}
        initialTarget={reviewModalTarget}
        onSaved={() => {
          invalidateArchiveCache();
          fetchArchive(true);
          refresh().catch(() => {});
        }}
      />
    </div>
  );
};
