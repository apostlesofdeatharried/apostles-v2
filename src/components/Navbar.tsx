import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useI18n } from '../context/I18nContext.js';
import { useAuth, authFetch } from '../context/AuthContext.js';
import { usePlayer } from '../context/PlayerContext.js';
import { NotificationCenter } from './NotificationCenter.js';
import { ProxiedImage } from './ProxiedMedia.js';
import { CrimsonRoseMark } from './CrimsonRoseMark.js';
import { getEffectiveUserLevel, safeJson } from '../utils/logic.js';
import { formatHandle } from '../utils/cosmetics.js';
import { ReviewCatalogItem, LeaderboardEntry } from '../types/index.js';
import {
  Home,
  Disc3,
  Gamepad2,
  Star,
  MessageSquare,
  Sparkles,
  Trophy,
  ShoppingBag,
  User,
  Shield,
  Search,
  X,
  Menu,
  PanelLeftClose,
  Play,
  LogOut,
  Globe,
  Compass,
  ChevronRight,
} from 'lucide-react';

interface NavbarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
}

interface SearchIndexCache {
  albums: ReviewCatalogItem[];
  singles: ReviewCatalogItem[];
  tracks: ReviewCatalogItem[];
  members: LeaderboardEntry[];
  fetchedAt: number;
}

const SEARCH_CACHE_TTL = 60_000;
let globalSearchCache: SearchIndexCache | null = null;
const DEFAULT_AVATAR = '/assets/aistudio/photo_2026-09-21_19-56-44_8c854c0f.jpg';

