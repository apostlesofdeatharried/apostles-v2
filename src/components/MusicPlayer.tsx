import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePlayer, usePlayerProgress } from '../context/PlayerContext.js';
import { useAuth } from '../context/AuthContext.js';
import { useI18n } from '../context/I18nContext.js';
import { Album, Single, Track } from '../types/index.js';
import {
  DAILY_LISTEN_MAX_SECONDS,
  DAILY_LISTEN_XP_CAP,
  LISTEN_XP_PER_10_MIN,
  formatDuration,
  safeJson,
} from '../utils/logic.js';
import { CoverArt } from './CoverArt.js';
import { ModalPortal } from './ModalPortal.js';
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Volume2,
  VolumeX,
  Shuffle,
  Repeat,
  Repeat1,
  ListMusic,
  X,
  ChevronDown,
  Maximize2,
  AlertCircle,
  Loader2,
  Headphones,
} from 'lucide-react';

const SECONDS_PER_XP_TICK = 600; // 10 minutes = +10 XP
const ARTIST_NAME = 'deathmarried';
const SHEET_ANIMATION_MS = 330;

const MiniProgressHairline: React.FC<{ active: boolean }> = React.memo(({ active }) => {
  const { progress, duration } = usePlayerProgress();
  const pct = active && duration > 0 ? Math.min(100, Math.max(0, (progress / duration) * 100)) : 0;
  return (
    <div className="absolute top-0 left-0 right-0 h-[1.5px] bg-[rgba(228,231,236,0.06)] overflow-hidden rounded-t-xl">
      <div
        className="h-full bg-[#8B1E24] transition-[width] duration-200"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
});
MiniProgressHairline.displayName = 'MiniProgressHairline';

const ListeningXpBadge: React.FC<{ compact?: boolean }> = React.memo(({ compact = false }) => {
  const { user, openAuth } = useAuth();
  const { lang } = useI18n();
  const { sessionListenedSeconds } = usePlayerProgress();

  if (!user) {
    if (compact) {
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] text-[#636975] tabular-nums min-w-0">
          <Headphones className="w-3 h-3 text-[#7A141A] shrink-0" />
          <span className="truncate">
            {lang === 'ru'
              ? `+${LISTEN_XP_PER_10_MIN} XP / 10 мин`
              : `+${LISTEN_XP_PER_10_MIN} XP / 10m`}
          </span>
        </span>
      );
    }

    return (
      <div className="w-full rounded-xl aod-liquid-glass px-3.5 py-2.5 sm:py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#A8AEBA] min-w-0">
          <Headphones className="w-3.5 h-3.5 text-[#8B1E24] shrink-0" />
          <span className="truncate">
            {lang === 'ru'
              ? `+${LISTEN_XP_PER_10_MIN} XP за каждые 10 мин прослушивания`
              : `Earn +${LISTEN_XP_PER_10_MIN} XP every 10 min`}
          </span>
        </div>
        <button
          type="button"
          onClick={() => openAuth('login')}
          className="px-3 h-8 rounded-lg bg-[#7A141A] hover:bg-[#8B1E24] text-[11px] font-medium text-[#E4E7EC] shrink-0 cursor-pointer transition-colors"
        >
          {lang === 'ru' ? 'Войти' : 'Sign In'}
        </button>
      </div>
    );
  }

  const baseDailySec = Math.max(0, Number(user.daily_listen_seconds || 0));
  const totalDailySec = Math.min(DAILY_LISTEN_MAX_SECONDS, baseDailySec + sessionListenedSeconds);
  const dailyXp = Math.min(
    DAILY_LISTEN_XP_CAP,
    Math.max(
      Number(user.daily_listen_xp_awarded || 0),
      Math.floor(totalDailySec / SECONDS_PER_XP_TICK) * LISTEN_XP_PER_10_MIN
    )
  );
  const capped = dailyXp >= DAILY_LISTEN_XP_CAP || totalDailySec >= DAILY_LISTEN_MAX_SECONDS;
  const intoBlock = totalDailySec % SECONDS_PER_XP_TICK;
  const remainingSec = capped ? 0 : SECONDS_PER_XP_TICK - intoBlock;
  const blockPct = capped ? 100 : Math.min(100, Math.round((intoBlock / SECONDS_PER_XP_TICK) * 100));

  if (compact) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] text-[#636975] tabular-nums min-w-0">
        <Headphones className="w-3 h-3 text-[#8B1E24] shrink-0" />
        <span className="hidden sm:inline-block w-10 h-[3px] rounded-full bg-[rgba(228,231,236,0.08)] overflow-hidden shrink-0">
          <span
            className="block h-full bg-[#8B1E24] transition-[width] duration-300"
            style={{ width: `${blockPct}%` }}
          />
        </span>
        <span className="truncate text-[#8B919E]">
          {capped
            ? `${DAILY_LISTEN_XP_CAP}/${DAILY_LISTEN_XP_CAP} XP`
            : `${dailyXp}/${DAILY_LISTEN_XP_CAP} XP · ${formatDuration(remainingSec)}`}
        </span>
      </span>
    );
  }

  return (
    <div className="w-full rounded-xl aod-liquid-glass px-3.5 py-2.5 sm:py-3 space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 text-[#E4E7EC] font-medium">
          <Headphones className="w-3.5 h-3.5 text-[#8B1E24]" />
          {lang === 'ru' ? 'Фарм XP за прослушивание' : 'Listening XP Farm'}
        </span>
        <span className="text-[#E4E7EC] font-medium tabular-nums">
          {dailyXp} / {DAILY_LISTEN_XP_CAP} XP
        </span>
      </div>
      <div className="h-1 w-full rounded-full bg-[rgba(228,231,236,0.08)] overflow-hidden">
        <div
          className="h-full bg-[#8B1E24] transition-[width] duration-300 rounded-full"
          style={{ width: `${blockPct}%` }}
        />
      </div>
      <div className="flex items-center justify-between text-[11px] text-[#636975] tabular-nums">
        <span>
          {capped
            ? lang === 'ru'
              ? 'Дневной лимит достигнут'
              : 'Daily cap reached'
            : lang === 'ru'
              ? `До +${LISTEN_XP_PER_10_MIN} XP · ${formatDuration(remainingSec)}`
              : `+${LISTEN_XP_PER_10_MIN} XP in ${formatDuration(remainingSec)}`}
        </span>
        <span>
          {Math.floor(totalDailySec / 60)} / 60 {lang === 'ru' ? 'мин' : 'min'}
        </span>
      </div>
    </div>
  );
});
ListeningXpBadge.displayName = 'ListeningXpBadge';

