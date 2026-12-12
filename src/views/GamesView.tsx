import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useI18n } from '../context/I18nContext.js';
import { useAuth, authFetch, getStoredToken } from '../context/AuthContext.js';
import { QuizQuestion, LeaderboardEntry } from '../types/index.js';
import { ShopModal } from '../components/ShopModal.js';
import { ShareCardModal } from '../components/ShareCardModal.js';
import type { ShareCardContext } from '../utils/shareCardGenerator.js';
import { dispatchAchievementUnlocked } from '../components/AchievementToast.js';
import { fetchWithTimeout, safeJson, getStreakBonusPercent, getMoscow12hCycle, getEffectiveUserLevel } from '../utils/logic.js';
import { formatHandle, renderEquippedBadge, renderEquippedTitle, renderProfileBanner } from '../utils/cosmetics.js';
import { attachAudioProxyFallback, resolvePreferredMediaUrl } from '../utils/mediaProxy.js';
import { ProxiedImage } from '../components/ProxiedMedia.js';
import {
  unlockAudioContextWithResume,
  closeWebAudioContext,
  fetchAndDecodeAudio,
  prefetchAudioRawChunks,
  playReversedSnippet,
  type ActiveAudioPlayback,
} from '../utils/webAudioGames.js';
import confetti from 'canvas-confetti';
import {
  Trophy,
  HelpCircle,
  Music,
  Play,
  Pause,
  CheckCircle2,
  XCircle,
  Flame,
  Calendar,
  ShoppingBag,
  ArrowRight,
  Clock,
  Share2,
  Quote,
  RotateCcw,
  Gauge,
  Loader2,
  AlertCircle,
  Crown,
  Users,
} from 'lucide-react';

type GameTabId = 'guess' | 'quiz' | 'lyrics' | 'reverse' | 'speed' | 'leaderboard';
type LeaderboardGameFilter =
  | 'all'
  | 'guess-track'
  | 'daily-quiz'
  | 'guess-lyrics'
  | 'reverse-track'
  | 'speed-track';

interface GuessResultState {
  correct: boolean;
  correct_track_id: string;
  selected_track_id?: string;
  score?: number;
  base_xp?: number;
  streak_bonus_percent?: number;
  xp_earned: number;
  speed_mode?: 0.5 | 2.5;
  track: any;
}

interface DailyTrackRound {
  challenge_date: string;
  next_reset_at: string;
  round_token: string;
  audio_url: string;
  snippet_start: number;
  snippet_start_ratio?: number;
  snippet_duration: number;
  speed_mode?: 0.5 | 2.5;
  options: { id: string; title: string }[];
  alreadyPlayed?: boolean;
  completed?: boolean;
  already_completed?: boolean;
  previous_attempt?: GuessResultState | null;
}

interface LyricsResultState {
  correct: boolean;
  selected_option_id?: string;
  correct_option_id: string;
  correct_line: string;
  score?: number;
  base_xp?: number;
  streak_bonus_percent?: number;
  xp_earned: number;
  track: any;
}

interface DailyLyricsRound {
  challenge_date: string;
  next_reset_at: string;
  round_token: string;
  prompt_line: string;
  options: { id: string; text: string }[];
  alreadyPlayed?: boolean;
  completed?: boolean;
  already_completed?: boolean;
  previous_attempt?: LyricsResultState | null;
}

type CachedGameId = 'guess-track' | 'daily-quiz' | 'guess-lyrics' | 'reverse-track' | 'speed-track';

interface CachedGameDoneRecord {
  completed: true;
  gameId: CachedGameId;
  cycleKey: string;
  userId: string;
  selected?: string;
  correct?: boolean;
  xp_earned?: number;
  score?: number;
  correct_count?: number | null;
  total?: number;
  track_title?: string;
  correct_line?: string;
  speed_mode?: 0.5 | 2.5;
  streak_bonus_percent?: number;
  result?: any;
  saved_at: string;
}

const LAST_AUTH_USER_ID_KEY = 'apostle_cached_user_id';

const GUEST_STORAGE_KEYS = {
  guess: 'apostles_guest_daily_track_v2',
  quiz: 'apostles_guest_daily_quiz_v1',
  lyrics: 'apostles_guest_daily_lyrics_v1',
  reverse: 'apostles_guest_daily_reverse_v1',
  speed: 'apostles_guest_daily_speed_v1',
} as const;

function buildGameDoneKey(userId: string, gameId: CachedGameId, cycleKey: string): string {
  return `game_done:${userId}:${gameId}:${cycleKey}`;
}

function readCachedAuthUserId(): string | null {
  try {
    const val = localStorage.getItem(LAST_AUTH_USER_ID_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function writeCachedAuthUserId(userId: string | null) {
  try {
    if (userId) {
      localStorage.setItem(LAST_AUTH_USER_ID_KEY, userId);
    } else {
      localStorage.removeItem(LAST_AUTH_USER_ID_KEY);
    }
  } catch {}
}

function readGameDoneCache(userId: string, gameId: CachedGameId, cycleKey: string): CachedGameDoneRecord | null {
  if (!userId || !cycleKey) return null;
  try {
    const raw = localStorage.getItem(buildGameDoneKey(userId, gameId, cycleKey));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.completed === true && parsed.cycleKey === cycleKey) {
        return parsed as CachedGameDoneRecord;
      }
    }
  } catch {}
  return null;
}

function writeGameDoneCache(
  userId: string,
  gameId: CachedGameId,
  cycleKey: string,
  payload: Omit<CachedGameDoneRecord, 'completed' | 'gameId' | 'cycleKey' | 'userId' | 'saved_at'>
) {
  if (!userId || !cycleKey) return;
  try {
    const record: CachedGameDoneRecord = {
      completed: true,
      gameId,
      cycleKey,
      userId,
      saved_at: new Date().toISOString(),
      ...payload,
    };
    localStorage.setItem(buildGameDoneKey(userId, gameId, cycleKey), JSON.stringify(record));
  } catch {}
}

function removeGameDoneCache(userId: string, gameId: CachedGameId, cycleKey: string) {
  if (!userId || !cycleKey) return;
  try {
    localStorage.removeItem(buildGameDoneKey(userId, gameId, cycleKey));
  } catch {}
}

function formatCountdown(nextResetIso: string | null, nowMs: number): string {
  if (!nextResetIso) return '--:--:--';
  const targetMs = Date.parse(nextResetIso);
  if (Number.isNaN(targetMs)) return '--:--:--';
  const remainingSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const hours = Math.floor(remainingSec / 3600);
  const mins = Math.floor((remainingSec % 3600) / 60);
  const secs = remainingSec % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatMskCycleLabel(cycleId?: string | null): string {
  if (!cycleId) return 'МСК';
  if (cycleId.endsWith('-AM')) return `${cycleId.slice(0, 10)} · 00:00 МСК`;
  if (cycleId.endsWith('-PM')) return `${cycleId.slice(0, 10)} · 12:00 МСК`;
  return `${cycleId} МСК`;
}

function readGuestAttempt<T>(key: string, challengeDate: string): { result: T; selected: string } | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.challenge_date === challengeDate && parsed.result) {
      return { result: parsed.result as T, selected: String(parsed.selected || '') };
    }
  } catch {}
  return null;
}

function saveGuestAttempt<T>(key: string, challengeDate: string, selected: string, result: T) {
  try {
    localStorage.setItem(key, JSON.stringify({ challenge_date: challengeDate, selected, result }));
  } catch {}
}

function getDifficultyBadge(difficulty?: number) {
  if (difficulty === 3) {
    return {
      label: 'Сложный · 6 XP',
      className: 'text-[#E6E8EE] border-[#8B1E24]/60 bg-[#8B1E24]/25',
    };
  }
  if (difficulty === 2) {
    return {
      label: 'Средний · 5 XP',
      className: 'text-[#E6E8EE] border-white/[0.2] bg-white/[0.08]',
    };
  }
  return {
    label: 'Лёгкий · 4 XP',
    className: 'text-[#B4B9C4] border-white/[0.1] bg-white/[0.03]',
  };
}