export const Navbar: React.FC<NavbarProps> = React.memo(({ currentTab, onSelectTab }) => {
  const { lang, setLang } = useI18n();
  const { user, openAuth, logout } = useAuth();
  const { playTrack } = usePlayer();

  const [sidebarPinned, setSidebarPinned] = useState(false);
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [claimableQuestsCount, setClaimableQuestsCount] = useState<number>(0);

  // Live global search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchData, setSearchData] = useState<SearchIndexCache | null>(globalSearchCache);
  const [searchLoading, setSearchLoading] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [activeGamesLeaderboard, setActiveGamesLeaderboard] = useState(false);

  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  const isSidebarExpanded = sidebarPinned || sidebarHovered;
  const isAdminOrMod = Boolean(user && (user.role_id === 'admin' || user.role_id === 'moderator'));
  const userLevel = user ? getEffectiveUserLevel(user) : 1;

  // Track if currently viewing the Leaderboard tab inside Games
  useEffect(() => {
    const syncGamesSubtab = () => {
      if (currentTab !== 'games') {
        setActiveGamesLeaderboard(false);
        return;
      }
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      setActiveGamesLeaderboard(tabParam === 'leaderboard');
    };
    syncGamesSubtab();
    const onOpenGamesTab = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      setActiveGamesLeaderboard(detail === 'leaderboard');
    };
    window.addEventListener('popstate', syncGamesSubtab);
    window.addEventListener('open-games-tab', onOpenGamesTab);
    return () => {
      window.removeEventListener('popstate', syncGamesSubtab);
      window.removeEventListener('open-games-tab', onOpenGamesTab);
    };
  }, [currentTab]);

  // Claimable quests badge sync
  useEffect(() => {
    if (!user?.id) {
      setClaimableQuestsCount(0);
      return;
    }
    if (typeof user.claimable_quests_count === 'number') {
      setClaimableQuestsCount(user.claimable_quests_count);
    }
    const fetchClaimable = () => {
      authFetch('/api/quests', { cache: 'no-store' })
        .then((res) => (res.ok ? safeJson<any>(res, null) : null))
        .then((data) => {
          if (typeof data?.claimable_count === 'number') {
            setClaimableQuestsCount(data.claimable_count);
          }
        })
        .catch(() => {});
    };
    const onRefreshQuests = (e: Event) => {
      const detail = (e as CustomEvent<{ claimableCount?: number }>).detail;
      if (typeof detail?.claimableCount === 'number') {
        setClaimableQuestsCount(detail.claimableCount);
      } else {
        fetchClaimable();
      }
    };
    window.addEventListener('aod-quests-refresh', onRefreshQuests);
    return () => window.removeEventListener('aod-quests-refresh', onRefreshQuests);
  }, [user?.id, user?.claimable_quests_count]);

  // Load real catalog + members for live search on demand
  const ensureSearchIndex = useCallback(async () => {
    if (globalSearchCache && Date.now() - globalSearchCache.fetchedAt < SEARCH_CACHE_TTL) {
      setSearchData(globalSearchCache);
      return;
    }
    setSearchLoading(true);
    try {
      const [catRes, lbRes] = await Promise.all([
        fetch('/api/reviews/catalog', { cache: 'no-store' }),
        fetch('/api/games/leaderboard?timeframe=all&game=all', { cache: 'no-store' }),
      ]);
      const catJson = catRes.ok ? await safeJson<any>(catRes, {}) : {};
      const lbJson = lbRes.ok ? await safeJson<any>(lbRes, {}) : {};
      const next: SearchIndexCache = {
        albums: Array.isArray(catJson.albums) ? catJson.albums : [],
        singles: Array.isArray(catJson.singles) ? catJson.singles : [],
        tracks: Array.isArray(catJson.tracks) ? catJson.tracks : [],
        members: Array.isArray(lbJson.leaders) ? lbJson.leaders : [],
        fetchedAt: Date.now(),
      };
      globalSearchCache = next;
      setSearchData(next);
    } catch {
      // Non-fatal
    } finally {
      setSearchLoading(false);
    }
  }, []);

  // Outside clicks & Escape closing
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchFocused(false);
        setMobileSearchOpen(false);
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (mobileSearchOpen) {
      ensureSearchIndex();
      window.setTimeout(() => mobileSearchInputRef.current?.focus(), 60);
    }
  }, [mobileSearchOpen, ensureSearchIndex]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!searchData) {
      return { releases: [], tracks: [], members: [], hasQuery: q.length > 0 };
    }
    const allReleases = [...searchData.albums, ...searchData.singles];
    if (!q) {
      return {
        releases: allReleases.slice(0, 4),
        tracks: searchData.tracks.slice(0, 3),
        members: searchData.members.slice(0, 3),
        hasQuery: false,
      };
    }
    const releases = allReleases
      .filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          (r.subtitle || '').toLowerCase().includes(q) ||
          String(r.release_year || '').includes(q)
      )
      .slice(0, 5);
    const tracks = searchData.tracks
      .filter(
        (tr) =>
          tr.title.toLowerCase().includes(q) ||
          (tr.album_title || '').toLowerCase().includes(q)
      )
      .slice(0, 5);
    const members = searchData.members
      .filter(
        (m) =>
          (m.display_name || '').toLowerCase().includes(q) ||
          (m.nickname || '').toLowerCase().includes(q)
      )
      .slice(0, 5);
    return { releases, tracks, members, hasQuery: true };
  }, [searchData, searchQuery]);

  const openLeaderboard = useCallback(() => {
    setActiveGamesLeaderboard(true);
    window.dispatchEvent(
      new CustomEvent('navigate-notification', {
        detail: { targetLink: '/games?tab=leaderboard' },
      })
    );
  }, []);

  const openGlobalShop = useCallback(() => {
    setUserMenuOpen(false);
    window.dispatchEvent(new CustomEvent('open-global-shop'));
  }, []);

  const handleOpenReleaseFromSearch = (item: ReviewCatalogItem) => {
    setSearchFocused(false);
    setMobileSearchOpen(false);
    setSearchQuery('');
    const link =
      item.target_type === 'single'
        ? `/archive?single=${encodeURIComponent(item.target_id)}`
        : `/archive?album=${encodeURIComponent(item.album_id || item.target_id)}`;
    window.dispatchEvent(
      new CustomEvent('navigate-notification', {
        detail: {
          targetType: item.target_type === 'single' ? 'single' : 'album',
          targetId: item.album_id || item.target_id,
          targetLink: link,
        },
      })
    );
  };

  const handlePlayTrackFromSearch = (item: ReviewCatalogItem, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (item.audio_url || item.has_local_audio) {
      playTrack({
        id: item.target_id,
        title: item.title,
        album_id: item.album_id || undefined,
        album_title: item.album_title || 'deathmarried',
        cover_url: item.cover_url || '',
        audio_url: item.audio_url || '',
        has_local_audio: item.has_local_audio,
        duration_seconds: item.duration_seconds || 0,
      });
    } else {
      handleOpenReleaseFromSearch(item);
    }
    setSearchFocused(false);
    setMobileSearchOpen(false);
  };

  const handleOpenMemberFromSearch = (nickname: string) => {
    setSearchFocused(false);
    setMobileSearchOpen(false);
    setSearchQuery('');
    window.dispatchEvent(new CustomEvent('navigate-profile', { detail: nickname }));
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    setSearchFocused(false);
    setMobileSearchOpen(false);
    if (!q) return;
    onSelectTab('archive');
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('archive-apply-search', { detail: q }));
    }, 100);
  };

  // Sidebar grouped navigation structure
  const primaryNavItems = [
    { id: 'home', label: lang === 'ru' ? 'Главная' : 'Home', icon: Home, active: currentTab === 'home', onClick: () => onSelectTab('home') },
    { id: 'archive', label: lang === 'ru' ? 'Архив релизов' : 'Archive', icon: Disc3, active: currentTab === 'archive', onClick: () => onSelectTab('archive') },
    {
      id: 'games',
      label: lang === 'ru' ? 'Игры и испытания' : 'Games',
      icon: Gamepad2,
      active: currentTab === 'games' && !activeGamesLeaderboard,
      onClick: () => {
        setActiveGamesLeaderboard(false);
        onSelectTab('games');
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('open-games-tab', { detail: 'guess' }));
        }, 60);
      },
    },
    { id: 'reviews', label: lang === 'ru' ? 'Рецензии' : 'Reviews', icon: Star, active: currentTab === 'reviews', onClick: () => onSelectTab('reviews') },
  ];

  const communityNavItems = [
    { id: 'community', label: lang === 'ru' ? 'Форум' : 'Forum', icon: MessageSquare, active: currentTab === 'community', onClick: () => onSelectTab('community') },
    { id: 'creations', label: lang === 'ru' ? 'Творчество' : 'Creations', icon: Sparkles, active: currentTab === 'creations', onClick: () => onSelectTab('creations') },
    { id: 'leaderboard', label: lang === 'ru' ? 'Рейтинг ТОП' : 'Top Ranking', icon: Trophy, active: currentTab === 'games' && activeGamesLeaderboard, onClick: openLeaderboard },
  ];

  const portalNavItems = [
    { id: 'shop', label: lang === 'ru' ? 'Магазин' : 'Shop', icon: ShoppingBag, active: false, onClick: openGlobalShop },
    {
      id: 'profile',
      label: lang === 'ru' ? 'Профиль' : 'Profile',
      icon: User,
      active: currentTab === 'profile',
      badge: claimableQuestsCount > 0 ? claimableQuestsCount : undefined,
      onClick: () => {
        if (!user) {
          openAuth('login');
        } else {
          onSelectTab('profile');
        }
      },
    },
    ...(isAdminOrMod
      ? [{ id: 'admin', label: lang === 'ru' ? 'Админ-панель' : 'Admin', icon: Shield, active: currentTab === 'admin', onClick: () => onSelectTab('admin') }]
      : []),
  ];

  const isFeedActive = currentTab === 'reviews' || currentTab === 'community' || currentTab === 'creations';

  const renderSearchResultsList = () => {
    const { releases, tracks, members, hasQuery } = searchResults;
    const totalCount = releases.length + tracks.length + members.length;

    if (searchLoading && !searchData) {
      return (
        <div className="p-5 text-center text-xs text-[#636975]">
          {lang === 'ru' ? 'Загрузка каталога…' : 'Loading catalog…'}
        </div>
      );
    }

    if (totalCount === 0) {
      return (
        <div className="p-5 text-center space-y-1.5">
          <p className="text-sm font-medium text-[#E4E7EC]">
            {lang === 'ru' ? 'Ничего не найдено' : 'No results found'}
          </p>
          <p className="text-xs text-[#636975]">
            {lang === 'ru'
              ? 'Попробуйте название альбома, трека или ник участника'
              : 'Try an album, track title, or member handle'}
          </p>
        </div>
      );
    }

    return (
      <div className="max-h-[68dvh] overflow-y-auto divide-y divide-[rgba(228,231,236,0.06)]">
        {releases.length > 0 && (
          <div className="p-2.5 space-y-1">
            <div className="px-2.5 py-1 flex items-center justify-between text-[11px] font-medium text-[#636975]">
              <span>{hasQuery ? (lang === 'ru' ? 'Релизы' : 'Releases') : (lang === 'ru' ? 'Релизы в архиве' : 'Featured releases')}</span>
              <button
                type="button"
                onClick={() => {
                  setSearchFocused(false);
                  setMobileSearchOpen(false);
                  onSelectTab('archive');
                }}
                className="text-[#A8AEBA] hover:text-[#E4E7EC] inline-flex items-center gap-0.5 cursor-pointer"
              >
                <span>{lang === 'ru' ? 'Весь архив' : 'All'}</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
            {releases.map((item) => (
              <button
                key={`${item.target_type}:${item.target_id}`}
                type="button"
                onClick={() => handleOpenReleaseFromSearch(item)}
                className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.04] text-left transition-colors cursor-pointer"
              >
                <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#0E0E12] border border-[rgba(228,231,236,0.06)] shrink-0">
                  {item.cover_url ? (
                    <ProxiedImage src={item.cover_url} alt={item.title} className="w-full h-full object-cover" />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[#E4E7EC] truncate">{item.title}</div>
                  <div className="text-[11px] text-[#636975] truncate tabular-nums">
                    {item.subtitle || (item.target_type === 'single' ? 'Сингл' : 'Альбом')}
                    {item.release_year ? ` · ${item.release_year}` : ''}
                  </div>
                </div>
                {item.avg_score !== null && (
                  <span className="text-xs font-medium text-[#A8AEBA] tabular-nums shrink-0">
                    {item.avg_score}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {tracks.length > 0 && (
          <div className="p-2.5 space-y-1">
            <div className="px-2.5 py-1 text-[11px] font-medium text-[#636975]">
              {lang === 'ru' ? 'Треки' : 'Tracks'}
            </div>
            {tracks.map((tr) => (
              <div
                key={`track:${tr.target_id}`}
                onClick={() => handleOpenReleaseFromSearch(tr)}
                className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.04] transition-colors cursor-pointer"
              >
                <div className="relative w-9 h-9 rounded-lg overflow-hidden bg-[#0E0E12] border border-[rgba(228,231,236,0.06)] shrink-0">
                  {tr.cover_url ? (
                    <ProxiedImage src={tr.cover_url} alt={tr.title} className="w-full h-full object-cover" />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[#E4E7EC] truncate">{tr.title}</div>
                  <div className="text-[11px] text-[#636975] truncate">
                    {tr.album_title || 'deathmarried'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => handlePlayTrackFromSearch(tr, e)}
                  className="w-8 h-8 rounded-full bg-[#7A141A] hover:bg-[#8B1E24] text-[#E4E7EC] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                  aria-label={`Play ${tr.title}`}
                >
                  <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {members.length > 0 && (
          <div className="p-2.5 space-y-1">
            <div className="px-2.5 py-1 text-[11px] font-medium text-[#636975]">
              {lang === 'ru' ? 'Участники сообщества' : 'Members'}
            </div>
            {members.map((m) => {
              const lvl = getEffectiveUserLevel(m);
              return (
                <button
                  key={m.id || m.nickname}
                  type="button"
                  onClick={() => handleOpenMemberFromSearch(m.nickname)}
                  className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.04] text-left transition-colors cursor-pointer"
                >
                  <ProxiedImage
                    src={m.avatar_url || DEFAULT_AVATAR}
                    alt={m.display_name || m.nickname}
                    className="w-9 h-9 rounded-full object-cover border border-[rgba(228,231,236,0.1)] shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[#E4E7EC] truncate">
                      {m.display_name || m.nickname}
                    </div>
                    <div className="text-[11px] text-[#636975] truncate">
                      {formatHandle(m.nickname)}
                    </div>
                  </div>
                  <span className="text-[11px] text-[#A8AEBA] tabular-nums shrink-0">
                    {lang === 'ru' ? `Ур. ${lvl}` : `Lv. ${lvl}`}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* ==================================================================== */}
      {/* DESKTOP LEFT EXPANDABLE MATTE ARCHIVAL SIDEBAR RAIL (64px -> 252px)  */}
      {/* ==================================================================== */}
      <aside
        onMouseEnter={() => setSidebarHovered(true)}
        onMouseLeave={() => setSidebarHovered(false)}
        aria-label="Primary sidebar navigation"
        className={`hidden xl:flex fixed top-0 left-0 bottom-0 z-50 flex-col aod-liquid-glass-sidebar transition-[width] duration-200 ease-out overflow-hidden ${
          isSidebarExpanded ? 'w-[252px]' : 'w-16'
        }`}
      >
        {/* Top corner menu toggle aligned with 64px top header */}
        <div className="h-16 px-3 flex items-center justify-between border-b border-[rgba(228,231,236,0.06)] shrink-0">
          <button
            type="button"
            onClick={() => setSidebarPinned((v) => !v)}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[#A8AEBA] hover:text-[#E4E7EC] hover:bg-white/[0.04] transition-colors cursor-pointer shrink-0"
            title={sidebarPinned ? (lang === 'ru' ? 'Свернуть меню' : 'Collapse sidebar') : (lang === 'ru' ? 'Закрепить меню' : 'Pin sidebar')}
            aria-label="Toggle sidebar"
          >
            {sidebarPinned ? <PanelLeftClose className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          {isSidebarExpanded && (
            <button
              type="button"
              onClick={() => onSelectTab('home')}
              className="flex items-center gap-2 min-w-0 flex-1 pl-1.5 text-left cursor-pointer"
            >
              <CrimsonRoseMark size="xs" withGlow={false} />
              <span className="aod-serif-brand text-[10.5px] leading-tight tracking-[0.16em] text-[#E4E7EC] truncate">
                APOSTLES
              </span>
            </button>
          )}
        </div>

        {/* Scrollable icon/label rail */}
        <nav className="flex-1 overflow-y-auto no-scrollbar py-3 px-2.5 space-y-4">
          {/* Group 1: Main */}
          <div className="space-y-1">
            {primaryNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  title={!isSidebarExpanded ? item.label : undefined}
                  className={`w-full h-11 rounded-xl flex items-center gap-3 px-2.5 transition-colors cursor-pointer relative ${
                    item.active
                      ? 'bg-[#190B0D] text-[#E4E7EC] border border-[#8B1E24]/45'
                      : 'text-[#8B919E] hover:text-[#E4E7EC] hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <Icon className={`w-[18px] h-[18px] shrink-0 ${item.active ? 'text-[#E4E7EC]' : ''}`} />
                  <span
                    className={`text-[13px] font-medium whitespace-nowrap transition-opacity duration-150 ${
                      isSidebarExpanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Group 2: Community */}
          <div className="space-y-1 pt-2.5 border-t border-[rgba(228,231,236,0.06)]">
            {isSidebarExpanded && (
              <div className="px-2.5 pb-1 text-[10.5px] uppercase tracking-[0.16em] text-[#636975]">
                {lang === 'ru' ? 'Сообщество' : 'Community'}
              </div>
            )}
            {communityNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  title={!isSidebarExpanded ? item.label : undefined}
                  className={`w-full h-11 rounded-xl flex items-center gap-3 px-2.5 transition-colors cursor-pointer ${
                    item.active
                      ? 'bg-[#190B0D] text-[#E4E7EC] border border-[#8B1E24]/45'
                      : 'text-[#8B919E] hover:text-[#E4E7EC] hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <Icon className={`w-[18px] h-[18px] shrink-0 ${item.active ? 'text-[#E4E7EC]' : ''}`} />
                  <span
                    className={`text-[13px] font-medium whitespace-nowrap transition-opacity duration-150 ${
                      isSidebarExpanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Group 3: Portal & Account */}
          <div className="space-y-1 pt-2.5 border-t border-[rgba(228,231,236,0.06)]">
            {isSidebarExpanded && (
              <div className="px-2.5 pb-1 text-[10.5px] uppercase tracking-[0.16em] text-[#636975]">
                {lang === 'ru' ? 'Аккаунт и магазин' : 'Account & Shop'}
              </div>
            )}
            {portalNavItems.map((item) => {
              const Icon = item.icon;
              const badge = 'badge' in item ? item.badge : undefined;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  title={!isSidebarExpanded ? item.label : undefined}
                  className={`w-full h-11 rounded-xl flex items-center gap-3 px-2.5 transition-colors cursor-pointer relative ${
                    item.active
                      ? 'bg-[#190B0D] text-[#E4E7EC] border border-[#8B1E24]/45'
                      : 'text-[#8B919E] hover:text-[#E4E7EC] hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <div className="relative shrink-0">
                    <Icon className="w-[18px] h-[18px]" />
                    {badge && !isSidebarExpanded && (
                      <span className="absolute -top-1 -right-1 w-1.5 h-1.5 rounded-full bg-[#8B1E24]" />
                    )}
                  </div>
                  <span
                    className={`text-[13px] font-medium whitespace-nowrap flex-1 text-left transition-opacity duration-150 ${
                      isSidebarExpanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`}
                  >
                    {item.label}
                  </span>
                  {badge && isSidebarExpanded && (
                    <span className="px-1.5 py-0.5 rounded bg-[#7A141A] text-[#E4E7EC] text-[10px] font-medium tabular-nums">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Rail Footer: Language Toggle */}
        <div className="p-2.5 border-t border-[rgba(228,231,236,0.06)] shrink-0">
          <button
            type="button"
            onClick={() => setLang(lang === 'ru' ? 'en' : 'ru')}
            title={lang === 'ru' ? 'Переключить на English' : 'Switch to Русский'}
            className="w-full h-10 rounded-xl flex items-center gap-3 px-2.5 text-[#636975] hover:text-[#E4E7EC] hover:bg-white/[0.04] transition-colors cursor-pointer"
          >
            <Globe className="w-[17px] h-[17px] shrink-0" />
            <span
              className={`text-xs font-medium whitespace-nowrap transition-opacity duration-150 ${
                isSidebarExpanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              {lang === 'ru' ? 'Язык: Русский' : 'Language: English'}
            </span>
          </button>
        </div>
      </aside>

      {/* ==================================================================== */}
      {/* STICKY MATTE TOP HEADER (Desktop + Mobile)                           */}
      {/* ==================================================================== */}
      <header className="sticky top-0 z-30 w-full aod-liquid-glass-bar border-b xl:pl-16">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 lg:px-7 h-14 xl:h-16 flex items-center justify-between gap-3">
          {/* Left: Official Rose Emblem + APOSTLES OF DEATHMARRIED Wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="flex items-center gap-2.5 sm:gap-3 shrink-0 cursor-pointer group"
          >
            <CrimsonRoseMark size="sm" />
            <div className="text-left leading-none">
              <span className="aod-serif-brand block text-[11px] sm:text-[13px] lg:text-[14px] tracking-[0.16em] sm:tracking-[0.2em] text-[#E4E7EC] group-hover:text-white whitespace-nowrap">
                APOSTLES OF DEATHMARRIED
              </span>
            </div>
          </button>

          {/* Center: Clean Matte Global Search (Desktop & Tablet) */}
          <div ref={searchContainerRef} className="hidden md:block flex-1 max-w-xl relative">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="w-4 h-4 text-[#636975] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => {
                  setSearchFocused(true);
                  ensureSearchIndex();
                }}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchFocused(true);
                  ensureSearchIndex();
                }}
                placeholder={
                  lang === 'ru'
                    ? 'Поиск по релизам, трекам и участникам'
                    : 'Search releases, tracks, and members'
                }
                className="w-full h-10 pl-10 pr-9 rounded-xl bg-[#0D0D10] hover:bg-[#111116] focus:bg-[#111116] border border-[rgba(228,231,236,0.07)] focus:border-[#8B1E24]/60 text-sm text-[#E4E7EC] placeholder:text-[#636975] outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#636975] hover:text-[#E4E7EC] cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </form>

            {searchFocused && (
              <div className="absolute left-0 right-0 top-[calc(100%+8px)] rounded-2xl aod-liquid-glass-modal overflow-hidden z-50 aod-modal-panel">
                {renderSearchResultsList()}
              </div>
            )}
          </div>

          {/* Right: Guest Auth Actions OR Signed-in User Chip + Notifications + Shop */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Mobile search trigger */}
            <button
              type="button"
              onClick={() => setMobileSearchOpen(true)}
              className="md:hidden min-w-[40px] min-h-[40px] rounded-xl aod-glass-btn flex items-center justify-center text-[#A8AEBA] hover:text-[#E4E7EC] cursor-pointer"
              aria-label={lang === 'ru' ? 'Поиск' : 'Search'}
            >
              <Search className="w-4 h-4" />
            </button>

            {user ? (
              <>
                <button
                  type="button"
                  onClick={openGlobalShop}
                  className="hidden sm:inline-flex items-center gap-1.5 h-10 px-3 rounded-xl aod-glass-btn text-xs font-medium text-[#A8AEBA] hover:text-[#E4E7EC] cursor-pointer"
                  title={lang === 'ru' ? 'Магазин кастомизации' : 'Customization Shop'}
                >
                  <ShoppingBag className="w-4 h-4 text-[#8B1E24]" />
                  <span className="hidden lg:inline">{lang === 'ru' ? 'Магазин' : 'Shop'}</span>
                </button>

                <NotificationCenter />

                {/* User Chip with Unified Level & XP */}
                <div ref={userMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setUserMenuOpen((v) => !v)}
                    className="flex items-center gap-2.5 h-10 pl-1.5 pr-2.5 sm:pr-3 rounded-xl aod-glass-btn cursor-pointer"
                  >
                    <div className="relative shrink-0">
                      <ProxiedImage
                        src={user.avatar_url || DEFAULT_AVATAR}
                        alt={user.display_name || user.nickname}
                        className="w-7 h-7 rounded-full object-cover border border-[rgba(228,231,236,0.12)]"
                      />
                      {claimableQuestsCount > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#8B1E24] ring-2 ring-[#0B0B0E]" />
                      )}
                    </div>
                    <div className="text-left leading-tight hidden sm:block">
                      <div className="text-xs font-medium text-[#E4E7EC] max-w-[112px] truncate">
                        {user.display_name || user.nickname}
                      </div>
                      <div className="text-[10.5px] text-[#636975] tabular-nums">
                        {lang === 'ru' ? `Ур. ${userLevel}` : `Lv. ${userLevel}`} ·{' '}
                        <span className="text-[#A8AEBA]">{Number(user.xp || 0).toLocaleString()} XP</span>
                      </div>
                    </div>
                    <span className="sm:hidden text-[11px] font-medium text-[#E4E7EC] tabular-nums">
                      {lang === 'ru' ? `Ур.${userLevel}` : `L${userLevel}`}
                    </span>
                  </button>

                  {userMenuOpen && (
                    <div className="absolute right-0 top-[calc(100%+8px)] w-60 rounded-2xl aod-liquid-glass-modal p-2 space-y-1 z-50 aod-modal-panel">
                      <div className="px-3 py-2 border-b border-[rgba(228,231,236,0.06)]">
                        <div className="text-sm font-medium text-[#E4E7EC] truncate">
                          {user.display_name || user.nickname}
                        </div>
                        <div className="text-xs text-[#636975] flex items-center justify-between mt-0.5 tabular-nums">
                          <span>{formatHandle(user.nickname)}</span>
                          <span className="text-[#A8AEBA]">
                            {Number(user.xp || 0).toLocaleString()} XP
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          onSelectTab('profile');
                        }}
                        className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium text-[#A8AEBA] hover:text-[#E4E7EC] hover:bg-white/[0.04] cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <User className="w-4 h-4" />
                          {lang === 'ru' ? 'Мой профиль' : 'My Profile'}
                        </span>
                        {claimableQuestsCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#7A141A] text-[#E4E7EC] text-[10px] font-medium tabular-nums">
                            +{claimableQuestsCount}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={openGlobalShop}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-[#A8AEBA] hover:text-[#E4E7EC] hover:bg-white/[0.04] cursor-pointer"
                      >
                        <ShoppingBag className="w-4 h-4 text-[#8B1E24]" />
                        {lang === 'ru' ? 'Магазин кастомизации' : 'Customization Shop'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          openLeaderboard();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-[#A8AEBA] hover:text-[#E4E7EC] hover:bg-white/[0.04] cursor-pointer"
                      >
                        <Trophy className="w-4 h-4 text-[#A8AEBA]" />
                        {lang === 'ru' ? 'Рейтинг ТОП' : 'Leaderboard'}
                      </button>

                      {isAdminOrMod && (
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            onSelectTab('admin');
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-[#D29AA0] hover:text-[#E4E7EC] hover:bg-[#7A141A]/20 cursor-pointer"
                        >
                          <Shield className="w-4 h-4" />
                          {lang === 'ru' ? 'Админ-панель' : 'Admin Panel'}
                        </button>
                      )}

                      <div className="pt-1 border-t border-[rgba(228,231,236,0.06)] flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setLang(lang === 'ru' ? 'en' : 'ru')}
                          className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-[#636975] hover:text-[#E4E7EC] hover:bg-white/[0.04] cursor-pointer"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>{lang.toUpperCase()}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            logout();
                          }}
                          className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-[#C85A62] hover:bg-[#7A141A]/18 cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>{lang === 'ru' ? 'Выйти' : 'Sign out'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Guest Auth Buttons */
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="h-9 sm:h-10 px-3 sm:px-4 rounded-xl aod-glass-btn text-xs sm:text-[13px] font-medium text-[#A8AEBA] hover:text-[#E4E7EC] whitespace-nowrap cursor-pointer"
                >
                  {lang === 'ru' ? 'Войти' : 'Sign In'}
                </button>
                <button
                  type="button"
                  onClick={() => openAuth('register')}
                  className="aod-crimson-sheen h-9 sm:h-10 px-3.5 sm:px-4 rounded-xl bg-[#7A141A] hover:bg-[#8B1E24] text-[#E4E7EC] text-xs sm:text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer"
                >
                  {lang === 'ru' ? 'Регистрация' : 'Register'}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ==================================================================== */}
      {/* MOBILE LIVE SEARCH OVERLAY                                           */}
      {/* ==================================================================== */}
      {mobileSearchOpen && (
        <div className="md:hidden fixed inset-0 z-[70] bg-[#060608]/96 backdrop-blur-lg flex flex-col animate-fadeIn">
          <div className="p-3 border-b border-[rgba(228,231,236,0.07)] flex items-center gap-2">
            <form onSubmit={handleSearchSubmit} className="relative flex-1">
              <Search className="w-4 h-4 text-[#636975] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={mobileSearchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  lang === 'ru'
                    ? 'Поиск по релизам, трекам и людям…'
                    : 'Search releases, tracks, members…'
                }
                className="w-full h-11 pl-10 pr-9 rounded-xl bg-[#0E0E12] border border-[rgba(228,231,236,0.1)] focus:border-[#8B1E24] text-sm text-[#E4E7EC] placeholder:text-[#636975] outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#636975] hover:text-[#E4E7EC] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </form>
            <button
              type="button"
              onClick={() => setMobileSearchOpen(false)}
              className="min-w-[44px] min-h-[44px] rounded-xl aod-glass-btn flex items-center justify-center text-[#A8AEBA] cursor-pointer"
              aria-label="Close search"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-2 py-2">
            {renderSearchResultsList()}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MOBILE BOTTOM NAVIGATION DOCK (5 touch targets >= 44px)              */}
      {/* ==================================================================== */}
      <nav
        aria-label="Mobile bottom navigation"
        className="xl:hidden fixed bottom-0 left-0 right-0 z-40 aod-liquid-glass-bar border-t pb-[env(safe-area-inset-bottom)]"
      >
        <div className="max-w-lg mx-auto px-1.5 h-16 grid grid-cols-5 items-center">
          {(
            [
              { id: 'home', label: lang === 'ru' ? 'Главная' : 'Home', icon: Home, active: currentTab === 'home', onClick: () => onSelectTab('home') },
              { id: 'archive', label: lang === 'ru' ? 'Архив' : 'Archive', icon: Disc3, active: currentTab === 'archive', onClick: () => onSelectTab('archive') },
              { id: 'games', label: lang === 'ru' ? 'Игры' : 'Games', icon: Gamepad2, active: currentTab === 'games', onClick: () => onSelectTab('games') },
              { id: 'feed', label: lang === 'ru' ? 'Лента' : 'Feed', icon: Compass, active: isFeedActive, onClick: () => onSelectTab(isFeedActive ? currentTab : 'reviews') },
              {
                id: 'profile',
                label: lang === 'ru' ? 'Профиль' : 'Profile',
                icon: User,
                active: currentTab === 'profile' || currentTab === 'admin',
                badge: claimableQuestsCount > 0 ? claimableQuestsCount : undefined,
                onClick: () => {
                  if (!user) {
                    openAuth('login');
                  } else {
                    onSelectTab('profile');
                  }
                },
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const badge = 'badge' in item ? item.badge : undefined;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors relative cursor-pointer ${
                  item.active ? 'text-[#E4E7EC]' : 'text-[#636975] hover:text-[#A8AEBA]'
                }`}
              >
                {item.active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1 w-5 h-[2px] rounded-full bg-[#8B1E24]"
                  />
                )}
                <div className="relative">
                  <Icon className={`w-5 h-5 ${item.active ? 'text-[#E4E7EC]' : ''}`} />
                  {badge && (
                    <span className="absolute -top-1 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#7A141A] text-[9px] font-medium text-[#E4E7EC] flex items-center justify-center tabular-nums">
                      {badge}
                    </span>
                  )}
                </div>
                <span className={`text-[10.5px] leading-none ${item.active ? 'font-medium text-[#E4E7EC]' : 'font-normal'}`}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
});

Navbar.displayName = 'Navbar';