const PlayerProgressSlider: React.FC<{ onSeek: (sec: number) => void; disabled?: boolean; fallbackDuration?: number }> = React.memo(
  ({ onSeek, disabled = false, fallbackDuration = 0 }) => {
    const { progress, duration } = usePlayerProgress();
    const effectiveDur = !disabled && duration > 0 ? duration : fallbackDuration;
    const maxVal = effectiveDur > 0 ? effectiveDur : 100;
    const clampedVal = disabled ? 0 : Math.min(progress, maxVal);

    return (
      <div className="w-full space-y-2">
        <div className="py-1.5 flex items-center">
          <input
            type="range"
            min={0}
            max={maxVal}
            step={0.5}
            value={clampedVal}
            disabled={disabled}
            onChange={(e) => onSeek(parseFloat(e.target.value))}
            className={`w-full aod-range ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
            aria-label="Audio progress slider"
          />
        </div>
        <div className="flex items-center justify-between text-[11.5px] text-[#7E8591] tabular-nums">
          <span>{formatDuration(disabled ? 0 : progress)}</span>
          <span>{formatDuration(effectiveDur)}</span>
        </div>
      </div>
    );
  }
);
PlayerProgressSlider.displayName = 'PlayerProgressSlider';

const DesktopInlineSlider: React.FC<{ onSeek: (sec: number) => void; disabled?: boolean; fallbackDuration?: number }> = React.memo(
  ({ onSeek, disabled = false, fallbackDuration = 0 }) => {
    const { progress, duration } = usePlayerProgress();
    const effectiveDur = !disabled && duration > 0 ? duration : fallbackDuration;
    const maxVal = effectiveDur > 0 ? effectiveDur : 100;
    const clampedVal = disabled ? 0 : Math.min(progress, maxVal);

    return (
      <div
        className="hidden lg:flex items-center gap-2.5 w-full max-w-md text-[10.5px] text-[#636975] tabular-nums"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="w-8 text-right shrink-0">{formatDuration(disabled ? 0 : progress)}</span>
        <input
          type="range"
          min={0}
          max={maxVal}
          step={0.5}
          value={clampedVal}
          disabled={disabled}
          onChange={(e) => onSeek(parseFloat(e.target.value))}
          className={`w-full aod-range ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
          aria-label="Audio progress slider"
        />
        <span className="w-8 shrink-0">{formatDuration(effectiveDur)}</span>
      </div>
    );
  }
);
DesktopInlineSlider.displayName = 'DesktopInlineSlider';

export const MusicPlayer: React.FC = React.memo(() => {
  const {
    currentTrack,
    isPlaying,
    isVisible,
    isLoadingAudio,
    playbackError,
    volume,
    isMuted,
    shuffle,
    repeatMode,
    queue,
    queueOpen,
    togglePlay,
    nextTrack,
    prevTrack,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    toggleRepeat,
    setQueueOpen,
    removeFromQueue,
    clearPlaybackError,
    playTrack,
    hidePlayer,
  } = usePlayer();
  const { t, lang } = useI18n();

  const [sheetMounted, setSheetMounted] = useState(false);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const [collapsedToChip, setCollapsedToChip] = useState(false);
  const [standbyTrack, setStandbyTrack] = useState<Track | null>(null);
  const [standbyQueue, setStandbyQueue] = useState<Track[]>([]);

  const closeTimerRef = useRef<number | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number>(0);
  const touchStartXRef = useRef<number>(0);
  const touchStartTimeRef = useRef<number>(0);
  const dragActiveRef = useRef<boolean>(false);
  const dragLockedAxisRef = useRef<'vertical' | 'horizontal' | null>(null);

  const openExpanded = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setDragOffsetY(0);
    setIsDragging(false);
    setSheetMounted(true);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setSheetVisible(true);
      });
    });
  }, []);

  const closeExpanded = useCallback(() => {
    setIsDragging(false);
    setDragOffsetY(0);
    setSheetVisible(false);
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      setSheetMounted(false);
      closeTimerRef.current = null;
    }, SHEET_ANIMATION_MS + 20);
  }, []);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  // Lock background page scroll while fullscreen player is mounted
  useEffect(() => {
    if (!sheetMounted) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [sheetMounted]);

  // Fetch first playable release from real archive API for standby player display (no autoplay)
  useEffect(() => {
    let active = true;
    const loadDefaultTrack = async () => {
      try {
        const [albRes, sngRes] = await Promise.all([
          fetch('/api/archive/albums', { cache: 'no-store' }),
          fetch('/api/archive/singles', { cache: 'no-store' }),
        ]);
        const albJson = albRes.ok ? await safeJson<{ albums?: Album[] }>(albRes, { albums: [] }) : { albums: [] };
        const sngJson = sngRes.ok ? await safeJson<{ singles?: Single[] }>(sngRes, { singles: [] }) : { singles: [] };
        if (!active) return;

        const candidates: Track[] = [];
        for (const alb of albJson.albums || []) {
          for (const tr of alb.tracks || []) {
            if (tr.audio_url || tr.has_local_audio) {
              candidates.push({
                ...tr,
                album_id: alb.id,
                album_title: alb.title,
                cover_url: alb.cover_url || tr.cover_url,
              });
            }
          }
        }
        for (const sng of sngJson.singles || []) {
          if (sng.audio_url || sng.has_local_audio) {
            candidates.push({
              id: sng.id,
              single_id: sng.id,
              title: sng.title,
              album_title: lang === 'ru' ? 'Сингл' : 'Single',
              cover_url: sng.cover_url,
              audio_url: sng.audio_url,
              has_local_audio: sng.has_local_audio,
              duration_seconds: sng.duration_seconds || 0,
            });
          }
        }

        if (candidates.length > 0) {
          setStandbyTrack(candidates[0]);
          setStandbyQueue(candidates.slice(0, 20));
        }
      } catch {
        // Non-fatal
      }
    };
    loadDefaultTrack();
    return () => {
      active = false;
    };
  }, [lang]);

  // Automatically restore docked bar whenever playback begins
  useEffect(() => {
    if (isPlaying || isVisible) {
      setCollapsedToChip(false);
    }
  }, [isPlaying, isVisible]);

  useEffect(() => {
    if (!sheetMounted) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeExpanded();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sheetMounted, closeExpanded]);

  const activeTrack = currentTrack || standbyTrack;
  const isStandby = !currentTrack;

  const handlePrimaryPlayPause = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (currentTrack) {
      togglePlay();
      return;
    }
    if (standbyTrack) {
      playTrack(standbyTrack, standbyQueue.length > 0 ? standbyQueue : [standbyTrack]);
      return;
    }
    window.dispatchEvent(new CustomEvent('navigate-tab', { detail: 'archive' }));
  };

  const handleCollapse = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    hidePlayer();
    setCollapsedToChip(true);
  };

  const handleMiniBarTap = () => {
    if (activeTrack) {
      openExpanded();
    } else {
      window.dispatchEvent(new CustomEvent('navigate-tab', { detail: 'archive' }));
    }
  };

  // Swipe-down gesture handlers for fullscreen player
  const handleSheetTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && target.closest('input, button, [data-queue-scroll="true"]')) {
      dragActiveRef.current = false;
      return;
    }
    if (sheetScrollRef.current && sheetScrollRef.current.scrollTop > 4) {
      dragActiveRef.current = false;
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    touchStartYRef.current = touch.clientY;
    touchStartXRef.current = touch.clientX;
    touchStartTimeRef.current = Date.now();
    dragActiveRef.current = true;
    dragLockedAxisRef.current = null;
  };

  const handleSheetTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!dragActiveRef.current) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dy = touch.clientY - touchStartYRef.current;
    const dx = Math.abs(touch.clientX - touchStartXRef.current);

    if (dragLockedAxisRef.current === null) {
      if (Math.abs(dy) < 6 && dx < 6) return;
      if (dx > Math.abs(dy) || dy < 0) {
        dragLockedAxisRef.current = 'horizontal';
        dragActiveRef.current = false;
        return;
      }
      dragLockedAxisRef.current = 'vertical';
      setIsDragging(true);
    }

    if (dragLockedAxisRef.current === 'vertical') {
      const clampedDy = Math.max(0, dy);
      setDragOffsetY(clampedDy);
    }
  };

  const handleSheetTouchEnd = () => {
    if (!dragActiveRef.current) return;
    dragActiveRef.current = false;
    dragLockedAxisRef.current = null;

    const elapsed = Math.max(1, Date.now() - touchStartTimeRef.current);
    const velocity = dragOffsetY / elapsed; // px per ms
    setIsDragging(false);

    if (dragOffsetY > 90 || (dragOffsetY > 45 && velocity > 0.45)) {
      closeExpanded();
    } else {
      setDragOffsetY(0);
    }
  };

  const displayTitle =
    activeTrack?.title ||
    (lang === 'ru' ? 'Выберите трек в архиве' : 'Choose a track in archive');
  const displayReleaseLabel =
    activeTrack?.album_title || (lang === 'ru' ? 'Архив' : 'Archive');

  if (collapsedToChip && !isPlaying) {
    return (
      <button
        type="button"
        onClick={() => setCollapsedToChip(false)}
        className="fixed right-4 bottom-[calc(4.8rem+env(safe-area-inset-bottom))] xl:bottom-4 z-30 h-10 px-3.5 rounded-xl aod-liquid-glass-player inline-flex items-center gap-2 text-xs font-medium text-[#A8AEBA] hover:text-[#E4E7EC] hover:border-[#8B1E24]/50 cursor-pointer transition-colors"
        aria-label={lang === 'ru' ? 'Показать аудиоплеер' : 'Show audio player'}
      >
        <Headphones className="w-3.5 h-3.5 text-[#8B1E24]" />
        <span>{lang === 'ru' ? 'Плеер' : 'Player'}</span>
      </button>
    );
  }

  const sheetTransform = !sheetVisible
    ? 'translate3d(0, 100%, 0)'
    : dragOffsetY > 0
      ? `translate3d(0, ${dragOffsetY}px, 0)`
      : 'translate3d(0, 0, 0)';
  const sheetOpacity = !sheetVisible
    ? 0
    : dragOffsetY > 0
      ? Math.max(0.45, 1 - dragOffsetY / 540)
      : 1;

  return (
    <>
      {/* FULLSCREEN PLAYER SHEET (SMOOTH SLIDE-UP + SWIPE-DOWN) */}
      {sheetMounted && activeTrack && (
        <ModalPortal>
          <div
            ref={sheetScrollRef}
            role="dialog"
            aria-modal="true"
            aria-label={`${displayTitle} — ${ARTIST_NAME}`}
            onTouchStart={handleSheetTouchStart}
            onTouchMove={handleSheetTouchMove}
            onTouchEnd={handleSheetTouchEnd}
            onTouchCancel={handleSheetTouchEnd}
            style={{
              transform: sheetTransform,
              opacity: sheetOpacity,
            }}
            className={`fixed inset-0 z-[9990] bg-[#060608] flex flex-col overflow-y-auto overscroll-contain aod-player-sheet ${
              isDragging ? 'aod-player-sheet-dragging' : ''
            }`}
          >
            {/* Distressed dark paper grain + subtle deep crimson aura */}
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 aod-paper-grain opacity-[0.04]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_75%_48%_at_50%_22%,rgba(122,20,26,0.18)_0%,rgba(6,6,8,0)_65%)]"
            />

            {/* Mobile swipe grab handle */}
            <div className="relative z-10 md:hidden pt-[max(0.65rem,env(safe-area-inset-top))] pb-0.5 flex justify-center shrink-0">
              <div className="w-10 h-1 rounded-full bg-[rgba(228,231,236,0.16)]" />
            </div>

            {/* Top bar */}
            <div className="relative z-10 max-w-2xl w-full mx-auto px-4 sm:px-6 pt-1 md:pt-4 pb-1 flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={closeExpanded}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#A8AEBA] hover:text-[#E4E7EC] hover:bg-white/[0.04] active:scale-95 transition-all cursor-pointer"
                aria-label={lang === 'ru' ? 'Свернуть плеер' : 'Minimize player'}
              >
                <ChevronDown className="w-6 h-6" />
              </button>

              <span className="text-[11px] text-[#636975] tracking-[0.18em] uppercase truncate px-3">
                {displayReleaseLabel}
              </span>

              <button
                type="button"
                onClick={() => setQueueOpen(!queueOpen)}
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer relative ${
                  queueOpen ? 'bg-[#190B0D] text-[#E4E7EC]' : 'text-[#A8AEBA] hover:text-[#E4E7EC] hover:bg-white/[0.04]'
                }`}
                aria-label={t('playerQueue')}
              >
                <ListMusic className="w-5 h-5" />
                {queue.length > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#7A141A] text-[9px] font-medium text-[#E4E7EC] flex items-center justify-center tabular-nums">
                    {queue.length}
                  </span>
                )}
              </button>
            </div>

            {/* Center Content */}
            <div className="relative z-10 flex-1 max-w-md sm:max-w-lg w-full mx-auto px-6 sm:px-8 py-3 sm:py-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] flex flex-col items-center justify-between gap-5 sm:gap-6">
              {/* Artwork + Title + Artist */}
              <div className="w-full flex flex-col items-center justify-center flex-1 gap-5 sm:gap-6">
                <div className="relative w-[min(78vw,312px)] aspect-square sm:w-80 sm:h-80 shrink-0 rounded-2xl border border-[rgba(228,231,236,0.08)] shadow-[0_28px_72px_rgba(0,0,0,0.9),0_8px_28px_rgba(122,20,26,0.14)] overflow-hidden bg-[#0D0D10]">
                  <CoverArt
                    title={displayTitle}
                    coverUrl={activeTrack.cover_url}
                    size="lg"
                    hideBottomMeta
                    className="relative z-10 w-full h-full"
                  />
                </div>

                {/* Track Title & Refined deathmarried Artist Signature */}
                <div className="text-center space-y-1 max-w-full px-2">
                  <h2 className="aod-serif-release text-[23px] sm:text-[28px] text-[#E4E7EC] leading-snug safe-text-wrap">
                    {displayTitle}
                  </h2>
                  <p className="font-serif text-[16px] sm:text-[18px] tracking-[0.06em] text-[#9EA4B0] font-normal leading-snug">
                    {ARTIST_NAME}
                  </p>
                </div>
              </div>

              {playbackError && (
                <div className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#190B0D] border border-[#8B1E24]/45 text-xs text-[#E4E7EC]">
                  <span className="flex items-center gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 shrink-0 text-[#8B1E24]" />
                    <span className="truncate">
                      {lang === 'ru'
                        ? 'Аудиофайл временно недоступен или не удалось загрузить трек.'
                        : playbackError}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={clearPlaybackError}
                    className="p-1 text-[#A8AEBA] hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Bottom Control Cluster: Seek + Transport + XP Farm */}
              <div className="w-full space-y-5 shrink-0">
                <PlayerProgressSlider
                  onSeek={seek}
                  disabled={isStandby}
                  fallbackDuration={activeTrack.duration_seconds || 0}
                />

                {/* Primary Transport Controls */}
                <div className="flex items-center justify-center gap-3 sm:gap-5 w-full">
                  <button
                    type="button"
                    onClick={toggleShuffle}
                    className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                      shuffle ? 'text-[#E4E7EC] bg-white/[0.06]' : 'text-[#636975] hover:text-[#E4E7EC]'
                    }`}
                    aria-label="Toggle shuffle"
                  >
                    <Shuffle className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={prevTrack}
                    className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full text-[#A8AEBA] hover:text-[#E4E7EC] hover:bg-white/[0.04] active:scale-95 transition-all cursor-pointer"
                    aria-label="Previous track"
                  >
                    <SkipBack className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrimaryPlayPause()}
                    className="aod-crimson-sheen w-16 h-16 rounded-full bg-[#7A141A] hover:bg-[#8B1E24] text-[#E4E7EC] shadow-[0_10px_30px_rgba(122,20,26,0.45)] flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isLoadingAudio && !isPlaying ? (
                      <Loader2 className="w-6 h-6 animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="w-6 h-6 fill-current" />
                    ) : (
                      <Play className="w-6 h-6 fill-current ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={nextTrack}
                    className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full text-[#A8AEBA] hover:text-[#E4E7EC] hover:bg-white/[0.04] active:scale-95 transition-all cursor-pointer"
                    aria-label="Next track"
                  >
                    <SkipForward className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleRepeat}
                    className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                      repeatMode !== 'none' ? 'text-[#E4E7EC] bg-white/[0.06]' : 'text-[#636975] hover:text-[#E4E7EC]'
                    }`}
                    aria-label="Toggle repeat mode"
                  >
                    {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
                  </button>
                </div>

                {/* Compact Listening XP Farm Indicator */}
                <ListeningXpBadge />

                {/* Desktop Volume */}
                <div className="hidden sm:flex items-center gap-3 w-full max-w-xs mx-auto pt-1">
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="text-[#636975] hover:text-[#E4E7EC] p-2 cursor-pointer"
                    aria-label={isMuted ? 'Unmute' : 'Mute'}
                  >
                    {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => setVolume(parseFloat(e.target.value))}
                    className="w-full aod-range cursor-pointer"
                    aria-label="Volume slider"
                  />
                </div>
              </div>

              {/* Integrated Queue List */}
              {queueOpen && queue.length > 0 && (
                <div
                  data-queue-scroll="true"
                  className="w-full rounded-2xl aod-liquid-glass p-4 space-y-2"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-[rgba(228,231,236,0.06)]">
                    <span className="text-xs font-medium text-[#E4E7EC]">
                      {t('playerQueue')} ({queue.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setQueueOpen(false)}
                      className="text-xs text-[#636975] hover:text-[#E4E7EC] cursor-pointer"
                    >
                      {lang === 'ru' ? 'Скрыть' : 'Hide'}
                    </button>
                  </div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-[rgba(228,231,236,0.05)]">
                    {queue.map((track, idx) => {
                      const isCurrent = track.id === activeTrack.id;
                      return (
                        <div
                          key={`${track.id}-${idx}`}
                          className={`flex items-center justify-between gap-2 py-2 ${
                            isCurrent ? 'text-[#E4E7EC]' : 'text-[#636975]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => playTrack(track)}
                            className="flex items-center gap-3 text-left min-w-0 flex-1 min-h-[40px] cursor-pointer"
                          >
                            <span className="text-xs w-5 text-right tabular-nums opacity-60 shrink-0">
                              {idx + 1}
                            </span>
                            <span className={`text-sm truncate ${isCurrent ? 'font-medium text-[#E4E7EC]' : 'hover:text-[#A8AEBA]'}`}>
                              {track.title}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => removeFromQueue(idx)}
                            className="min-w-[36px] min-h-[36px] flex items-center justify-center text-[#636975] hover:text-[#E4E7EC] cursor-pointer shrink-0"
                            aria-label={`Remove ${track.title}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Desktop Floating Queue Popover (when fullscreen is closed) */}
      {!sheetMounted && queueOpen && (
        <div className="fixed bottom-[calc(9.2rem+env(safe-area-inset-bottom))] xl:bottom-20 right-3 left-3 sm:left-auto sm:right-6 z-40 sm:w-80 max-h-[55dvh] aod-liquid-glass-modal rounded-2xl p-4 flex flex-col aod-modal-panel">
          <div className="flex items-center justify-between pb-3 border-b border-[rgba(228,231,236,0.06)] mb-2">
            <span className="text-xs font-medium text-[#E4E7EC] flex items-center gap-2">
              <ListMusic className="w-4 h-4 text-[#8B1E24]" />
              {t('playerQueue')} ({queue.length})
            </span>
            <button
              type="button"
              onClick={() => setQueueOpen(false)}
              className="text-[#636975] hover:text-[#E4E7EC] cursor-pointer min-w-[36px] min-h-[36px] flex items-center justify-center"
              aria-label="Close queue"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {queue.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#636975]">
              {lang === 'ru' ? 'Очередь пуста — включите любой релиз.' : 'Queue is empty — play any release.'}
            </div>
          ) : (
            <div className="overflow-y-auto divide-y divide-[rgba(228,231,236,0.05)] flex-1 pr-1">
              {queue.map((track, idx) => {
                const isCurrent = track.id === activeTrack?.id;
                return (
                  <div
                    key={`${track.id}-${idx}`}
                    className={`flex items-center justify-between py-1.5 text-sm transition-colors ${
                      isCurrent ? 'text-[#E4E7EC] font-medium' : 'text-[#636975] hover:text-[#A8AEBA]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => playTrack(track)}
                      className="flex items-center gap-2.5 text-left truncate flex-1 min-w-0 min-h-[40px] cursor-pointer"
                    >
                      <span className="text-xs opacity-50 w-5 text-right tabular-nums shrink-0">{idx + 1}</span>
                      <span className="truncate">{track.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeFromQueue(idx)}
                      className="text-[#636975] hover:text-[#E4E7EC] min-w-[36px] min-h-[36px] flex items-center justify-center cursor-pointer shrink-0"
                      aria-label={`Remove ${track.title} from queue`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* COMPACT FLOATING DISTRESSED-PAPER XP MINI-PLAYER */}
      <div
        onClick={() => {
          // On mobile (< 768px), tapping anywhere on the mini-player (except Play/Pause & buttons) opens fullscreen player
          if (typeof window !== 'undefined' && window.innerWidth < 768) {
            handleMiniBarTap();
          }
        }}
        className={`fixed left-2.5 right-2.5 sm:left-3 sm:right-3 xl:left-[88px] xl:right-6 bottom-[calc(4.35rem+env(safe-area-inset-bottom))] xl:bottom-3.5 z-30 max-w-[calc(100vw-1.25rem)] sm:max-w-[1180px] mx-auto rounded-xl overflow-hidden aod-liquid-glass-player transition-all duration-200 md:cursor-default cursor-pointer ${
          isPlaying ? 'aod-liquid-glass-player-playing' : ''
        }`}
        role="region"
        aria-label="Audio Console"
      >
        <MiniProgressHairline active={!isStandby} />

        {playbackError && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between gap-2 px-3.5 py-1.5 bg-[#190B0D] border-b border-[#8B1E24]/40 rounded-t-xl text-[11px] text-[#E4E7EC]"
          >
            <span className="flex items-center gap-1.5 truncate">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-[#8B1E24]" />
              <span className="truncate">
                {lang === 'ru' ? 'Аудиофайл временно недоступен.' : playbackError}
              </span>
            </span>
            <button
              type="button"
              onClick={clearPlaybackError}
              className="text-[#A8AEBA] hover:text-white cursor-pointer p-1"
              aria-label="Dismiss audio error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="px-2.5 sm:px-3.5 py-1.5 flex items-center justify-between gap-2 sm:gap-4">
          {/* Left: Compact Cover + Track Info + deathmarried + XP Farm */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleMiniBarTap();
            }}
            className="flex items-center gap-2.5 min-w-0 flex-1 lg:flex-none lg:w-[290px] text-left cursor-pointer group"
            aria-label={lang === 'ru' ? 'Открыть полноэкранный плеер' : 'Open fullscreen player'}
          >
            <div className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-[#0A0A0D]">
              <CoverArt
                title={displayTitle}
                coverUrl={activeTrack?.cover_url}
                size="sm"
                className="relative z-10 w-full h-full object-cover"
                hideBottomMeta
              />
            </div>

            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                {isPlaying && (
                  <span aria-hidden="true" className="inline-flex items-end gap-[2px] h-2.5 shrink-0">
                    <span className="w-[2px] h-full bg-[#8B1E24] rounded-full aod-eq-bar" />
                    <span className="w-[2px] h-full bg-[#8B1E24] rounded-full aod-eq-bar-2" />
                    <span className="w-[2px] h-full bg-[#8B1E24] rounded-full aod-eq-bar-3" />
                  </span>
                )}
                <span className="text-[13px] font-medium text-[#E4E7EC] group-hover:text-white truncate">
                  {displayTitle}
                </span>
              </div>
              <div className="flex items-center gap-1.5 min-w-0 text-[11px] leading-tight">
                <span className="text-[#9EA4B0] font-normal shrink-0">{ARTIST_NAME}</span>
                <span aria-hidden="true" className="text-[#636975] opacity-50 shrink-0">·</span>
                <ListeningXpBadge compact />
              </div>
            </div>
          </button>

          {/* Center (Desktop): Seek Slider & Transport */}
          <div className="hidden lg:flex flex-col items-center gap-0.5 flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleShuffle();
                }}
                className={`p-1 rounded-lg transition-colors cursor-pointer ${
                  shuffle ? 'text-[#E4E7EC]' : 'text-[#636975] hover:text-[#A8AEBA]'
                }`}
                aria-label="Toggle shuffle"
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  prevTrack();
                }}
                className="p-1 text-[#A8AEBA] hover:text-[#E4E7EC] cursor-pointer"
                aria-label="Previous track"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handlePrimaryPlayPause}
                className="aod-crimson-sheen w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer bg-[#7A141A] hover:bg-[#8B1E24] text-[#E4E7EC]"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isLoadingAudio && !isPlaying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  nextTrack();
                }}
                className="p-1 text-[#A8AEBA] hover:text-[#E4E7EC] cursor-pointer"
                aria-label="Next track"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleRepeat();
                }}
                className={`p-1 rounded-lg transition-colors cursor-pointer ${
                  repeatMode !== 'none' ? 'text-[#E4E7EC]' : 'text-[#636975] hover:text-[#A8AEBA]'
                }`}
                aria-label="Toggle repeat"
              >
                {repeatMode === 'one' ? <Repeat1 className="w-3.5 h-3.5" /> : <Repeat className="w-3.5 h-3.5" />}
              </button>
            </div>
            <DesktopInlineSlider
              onSeek={seek}
              disabled={isStandby}
              fallbackDuration={activeTrack?.duration_seconds || 0}
            />
          </div>

          {/* Right: Mobile Quick Controls + Desktop Volume/Queue/Expand */}
          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            {/* Mobile Play/Pause (does NOT expand player) */}
            <button
              type="button"
              onClick={handlePrimaryPlayPause}
              className="lg:hidden min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors cursor-pointer bg-[#7A141A] hover:bg-[#8B1E24] active:scale-95 text-[#E4E7EC]"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isLoadingAudio && !isPlaying ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                nextTrack();
              }}
              className="hidden sm:flex lg:hidden min-w-[40px] min-h-[40px] items-center justify-center rounded-xl text-[#A8AEBA] hover:text-[#E4E7EC] cursor-pointer"
              aria-label="Next track"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            {/* Desktop Volume */}
            <div
              className="hidden lg:flex items-center gap-1.5 mr-1"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={toggleMute}
                className="text-[#636975] hover:text-[#E4E7EC] p-1.5 cursor-pointer"
                aria-label={isMuted ? 'Unmute' : 'Mute'}
              >
                {isMuted || volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                onChange={(e) => setVolume(parseFloat(e.target.value))}
                className="w-18 aod-range cursor-pointer"
                aria-label="Volume slider"
              />
            </div>

            {/* Desktop Queue */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setQueueOpen(!queueOpen);
              }}
              className={`hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-lg transition-colors relative cursor-pointer ${
                queueOpen ? 'bg-white/[0.06] text-[#E4E7EC]' : 'text-[#636975] hover:text-[#E4E7EC]'
              }`}
              aria-label="Toggle queue panel"
            >
              <ListMusic className="w-4 h-4" />
              {queue.length > 0 && (
                <span className="absolute top-0.5 right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#7A141A] text-[9px] font-medium text-[#E4E7EC] flex items-center justify-center tabular-nums">
                  {queue.length}
                </span>
              )}
            </button>

            {/* Expand to Fullscreen (desktop/tablet explicit button; on mobile tapping the mini-player itself expands) */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (activeTrack) openExpanded();
              }}
              className="hidden md:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-lg text-[#636975] hover:text-[#E4E7EC] hover:bg-white/[0.04] transition-colors cursor-pointer"
              aria-label={lang === 'ru' ? 'Развернуть плеер' : 'Expand player'}
              title={lang === 'ru' ? 'Полноэкранный плеер' : 'Fullscreen player'}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            {/* Collapse to subtle pill */}
            <button
              type="button"
              onClick={handleCollapse}
              className="hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-lg text-[#636975] hover:text-[#E4E7EC] cursor-pointer"
              aria-label="Minimize player"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
});

MusicPlayer.displayName = 'MusicPlayer';