export const GamesView: React.FC = () => {
  const { t, lang } = useI18n();
  const { user, loading: authLoading, refresh, openAuth } = useAuth();

  const [activeTab, setActiveTab] = useState<GameTabId>(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('tab');
      if (p === 'guess' || p === 'quiz' || p === 'lyrics' || p === 'reverse' || p === 'speed' || p === 'leaderboard') {
        return p;
      }
    } catch {}
    return 'guess';
  });
  const [isShopOpen, setIsShopOpen] = useState(false);
  const [shareContext, setShareContext] = useState<ShareCardContext | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // -------------------------------------------------------------------------
  // GAME 1: GUESS THE TRACK (5s snippet, 12h MSK)
  // -------------------------------------------------------------------------
  const [guessRound, setGuessRound] = useState<DailyTrackRound | null>(null);
  const [isSnippetPlaying, setIsSnippetPlaying] = useState(false);
  const [guessAudioLoading, setGuessAudioLoading] = useState(false);
  const [snippetElapsed, setSnippetElapsed] = useState(0);
  const [snippetEffectiveDuration, setSnippetEffectiveDuration] = useState(5);
  const [selectedGuessOption, setSelectedGuessOption] = useState<string | null>(null);
  const [guessResult, setGuessResult] = useState<GuessResultState | null>(null);
  const [guessCompleted, setGuessCompleted] = useState(false);
  const [guessLoading, setGuessLoading] = useState(false);
  const [guessSubmitting, setGuessSubmitting] = useState(false);
  const [guessError, setGuessError] = useState<string | null>(null);
  const [guessStartTime, setGuessStartTime] = useState<number>(Date.now());

  const snippetAudioRef = useRef<HTMLAudioElement | null>(null);
  const snippetTimerRef = useRef<number | null>(null);
  const snippetProxyCleanupRef = useRef<(() => void) | null>(null);
  const snippetWantPlayRef = useRef<boolean>(false);
  const snippetBoundsRef = useRef<{ start: number; duration: number }>({ start: 0, duration: 5 });

  // -------------------------------------------------------------------------
  // GAME 2: DAILY QUIZ (12h MSK + quiz_enabled + difficulty XP)
  // -------------------------------------------------------------------------
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([]);
  const [quizDisabled, setQuizDisabled] = useState(false);
  const [quizDisabledMessage, setQuizDisabledMessage] = useState('');
  const [quizChallengeDate, setQuizChallengeDate] = useState<string>('');
  const [quizNextResetAt, setQuizNextResetAt] = useState<string | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<{ [qId: string]: number }>({});
  const [quizStartTime, setQuizStartTime] = useState<number>(Date.now());
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const [alreadyCompletedDaily, setAlreadyCompletedDaily] = useState(false);
  const [previousScore, setPreviousScore] = useState(0);
  const [previousXp, setPreviousXp] = useState(0);
  const [previousCorrectCount, setPreviousCorrectCount] = useState<number | null>(null);
  const [previousTotalQuestions, setPreviousTotalQuestions] = useState<number>(0);
  const [, setCacheRev] = useState(0);
  const [quizResult, setQuizResult] = useState<{
    total: number;
    correct_count: number;
    base_score: number;
    base_xp?: number;
    speed_bonus: number;
    streak_bonus_percent?: number;
    streak_bonus_xp?: number;
    total_xp: number;
    results: any[];
  } | null>(null);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);

  // -------------------------------------------------------------------------
  // GAME 3: GUESS THE LYRIC (12h MSK)
  // -------------------------------------------------------------------------
  const [lyricsRound, setLyricsRound] = useState<DailyLyricsRound | null>(null);
  const [selectedLyricOption, setSelectedLyricOption] = useState<string | null>(null);
  const [lyricsResult, setLyricsResult] = useState<LyricsResultState | null>(null);
  const [lyricsCompleted, setLyricsCompleted] = useState(false);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsSubmitting, setLyricsSubmitting] = useState(false);
  const [lyricsError, setLyricsError] = useState<string | null>(null);

  // -------------------------------------------------------------------------
  // GAME 4: REVERSE TRACK (5s Web Audio reversed, 12h MSK)
  // -------------------------------------------------------------------------
  const [reverseRound, setReverseRound] = useState<DailyTrackRound | null>(null);
  const [selectedReverseOption, setSelectedReverseOption] = useState<string | null>(null);
  const [reverseResult, setReverseResult] = useState<GuessResultState | null>(null);
  const [reverseCompleted, setReverseCompleted] = useState(false);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [reverseAudioDecoding, setReverseAudioDecoding] = useState(false);
  const [reversePlaying, setReversePlaying] = useState(false);
  const [reverseElapsed, setReverseElapsed] = useState(0);
  const [reverseDuration, setReverseDuration] = useState(5);
  const [reverseSubmitting, setReverseSubmitting] = useState(false);
  const [reverseError, setReverseError] = useState<string | null>(null);

  // -------------------------------------------------------------------------
  // GAME 5: SPEED TRACK 0.5x / 2.5x (5s Web Audio pitch-shifted, 12h MSK)
  // -------------------------------------------------------------------------
  const [speedRound, setSpeedRound] = useState<DailyTrackRound | null>(null);
  const [selectedSpeedOption, setSelectedSpeedOption] = useState<string | null>(null);
  const [speedResult, setSpeedResult] = useState<GuessResultState | null>(null);
  const [speedCompleted, setSpeedCompleted] = useState(false);
  const [speedLoading, setSpeedLoading] = useState(false);
  const [speedAudioDecoding, setSpeedAudioDecoding] = useState(false);
  const [speedPlaying, setSpeedPlaying] = useState(false);
  const [speedElapsed, setSpeedElapsed] = useState(0);
  const [speedDuration, setSpeedDuration] = useState(5);
  const [speedSubmitting, setSpeedSubmitting] = useState(false);
  const [speedError, setSpeedError] = useState<string | null>(null);

  const webAudioPlaybackRef = useRef<ActiveAudioPlayback | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);
  const reverseRequestIdRef = useRef<number>(0);

  const speedAudioRef = useRef<HTMLAudioElement | null>(null);
  const speedTimerRef = useRef<number | null>(null);
  const speedProxyCleanupRef = useRef<(() => void) | null>(null);
  const speedWantPlayRef = useRef<boolean>(false);
  const speedBoundsRef = useRef<{
    start: number;
    sourceDur: number;
    listenDur: number;
    rate: 0.5 | 2.5;
  }>({ start: 0, sourceDur: 2.5, listenDur: 5, rate: 0.5 });

  const autoReloadedCycleRef = useRef<Record<string, string>>({});
  const guessLoadSeqRef = useRef<number>(0);
  const quizLoadSeqRef = useRef<number>(0);
  const lyricsLoadSeqRef = useRef<number>(0);
  const reverseLoadSeqRef = useRef<number>(0);
  const speedLoadSeqRef = useRef<number>(0);

  // -------------------------------------------------------------------------
  // LEADERBOARD
  // -------------------------------------------------------------------------
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [timeframe, setTimeframe] = useState<'all' | 'weekly' | 'monthly'>('all');
  const [leaderboardGame, setLeaderboardGame] = useState<LeaderboardGameFilter>('all');
  const [leadersLoading, setLeadersLoading] = useState(false);
  const [leadersError, setLeadersError] = useState<string | null>(null);

  // Live 1s clock for MSK countdown & sync cached auth user id for 0ms lock
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!authLoading) {
      writeCachedAuthUserId(user?.id || null);
      setCacheRev((v) => v + 1);
    }
  }, [authLoading, user?.id]);

  const abortReverseFetch = useCallback(() => {
    if (reverseAbortRef.current) {
      reverseAbortRef.current.abort();
      reverseAbortRef.current = null;
    }
    reverseRequestIdRef.current += 1;
    setReverseAudioDecoding(false);
  }, []);

  const stopWebAudioPlayback = useCallback(() => {
    if (webAudioPlaybackRef.current) {
      webAudioPlaybackRef.current.stop();
      webAudioPlaybackRef.current = null;
    }
    setReversePlaying(false);
    setReverseElapsed(0);
  }, []);

  const stopSpeedPlayback = useCallback((resetToStart = true) => {
    speedWantPlayRef.current = false;
    if (speedTimerRef.current !== null) {
      window.clearInterval(speedTimerRef.current);
      speedTimerRef.current = null;
    }
    const audio = speedAudioRef.current;
    if (audio) {
      audio.pause();
      if (resetToStart) {
        try {
          audio.currentTime = speedBoundsRef.current.start;
        } catch {}
      }
    }
    setSpeedAudioDecoding(false);
    setSpeedPlaying(false);
    setSpeedElapsed(0);
  }, []);

  const destroySpeedAudio = useCallback(() => {
    stopSpeedPlayback(false);
    if (speedProxyCleanupRef.current) {
      speedProxyCleanupRef.current();
      speedProxyCleanupRef.current = null;
    }
    if (speedAudioRef.current) {
      speedAudioRef.current.onended = null;
      speedAudioRef.current.onerror = null;
      speedAudioRef.current.ontimeupdate = null;
      speedAudioRef.current.onloadedmetadata = null;
      speedAudioRef.current.onplaying = null;
      speedAudioRef.current.onwaiting = null;
      speedAudioRef.current.oncanplay = null;
      speedAudioRef.current.src = '';
      speedAudioRef.current = null;
    }
  }, [stopSpeedPlayback]);

  const stopSnippetPlayback = useCallback((resetToStart = true) => {
    snippetWantPlayRef.current = false;
    if (snippetTimerRef.current !== null) {
      window.clearInterval(snippetTimerRef.current);
      snippetTimerRef.current = null;
    }
    const audio = snippetAudioRef.current;
    if (audio) {
      audio.pause();
      if (resetToStart) {
        try {
          audio.currentTime = snippetBoundsRef.current.start;
        } catch {}
      }
    }
    setGuessAudioLoading(false);
    setIsSnippetPlaying(false);
    setSnippetElapsed(0);
  }, []);

  const destroySnippetAudio = useCallback(() => {
    stopSnippetPlayback(false);
    if (snippetProxyCleanupRef.current) {
      snippetProxyCleanupRef.current();
      snippetProxyCleanupRef.current = null;
    }
    if (snippetAudioRef.current) {
      snippetAudioRef.current.onended = null;
      snippetAudioRef.current.onerror = null;
      snippetAudioRef.current.ontimeupdate = null;
      snippetAudioRef.current.onseeking = null;
      snippetAudioRef.current.onwaiting = null;
      snippetAudioRef.current.onplaying = null;
      snippetAudioRef.current.oncanplay = null;
      snippetAudioRef.current.src = '';
      snippetAudioRef.current = null;
    }
  }, [stopSnippetPlayback]);

  // -------------------------------------------------------------------------
  // LOADERS
  // -------------------------------------------------------------------------
  const loadGuessRound = useCallback(async () => {
    const reqId = ++guessLoadSeqRef.current;
    setGuessLoading(true);
    setGuessError(null);
    setGuessRound(null);
    setGuessResult(null);
    setGuessCompleted(false);
    setSelectedGuessOption(null);
    destroySnippetAudio();

    try {
      const res = await authFetch('/api/games/guess-track/round', { cache: 'no-store' });
      const data = await safeJson<DailyTrackRound & { error?: string }>(res, null as any);
      if (reqId !== guessLoadSeqRef.current) return;

      if (res.ok && data) {
        const clampedDur = Math.min(5, Math.max(1, Number(data.snippet_duration) || 5));
        snippetBoundsRef.current = {
          start: Math.max(0, Number(data.snippet_start) || 0),
          duration: clampedDur,
        };
        setSnippetEffectiveDuration(clampedDur);
        setGuessRound(data);
        setGuessStartTime(Date.now());

        const cycleId = data.challenge_date || getMoscow12hCycle().cycleId;
        const effectiveUid = user?.id || 'guest';
        const serverCompleted = Boolean(data.alreadyPlayed || data.completed || data.already_completed);

        // Pre-warm audio element for instant play + VPN fallback when round is active
        if (!serverCompleted && data.audio_url) {
          try {
            const warm = new Audio(resolvePreferredMediaUrl(data.audio_url));
            warm.preload = 'auto';
            (warm as unknown as { playsInline?: boolean }).playsInline = true;
            warm.setAttribute('playsinline', '');
            warm.setAttribute('data-raw-url', data.audio_url);
            snippetProxyCleanupRef.current = attachAudioProxyFallback(warm, data.audio_url, {
              stallTimeoutMs: 3500,
              shouldResumeOnSwitch: () => snippetWantPlayRef.current,
              onFatalError: () => {
                stopSnippetPlayback(false);
                setGuessError('Ошибка воспроизведения аудиофайла.');
              },
            });
            snippetAudioRef.current = warm;
            warm.load();
          } catch {}
        }

        if (serverCompleted) {
          setGuessCompleted(true);
          if (data.previous_attempt) {
            setGuessResult(data.previous_attempt);
            setSelectedGuessOption(data.previous_attempt.selected_track_id || null);
            writeGameDoneCache(effectiveUid, 'guess-track', cycleId, {
              selected: data.previous_attempt.selected_track_id || '',
              correct: Boolean(data.previous_attempt.correct),
              xp_earned: Number(data.previous_attempt.xp_earned) || 0,
              score: Number(data.previous_attempt.score) || 0,
              track_title: data.previous_attempt.track?.title || undefined,
              result: data.previous_attempt,
            });
          } else {
            writeGameDoneCache(effectiveUid, 'guess-track', cycleId, {});
          }
          setCacheRev((v) => v + 1);
        } else if (user) {
          removeGameDoneCache(user.id, 'guess-track', cycleId);
          setCacheRev((v) => v + 1);
        } else if (data.challenge_date) {
          const cachedGuest = readGameDoneCache('guest', 'guess-track', data.challenge_date);
          const legacyGuest = !cachedGuest
            ? readGuestAttempt<GuessResultState>(GUEST_STORAGE_KEYS.guess, data.challenge_date)
            : null;
          if (cachedGuest?.result || legacyGuest?.result) {
            const restored = (cachedGuest?.result || legacyGuest?.result) as GuessResultState;
            const sel = cachedGuest?.selected || legacyGuest?.selected || null;
            setGuessCompleted(true);
            setGuessResult(restored);
            setSelectedGuessOption(sel);
            if (!cachedGuest && legacyGuest) {
              writeGameDoneCache('guest', 'guess-track', data.challenge_date, {
                selected: legacyGuest.selected,
                correct: Boolean(restored.correct),
                xp_earned: Number(restored.xp_earned) || 0,
                track_title: restored.track?.title || undefined,
                result: restored,
              });
              setCacheRev((v) => v + 1);
            }
          }
        }
      } else {
        setGuessRound(null);
        setGuessError(data?.error || 'Не удалось загрузить аудиофрагмент.');
      }
    } catch (e: any) {
      if (reqId !== guessLoadSeqRef.current) return;
      setGuessRound(null);
      setGuessError(e?.message || 'Ошибка соединения');
    } finally {
      if (reqId === guessLoadSeqRef.current) {
        setGuessLoading(false);
      }
    }
  }, [destroySnippetAudio, user]);

  const loadDailyQuiz = useCallback(async () => {
    const reqId = ++quizLoadSeqRef.current;
    setQuizLoading(true);
    setQuizError(null);
    setQuizDisabled(false);
    setQuizDisabledMessage('');
    setQuizQuestions([]);
    setQuizSubmitted(false);
    setQuizResult(null);
    setAlreadyCompletedDaily(false);
    setPreviousScore(0);
    setPreviousXp(0);
    setPreviousCorrectCount(null);
    setPreviousTotalQuestions(0);
    setQuizAnswers({});
    try {
      const res = await authFetch('/api/games/quiz/daily', { cache: 'no-store' });
      const data = await safeJson<any>(res, null);
      if (reqId !== quizLoadSeqRef.current) return;

      if (res.ok && data) {
        const cycleId = data.challenge_date || getMoscow12hCycle().cycleId;
        setQuizChallengeDate(cycleId);
        setQuizNextResetAt(data.next_reset_at || null);
        if (data.disabled) {
          setQuizDisabled(true);
          setQuizDisabledMessage(data.message || 'Зайдите позже, добавляются новые вопросы');
          setQuizQuestions([]);
        } else {
          const qs = Array.isArray(data.questions) ? data.questions : [];
          setQuizQuestions(qs);
          const serverCompleted = Boolean(data.alreadyPlayed || data.completed || data.already_completed);
          const totalQ = Number(data.previous_attempt?.total ?? data.previous_total ?? qs.length) || qs.length;
          const corrCount =
            typeof data.previous_attempt?.correct_count === 'number'
              ? data.previous_attempt.correct_count
              : typeof data.previous_correct_count === 'number'
                ? data.previous_correct_count
                : null;
          const prevSc = Number(data.previous_attempt?.score ?? data.previous_score) || 0;
          const prevXp = Number(data.previous_attempt?.xp_earned ?? data.previous_xp) || 0;

          if (serverCompleted) {
            setAlreadyCompletedDaily(true);
            setPreviousScore(prevSc);
            setPreviousXp(prevXp);
            setPreviousCorrectCount(corrCount);
            setPreviousTotalQuestions(totalQ);
            writeGameDoneCache(user?.id || 'guest', 'daily-quiz', cycleId, {
              score: prevSc,
              xp_earned: prevXp,
              correct_count: corrCount,
              total: totalQ,
            });
            setCacheRev((v) => v + 1);
          } else if (user) {
            removeGameDoneCache(user.id, 'daily-quiz', cycleId);
            setAlreadyCompletedDaily(false);
            setCacheRev((v) => v + 1);
          } else if (data.challenge_date) {
            const cachedGuest = readGameDoneCache('guest', 'daily-quiz', data.challenge_date);
            const legacyGuest = !cachedGuest
              ? readGuestAttempt<{ score: number; total_xp: number; correct_count?: number; total?: number }>(
                  GUEST_STORAGE_KEYS.quiz,
                  data.challenge_date
                )
              : null;
            if (cachedGuest) {
              setAlreadyCompletedDaily(true);
              setPreviousScore(Number(cachedGuest.score) || 0);
              setPreviousXp(Number(cachedGuest.xp_earned) || 0);
              setPreviousCorrectCount(
                typeof cachedGuest.correct_count === 'number' ? cachedGuest.correct_count : null
              );
              setPreviousTotalQuestions(Number(cachedGuest.total) || qs.length);
            } else if (legacyGuest) {
              setAlreadyCompletedDaily(true);
              setPreviousScore(Number(legacyGuest.result?.score) || 0);
              setPreviousXp(Number(legacyGuest.result?.total_xp) || 0);
              setPreviousCorrectCount(
                typeof legacyGuest.result?.correct_count === 'number' ? legacyGuest.result.correct_count : null
              );
              setPreviousTotalQuestions(Number(legacyGuest.result?.total) || qs.length);
              writeGameDoneCache('guest', 'daily-quiz', data.challenge_date, {
                score: Number(legacyGuest.result?.score) || 0,
                xp_earned: Number(legacyGuest.result?.total_xp) || 0,
                correct_count:
                  typeof legacyGuest.result?.correct_count === 'number' ? legacyGuest.result.correct_count : null,
                total: Number(legacyGuest.result?.total) || qs.length,
              });
              setCacheRev((v) => v + 1);
            } else {
              setAlreadyCompletedDaily(false);
            }
          }
          setQuizStartTime(Date.now());
        }
      } else {
        setQuizError(data?.error || 'Не удалось загрузить викторину.');
      }
    } catch (e: any) {
      if (reqId !== quizLoadSeqRef.current) return;
      setQuizError(e?.message || 'Ошибка соединения');
    } finally {
      if (reqId === quizLoadSeqRef.current) {
        setQuizLoading(false);
      }
    }
  }, [user]);

  const loadLyricsRound = useCallback(async () => {
    const reqId = ++lyricsLoadSeqRef.current;
    setLyricsLoading(true);
    setLyricsError(null);
    setLyricsRound(null);
    setLyricsResult(null);
    setLyricsCompleted(false);
    setSelectedLyricOption(null);

    try {
      const res = await authFetch('/api/games/guess-lyrics/round', { cache: 'no-store' });
      const data = await safeJson<DailyLyricsRound & { error?: string }>(res, null as any);
      if (reqId !== lyricsLoadSeqRef.current) return;

      if (res.ok && data) {
        setLyricsRound(data);
        const cycleId = data.challenge_date || getMoscow12hCycle().cycleId;
        const effectiveUid = user?.id || 'guest';
        const serverCompleted = Boolean(data.alreadyPlayed || data.completed || data.already_completed);

        if (serverCompleted) {
          setLyricsCompleted(true);
          if (data.previous_attempt) {
            setLyricsResult(data.previous_attempt);
            setSelectedLyricOption(data.previous_attempt.selected_option_id || null);
            writeGameDoneCache(effectiveUid, 'guess-lyrics', cycleId, {
              selected: data.previous_attempt.selected_option_id || '',
              correct: Boolean(data.previous_attempt.correct),
              xp_earned: Number(data.previous_attempt.xp_earned) || 0,
              track_title: data.previous_attempt.track?.title || undefined,
              correct_line: data.previous_attempt.correct_line || undefined,
              result: data.previous_attempt,
            });
          } else {
            writeGameDoneCache(effectiveUid, 'guess-lyrics', cycleId, {});
          }
          setCacheRev((v) => v + 1);
        } else if (user) {
          removeGameDoneCache(user.id, 'guess-lyrics', cycleId);
          setCacheRev((v) => v + 1);
        } else if (data.challenge_date) {
          const cachedGuest = readGameDoneCache('guest', 'guess-lyrics', data.challenge_date);
          const legacyGuest = !cachedGuest
            ? readGuestAttempt<LyricsResultState>(GUEST_STORAGE_KEYS.lyrics, data.challenge_date)
            : null;
          if (cachedGuest?.result || legacyGuest?.result) {
            const restored = (cachedGuest?.result || legacyGuest?.result) as LyricsResultState;
            const sel = cachedGuest?.selected || legacyGuest?.selected || null;
            setLyricsCompleted(true);
            setLyricsResult(restored);
            setSelectedLyricOption(sel);
            if (!cachedGuest && legacyGuest) {
              writeGameDoneCache('guest', 'guess-lyrics', data.challenge_date, {
                selected: legacyGuest.selected,
                correct: Boolean(restored.correct),
                xp_earned: Number(restored.xp_earned) || 0,
                track_title: restored.track?.title || undefined,
                correct_line: restored.correct_line || undefined,
                result: restored,
              });
              setCacheRev((v) => v + 1);
            }
          }
        }
      } else {
        setLyricsRound(null);
        setLyricsError(data?.error || 'Не удалось загрузить игру «Угадай строчку».');
      }
    } catch (e: any) {
      if (reqId !== lyricsLoadSeqRef.current) return;
      setLyricsRound(null);
      setLyricsError(e?.message || 'Ошибка соединения');
    } finally {
      if (reqId === lyricsLoadSeqRef.current) {
        setLyricsLoading(false);
      }
    }
  }, [user]);

  const loadReverseRound = useCallback(async () => {
    const reqId = ++reverseLoadSeqRef.current;
    setReverseLoading(true);
    setReverseError(null);
    setReverseRound(null);
    setReverseResult(null);
    setReverseCompleted(false);
    setSelectedReverseOption(null);
    abortReverseFetch();
    stopWebAudioPlayback();

    try {
      const res = await authFetch('/api/games/reverse-track/round', { cache: 'no-store' });
      const data = await safeJson<DailyTrackRound & { error?: string }>(res, null as any);
      if (reqId !== reverseLoadSeqRef.current) return;

      if (res.ok && data) {
        setReverseRound(data);
        setReverseDuration(Math.min(5, Math.max(1, Number(data.snippet_duration) || 5)));
        const cycleId = data.challenge_date || getMoscow12hCycle().cycleId;
        const effectiveUid = user?.id || 'guest';
        const serverCompleted = Boolean(data.alreadyPlayed || data.completed || data.already_completed);

        // Pre-warm first reversed chunk silently so Play decodes from memory immediately
        if (!serverCompleted && data.audio_url) {
          prefetchAudioRawChunks(data.audio_url, { snippetStart: data.snippet_start }).catch(() => {});
        }

        if (serverCompleted) {
          setReverseCompleted(true);
          if (data.previous_attempt) {
            setReverseResult(data.previous_attempt);
            setSelectedReverseOption(data.previous_attempt.selected_track_id || null);
            writeGameDoneCache(effectiveUid, 'reverse-track', cycleId, {
              selected: data.previous_attempt.selected_track_id || '',
              correct: Boolean(data.previous_attempt.correct),
              xp_earned: Number(data.previous_attempt.xp_earned) || 0,
              track_title: data.previous_attempt.track?.title || undefined,
              result: data.previous_attempt,
            });
          } else {
            writeGameDoneCache(effectiveUid, 'reverse-track', cycleId, {});
          }
          setCacheRev((v) => v + 1);
        } else if (user) {
          removeGameDoneCache(user.id, 'reverse-track', cycleId);
          setCacheRev((v) => v + 1);
        } else if (data.challenge_date) {
          const cachedGuest = readGameDoneCache('guest', 'reverse-track', data.challenge_date);
          const legacyGuest = !cachedGuest
            ? readGuestAttempt<GuessResultState>(GUEST_STORAGE_KEYS.reverse, data.challenge_date)
            : null;
          if (cachedGuest?.result || legacyGuest?.result) {
            const restored = (cachedGuest?.result || legacyGuest?.result) as GuessResultState;
            const sel = cachedGuest?.selected || legacyGuest?.selected || null;
            setReverseCompleted(true);
            setReverseResult(restored);
            setSelectedReverseOption(sel);
            if (!cachedGuest && legacyGuest) {
              writeGameDoneCache('guest', 'reverse-track', data.challenge_date, {
                selected: legacyGuest.selected,
                correct: Boolean(restored.correct),
                xp_earned: Number(restored.xp_earned) || 0,
                track_title: restored.track?.title || undefined,
                result: restored,
              });
              setCacheRev((v) => v + 1);
            }
          }
        }
      } else {
        setReverseRound(null);
        setReverseError(data?.error || 'Не удалось загрузить раунд «Задом наперёд».');
      }
    } catch (e: any) {
      if (reqId !== reverseLoadSeqRef.current) return;
      setReverseRound(null);
      setReverseError(e?.message || 'Ошибка соединения');
    } finally {
      if (reqId === reverseLoadSeqRef.current) {
        setReverseLoading(false);
      }
    }
  }, [abortReverseFetch, stopWebAudioPlayback, user]);

  const loadSpeedRound = useCallback(async () => {
    const reqId = ++speedLoadSeqRef.current;
    setSpeedLoading(true);
    setSpeedError(null);
    setSpeedRound(null);
    setSpeedResult(null);
    setSpeedCompleted(false);
    setSelectedSpeedOption(null);
    destroySpeedAudio();

    try {
      const res = await authFetch('/api/games/speed-track/round', { cache: 'no-store' });
      const data = await safeJson<DailyTrackRound & { error?: string }>(res, null as any);
      if (reqId !== speedLoadSeqRef.current) return;

      if (res.ok && data) {
        const rate: 0.5 | 2.5 = data.speed_mode === 2.5 ? 2.5 : 0.5;
        const listenDur = Math.min(5, Math.max(1, Number(data.snippet_duration) || 5));
        speedBoundsRef.current = {
          start: Math.max(0, Number(data.snippet_start) || 0),
          sourceDur: listenDur * rate,
          listenDur,
          rate,
        };
        setSpeedRound(data);
        setSpeedDuration(listenDur);
        const cycleId = data.challenge_date || getMoscow12hCycle().cycleId;
        const effectiveUid = user?.id || 'guest';
        const serverCompleted = Boolean(data.alreadyPlayed || data.completed || data.already_completed);

        if (!serverCompleted && data.audio_url) {
          try {
            const warm = new Audio(resolvePreferredMediaUrl(data.audio_url));
            warm.preload = 'auto';
            (warm as unknown as { playsInline?: boolean }).playsInline = true;
            warm.setAttribute('playsinline', '');
            warm.setAttribute('data-raw-url', data.audio_url);
            speedProxyCleanupRef.current = attachAudioProxyFallback(warm, data.audio_url, {
              stallTimeoutMs: 3500,
              shouldResumeOnSwitch: () => speedWantPlayRef.current,
              onSwitchedToProxy: () => applySpeedAudioProperties(warm, rate),
              onFatalError: () => {
                stopSpeedPlayback(false);
                setSpeedError('Не удалось загрузить или воспроизвести аудиофайл.');
              },
            });
            speedAudioRef.current = warm;
            warm.load();
          } catch {}
        }

        if (serverCompleted) {
          setSpeedCompleted(true);
          if (data.previous_attempt) {
            setSpeedResult(data.previous_attempt);
            setSelectedSpeedOption(data.previous_attempt.selected_track_id || null);
            writeGameDoneCache(effectiveUid, 'speed-track', cycleId, {
              selected: data.previous_attempt.selected_track_id || '',
              correct: Boolean(data.previous_attempt.correct),
              xp_earned: Number(data.previous_attempt.xp_earned) || 0,
              speed_mode: data.speed_mode || data.previous_attempt.speed_mode,
              track_title: data.previous_attempt.track?.title || undefined,
              result: data.previous_attempt,
            });
          } else {
            writeGameDoneCache(effectiveUid, 'speed-track', cycleId, {});
          }
          setCacheRev((v) => v + 1);
        } else if (user) {
          removeGameDoneCache(user.id, 'speed-track', cycleId);
          setCacheRev((v) => v + 1);
        } else if (data.challenge_date) {
          const cachedGuest = readGameDoneCache('guest', 'speed-track', data.challenge_date);
          const legacyGuest = !cachedGuest
            ? readGuestAttempt<GuessResultState>(GUEST_STORAGE_KEYS.speed, data.challenge_date)
            : null;
          if (cachedGuest?.result || legacyGuest?.result) {
            const restored = (cachedGuest?.result || legacyGuest?.result) as GuessResultState;
            const sel = cachedGuest?.selected || legacyGuest?.selected || null;
            setSpeedCompleted(true);
            setSpeedResult(restored);
            setSelectedSpeedOption(sel);
            if (!cachedGuest && legacyGuest) {
              writeGameDoneCache('guest', 'speed-track', data.challenge_date, {
                selected: legacyGuest.selected,
                correct: Boolean(restored.correct),
                xp_earned: Number(restored.xp_earned) || 0,
                speed_mode: restored.speed_mode || rate,
                track_title: restored.track?.title || undefined,
                result: restored,
              });
              setCacheRev((v) => v + 1);
            }
          }
        }
      } else {
        setSpeedRound(null);
        setSpeedError(data?.error || 'Не удалось загрузить раунд «0.5x / 2.5x».');
      }
    } catch (e: any) {
      if (reqId !== speedLoadSeqRef.current) return;
      setSpeedRound(null);
      setSpeedError(e?.message || 'Ошибка соединения');
    } finally {
      if (reqId === speedLoadSeqRef.current) {
        setSpeedLoading(false);
      }
    }
  }, [destroySpeedAudio, user]);

  const loadLeaderboard = useCallback(async (tf: 'all' | 'weekly' | 'monthly', game: LeaderboardGameFilter) => {
    setLeadersLoading(true);
    setLeadersError(null);
    try {
      const res = await fetchWithTimeout(
        `/api/games/leaderboard?timeframe=${encodeURIComponent(tf)}&game=${encodeURIComponent(game)}`,
        { cache: 'no-store' }
      );
      const data = await safeJson<any>(res, null);
      if (res.ok && data) {
        setLeaderboard(data.leaders || []);
      } else {
        setLeadersError(data?.error || 'Не удалось загрузить таблицу лидеров.');
      }
    } catch (e: any) {
      console.error(e);
      setLeadersError(e?.message || 'Ошибка соединения при загрузке рейтинга.');
    } finally {
      setLeadersLoading(false);
    }
  }, []);

  useEffect(() => {
    stopSnippetPlayback(false);
    stopSpeedPlayback(false);
    abortReverseFetch();
    stopWebAudioPlayback();
    if (activeTab !== 'reverse') {
      closeWebAudioContext().catch(() => {});
    }

    if (authLoading) return;

    if (activeTab === 'guess') loadGuessRound();
    else if (activeTab === 'quiz') loadDailyQuiz();
    else if (activeTab === 'lyrics') loadLyricsRound();
    else if (activeTab === 'reverse') loadReverseRound();
    else if (activeTab === 'speed') loadSpeedRound();
    else if (activeTab === 'leaderboard') loadLeaderboard(timeframe, leaderboardGame);

    return () => {
      stopSnippetPlayback(false);
      stopSpeedPlayback(false);
      abortReverseFetch();
      stopWebAudioPlayback();
    };
  }, [activeTab, user?.id, authLoading]);

  useEffect(() => {
    if (activeTab === 'leaderboard') {
      loadLeaderboard(timeframe, leaderboardGame);
    }
  }, [timeframe, leaderboardGame, activeTab, loadLeaderboard]);

  useEffect(() => {
    const handleOpenGamesTab = (ev: Event) => {
      const next = (ev as CustomEvent<string>).detail;
      if (next === 'guess' || next === 'quiz' || next === 'lyrics' || next === 'reverse' || next === 'speed' || next === 'leaderboard') {
        setActiveTab(next);
      }
    };
    window.addEventListener('open-games-tab', handleOpenGamesTab);
    return () => {
      window.removeEventListener('open-games-tab', handleOpenGamesTab);
      destroySnippetAudio();
      destroySpeedAudio();
      abortReverseFetch();
      stopWebAudioPlayback();
      closeWebAudioContext().catch(() => {});
    };
  }, [abortReverseFetch, destroySnippetAudio, destroySpeedAudio, stopWebAudioPlayback]);

  // Auto-reload active tab when the 12-hour MSK reset boundary passes
  useEffect(() => {
    const checkReset = (tabKey: GameTabId, nextReset: string | null | undefined, cycleId: string | undefined, loading: boolean, reload: () => void) => {
      if (activeTab !== tabKey || loading || !nextReset || !cycleId) return;
      const targetMs = Date.parse(nextReset);
      if (Number.isNaN(targetMs)) return;
      if (nowMs >= targetMs + 1200 && autoReloadedCycleRef.current[tabKey] !== cycleId) {
        autoReloadedCycleRef.current[tabKey] = cycleId;
        reload();
      }
    };
    checkReset('guess', guessRound?.next_reset_at, guessRound?.challenge_date, guessLoading, loadGuessRound);
    checkReset('quiz', quizNextResetAt, quizChallengeDate, quizLoading, loadDailyQuiz);
    checkReset('lyrics', lyricsRound?.next_reset_at, lyricsRound?.challenge_date, lyricsLoading, loadLyricsRound);
    checkReset('reverse', reverseRound?.next_reset_at, reverseRound?.challenge_date, reverseLoading, loadReverseRound);
    checkReset('speed', speedRound?.next_reset_at, speedRound?.challenge_date, speedLoading, loadSpeedRound);
  }, [
    activeTab,
    nowMs,
    guessRound,
    guessLoading,
    loadGuessRound,
    quizNextResetAt,
    quizChallengeDate,
    quizLoading,
    loadDailyQuiz,
    lyricsRound,
    lyricsLoading,
    loadLyricsRound,
    reverseRound,
    reverseLoading,
    loadReverseRound,
    speedRound,
    speedLoading,
    loadSpeedRound,
  ]);

  // -------------------------------------------------------------------------
  // AUDIO PLAYBACK HANDLERS
  // -------------------------------------------------------------------------
  const computeEffectiveSnippetBounds = (audio: HTMLAudioElement, round: DailyTrackRound) => {
    const realDur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    const requestedDur = Math.min(5, Math.max(1, Number(round.snippet_duration) || 5));
    if (realDur <= 0) {
      return { start: Math.max(0, Number(round.snippet_start) || 0), duration: requestedDur };
    }
    const effectiveDur = Math.min(5, Math.min(requestedDur, realDur));
    if (realDur <= effectiveDur) return { start: 0, duration: realDur };
    const requestedStart = Math.max(0, Number(round.snippet_start) || 0);
    if (requestedStart + effectiveDur <= realDur) {
      return { start: requestedStart, duration: effectiveDur };
    }
    const ratio = Number.isFinite(Number(round.snippet_start_ratio))
      ? Math.max(0, Math.min(0.999999, Number(round.snippet_start_ratio)))
      : 0;
    const clampedStart = Math.max(0, Math.min(realDur - effectiveDur, Math.floor(ratio * (realDur - effectiveDur))));
    return { start: clampedStart, duration: effectiveDur };
  };

  const toggleSnippetAudio = () => {
    if (!guessRound || guessAudioLoading) return;
    setGuessError(null);
    if (isSnippetPlaying) {
      stopSnippetPlayback(true);
      return;
    }

    // Pause official archive player & clear Media Session so mini-game snippets never appear in lock screen controls
    try {
      window.dispatchEvent(new CustomEvent('aod-minigame-audio-start'));
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = 'none';
      }
    } catch {}

    let audio = snippetAudioRef.current;
    const rawTarget = guessRound.audio_url;
    const currentRaw = audio?.getAttribute('data-raw-url');
    if (!audio || currentRaw !== rawTarget) {
      destroySnippetAudio();
      audio = new Audio(resolvePreferredMediaUrl(rawTarget));
      audio.preload = 'auto';
      (audio as unknown as { playsInline?: boolean }).playsInline = true;
      audio.setAttribute('playsinline', '');
      audio.setAttribute('data-raw-url', rawTarget);
      snippetProxyCleanupRef.current = attachAudioProxyFallback(audio, rawTarget, {
        stallTimeoutMs: 3500,
        shouldResumeOnSwitch: () => snippetWantPlayRef.current,
        onFatalError: () => {
          stopSnippetPlayback(false);
          setGuessError('Ошибка воспроизведения аудиофайла.');
        },
      });
      snippetAudioRef.current = audio;
    }

    const enforceBounds = () => {
      if (!audio) return;
      const { start, duration } = snippetBoundsRef.current;
      const end = start + duration;
      const elapsed = audio.currentTime - start;
      if (audio.currentTime >= end - 0.04) {
        stopSnippetPlayback(true);
        return;
      }
      setSnippetElapsed(Math.max(0, Math.min(duration, elapsed)));
    };

    audio.onended = () => stopSnippetPlayback(true);
    audio.ontimeupdate = enforceBounds;
    audio.onwaiting = () => setGuessAudioLoading(true);
    audio.oncanplay = () => setGuessAudioLoading(false);
    audio.onplaying = () => setGuessAudioLoading(false);

    const startPlayback = () => {
      if (!audio) return;
      const bounds = computeEffectiveSnippetBounds(audio, guessRound);
      snippetBoundsRef.current = bounds;
      setSnippetEffectiveDuration(bounds.duration);
      try {
        audio.currentTime = bounds.start;
      } catch {}

      snippetWantPlayRef.current = true;
      audio
        .play()
        .then(() => {
          setGuessAudioLoading(false);
          setIsSnippetPlaying(true);
          setSnippetElapsed(0);
          if (snippetTimerRef.current !== null) window.clearInterval(snippetTimerRef.current);
          snippetTimerRef.current = window.setInterval(enforceBounds, 50);
        })
        .catch((e: any) => {
          if (e?.name === 'AbortError') return;
          if (e?.name === 'NotAllowedError') {
            stopSnippetPlayback(false);
            setGuessError('Браузер заблокировал воспроизведение. Нажмите ещё раз.');
          }
        });
    };

    snippetWantPlayRef.current = true;
    setGuessAudioLoading(true);
    if (audio.readyState >= 1) {
      startPlayback();
    } else {
      const onLoaded = () => {
        audio?.removeEventListener('loadedmetadata', onLoaded);
        if (snippetWantPlayRef.current) {
          startPlayback();
        }
      };
      audio.addEventListener('loadedmetadata', onLoaded);
      audio.load();
    }
  };

  // Reverse Track Web Audio handler (synchronously unlocks AudioContext inside tap & loads minimal Range chunks)
  const toggleReverseAudio = async () => {
    if (!reverseRound) return;
    setReverseError(null);
    if (reversePlaying) {
      stopWebAudioPlayback();
      return;
    }

    let ctx: AudioContext;
    let resumePromise: Promise<void>;
    try {
      const unlocked = unlockAudioContextWithResume();
      ctx = unlocked.ctx;
      resumePromise = unlocked.resumePromise;
    } catch (err: any) {
      setReverseError(err?.message || 'Web Audio API недоступен в этом браузере.');
      return;
    }

    abortReverseFetch();
    const controller = new AbortController();
    reverseAbortRef.current = controller;
    const reqId = ++reverseRequestIdRef.current;

    setReverseAudioDecoding(true);
    try {
      await resumePromise;
      if (controller.signal.aborted || reqId !== reverseRequestIdRef.current) return;

      const buffer = await fetchAndDecodeAudio(reverseRound.audio_url, ctx, {
        signal: controller.signal,
        snippetStart: reverseRound.snippet_start,
      });
      if (controller.signal.aborted || reqId !== reverseRequestIdRef.current) return;

      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      stopWebAudioPlayback();
      const handle = playReversedSnippet({
        ctx,
        buffer,
        snippetStart: reverseRound.snippet_start,
        snippetStartRatio: reverseRound.snippet_start_ratio,
        durationSeconds: 5,
        onProgress: (elapsed, total) => {
          setReverseElapsed(elapsed);
          setReverseDuration(total);
        },
        onEnded: () => {
          webAudioPlaybackRef.current = null;
          setReversePlaying(false);
          setReverseElapsed(0);
        },
      });
      webAudioPlaybackRef.current = handle;
      setReverseDuration(handle.durationSeconds);
      setReversePlaying(true);
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        return;
      }
      stopWebAudioPlayback();
      setReverseError(err?.message || 'Не удалось воспроизвести реверс-фрагмент.');
    } finally {
      if (reverseRequestIdRef.current === reqId) {
        reverseAbortRef.current = null;
        setReverseAudioDecoding(false);
      }
    }
  };

  // Speed Track 0.5x / 2.5x via native HTML5 <audio> Range streaming (zero 4.5MB limit issues & rock-solid on iOS Safari)
  const applySpeedAudioProperties = (audio: HTMLAudioElement, rate: 0.5 | 2.5) => {
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;
    const pitchTarget = audio as unknown as {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
      mozPreservesPitch?: boolean;
    };
    if ('preservesPitch' in pitchTarget) pitchTarget.preservesPitch = false;
    if ('webkitPreservesPitch' in pitchTarget) pitchTarget.webkitPreservesPitch = false;
    if ('mozPreservesPitch' in pitchTarget) pitchTarget.mozPreservesPitch = false;
  };

  const computeEffectiveSpeedBounds = (
    audio: HTMLAudioElement,
    round: DailyTrackRound,
    rate: 0.5 | 2.5
  ) => {
    const targetListenDur = Math.min(5, Math.max(1, Number(round.snippet_duration) || 5));
    const neededSourceSec = targetListenDur * rate;
    const realDur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;

    if (realDur <= 0) {
      return {
        start: Math.max(0, Number(round.snippet_start) || 0),
        sourceDur: neededSourceSec,
        listenDur: targetListenDur,
        rate,
      };
    }

    const actualSourceSec = Math.min(realDur, neededSourceSec);
    const actualListenDur = Math.max(0.5, actualSourceSec / rate);
    let start = Math.max(0, Number(round.snippet_start) || 0);
    if (start + actualSourceSec > realDur) {
      const maxStart = Math.max(0, realDur - actualSourceSec);
      const ratio = Number.isFinite(Number(round.snippet_start_ratio))
        ? Math.max(0, Math.min(0.999999, Number(round.snippet_start_ratio)))
        : 0.25;
      start = Math.max(0, Math.min(maxStart, Math.floor(maxStart * ratio)));
    }
    return { start, sourceDur: actualSourceSec, listenDur: actualListenDur, rate };
  };

  const toggleSpeedAudio = () => {
    if (!speedRound || speedAudioDecoding) return;
    setSpeedError(null);
    if (speedPlaying) {
      stopSpeedPlayback(true);
      return;
    }

    const rate: 0.5 | 2.5 = speedRound.speed_mode === 2.5 ? 2.5 : 0.5;
    let audio = speedAudioRef.current;
    const rawTarget = speedRound.audio_url;
    const currentRaw = audio?.getAttribute('data-raw-url');
    if (!audio || currentRaw !== rawTarget) {
      destroySpeedAudio();
      audio = new Audio(resolvePreferredMediaUrl(rawTarget));
      audio.preload = 'auto';
      (audio as unknown as { playsInline?: boolean }).playsInline = true;
      audio.setAttribute('playsinline', '');
      audio.setAttribute('data-raw-url', rawTarget);
      speedProxyCleanupRef.current = attachAudioProxyFallback(audio, rawTarget, {
        stallTimeoutMs: 3500,
        shouldResumeOnSwitch: () => speedWantPlayRef.current,
        onSwitchedToProxy: () => applySpeedAudioProperties(audio!, rate),
        onFatalError: () => {
          stopSpeedPlayback(false);
          setSpeedError('Не удалось загрузить или воспроизвести аудиофайл.');
        },
      });
      speedAudioRef.current = audio;
    }

    const enforceSpeedBounds = () => {
      if (!audio) return;
      const { start, sourceDur, listenDur, rate: activeRate } = speedBoundsRef.current;
      const end = start + sourceDur;
      const mediaElapsed = Math.max(0, (audio.currentTime - start) / activeRate);
      if (audio.currentTime >= end - 0.04 || mediaElapsed >= listenDur - 0.04) {
        stopSpeedPlayback(true);
        return;
      }
      setSpeedElapsed(Math.min(listenDur, mediaElapsed));
    };

    const syncBoundsAndSeek = () => {
      if (!audio) return;
      const bounds = computeEffectiveSpeedBounds(audio, speedRound, rate);
      speedBoundsRef.current = bounds;
      setSpeedDuration(bounds.listenDur);
      applySpeedAudioProperties(audio, rate);
      if (audio.readyState >= 1 && Math.abs(audio.currentTime - bounds.start) > 0.25) {
        try {
          audio.currentTime = bounds.start;
        } catch {}
      }
    };

    audio.onloadedmetadata = syncBoundsAndSeek;
    audio.onwaiting = () => setSpeedAudioDecoding(true);
    audio.oncanplay = () => setSpeedAudioDecoding(false);
    audio.onplaying = () => {
      if (!audio) return;
      applySpeedAudioProperties(audio, rate);
      setSpeedAudioDecoding(false);
    };
    audio.ontimeupdate = enforceSpeedBounds;
    audio.onended = () => stopSpeedPlayback(true);

    syncBoundsAndSeek();
    speedWantPlayRef.current = true;
    setSpeedAudioDecoding(true);

    // Call play() synchronously inside click gesture so iOS Safari unlocks HTML5 Audio immediately
    audio
      .play()
      .then(() => {
        if (!audio) return;
        syncBoundsAndSeek();
        setSpeedAudioDecoding(false);
        setSpeedPlaying(true);
        setSpeedElapsed(0);
        if (speedTimerRef.current !== null) window.clearInterval(speedTimerRef.current);
        speedTimerRef.current = window.setInterval(enforceSpeedBounds, 50);
      })
      .catch((e: any) => {
        if (e?.name === 'AbortError') return;
        if (e?.name === 'NotAllowedError') {
          stopSpeedPlayback(false);
          setSpeedError('Браузер заблокировал воспроизведение. Нажмите ещё раз.');
        }
      });
  };

  // -------------------------------------------------------------------------
  // SUBMIT / VERIFY HANDLERS
  // -------------------------------------------------------------------------
  const handleVerifyGuess = async (selectedId: string) => {
    if (!guessRound || guessCompleted || guessResult || guessSubmitting) return;
    setGuessSubmitting(true);
    setGuessError(null);
    setSelectedGuessOption(selectedId);
    stopSnippetPlayback(true);
    const elapsedSeconds = Math.max(1, Math.round((Date.now() - guessStartTime) / 1000));

    try {
      const res = await authFetch('/api/games/guess-track/verify', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          round_token: guessRound.round_token,
          challenge_date: guessRound.challenge_date,
          selected_track_id: selectedId,
          time_spent: elapsedSeconds,
        }),
      });
      const data = await safeJson<any>(res, null);
      if (res.status === 409 && data?.code === 'DAILY_ROLLOVER') {
        setGuessError(data.error || 'Начался новый 12-часовой раунд (МСК) — загружаем новый трек!');
        await loadGuessRound();
        return;
      }
      if (res.ok && data) {
        const resultObj: GuessResultState = {
          correct: Boolean(data.correct),
          correct_track_id: data.correct_track_id,
          selected_track_id: selectedId,
          score: data.score,
          base_xp: data.base_xp,
          streak_bonus_percent: data.streak_bonus_percent,
          xp_earned: Number(data.xp_earned) || 0,
          track: data.track,
        };
        setGuessResult(resultObj);
        setGuessCompleted(true);
        const cycleKey = data.challenge_date || guessRound.challenge_date || getMoscow12hCycle().cycleId;
        writeGameDoneCache(user?.id || 'guest', 'guess-track', cycleKey, {
          selected: selectedId,
          correct: resultObj.correct,
          xp_earned: resultObj.xp_earned,
          score: Number(resultObj.score) || 0,
          track_title: resultObj.track?.title || undefined,
          streak_bonus_percent: resultObj.streak_bonus_percent,
          result: resultObj,
        });
        setCacheRev((v) => v + 1);
        if (!user && guessRound.challenge_date) {
          saveGuestAttempt(GUEST_STORAGE_KEYS.guess, guessRound.challenge_date, selectedId, resultObj);
        }
        if (data.correct) confetti({ particleCount: 35, spread: 55, origin: { y: 0.7 } });
        if (data.newly_unlocked_achievements?.length > 0) dispatchAchievementUnlocked(data.newly_unlocked_achievements);
        if (user) await refresh();
      } else {
        setSelectedGuessOption(null);
        setGuessError(data?.error || 'Не удалось проверить ответ.');
        if (res.status === 409 || data?.alreadyPlayed || data?.already_completed) {
          setGuessCompleted(true);
          const cycleKey = guessRound.challenge_date || getMoscow12hCycle().cycleId;
          if (!readGameDoneCache(user?.id || 'guest', 'guess-track', cycleKey)) {
            writeGameDoneCache(user?.id || 'guest', 'guess-track', cycleKey, {});
            setCacheRev((v) => v + 1);
          }
          await loadGuessRound();
        }
      }
    } catch (e: any) {
      setSelectedGuessOption(null);
      setGuessError(e?.message || 'Ошибка соединения');
    } finally {
      setGuessSubmitting(false);
    }
  };

  const handleSubmitQuiz = async () => {
    if (quizSubmitting || quizSubmitted || alreadyCompletedDaily || Object.keys(quizAnswers).length < quizQuestions.length) return;
    setQuizSubmitting(true);
    setQuizError(null);
    const elapsedSeconds = Math.max(1, Math.round((Date.now() - quizStartTime) / 1000));
    try {
      const res = await authFetch('/api/games/quiz/submit', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          answers: quizAnswers,
          time_spent_seconds: elapsedSeconds,
          challenge_date: quizChallengeDate,
        }),
      });
      const data = await safeJson<any>(res, null);
      if (res.status === 409 && data?.code === 'DAILY_ROLLOVER') {
        setQuizError(data.error || 'Начался новый раунд (МСК) — загружаем свежую викторину!');
        await loadDailyQuiz();
        return;
      }
      if (res.ok && data) {
        setQuizResult(data);
        setQuizSubmitted(true);
        setAlreadyCompletedDaily(true);
        const cycleKey = data.challenge_date || quizChallengeDate || getMoscow12hCycle().cycleId;
        writeGameDoneCache(user?.id || 'guest', 'daily-quiz', cycleKey, {
          score: Number(data.base_score) || 0,
          xp_earned: Number(data.total_xp) || 0,
          correct_count: Number(data.correct_count) || 0,
          total: Number(data.total) || quizQuestions.length,
        });
        setCacheRev((v) => v + 1);
        if (!user && quizChallengeDate) {
          saveGuestAttempt(GUEST_STORAGE_KEYS.quiz, quizChallengeDate, 'submitted', {
            score: Number(data.base_score) || Number(data.correct_count) || 0,
            total_xp: Number(data.total_xp) || 0,
            correct_count: Number(data.correct_count) || 0,
            total: Number(data.total) || quizQuestions.length,
          });
        }
        if (data.correct_count === data.total) confetti({ particleCount: 60, spread: 70, origin: { y: 0.6 } });
        if (data.newly_unlocked_achievements?.length > 0) dispatchAchievementUnlocked(data.newly_unlocked_achievements);
        if (user) await refresh();
      } else {
        setQuizError(data?.error || 'Не удалось отправить ответы.');
        if (res.status === 409 || data?.alreadyPlayed || data?.already_completed) {
          setAlreadyCompletedDaily(true);
          const cycleKey = quizChallengeDate || getMoscow12hCycle().cycleId;
          if (!readGameDoneCache(user?.id || 'guest', 'daily-quiz', cycleKey)) {
            writeGameDoneCache(user?.id || 'guest', 'daily-quiz', cycleKey, {});
            setCacheRev((v) => v + 1);
          }
          await loadDailyQuiz();
        }
      }
    } catch (e: any) {
      setQuizError(e?.message || 'Ошибка соединения');
    } finally {
      setQuizSubmitting(false);
    }
  };

  const handleVerifyLyrics = async (optionId: string) => {
    if (!lyricsRound || lyricsCompleted || lyricsResult || lyricsSubmitting) return;
    setLyricsSubmitting(true);
    setLyricsError(null);
    setSelectedLyricOption(optionId);

    try {
      const res = await authFetch('/api/games/guess-lyrics/verify', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challenge_date: lyricsRound.challenge_date,
          selected_option_id: optionId,
        }),
      });
      const data = await safeJson<any>(res, null);
      if (res.status === 409 && data?.code === 'DAILY_ROLLOVER') {
        setLyricsError(data.error || 'Начался новый раунд (МСК) — загружаем новую строчку!');
        await loadLyricsRound();
        return;
      }
      if (res.ok && data) {
        const resObj: LyricsResultState = {
          correct: Boolean(data.correct),
          selected_option_id: optionId,
          correct_option_id: data.correct_option_id,
          correct_line: data.correct_line,
          score: data.score,
          base_xp: data.base_xp,
          streak_bonus_percent: data.streak_bonus_percent,
          xp_earned: Number(data.xp_earned) || 0,
          track: data.track,
        };
        setLyricsResult(resObj);
        setLyricsCompleted(true);
        const cycleKey = data.challenge_date || lyricsRound.challenge_date || getMoscow12hCycle().cycleId;
        writeGameDoneCache(user?.id || 'guest', 'guess-lyrics', cycleKey, {
          selected: optionId,
          correct: resObj.correct,
          xp_earned: resObj.xp_earned,
          track_title: resObj.track?.title || undefined,
          correct_line: resObj.correct_line || undefined,
          streak_bonus_percent: resObj.streak_bonus_percent,
          result: resObj,
        });
        setCacheRev((v) => v + 1);
        if (!user && lyricsRound.challenge_date) {
          saveGuestAttempt(GUEST_STORAGE_KEYS.lyrics, lyricsRound.challenge_date, optionId, resObj);
        }
        if (data.correct) confetti({ particleCount: 35, spread: 55, origin: { y: 0.7 } });
        if (data.newly_unlocked_achievements?.length > 0) dispatchAchievementUnlocked(data.newly_unlocked_achievements);
        if (user) await refresh();
      } else {
        setSelectedLyricOption(null);
        setLyricsError(data?.error || 'Не удалось проверить ответ.');
        if (res.status === 409 || data?.alreadyPlayed || data?.already_completed) {
          setLyricsCompleted(true);
          const cycleKey = lyricsRound.challenge_date || getMoscow12hCycle().cycleId;
          if (!readGameDoneCache(user?.id || 'guest', 'guess-lyrics', cycleKey)) {
            writeGameDoneCache(user?.id || 'guest', 'guess-lyrics', cycleKey, {});
            setCacheRev((v) => v + 1);
          }
          await loadLyricsRound();
        }
      }
    } catch (e: any) {
      setSelectedLyricOption(null);
      setLyricsError(e?.message || 'Ошибка соединения');
    } finally {
      setLyricsSubmitting(false);
    }
  };

  const handleVerifyReverse = async (selectedId: string) => {
    if (!reverseRound || reverseCompleted || reverseResult || reverseSubmitting) return;
    setReverseSubmitting(true);
    setReverseError(null);
    setSelectedReverseOption(selectedId);
    stopWebAudioPlayback();

    try {
      const res = await authFetch('/api/games/reverse-track/verify', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challenge_date: reverseRound.challenge_date,
          selected_track_id: selectedId,
        }),
      });
      const data = await safeJson<any>(res, null);
      if (res.status === 409 && data?.code === 'DAILY_ROLLOVER') {
        setReverseError(data.error || 'Начался новый раунд (МСК) — загружаем свежий трек!');
        await loadReverseRound();
        return;
      }
      if (res.ok && data) {
        const resObj: GuessResultState = {
          correct: Boolean(data.correct),
          correct_track_id: data.correct_track_id,
          selected_track_id: selectedId,
          score: data.score,
          base_xp: data.base_xp,
          streak_bonus_percent: data.streak_bonus_percent,
          xp_earned: Number(data.xp_earned) || 0,
          track: data.track,
        };
        setReverseResult(resObj);
        setReverseCompleted(true);
        const cycleKey = data.challenge_date || reverseRound.challenge_date || getMoscow12hCycle().cycleId;
        writeGameDoneCache(user?.id || 'guest', 'reverse-track', cycleKey, {
          selected: selectedId,
          correct: resObj.correct,
          xp_earned: resObj.xp_earned,
          track_title: resObj.track?.title || undefined,
          streak_bonus_percent: resObj.streak_bonus_percent,
          result: resObj,
        });
        setCacheRev((v) => v + 1);
        if (!user && reverseRound.challenge_date) {
          saveGuestAttempt(GUEST_STORAGE_KEYS.reverse, reverseRound.challenge_date, selectedId, resObj);
        }
        if (data.correct) confetti({ particleCount: 40, spread: 60, origin: { y: 0.7 } });
        if (data.newly_unlocked_achievements?.length > 0) dispatchAchievementUnlocked(data.newly_unlocked_achievements);
        if (user) await refresh();
      } else {
        setSelectedReverseOption(null);
        setReverseError(data?.error || 'Не удалось проверить ответ.');
        if (res.status === 409 || data?.alreadyPlayed || data?.already_completed) {
          setReverseCompleted(true);
          const cycleKey = reverseRound.challenge_date || getMoscow12hCycle().cycleId;
          if (!readGameDoneCache(user?.id || 'guest', 'reverse-track', cycleKey)) {
            writeGameDoneCache(user?.id || 'guest', 'reverse-track', cycleKey, {});
            setCacheRev((v) => v + 1);
          }
          await loadReverseRound();
        }
      }
    } catch (e: any) {
      setSelectedReverseOption(null);
      setReverseError(e?.message || 'Ошибка соединения');
    } finally {
      setReverseSubmitting(false);
    }
  };

  const handleVerifySpeed = async (selectedId: string) => {
    if (!speedRound || speedCompleted || speedResult || speedSubmitting) return;
    setSpeedSubmitting(true);
    setSpeedError(null);
    setSelectedSpeedOption(selectedId);
    stopSpeedPlayback(true);

    try {
      const res = await authFetch('/api/games/speed-track/verify', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challenge_date: speedRound.challenge_date,
          selected_track_id: selectedId,
        }),
      });
      const data = await safeJson<any>(res, null);
      if (res.status === 409 && data?.code === 'DAILY_ROLLOVER') {
        setSpeedError(data.error || 'Начался новый раунд (МСК) — загружаем свежий трек!');
        await loadSpeedRound();
        return;
      }
      if (res.ok && data) {
        const resObj: GuessResultState = {
          correct: Boolean(data.correct),
          correct_track_id: data.correct_track_id,
          selected_track_id: selectedId,
          score: data.score,
          base_xp: data.base_xp,
          streak_bonus_percent: data.streak_bonus_percent,
          xp_earned: Number(data.xp_earned) || 0,
          speed_mode: data.speed_mode || speedRound.speed_mode,
          track: data.track,
        };
        setSpeedResult(resObj);
        setSpeedCompleted(true);
        const cycleKey = data.challenge_date || speedRound.challenge_date || getMoscow12hCycle().cycleId;
        writeGameDoneCache(user?.id || 'guest', 'speed-track', cycleKey, {
          selected: selectedId,
          correct: resObj.correct,
          xp_earned: resObj.xp_earned,
          speed_mode: resObj.speed_mode,
          track_title: resObj.track?.title || undefined,
          streak_bonus_percent: resObj.streak_bonus_percent,
          result: resObj,
        });
        setCacheRev((v) => v + 1);
        if (!user && speedRound.challenge_date) {
          saveGuestAttempt(GUEST_STORAGE_KEYS.speed, speedRound.challenge_date, selectedId, resObj);
        }
        if (data.correct) confetti({ particleCount: 40, spread: 60, origin: { y: 0.7 } });
        if (data.newly_unlocked_achievements?.length > 0) dispatchAchievementUnlocked(data.newly_unlocked_achievements);
        if (user) await refresh();
      } else {
        setSelectedSpeedOption(null);
        setSpeedError(data?.error || 'Не удалось проверить ответ.');
        if (res.status === 409 || data?.alreadyPlayed || data?.already_completed) {
          setSpeedCompleted(true);
          const cycleKey = speedRound.challenge_date || getMoscow12hCycle().cycleId;
          if (!readGameDoneCache(user?.id || 'guest', 'speed-track', cycleKey)) {
            writeGameDoneCache(user?.id || 'guest', 'speed-track', cycleKey, {});
            setCacheRev((v) => v + 1);
          }
          await loadSpeedRound();
        }
      }
    } catch (e: any) {
      setSelectedSpeedOption(null);
      setSpeedError(e?.message || 'Ошибка соединения');
    } finally {
      setSpeedSubmitting(false);
    }
  };

  const snippetPercent =
    snippetEffectiveDuration > 0
      ? Math.min(100, Math.max(0, (snippetElapsed / snippetEffectiveDuration) * 100))
      : 0;
  const reversePercent =
    reverseDuration > 0 ? Math.min(100, Math.max(0, (reverseElapsed / reverseDuration) * 100)) : 0;
  const speedPercent =
    speedDuration > 0 ? Math.min(100, Math.max(0, (speedElapsed / speedDuration) * 100)) : 0;

  const activeCycleInfo = getMoscow12hCycle(nowMs);
  const effectiveUiUserId = user?.id || (authLoading && getStoredToken() ? readCachedAuthUserId() : 'guest');

  const guessCachedDone = effectiveUiUserId
    ? readGameDoneCache(effectiveUiUserId, 'guess-track', guessRound?.challenge_date || activeCycleInfo.cycleId)
    : null;
  const quizCachedDone = effectiveUiUserId
    ? readGameDoneCache(effectiveUiUserId, 'daily-quiz', quizChallengeDate || activeCycleInfo.cycleId)
    : null;
  const lyricsCachedDone = effectiveUiUserId
    ? readGameDoneCache(effectiveUiUserId, 'guess-lyrics', lyricsRound?.challenge_date || activeCycleInfo.cycleId)
    : null;
  const reverseCachedDone = effectiveUiUserId
    ? readGameDoneCache(effectiveUiUserId, 'reverse-track', reverseRound?.challenge_date || activeCycleInfo.cycleId)
    : null;
  const speedCachedDone = effectiveUiUserId
    ? readGameDoneCache(effectiveUiUserId, 'speed-track', speedRound?.challenge_date || activeCycleInfo.cycleId)
    : null;

  const guessCountdown = formatCountdown(guessRound?.next_reset_at || activeCycleInfo.nextResetAt, nowMs);
  const quizCountdown = formatCountdown(quizNextResetAt || activeCycleInfo.nextResetAt, nowMs);
  const lyricsCountdown = formatCountdown(lyricsRound?.next_reset_at || activeCycleInfo.nextResetAt, nowMs);
  const reverseCountdown = formatCountdown(reverseRound?.next_reset_at || activeCycleInfo.nextResetAt, nowMs);
  const speedCountdown = formatCountdown(speedRound?.next_reset_at || activeCycleInfo.nextResetAt, nowMs);

  const tabs: Array<{ id: GameTabId; label: string; icon: React.ReactNode; done?: boolean }> = [
    { id: 'guess', label: 'Угадай трек', icon: <Music className="w-4 h-4" />, done: Boolean(guessCompleted || guessResult || guessCachedDone) },
    { id: 'quiz', label: 'Викторина', icon: <HelpCircle className="w-4 h-4" />, done: Boolean(alreadyCompletedDaily || quizSubmitted || quizCachedDone) },
    { id: 'lyrics', label: 'Строчки', icon: <Quote className="w-4 h-4" />, done: Boolean(lyricsCompleted || lyricsResult || lyricsCachedDone) },
    { id: 'reverse', label: 'Реверс', icon: <RotateCcw className="w-4 h-4" />, done: Boolean(reverseCompleted || reverseResult || reverseCachedDone) },
    { id: 'speed', label: '0.5x / 2.5x', icon: <Gauge className="w-4 h-4" />, done: Boolean(speedCompleted || speedResult || speedCachedDone) },
    { id: 'leaderboard', label: 'Лидеры', icon: <Trophy className="w-4 h-4" /> },
  ];

  const renderScheduleBar = (title: string, cycleId?: string | null, countdown?: string) => (
    <div className="bg-[#131318] border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] px-4 py-3 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-2 text-[#C8CDD5] font-medium">
        <Calendar className="w-3.5 h-3.5 text-[#949BA6] shrink-0" />
        <span>{title} · 00:00 / 12:00 МСК</span>
      </div>
      <div className="flex items-center gap-2 text-xs text-[#949BA6]">
        <span>{formatMskCycleLabel(cycleId || activeCycleInfo.cycleId)}</span>
        <span className="opacity-35">·</span>
        <span className="inline-flex items-center gap-1.5 text-[#F1F3F6] font-mono tabular-nums font-semibold">
          <Clock className="w-3.5 h-3.5 text-[#D94B54]" />
          {countdown || '--:--:--'}
        </span>
      </div>
    </div>
  );

  const renderGameSkeleton = (label: string, rows: number = 4) => (
    <div className="space-y-6 py-4 animate-pulse" aria-busy="true" aria-label={label}>
      <div className="mx-auto w-[72px] h-[72px] rounded-full bg-[#1B1B22] border border-white/[0.1]" />
      <div className="mx-auto h-2 w-44 rounded bg-[#1B1B22]" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-[54px] rounded-xl bg-[#18181F] border border-white/[0.08]" />
        ))}
      </div>
      <div className="text-xs text-[#949BA6] text-center">{label}</div>
    </div>
  );

  const renderInstantLockedCard = (
    cached: CachedGameDoneRecord,
    countdown: string,
    nextTab: GameTabId,
    nextLabel: string
  ) => {
    const isQuiz = cached.gameId === 'daily-quiz';
    const hasVerdict = typeof cached.correct === 'boolean';
    const xpText =
      typeof cached.xp_earned === 'number'
        ? cached.xp_earned > 0
          ? `+${cached.xp_earned} XP`
          : '0 XP'
        : null;

    return (
      <div className="py-6 px-4 sm:px-6 rounded-xl aod-liquid-glass-card space-y-4 text-center animate-fadeIn">
        <div className="w-12 h-12 rounded-full bg-white/[0.06] border border-white/[0.16] flex items-center justify-center mx-auto">
          {hasVerdict && !cached.correct ? (
            <XCircle className="w-5 h-5 text-[#A8242C]" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-[#E6E8EE]" />
          )}
        </div>
        <div className="space-y-1.5">
          <div className="aod-serif-heading font-semibold text-base sm:text-lg text-[#E6E8EE]">
            Раунд этого цикла уже пройден
          </div>
          {isQuiz ? (
            <div className="text-sm text-[#B4B9C4] flex flex-wrap items-center justify-center gap-2.5 pt-1 tabular-nums">
              {typeof cached.correct_count === 'number' && cached.total ? (
                <span>
                  Верно: <strong className="text-[#E6E8EE]">{cached.correct_count}/{cached.total}</strong>
                </span>
              ) : cached.score ? (
                <span>
                  Счёт: <strong className="text-[#E6E8EE]">{cached.score}</strong>
                </span>
              ) : (
                <span>Попытка использована</span>
              )}
              {xpText && <strong className="text-[#E6E8EE]">{xpText}</strong>}
            </div>
          ) : hasVerdict ? (
            <div className="text-sm flex flex-wrap items-center justify-center gap-2.5 pt-1 tabular-nums">
              <span className={cached.correct ? 'text-[#E6E8EE] font-semibold' : 'text-[#B4B9C4] font-semibold'}>
                {cached.correct ? 'Угадано верно' : 'Не угадано'}
              </span>
              {xpText && <span className="text-[#B4B9C4]">{xpText}</span>}
            </div>
          ) : (
            <div className="text-sm text-[#B4B9C4] pt-1">Попытка использована</div>
          )}
          {cached.track_title && (
            <div className="text-xs text-[#949BA6] pt-1">
              Трек раунда: <span className="text-[#F1F3F6] font-semibold">{cached.track_title}</span>
            </div>
          )}
        </div>
        <div className="text-xs text-[#949BA6] tabular-nums">
          Следующий раунд через <span className="text-[#F1F3F6] font-mono font-medium">{countdown}</span> (00:00 / 12:00 МСК)
        </div>
        <div className="pt-2 flex justify-center">
          <button
            type="button"
            onClick={() => setActiveTab(nextTab)}
            className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] rounded-xl bg-[#8B1E24] hover:bg-[#A8242C] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
          >
            <span>{nextLabel}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  const closeShop = useCallback(() => setIsShopOpen(false), []);
  const closeShareModal = useCallback(() => setShareContext(null), []);

  const userLevel = user ? getEffectiveUserLevel(user) : 1;
  const quizAnsweredCount = Object.keys(quizAnswers).length;
  const quizProgressPercent =
    quizQuestions.length > 0 ? Math.round((quizAnsweredCount / quizQuestions.length) * 100) : 0;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-6 space-y-6 sm:space-y-8 animate-fadeIn">
      <ShopModal isOpen={isShopOpen} onClose={closeShop} />
      <ShareCardModal
        isOpen={shareContext !== null}
        context={shareContext}
        onClose={closeShareModal}
      />

      {/* Editorial Header + Compact User Status */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-5 pb-6 border-b border-[rgba(228,231,236,0.06)]">
        <div className="space-y-2">
          <span className="block text-[11px] uppercase tracking-[0.22em] font-medium text-[#A8242C]">
            12-часовые испытания · МСК
          </span>
          <h1 className="aod-serif-heading text-2xl sm:text-4xl text-[#E6E8EE] font-normal leading-[1.14]">
            {t('gamesTitle')}
          </h1>
          <p className="text-sm text-[#A8AEBA] max-w-xl leading-relaxed">
            {t('gamesSubtitle')}
          </p>
        </div>

        {user ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 aod-liquid-glass-card rounded-xl px-4 py-3 text-xs tabular-nums">
            <div
              className="flex flex-col"
              title="Доступный баланс XP для магазина (уровень и рейтинг считаются по общему XP)"
            >
              <span className="text-[11px] text-[#6E7480]">Баланс</span>
              <span className="text-sm font-medium text-[#E6E8EE]">
                {user.xp} XP
                {typeof user.total_xp === 'number' && user.total_xp > user.xp && (
                  <span className="ml-1.5 text-[11px] font-normal text-[#6E7480]">
                    / {user.total_xp}
                  </span>
                )}
              </span>
            </div>

            <span className="h-7 w-px bg-[rgba(228,231,236,0.08)]" />

            <div className="flex flex-col">
              <span className="text-[11px] text-[#6E7480]">Уровень</span>
              <span className="text-sm font-medium text-[#E6E8EE]">Ур. {userLevel}</span>
            </div>

            <span className="h-7 w-px bg-[rgba(228,231,236,0.08)]" />

            <div
              className="flex flex-col"
              title="Серия дней по МСК: +5% к XP за каждый день (до +50%)"
            >
              <span className="text-[11px] text-[#6E7480]">Серия</span>
              <span className="text-sm font-medium text-[#E6E8EE] inline-flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 text-[#A8242C]" />
                {user.daily_streak || 0} дн.
                {getStreakBonusPercent(user.daily_streak || 0) > 0 && (
                  <span className="text-[11px] font-medium text-[#E6E8EE] px-1.5 py-0.2 rounded bg-white/[0.05] border border-[rgba(228,231,236,0.1)]">
                    +{getStreakBonusPercent(user.daily_streak || 0)}%
                  </span>
                )}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setIsShopOpen(true)}
              className="ml-auto sm:ml-1 inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-lg aod-glass-btn hover:border-[#8B1E24] text-xs font-medium text-[#E6E8EE] transition-colors cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-[#A8242C]" />
              <span>{t('shopTitle')}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => openAuth('register')}
            className="self-start md:self-auto inline-flex items-center justify-center px-5 min-h-[42px] rounded-xl aod-glass-btn text-xs font-medium text-[#E6E8EE] transition-colors cursor-pointer"
          >
            {t('signInToSaveScore')}
          </button>
        )}
      </header>

      {/* Single-Row Matte Mode Switcher */}
      <nav
        aria-label="Режимы игр"
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar p-1.5 rounded-2xl aod-liquid-glass"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative shrink-0 inline-flex items-center gap-2 px-4 min-h-[40px] rounded-xl text-xs sm:text-[13px] font-medium transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-[#7A141A] text-[#E6E8EE] border border-[#8B1E24]/60'
                  : 'text-[#A8AEBA] hover:text-[#E6E8EE] hover:bg-white/[0.04] border border-transparent'
              }`}
            >
              <span className={isActive ? 'text-[#E6E8EE]' : 'opacity-80'}>{tab.icon}</span>
              <span>{tab.label}</span>
              {tab.done && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-[#E6E8EE]"
                  title="Пройдено в этом цикле"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* ===================================================================
          TAB 1: GUESS THE TRACK (5s, 12h MSK)
          =================================================================== */}
      {activeTab === 'guess' && (
        <div className="max-w-2xl mx-auto space-y-4">
          {renderScheduleBar('Обновление каждые 12ч', guessRound?.challenge_date, guessCountdown)}

          <div className="relative overflow-hidden aod-liquid-glass-card p-5 sm:p-8 rounded-2xl text-center space-y-6">
            <div className="relative space-y-1.5">
              <span className="text-[11px] uppercase tracking-[0.2em] font-medium text-[#A8242C]">
                Аудио-испытание · 5 сек
              </span>
              <h2 className="aod-serif-heading text-xl sm:text-2xl text-[#E6E8EE] font-normal">
                Угадай трек по фрагменту
              </h2>
            </div>

            {guessError && (
              <div className="relative p-4 rounded-xl bg-[#8B1E24]/15 border border-[#A8242C]/50 text-xs text-[#E8A5AD] space-y-3">
                <p>{guessError}</p>
                <button
                  type="button"
                  onClick={loadGuessRound}
                  className="px-4 min-h-[40px] bg-[#1B1B22] hover:bg-[#8B1E24] text-[#F1F3F6] rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                >
                  Повторить
                </button>
              </div>
            )}

            {guessCachedDone && !guessResult && (!guessRound || guessCompleted || guessLoading || authLoading) ? (
              renderInstantLockedCard(guessCachedDone, guessCountdown, 'lyrics', 'Угадай строчку')
            ) : guessLoading || authLoading ? (
              renderGameSkeleton('Загрузка аудиофрагмента...')
            ) : guessRound ? (
              <div className="relative space-y-6">
                <div className="flex flex-col items-center">
                  <button
                    type="button"
                    onClick={toggleSnippetAudio}
                    disabled={guessAudioLoading || guessCompleted || !!guessResult}
                    className="w-[72px] h-[72px] rounded-full bg-[#7A141A] hover:bg-[#8B1E24] border border-[#8B1E24]/60 text-[#E6E8EE] flex items-center justify-center transition-all cursor-pointer hover:scale-[1.03] disabled:opacity-50"
                    aria-label={isSnippetPlaying ? 'Пауза' : 'Слушать 5-секундный фрагмент'}
                  >
                    {guessAudioLoading ? (
                      <Loader2 className="w-6 h-6 animate-spin" />
                    ) : isSnippetPlaying ? (
                      <Pause className="w-6 h-6 fill-current" />
                    ) : (
                      <Play className="w-6 h-6 fill-current ml-0.5" />
                    )}
                  </button>

                  <div className="flex items-center gap-1 mt-5 h-6">
                    {[40, 75, 55, 90, 60, 85, 45, 95, 50, 70, 80, 65, 45].map((h, i) => (
                      <span
                        key={i}
                        className={`w-1 rounded-full bg-[#D94B54] transition-all duration-300 ${
                          isSnippetPlaying ? 'animate-pulse' : 'opacity-30'
                        }`}
                        style={{
                          height: isSnippetPlaying ? `${Math.max(14, h * 0.24)}px` : '4px',
                          animationDelay: `${i * 70}ms`,
                        }}
                      />
                    ))}
                  </div>

                  <div className="w-full max-w-xs mt-3 space-y-1.5">
                    <div className="h-1.5 w-full rounded-full bg-white/[0.1] overflow-hidden">
                      <div
                        className="h-full bg-[#A8242C] transition-all duration-75"
                        style={{ width: `${snippetPercent}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono text-[11px] text-[#949BA6] tabular-nums">
                      <span>{snippetElapsed.toFixed(1)}s</span>
                      <span className="font-sans">
                        {guessAudioLoading
                          ? 'Загрузка фрагмента...'
                          : isSnippetPlaying
                            ? 'Воспроизведение...'
                            : 'Фрагмент 5 сек'}
                      </span>
                      <span>{snippetEffectiveDuration.toFixed(1)}s</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  {guessRound.options.map((opt) => {
                    let btnStyle =
                      'bg-[#18181F] border-white/[0.11] text-[#F1F3F6] hover:border-white/[0.24] hover:bg-[#1F1F28]';
                    if (guessResult) {
                      if (opt.id === guessResult.correct_track_id) {
                        btnStyle = 'bg-white/[0.12] border-white/[0.4] text-[#E6E8EE] font-semibold shadow-[inset_0_1px_1px_rgba(255,255,255,0.16)]';
                      } else if (opt.id === selectedGuessOption) {
                        btnStyle = 'bg-[#8B1E24]/25 border-[#A8242C] text-[#E6E8EE]';
                      } else {
                        btnStyle = 'bg-white/[0.02] border-white/[0.06] text-[#6E7480] opacity-45';
                      }
                    }

                    return (
                      <button
                        type="button"
                        key={opt.id}
                        disabled={guessCompleted || !!guessResult || guessSubmitting}
                        onClick={() => handleVerifyGuess(opt.id)}
                        className={`px-4 py-3.5 min-h-[56px] rounded-xl border text-left transition-all cursor-pointer disabled:cursor-default ${btnStyle}`}
                      >
                        <span className="font-sans text-base font-semibold tracking-[-0.01em] leading-snug line-clamp-2 block">
                          {opt.title}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {!guessResult && guessCompleted && (
                  <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.11] space-y-1.5 animate-fadeIn text-center">
                    <div className="flex items-center justify-center gap-2 text-sm font-semibold text-[#E6E8EE]">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Раунд уже сыгран</span>
                    </div>
                    <div className="text-xs text-[#6E7480] tabular-nums">
                      Следующий раунд через {guessCountdown} (00:00 / 12:00 МСК)
                    </div>
                  </div>
                )}

                {guessResult && (
                  <div className="p-5 rounded-xl bg-white/[0.04] border border-white/[0.12] space-y-3.5 animate-fadeIn">
                    <div className="flex flex-wrap items-center justify-center gap-2 text-sm font-semibold tabular-nums">
                      {guessResult.correct ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-[#E6E8EE]" />
                          <span className="text-[#E6E8EE]">
                            Верно {user ? `+${guessResult.xp_earned} XP` : ''}
                          </span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 text-[#A8242C]" />
                          <span className="text-[#B4B9C4]">
                            Неверно {user ? `(+${guessResult.xp_earned} XP)` : ''}
                          </span>
                        </>
                      )}
                      {user && Number(guessResult.streak_bonus_percent || 0) > 0 && (
                        <span className="text-[11px] font-medium text-[#E6E8EE] border border-white/[0.2] bg-white/[0.08] px-2 py-0.5 rounded-md">
                          серия +{guessResult.streak_bonus_percent}%
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#949BA6] flex flex-wrap items-center justify-center gap-1.5">
                      <span>Трек раунда:</span>
                      <span className="font-sans text-base font-bold text-[#F1F3F6]">
                        {guessResult.track?.title}
                      </span>
                    </div>
                    {guessCompleted && (
                      <div className="text-xs text-[#949BA6] tabular-nums">
                        Следующий раунд через {guessCountdown} (00:00 / 12:00 МСК)
                      </div>
                    )}
                    {!user && (
                      <div>
                        <button
                          type="button"
                          onClick={() => openAuth('login')}
                          className="text-xs text-[#C8CDD5] hover:text-[#F1F3F6] underline cursor-pointer"
                        >
                          {t('signInToSaveScore')}
                        </button>
                      </div>
                    )}
                    <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setShareContext({
                            type: 'game',
                            gameTitle: 'Угадай трек',
                            resultPrimary: guessResult.correct ? 'Угадан' : 'Не угадан',
                            statusLine: guessResult.track?.title || undefined,
                            xpEarned: guessResult.xp_earned,
                            username: user?.nickname || null,
                            shareUrl: `${window.location.origin}/games`,
                          })
                        }
                        className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-xl bg-[#8B1E24] hover:bg-[#A8242C] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Поделиться</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('lyrics')}
                        className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] rounded-xl bg-[#1B1B22] hover:bg-[#23232C] border border-white/[0.14] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                      >
                        <span>Угадай строчку</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 2: DAILY QUIZ (12h MSK, quiz_enabled, difficulty badges)
          =================================================================== */}
      {activeTab === 'quiz' && (
        <div className="max-w-2xl mx-auto space-y-5">
          {renderScheduleBar('Обновление каждые 12ч', quizChallengeDate, quizCountdown)}

          {quizError && (
            <div className="p-4 rounded-xl bg-[#8B1E24]/15 border border-[#A8242C]/50 text-xs text-[#E8A5AD]">
              {quizError}
            </div>
          )}

          {quizDisabled ? (
            <div className="bg-[#131318] border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] rounded-2xl p-8 sm:p-10 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-[#1B1B22] border border-white/[0.14] flex items-center justify-center mx-auto text-[#D94B54]">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-sans font-bold tracking-[-0.02em] text-2xl text-[#F1F3F6]">
                  Викторина временно на паузе
                </h3>
                <p className="text-sm text-[#949BA6]">
                  {quizDisabledMessage || 'Зайдите позже, добавляются новые вопросы'}
                </p>
              </div>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('lyrics')}
                  className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl bg-[#8B1E24] hover:bg-[#A8242C] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                >
                  <span>Угадай строчку</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('reverse')}
                  className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl bg-[#1B1B22] hover:bg-[#23232C] border border-white/[0.14] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                >
                  <span>Задом наперёд</span>
                </button>
              </div>
            </div>
          ) : !quizResult && !alreadyCompletedDaily && quizCachedDone && (quizLoading || authLoading || quizQuestions.length === 0) ? (
            <div className="bg-[#131318] border border-white/[0.11] rounded-2xl p-6">
              {renderInstantLockedCard(quizCachedDone, quizCountdown, 'guess', 'Угадай трек')}
            </div>
          ) : alreadyCompletedDaily && !quizResult ? (
            <div className="aod-liquid-glass-card rounded-2xl p-6 sm:p-8 text-center space-y-5">
              <div className="w-12 h-12 rounded-full bg-white/[0.06] border border-white/[0.16] flex items-center justify-center mx-auto text-[#E6E8EE]">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="aod-serif-heading font-semibold text-xl sm:text-2xl text-[#E6E8EE]">
                  Викторина этого цикла пройдена
                </h3>
                <p className="text-xs text-[#6E7480] tabular-nums">
                  Следующий набор вопросов откроется через {quizCountdown} (00:00 / 12:00 МСК)
                </p>
              </div>

              <div className="inline-flex items-center gap-4 px-5 py-2.5 rounded-xl bg-white/[0.05] border border-white/[0.12] text-sm tabular-nums">
                {previousCorrectCount !== null && previousTotalQuestions > 0 ? (
                  <span className="text-[#B4B9C4]">
                    Верно: <strong className="text-[#E6E8EE]">{previousCorrectCount}/{previousTotalQuestions}</strong>
                  </span>
                ) : previousScore > 0 ? (
                  <span className="text-[#B4B9C4]">
                    Счёт: <strong className="text-[#E6E8EE]">{previousScore}</strong>
                  </span>
                ) : (
                  <span className="text-[#B4B9C4]">Попытка использована</span>
                )}
                <span className="h-4 w-px bg-white/[0.14]" />
                <strong className="text-[#E6E8EE]">
                  {previousXp > 0 ? `+${previousXp} XP` : '0 XP'}
                </strong>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    setShareContext({
                      type: 'game',
                      gameTitle: 'Викторина',
                      resultPrimary:
                        previousCorrectCount !== null && previousTotalQuestions > 0
                          ? `${previousCorrectCount}/${previousTotalQuestions}`
                          : previousScore > 0
                            ? `${previousScore}`
                            : 'Пройдено',
                      statusLine: 'Раунд завершён',
                      xpEarned: previousXp,
                      username: user?.nickname || null,
                      shareUrl: `${window.location.origin}/games`,
                    })
                  }
                  className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl bg-[#8B1E24] hover:bg-[#A8242C] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Поделиться</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('guess')}
                  className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl bg-[#1B1B22] hover:bg-[#23232C] border border-white/[0.14] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                >
                  <span>Угадай трек</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : quizLoading || authLoading ? (
            <div className="bg-[#131318] border border-white/[0.11] rounded-2xl p-6">
              {renderGameSkeleton('Загрузка вопросов викторины...', 4)}
            </div>
          ) : quizQuestions.length > 0 ? (
            <div className="space-y-4">
              {/* Progress Bar */}
              {!quizSubmitted && (
                <div className="bg-[#131318] border border-white/[0.11] rounded-xl px-4 py-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#949BA6]">Прогресс викторины</span>
                    <span className="font-mono font-semibold text-[#F1F3F6] tabular-nums">
                      {quizAnsweredCount} / {quizQuestions.length}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/[0.1] overflow-hidden">
                    <div
                      className="h-full bg-[#A8242C] transition-all duration-300"
                      style={{ width: `${quizProgressPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {quizQuestions.map((q, idx) => {
                const questionText = lang === 'ru' ? q.question_ru : q.question_en;
                const resultItem = quizResult?.results?.find((r) => r.id === q.id);
                const diffBadge = getDifficultyBadge(q.difficulty);

                return (
                  <div
                    key={q.id}
                    className="bg-[#131318] border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] rounded-2xl p-5 sm:p-6 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="w-7 h-7 rounded-lg bg-[#1B1B22] border border-white/[0.12] text-[#949BA6] font-mono text-xs flex items-center justify-center shrink-0 tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <h3 className="text-sm sm:text-[15px] font-semibold text-[#F1F3F6] leading-relaxed">
                          {questionText}
                        </h3>
                      </div>
                      <span
                        className={`shrink-0 px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap ${diffBadge.className}`}
                      >
                        {diffBadge.label}
                      </span>
                    </div>

                    <div className="space-y-2 pt-1 sm:pl-10">
                      {q.options.map((opt: string, optIdx: number) => {
                        const isSelected = quizAnswers[q.id] === optIdx;
                        let optStyle = isSelected
                          ? 'bg-[#8B1E24]/22 border-[#A8242C] text-[#F1F3F6] font-medium'
                          : 'bg-[#18181F] border-white/[0.1] text-[#C8CDD5] hover:border-white/[0.22] hover:bg-[#1F1F28] hover:text-[#F1F3F6]';

                        if (resultItem) {
                          if (optIdx === resultItem.correct_index) {
                            optStyle = 'bg-white/[0.12] border-white/[0.4] text-[#E6E8EE] font-semibold';
                          } else if (isSelected && !resultItem.is_correct) {
                            optStyle = 'bg-[#8B1E24]/25 border-[#A8242C] text-[#E6E8EE]';
                          } else {
                            optStyle = 'bg-white/[0.02] border-white/[0.06] text-[#6E7480] opacity-55';
                          }
                        }

                        return (
                          <button
                            type="button"
                            key={optIdx}
                            disabled={quizSubmitted || quizSubmitting}
                            onClick={() => setQuizAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                            className={`w-full text-left px-4 py-3 min-h-[48px] rounded-xl border text-sm transition-colors flex items-center justify-between gap-3 cursor-pointer disabled:cursor-default ${optStyle}`}
                          >
                            <span className="leading-snug">{opt}</span>
                            {resultItem && optIdx === resultItem.correct_index && (
                              <CheckCircle2 className="w-4 h-4 text-[#E6E8EE] shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {resultItem && (
                      <div className="sm:pl-10 pt-2.5 text-xs text-[#B4B9C4] italic leading-relaxed border-t border-white/[0.08]">
                        {lang === 'ru' ? resultItem.explanation_ru : resultItem.explanation_en}
                      </div>
                    )}
                  </div>
                );
              })}

              {!quizSubmitted ? (
                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={handleSubmitQuiz}
                    disabled={quizSubmitting || quizAnsweredCount < quizQuestions.length}
                    className="w-full sm:w-auto px-8 min-h-[48px] rounded-xl bg-[#8B1E24] hover:bg-[#A8242C] disabled:bg-white/[0.04] disabled:text-[#6E7480] disabled:border-white/[0.1] border border-transparent text-sm font-semibold text-[#E6E8EE] transition-colors cursor-pointer"
                  >
                    {quizSubmitting
                      ? 'Сохранение...'
                      : `Проверить ответы (${quizAnsweredCount}/${quizQuestions.length})`}
                  </button>
                </div>
              ) : (
                quizResult && (
                  <div className="aod-liquid-glass-card rounded-2xl p-6 sm:p-8 text-center space-y-3">
                    <span className="text-[11px] uppercase tracking-[0.2em] font-semibold text-[#A8242C]">
                      Результат викторины
                    </span>
                    <div className="font-sans text-4xl font-bold tracking-[-0.02em] text-[#E6E8EE] tabular-nums">
                      {quizResult.correct_count} / {quizResult.total}
                    </div>
                    <div className="flex items-center justify-center gap-2 text-sm text-[#E6E8EE] font-semibold tabular-nums">
                      <span>+{quizResult.total_xp} XP</span>
                      {Number(quizResult.streak_bonus_percent || 0) > 0 && (
                        <span className="text-[11px] font-medium border border-white/[0.2] bg-white/[0.08] px-2 py-0.5 rounded-md">
                          серия +{quizResult.streak_bonus_percent}%
                        </span>
                      )}
                    </div>
                    {quizNextResetAt && (
                      <div className="text-xs text-[#949BA6] tabular-nums">
                        Новые вопросы откроются через {quizCountdown} (00:00 / 12:00 МСК)
                      </div>
                    )}
                    <div className="pt-2 flex justify-center">
                      <button
                        type="button"
                        onClick={() =>
                          setShareContext({
                            type: 'game',
                            gameTitle: 'Викторина',
                            resultPrimary: `${quizResult.correct_count} / ${quizResult.total}`,
                            statusLine:
                              quizResult.correct_count === quizResult.total
                                ? 'Идеальный результат'
                                : 'Викторина пройдена',
                            xpEarned: quizResult.total_xp,
                            username: user?.nickname || null,
                            shareUrl: `${window.location.origin}/games`,
                          })
                        }
                        className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl bg-[#8B1E24] hover:bg-[#A8242C] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Поделиться результатом</span>
                      </button>
                    </div>
                  </div>
                )
              )}
            </div>
          ) : (
            <div className="text-center py-10 text-sm text-[#949BA6]">
              Вопросы пока не найдены.
            </div>
          )}
        </div>
      )}

      {/* ===================================================================
          TAB 3: GUESS THE LYRIC (12h MSK)
          =================================================================== */}
      {activeTab === 'lyrics' && (
        <div className="max-w-2xl mx-auto space-y-4">
          {renderScheduleBar('Обновление каждые 12ч', lyricsRound?.challenge_date, lyricsCountdown)}

          <div className="aod-liquid-glass-card p-5 sm:p-8 rounded-2xl space-y-6">
            <div className="text-center space-y-1.5">
              <span className="text-[11px] uppercase tracking-[0.2em] font-medium text-[#A8242C]">
                Тексты deathmarried
              </span>
              <h2 className="aod-serif-heading text-xl sm:text-2xl text-[#E6E8EE] font-normal">
                Продолжи строчку из трека
              </h2>
            </div>

            {lyricsError && (
              <div className="p-4 rounded-xl bg-[#8B1E24]/15 border border-[#A8242C]/50 text-xs text-[#E8A5AD] text-center space-y-3">
                <p>{lyricsError}</p>
                <button
                  type="button"
                  onClick={loadLyricsRound}
                  className="px-4 min-h-[40px] bg-[#1B1B22] hover:bg-[#8B1E24] text-[#F1F3F6] rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Повторить
                </button>
              </div>
            )}

            {lyricsCachedDone && !lyricsResult && (!lyricsRound || lyricsCompleted || lyricsLoading || authLoading) ? (
              renderInstantLockedCard(lyricsCachedDone, lyricsCountdown, 'reverse', 'Задом наперёд')
            ) : lyricsLoading || authLoading ? (
              renderGameSkeleton('Загрузка строчки...')
            ) : lyricsRound ? (
              <div className="space-y-5">
                {/* Editorial Quote Stage */}
                <div className="rounded-xl bg-white/[0.03] border-l-2 border-l-[#A8242C] border-y border-r border-y-white/[0.1] border-r-white/[0.1] px-5 py-6 text-center space-y-2">
                  <p className="font-serif italic text-xl sm:text-2xl font-medium text-[#E6E8EE] leading-relaxed">
                    «{lyricsRound.prompt_line}»
                  </p>
                  <p className="font-mono text-xs text-[#6E7480] tracking-[0.3em]">···</p>
                </div>

                {/* 4 Shuffled Lyric Options */}
                <div className="space-y-2.5">
                  {lyricsRound.options.map((opt) => {
                    let style =
                      'bg-white/[0.03] border-white/[0.1] text-[#E6E8EE] hover:border-white/[0.24] hover:bg-white/[0.07]';
                    if (lyricsResult) {
                      if (opt.id === lyricsResult.correct_option_id) {
                        style = 'bg-white/[0.12] border-white/[0.4] text-[#E6E8EE] font-semibold';
                      } else if (opt.id === selectedLyricOption) {
                        style = 'bg-[#8B1E24]/25 border-[#A8242C] text-[#E6E8EE]';
                      } else {
                        style = 'bg-white/[0.02] border-white/[0.06] text-[#6E7480] opacity-45';
                      }
                    }

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={lyricsCompleted || !!lyricsResult || lyricsSubmitting}
                        onClick={() => handleVerifyLyrics(opt.id)}
                        className={`w-full px-4 py-3.5 min-h-[52px] rounded-xl border text-left text-sm sm:text-[15px] transition-all cursor-pointer disabled:cursor-default flex items-center justify-between gap-3 ${style}`}
                      >
                        <span className="leading-snug">{opt.text}</span>
                        {lyricsResult && opt.id === lyricsResult.correct_option_id && (
                          <CheckCircle2 className="w-4 h-4 text-[#E6E8EE] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {!lyricsResult && lyricsCompleted && (
                  <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.11] space-y-1.5 animate-fadeIn text-center">
                    <div className="flex items-center justify-center gap-2 text-sm font-semibold text-[#E6E8EE]">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Раунд уже сыгран</span>
                    </div>
                    <div className="text-xs text-[#6E7480] tabular-nums">
                      Новая строчка через {lyricsCountdown} (00:00 / 12:00 МСК)
                    </div>
                  </div>
                )}

                {lyricsResult && (
                  <div className="p-5 rounded-xl bg-white/[0.04] border border-white/[0.12] space-y-3.5 text-center animate-fadeIn">
                    <div className="flex flex-wrap items-center justify-center gap-2 text-sm font-semibold tabular-nums">
                      {lyricsResult.correct ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-[#E6E8EE]" />
                          <span className="text-[#E6E8EE]">
                            Точно в цель {user ? `+${lyricsResult.xp_earned} XP` : ''}
                          </span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 text-[#A8242C]" />
                          <span className="text-[#B4B9C4]">
                            Не угадано {user ? `(+${lyricsResult.xp_earned} XP)` : ''}
                          </span>
                        </>
                      )}
                      {user && Number(lyricsResult.streak_bonus_percent || 0) > 0 && (
                        <span className="text-[11px] font-medium text-[#E6E8EE] border border-white/[0.2] bg-white/[0.08] px-2 py-0.5 rounded-md">
                          серия +{lyricsResult.streak_bonus_percent}%
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#949BA6] flex flex-wrap items-center justify-center gap-1.5">
                      <span>Трек:</span>
                      <span className="font-sans text-base font-bold text-[#F1F3F6]">
                        {lyricsResult.track?.title}
                      </span>
                    </div>
                    <div className="text-xs text-[#949BA6] tabular-nums">
                      Новая строчка через {lyricsCountdown} (00:00 / 12:00 МСК)
                    </div>
                    <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setShareContext({
                            type: 'game',
                            gameTitle: 'Угадай строчку',
                            resultPrimary: lyricsResult.correct ? 'Угадано' : 'Не угадано',
                            statusLine: lyricsResult.track?.title || undefined,
                            xpEarned: lyricsResult.xp_earned,
                            username: user?.nickname || null,
                            shareUrl: `${window.location.origin}/games`,
                          })
                        }
                        className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-[#8B1E24] hover:bg-[#A8242C] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Поделиться</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('reverse')}
                        className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl bg-[#1B1B22] hover:bg-[#23232C] border border-white/[0.14] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                      >
                        <span>Задом наперёд</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 4: REVERSE TRACK (5s Web Audio reversed, 12h MSK)
          =================================================================== */}
      {activeTab === 'reverse' && (
        <div className="max-w-2xl mx-auto space-y-4">
          {renderScheduleBar('Обновление каждые 12ч', reverseRound?.challenge_date, reverseCountdown)}

          <div className="relative overflow-hidden aod-liquid-glass-card p-5 sm:p-8 rounded-2xl text-center space-y-6">
            <div className="relative space-y-1.5">
              <span className="text-[11px] uppercase tracking-[0.2em] font-medium text-[#A8242C]">
                Реверс-испытание · 5 сек
              </span>
              <h2 className="aod-serif-heading text-xl sm:text-2xl text-[#E6E8EE] font-normal">
                Угадай трек задом наперёд
              </h2>
            </div>

            {reverseError && (
              <div className="relative p-4 rounded-xl bg-[#7A141A]/15 border border-[#8B1E24]/50 text-xs text-[#E8B3B8] space-y-3">
                <p>{reverseError}</p>
                <button
                  type="button"
                  onClick={loadReverseRound}
                  className="px-4 min-h-[40px] bg-[#16161B] hover:bg-[#7A141A] text-[#E6E8EE] rounded-lg text-xs font-medium cursor-pointer"
                >
                  Повторить
                </button>
              </div>
            )}

            {reverseCachedDone && !reverseResult && (!reverseRound || reverseCompleted || reverseLoading || authLoading) ? (
              renderInstantLockedCard(reverseCachedDone, reverseCountdown, 'speed', '0.5x / 2.5x')
            ) : reverseLoading || authLoading ? (
              renderGameSkeleton('Загрузка реверс-раунда...')
            ) : reverseRound ? (
              <div className="relative space-y-6">
                <div className="flex flex-col items-center">
                  <button
                    type="button"
                    disabled={reverseAudioDecoding || reverseCompleted || !!reverseResult}
                    onClick={toggleReverseAudio}
                    className="w-[72px] h-[72px] rounded-full bg-[#7A141A] hover:bg-[#8B1E24] border border-[#8B1E24]/60 text-[#E6E8EE] flex items-center justify-center transition-all cursor-pointer hover:scale-[1.03] disabled:opacity-50"
                    aria-label={reversePlaying ? 'Остановить реверс' : 'Слушать трек задом наперёд'}
                  >
                    {reverseAudioDecoding ? (
                      <Loader2 className="w-6 h-6 animate-spin" />
                    ) : reversePlaying ? (
                      <Pause className="w-6 h-6 fill-current" />
                    ) : (
                      <Play className="w-6 h-6 fill-current ml-0.5" />
                    )}
                  </button>

                  <div className="flex items-center gap-1 mt-5 h-6">
                    {[50, 85, 45, 95, 65, 75, 40, 90, 55, 80, 60, 70, 50].map((h, i) => (
                      <span
                        key={i}
                        className={`w-1 rounded-full bg-[#D94B54] transition-all duration-300 ${
                          reversePlaying ? 'animate-pulse' : 'opacity-30'
                        }`}
                        style={{
                          height: reversePlaying ? `${Math.max(14, h * 0.24)}px` : '4px',
                          animationDelay: `${i * 65}ms`,
                        }}
                      />
                    ))}
                  </div>

                  <div className="w-full max-w-xs mt-3 space-y-1.5">
                    <div className="h-1.5 w-full rounded-full bg-white/[0.1] overflow-hidden">
                      <div
                        className="h-full bg-[#A8242C] transition-all duration-75"
                        style={{ width: `${reversePercent}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono text-[11px] text-[#949BA6] tabular-nums">
                      <span>{reverseElapsed.toFixed(1)}s</span>
                      <span className="font-sans">
                        {reverseAudioDecoding
                          ? 'Подготовка фрагмента...'
                          : reversePlaying
                            ? 'Играет задом наперёд...'
                            : 'Нажмите, чтобы слушать'}
                      </span>
                      <span>{reverseDuration.toFixed(1)}s</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  {reverseRound.options.map((opt) => {
                    let btnStyle =
                      'bg-[#18181F] border-white/[0.11] text-[#F1F3F6] hover:border-white/[0.24] hover:bg-[#1F1F28]';
                    if (reverseResult) {
                      if (opt.id === reverseResult.correct_track_id) {
                        btnStyle = 'bg-white/[0.12] border-white/[0.4] text-[#E6E8EE] font-semibold';
                      } else if (opt.id === selectedReverseOption) {
                        btnStyle = 'bg-[#8B1E24]/25 border-[#A8242C] text-[#E6E8EE]';
                      } else {
                        btnStyle = 'bg-white/[0.02] border-white/[0.06] text-[#6E7480] opacity-45';
                      }
                    }

                    return (
                      <button
                        type="button"
                        key={opt.id}
                        disabled={reverseCompleted || !!reverseResult || reverseSubmitting}
                        onClick={() => handleVerifyReverse(opt.id)}
                        className={`px-4 py-3.5 min-h-[56px] rounded-xl border text-left transition-all cursor-pointer disabled:cursor-default ${btnStyle}`}
                      >
                        <span className="font-sans text-base font-semibold tracking-[-0.01em] leading-snug line-clamp-2 block">
                          {opt.title}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {!reverseResult && reverseCompleted && (
                  <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.11] space-y-1.5 animate-fadeIn text-center">
                    <div className="flex items-center justify-center gap-2 text-sm font-semibold text-[#E6E8EE]">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Раунд уже сыгран</span>
                    </div>
                    <div className="text-xs text-[#6E7480] tabular-nums">
                      Новый трек через {reverseCountdown} (00:00 / 12:00 МСК)
                    </div>
                  </div>
                )}

                {reverseResult && (
                  <div className="p-5 rounded-xl bg-white/[0.04] border border-white/[0.12] space-y-3.5 animate-fadeIn">
                    <div className="flex flex-wrap items-center justify-center gap-2 text-sm font-semibold tabular-nums">
                      {reverseResult.correct ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-[#E6E8EE]" />
                          <span className="text-[#E6E8EE]">
                            Верно {user ? `+${reverseResult.xp_earned} XP` : ''}
                          </span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 text-[#A8242C]" />
                          <span className="text-[#B4B9C4]">
                            Неверно {user ? `(+${reverseResult.xp_earned} XP)` : ''}
                          </span>
                        </>
                      )}
                      {user && Number(reverseResult.streak_bonus_percent || 0) > 0 && (
                        <span className="text-[11px] font-medium text-[#E6E8EE] border border-white/[0.2] bg-white/[0.08] px-2 py-0.5 rounded-md">
                          серия +{reverseResult.streak_bonus_percent}%
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#949BA6] flex flex-wrap items-center justify-center gap-1.5">
                      <span>Трек раунда:</span>
                      <span className="font-sans text-base font-bold text-[#F1F3F6]">
                        {reverseResult.track?.title}
                      </span>
                    </div>
                    <div className="text-xs text-[#949BA6] tabular-nums">
                      Новый трек через {reverseCountdown} (00:00 / 12:00 МСК)
                    </div>
                    <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setShareContext({
                            type: 'game',
                            gameTitle: 'Задом наперёд',
                            resultPrimary: reverseResult.correct ? 'Угадан' : 'Не угадан',
                            statusLine: reverseResult.track?.title || undefined,
                            xpEarned: reverseResult.xp_earned,
                            username: user?.nickname || null,
                            shareUrl: `${window.location.origin}/games`,
                          })
                        }
                        className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-[#8B1E24] hover:bg-[#A8242C] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Поделиться</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('speed')}
                        className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl bg-[#1B1B22] hover:bg-[#23232C] border border-white/[0.14] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                      >
                        <span>0.5x / 2.5x</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 5: SPEED TRACK 0.5x / 2.5x (5s real time, pitch-shifted, 12h MSK)
          =================================================================== */}
      {activeTab === 'speed' && (
        <div className="max-w-2xl mx-auto space-y-4">
          {renderScheduleBar('Обновление каждые 12ч', speedRound?.challenge_date, speedCountdown)}

          <div className="relative overflow-hidden aod-liquid-glass-card p-5 sm:p-8 rounded-2xl text-center space-y-6">
            <div className="relative space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.2em] font-medium text-[#A8242C]">
                <Gauge className="w-3.5 h-3.5" />
                <span>
                  {speedRound?.speed_mode === 2.5
                    ? 'Режим 2.5x · Ускорено'
                    : 'Режим 0.5x · Замедленно'}
                </span>
              </div>
              <h2 className="aod-serif-heading text-xl sm:text-2xl text-[#E6E8EE] font-normal">
                Угадай трек на изменённой скорости
              </h2>
            </div>

            {speedError && (
              <div className="relative p-4 rounded-xl bg-[#7A141A]/15 border border-[#8B1E24]/50 text-xs text-[#E8B3B8] space-y-3">
                <p>{speedError}</p>
                <button
                  type="button"
                  onClick={loadSpeedRound}
                  className="px-4 min-h-[40px] bg-[#16161B] hover:bg-[#7A141A] text-[#E6E8EE] rounded-lg text-xs font-medium cursor-pointer"
                >
                  Повторить
                </button>
              </div>
            )}

            {speedCachedDone && !speedResult && (!speedRound || speedCompleted || speedLoading || authLoading) ? (
              renderInstantLockedCard(speedCachedDone, speedCountdown, 'leaderboard', 'Лидеры')
            ) : speedLoading || authLoading ? (
              renderGameSkeleton('Загрузка раунда...')
            ) : speedRound ? (
              <div className="relative space-y-6">
                <div className="flex flex-col items-center">
                  <button
                    type="button"
                    disabled={speedAudioDecoding || speedCompleted || !!speedResult}
                    onClick={toggleSpeedAudio}
                    className="w-[72px] h-[72px] rounded-full bg-[#7A141A] hover:bg-[#8B1E24] border border-[#8B1E24]/60 text-[#E6E8EE] flex items-center justify-center transition-all cursor-pointer hover:scale-[1.03] disabled:opacity-50"
                    aria-label={speedPlaying ? 'Остановить' : 'Слушать 5-секундный фрагмент'}
                  >
                    {speedAudioDecoding ? (
                      <Loader2 className="w-6 h-6 animate-spin" />
                    ) : speedPlaying ? (
                      <Pause className="w-6 h-6 fill-current" />
                    ) : (
                      <Play className="w-6 h-6 fill-current ml-0.5" />
                    )}
                  </button>

                  <div className="flex items-center gap-1 mt-5 h-6">
                    {[35, 70, 55, 95, 60, 85, 50, 90, 45, 75, 65, 80, 40].map((h, i) => (
                      <span
                        key={i}
                        className={`w-1 rounded-full bg-[#D94B54] transition-all duration-300 ${
                          speedPlaying ? 'animate-pulse' : 'opacity-30'
                        }`}
                        style={{
                          height: speedPlaying ? `${Math.max(14, h * 0.24)}px` : '4px',
                          animationDelay: `${i * (speedRound.speed_mode === 2.5 ? 35 : 110)}ms`,
                        }}
                      />
                    ))}
                  </div>

                  <div className="w-full max-w-xs mt-3 space-y-1.5">
                    <div className="h-1.5 w-full rounded-full bg-white/[0.1] overflow-hidden">
                      <div
                        className="h-full bg-[#A8242C] transition-all duration-75"
                        style={{ width: `${speedPercent}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono text-[11px] text-[#949BA6] tabular-nums">
                      <span>{speedElapsed.toFixed(1)}s</span>
                      <span className="font-sans">
                        {speedAudioDecoding
                          ? 'Буферизация...'
                          : speedPlaying
                            ? `Играет в ${speedRound.speed_mode === 2.5 ? '2.5x' : '0.5x'}...`
                            : '5 секунд звучания'}
                      </span>
                      <span>{speedDuration.toFixed(1)}s</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  {speedRound.options.map((opt) => {
                    let btnStyle =
                      'bg-[#18181F] border-white/[0.11] text-[#F1F3F6] hover:border-white/[0.24] hover:bg-[#1F1F28]';
                    if (speedResult) {
                      if (opt.id === speedResult.correct_track_id) {
                        btnStyle = 'bg-white/[0.12] border-white/[0.4] text-[#E6E8EE] font-semibold';
                      } else if (opt.id === selectedSpeedOption) {
                        btnStyle = 'bg-[#8B1E24]/25 border-[#A8242C] text-[#E6E8EE]';
                      } else {
                        btnStyle = 'bg-white/[0.02] border-white/[0.06] text-[#6E7480] opacity-45';
                      }
                    }

                    return (
                      <button
                        type="button"
                        key={opt.id}
                        disabled={speedCompleted || !!speedResult || speedSubmitting}
                        onClick={() => handleVerifySpeed(opt.id)}
                        className={`px-4 py-3.5 min-h-[56px] rounded-xl border text-left transition-all cursor-pointer disabled:cursor-default ${btnStyle}`}
                      >
                        <span className="font-sans text-base font-semibold tracking-[-0.01em] leading-snug line-clamp-2 block">
                          {opt.title}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {!speedResult && speedCompleted && (
                  <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.11] space-y-1.5 animate-fadeIn text-center">
                    <div className="flex items-center justify-center gap-2 text-sm font-semibold text-[#E6E8EE]">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Раунд уже сыгран</span>
                    </div>
                    <div className="text-xs text-[#6E7480] tabular-nums">
                      Новый трек через {speedCountdown} (00:00 / 12:00 МСК)
                    </div>
                  </div>
                )}

                {speedResult && (
                  <div className="p-5 rounded-xl bg-white/[0.04] border border-white/[0.12] space-y-3.5 animate-fadeIn">
                    <div className="flex flex-wrap items-center justify-center gap-2 text-sm font-semibold tabular-nums">
                      {speedResult.correct ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-[#E6E8EE]" />
                          <span className="text-[#E6E8EE]">
                            Верно {user ? `+${speedResult.xp_earned} XP` : ''}
                          </span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 text-[#A8242C]" />
                          <span className="text-[#B4B9C4]">
                            Неверно {user ? `(+${speedResult.xp_earned} XP)` : ''}
                          </span>
                        </>
                      )}
                      {user && Number(speedResult.streak_bonus_percent || 0) > 0 && (
                        <span className="text-[11px] font-medium text-[#E6E8EE] border border-white/[0.2] bg-white/[0.08] px-2 py-0.5 rounded-md">
                          серия +{speedResult.streak_bonus_percent}%
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#949BA6] flex flex-wrap items-center justify-center gap-1.5">
                      <span>Трек раунда:</span>
                      <span className="font-sans text-base font-bold text-[#F1F3F6]">
                        {speedResult.track?.title}
                      </span>
                    </div>
                    <div className="text-xs text-[#949BA6] tabular-nums">
                      Новый трек через {speedCountdown} (00:00 / 12:00 МСК)
                    </div>
                    <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setShareContext({
                            type: 'game',
                            gameTitle:
                              (speedResult.speed_mode || speedRound.speed_mode) === 2.5
                                ? 'Трек в 2.5x'
                                : 'Трек в 0.5x',
                            resultPrimary: speedResult.correct ? 'Угадан' : 'Не угадан',
                            statusLine: speedResult.track?.title || undefined,
                            xpEarned: speedResult.xp_earned,
                            username: user?.nickname || null,
                            shareUrl: `${window.location.origin}/games`,
                          })
                        }
                        className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-[#8B1E24] hover:bg-[#A8242C] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Поделиться</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('leaderboard')}
                        className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl bg-[#1B1B22] hover:bg-[#23232C] border border-white/[0.14] text-xs font-semibold text-[#F1F3F6] transition-colors cursor-pointer"
                      >
                        <span>Лидеры</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 6: RZT-STYLE LEADERBOARD («РЕЙТИНГ ТОП» WITH EQUIPPED BANNERS)
          =================================================================== */}
      {activeTab === 'leaderboard' && (() => {
        const myRankIndex = user ? leaderboard.findIndex((l) => l.id === user.id || l.nickname === user.nickname) : -1;
        const myEffectiveLevel = user ? getEffectiveUserLevel(user) : 1;
        const periodLabel =
          timeframe === 'weekly'
            ? lang === 'ru'
              ? 'За 7 дней'
              : 'Last 7 days'
            : timeframe === 'monthly'
              ? lang === 'ru'
                ? 'За 30 дней'
                : 'Last 30 days'
              : lang === 'ru'
                ? 'Общий зачёт · Все сезоны'
                : 'All-time Ranking';

        return (
          <div className="max-w-6xl mx-auto space-y-6">
            {/* TOP SEASONAL / CYCLE MATTE BANNER */}
            <div className="relative overflow-hidden rounded-2xl aod-liquid-glass-card p-5 sm:p-6">
              <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                {/* Left: Title + Participant Counter */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#A8AEBA]">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#7A141A]/25 border border-[#8B1E24]/50 text-[#E6E8EE] font-medium">
                      <Trophy className="w-3.5 h-3.5 text-[#E6E8EE]" />
                      {lang === 'ru' ? 'Рейтинг ТОП' : 'Top Ranking'}
                    </span>
                    <span className="tabular-nums">{periodLabel}</span>
                    {guessCountdown && (
                      <>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-[#6E7480]" />
                          {lang === 'ru' ? 'Сброс игр:' : 'Reset:'} {guessCountdown}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2">
                    <h2 className="aod-serif-heading text-xl sm:text-2xl font-normal text-[#E6E8EE]">
                      {lang === 'ru' ? 'ТОП участников сообщества' : 'Community Leaders'}
                    </h2>
                    <div className="inline-flex items-baseline gap-1.5 tabular-nums">
                      <span className="text-xl font-medium text-[#E6E8EE]">
                        {leaderboard.length}
                      </span>
                      <span className="text-xs font-normal text-[#7E8591] inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {lang === 'ru' ? 'в таблице' : 'ranked'}
                      </span>
                    </div>
                  </div>

                  {/* Period & Game Filters inside Glass Banner */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <div className="inline-flex items-center bg-[#0D0D12]/80 border border-white/[0.1] rounded-xl p-1">
                      {(['all', 'weekly', 'monthly'] as const).map((tf) => (
                        <button
                          type="button"
                          key={tf}
                          onClick={() => setTimeframe(tf)}
                          className={`px-3 min-h-[34px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                            timeframe === tf
                              ? 'bg-[#8B1E24] text-[#E4E7EC]'
                              : 'text-[#949BA6] hover:text-[#E4E7EC]'
                          }`}
                        >
                          {tf === 'all' ? t('allTime') : tf === 'weekly' ? t('weekly') : t('monthly')}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      {(
                        [
                          { id: 'all', label: 'Все игры' },
                          { id: 'guess-track', label: 'Трек' },
                          { id: 'daily-quiz', label: 'Викторина' },
                          { id: 'guess-lyrics', label: 'Строчка' },
                          { id: 'reverse-track', label: 'Реверс' },
                          { id: 'speed-track', label: '0.5x/2.5x' },
                        ] as const
                      ).map((g) => (
                        <button
                          type="button"
                          key={g.id}
                          onClick={() => setLeaderboardGame(g.id)}
                          className={`shrink-0 px-3 min-h-[34px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            leaderboardGame === g.id
                              ? 'bg-white/[0.1] text-[#E4E7EC] border-[#A8242C]/70'
                              : 'bg-white/[0.03] text-[#949BA6] border-white/[0.09] hover:text-[#E4E7EC]'
                          }`}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Right: Personal Standing Card OR Guest Join CTA */}
                <div className="lg:col-span-5">
                  {user ? (
                    <div className="rounded-2xl bg-[#0D0D12]/75 border border-white/[0.1] p-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-11 h-11 rounded-full overflow-hidden shrink-0 ${
                            user.equipped_frame || 'border border-white/[0.16]'
                          }`}
                        >
                          <ProxiedImage
                            src={user.avatar_url || '/assets/aistudio/photo_2026-09-21_19-56-44_8c854c0f.jpg'}
                            alt={user.nickname}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs text-[#7E8591] font-medium">
                            {myRankIndex >= 0
                              ? lang === 'ru'
                                ? `Ваше место: #${myRankIndex + 1}`
                                : `Your rank: #${myRankIndex + 1}`
                              : lang === 'ru'
                                ? 'Ваш профиль'
                                : 'Your standing'}
                          </div>
                          <div className="text-sm font-medium text-[#E6E8EE] truncate">
                            {user.display_name || user.nickname}
                          </div>
                          <div className="text-xs text-[#8B919E] tabular-nums">
                            {lang === 'ru' ? `Ур. ${myEffectiveLevel}` : `Lv. ${myEffectiveLevel}`} ·{' '}
                            <span className="text-[#E6E8EE]">
                              {Number(user.total_xp ?? user.xp ?? 0).toLocaleString()} XP
                            </span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsShopOpen(true)}
                        className="h-9 px-3.5 rounded-xl aod-glass-btn text-xs font-medium text-[#E6E8EE] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <ShoppingBag className="w-3.5 h-3.5 text-[#B4333C]" />
                        <span className="hidden sm:inline">{lang === 'ru' ? 'Баннеры' : 'Banners'}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-[#0A0A0D]/85 border border-[rgba(228,231,236,0.08)] p-4 space-y-3">
                      <p className="text-xs text-[#B4B9C4] leading-relaxed">
                        {lang === 'ru'
                          ? 'Войдите или создайте аккаунт, чтобы участвовать в рейтинге, копить XP и украсить свою строку баннером из магазина.'
                          : 'Sign in or register to join the ranking, earn XP, and customize your leaderboard banner.'}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openAuth('login')}
                          className="flex-1 h-9 rounded-xl aod-glass-btn text-xs font-medium text-[#E6E8EE] cursor-pointer"
                        >
                          {lang === 'ru' ? 'Войти' : 'Sign In'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openAuth('register')}
                          className="flex-1 h-9 rounded-xl bg-[#7A141A] hover:bg-[#8B1E24] border border-[#8B1E24]/60 text-xs font-medium text-[#E6E8EE] cursor-pointer"
                        >
                          {lang === 'ru' ? 'Регистрация' : 'Register'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* WIDE HORIZONTAL PLAYER BANNER ROWS (RZT Signature) */}
            {leadersLoading ? (
              <div className="space-y-2.5 animate-pulse">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-[78px] rounded-2xl bg-white/[0.04] border border-white/[0.08]" />
                ))}
              </div>
            ) : leadersError ? (
              <div className="aod-liquid-glass-card rounded-2xl py-10 px-4 text-center space-y-3">
                <div className="inline-flex items-center gap-2 text-xs text-[#E8A5AD]">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{leadersError}</span>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => loadLeaderboard(timeframe, leaderboardGame)}
                    className="inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-full bg-[#8B1E24] hover:bg-[#A8242C] text-xs font-bold text-[#E4E7EC] cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Повторить</span>
                  </button>
                </div>
              </div>
            ) : leaderboard.length === 0 ? (
              <div className="aod-liquid-glass-card rounded-2xl py-12 text-center text-sm text-[#949BA6]">
                {t('leaderboardEmpty')}
              </div>
            ) : (
              <div className="space-y-2.5">
                {leaderboard.map((lead, idx) => {
                  const rankNum = idx + 1;
                  const leadLevel = getEffectiveUserLevel(lead);
                  const xpDisplay = Number(
                    timeframe === 'all' && leaderboardGame === 'all'
                      ? lead.total_xp ?? lead.xp ?? 0
                      : lead.xp ?? 0
                  );
                  const isMe = Boolean(user && (user.id === lead.id || user.nickname === lead.nickname));
                  const isTop1 = rankNum === 1;
                  const isTop3 = rankNum <= 3;

                  return (
                    <button
                      type="button"
                      key={lead.id || `${lead.nickname}-${idx}`}
                      onClick={() =>
                        window.dispatchEvent(new CustomEvent('navigate-profile', { detail: lead.nickname }))
                      }
                      className={`group relative w-full text-left rounded-2xl overflow-hidden border transition-all duration-200 cursor-pointer ${
                        isTop1
                          ? 'border-[#8B1E24]/55'
                          : isMe
                            ? 'border-[#8B1E24]/45'
                            : 'border-[rgba(228,231,236,0.06)] hover:border-[rgba(228,231,236,0.16)]'
                      }`}
                    >
                      {/* Player's Real Equipped Shop Banner Backdrop */}
                      <div className="absolute inset-0 z-0 opacity-60 group-hover:opacity-75 transition-opacity">
                        {renderProfileBanner(lead.equipped_banner)}
                      </div>
                      {/* Crisp Dark Matte Scrim for 100% Contrast */}
                      <div
                        className={`absolute inset-0 z-[1] ${
                          isTop1
                            ? 'bg-gradient-to-r from-[#17090B]/92 via-[#0E0E12]/78 to-[#09090C]/92'
                            : 'bg-gradient-to-r from-[#0B0B0F]/94 via-[#0E0E12]/76 to-[#09090C]/92'
                        }`}
                      />

                      <div className="relative z-10 px-3.5 sm:px-5 py-3 min-h-[76px] flex items-center justify-between gap-3 sm:gap-5">
                        {/* Left: Rank + Prominent Score + Framed Avatar + Identity */}
                        <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                          {/* Rank Number */}
                          <div className="flex flex-col items-center justify-center w-9 sm:w-10 shrink-0 tabular-nums">
                            {isTop1 ? (
                              <Crown className="w-4 h-4 text-[#E6E8EE] mb-0.5" />
                            ) : null}
                            <span
                              className={`text-base sm:text-lg font-medium leading-none ${
                                isTop1
                                  ? 'text-[#E6E8EE]'
                                  : isTop3
                                    ? 'text-[#B4B9C4]'
                                    : 'text-[#6E7480]'
                              }`}
                            >
                              {rankNum}
                            </span>
                          </div>

                          {/* Primary XP Column */}
                          <div className="hidden sm:flex flex-col justify-center w-24 shrink-0 tabular-nums border-r border-[rgba(228,231,236,0.06)] pr-3">
                            <span className="text-[10px] font-medium text-[#7E8591] uppercase tracking-wider">
                              {timeframe === 'all' && leaderboardGame === 'all' ? 'Всего XP' : 'XP'}
                            </span>
                            <span className="text-base font-medium text-[#E6E8EE] leading-tight">
                              {xpDisplay.toLocaleString()}
                            </span>
                          </div>

                          {/* Framed Avatar */}
                          <div
                            className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full overflow-hidden bg-[#09090B] shrink-0 ${
                              lead.equipped_frame || 'border border-[rgba(228,231,236,0.16)]'
                            }`}
                          >
                            <ProxiedImage
                              src={lead.avatar_url || '/assets/aistudio/photo_2026-09-21_19-56-44_8c854c0f.jpg'}
                              alt={lead.nickname}
                              className="w-full h-full object-cover"
                            />
                          </div>

                          {/* Nickname + Equipped Title + Badge */}
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span
                                className={`truncate text-sm sm:text-base font-medium group-hover:underline ${
                                  lead.equipped_name_style || 'text-[#E6E8EE]'
                                }`}
                              >
                                {lead.display_name || lead.nickname}
                              </span>
                              {lead.equipped_badge && renderEquippedBadge(lead.equipped_badge, lang, true)}
                              {lead.equipped_title && renderEquippedTitle(lead.equipped_title, lang, true)}
                              {isMe && (
                                <span className="px-1.5 py-0.5 rounded bg-[#7A141A]/40 border border-[#8B1E24]/60 text-[10px] font-medium text-[#E8B3B8]">
                                  {lang === 'ru' ? 'Вы' : 'You'}
                                </span>
                              )}
                            </div>
                            <div className="text-[11.5px] text-[#8B919E] truncate">
                              {formatHandle(lead.nickname)}
                            </div>
                          </div>
                        </div>

                        {/* Right: Tabular Activity & Level Blocks */}
                        <div className="flex items-center gap-2 sm:gap-3 shrink-0 tabular-nums">
                          {Boolean(lead.games_played && lead.games_played > 0) && (
                            <div className="hidden md:flex flex-col items-end px-2.5 py-1 rounded-xl bg-black/40 border border-[rgba(228,231,236,0.06)]">
                              <span className="text-[10px] text-[#7E8591]">
                                {lang === 'ru' ? 'Игр' : 'Games'}
                              </span>
                              <span className="text-xs font-medium text-[#E6E8EE]">
                                {lead.games_played}
                              </span>
                            </div>
                          )}

                          {Boolean(lead.daily_streak && lead.daily_streak >= 2) && (
                            <div className="hidden sm:flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-black/40 border border-[rgba(228,231,236,0.06)] text-xs font-medium text-[#E6E8EE]">
                              <Flame className="w-3.5 h-3.5 text-[#B4333C]" />
                              <span>{lead.daily_streak}</span>
                            </div>
                          )}

                          <div className="flex flex-col items-end px-3 py-1.5 rounded-xl bg-black/50 border border-[rgba(228,231,236,0.08)]">
                            <span className="text-[10px] font-medium text-[#8B919E]">
                              {lang === 'ru' ? `Ур. ${leadLevel}` : `Lv. ${leadLevel}`}
                            </span>
                            <span className="sm:hidden text-xs font-medium text-[#E6E8EE]">
                              {xpDisplay.toLocaleString()} XP
                            </span>
                            <span className="hidden sm:inline text-[11px] text-[#C8CDD5]">
                              {lang === 'ru' ? 'Профиль →' : 'Profile →'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
};
