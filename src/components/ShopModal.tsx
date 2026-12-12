import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth, authFetch } from '../context/AuthContext.js';
import { useI18n } from '../context/I18nContext.js';
import { ShopItem, ShopCategory, ItemRarity } from '../types/index.js';
import { dispatchAchievementUnlocked } from './AchievementToast.js';
import { ProxiedImage } from './ProxiedMedia.js';
import { ModalPortal } from './ModalPortal.js';
import { safeJson, getEffectiveUserLevel } from '../utils/logic.js';
import {
  RARITY_CONFIG,
  CATEGORY_LABELS,
  renderEquippedBadge,
  renderEquippedTitle,
  renderProfileBanner,
  isAnimatedBanner,
  getProfileThemeStyle,
  renderProfileEffectOverlay,
  formatHandle,
} from '../utils/cosmetics.js';
import confetti from 'canvas-confetti';
import {
  X,
  Check,
  ShoppingBag,
  ShieldCheck,
  Filter,
  Eye,
  RotateCcw,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface ShopModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHOP_CATEGORIES: ShopCategory[] = ['title', 'banner', 'frame', 'effect', 'name_style', 'badge', 'theme'];
const RARITY_FILTERS: Array<'all' | ItemRarity> = ['all', 'common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];

type PinnedPreviewMap = Partial<Record<ShopCategory, { id: string; value: string; name: string }>>;
type HoverPreviewMap = Partial<Record<ShopCategory, string>>;

export const ShopModal: React.FC<ShopModalProps> = ({ isOpen, onClose }) => {
  const { user, refresh, patchUser, openAuth } = useAuth();
  const { t, lang } = useI18n();

  const [items, setItems] = useState<ShopItem[]>([]);
  const [activeCategory, setActiveCategory] = useState<ShopCategory>('title');
  const [rarityFilter, setRarityFilter] = useState<'all' | ItemRarity>('all');
  const [ownershipFilter, setOwnershipFilter] = useState<'all' | 'owned' | 'available'>('all');
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);

  // Supports both click-to-pin preview (mobile + desktop multi-layer mixing) and desktop hover preview
  const [pinnedPreviews, setPinnedPreviews] = useState<PinnedPreviewMap>({});
  const [hoverPreviews, setHoverPreviews] = useState<HoverPreviewMap>({});

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const itemsCountRef = useRef(0);
  itemsCountRef.current = items.length;

  const [catalogError, setCatalogError] = useState<string | null>(null);

  const loadItems = useCallback(async (silent: boolean = false) => {
    if (!silent && itemsCountRef.current === 0) {
      setLoading(true);
    }
    setCatalogError(null);
    try {
      const res = await authFetch('/api/shop/items', { cache: 'no-store' });
      const data = await safeJson<{ items?: ShopItem[]; error?: string }>(res, { items: [] });
      if (res.ok) {
        setItems(data.items || []);
      } else {
        setCatalogError(data.error || 'Failed to load catalog');
      }
    } catch (e: any) {
      console.error(e);
      setCatalogError(e?.message || 'Network error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    loadItems(itemsCountRef.current > 0);
    setErrorMsg(null);
    setSuccessMsg(null);
    setPinnedPreviews({});
    setHoverPreviews({});
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, loadItems]);

  const filteredItems = useMemo(
    () =>
      items.filter((it) => {
        if (it.category !== activeCategory) return false;
        if (rarityFilter !== 'all' && it.rarity !== rarityFilter) return false;
        if (ownershipFilter === 'owned' && !it.is_owned) return false;
        if (ownershipFilter === 'available' && it.is_owned) return false;
        return true;
      }),
    [items, activeCategory, rarityFilter, ownershipFilter]
  );

  const ownedCount = useMemo(() => items.filter((it) => it.is_owned).length, [items]);
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const it of items) {
      counts[it.category] = (counts[it.category] || 0) + 1;
    }
    return counts;
  }, [items]);
  const pinnedList = useMemo(
    () =>
      Object.entries(pinnedPreviews).filter(([, v]) => Boolean(v)) as Array<
        [ShopCategory, { id: string; value: string; name: string }]
      >,
    [pinnedPreviews]
  );

  if (!isOpen) return null;

  const userLevel = user ? getEffectiveUserLevel(user) : 1;

  const handleTogglePinPreview = (item: ShopItem) => {
    const label = lang === 'ru' ? item.name_ru : item.name_en;
    setPinnedPreviews((prev) => {
      if (prev[item.category]?.id === item.id) {
        const next = { ...prev };
        delete next[item.category];
        return next;
      }
      setMobilePreviewOpen(true);
      return {
        ...prev,
        [item.category]: { id: item.id, value: item.preview_value, name: label },
      };
    });
  };

  const handleBuy = async (item: ShopItem) => {
    if (!user) {
      onClose();
      openAuth('login');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setActionLoading(item.id);
    try {
      const res = await authFetch('/api/shop/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item_id: item.id }),
      });
      const data = await safeJson<{
        error?: string;
        item_id?: string;
        new_xp?: number;
        xp?: number;
        total_xp?: number;
        level?: number;
        profile?: any;
        owned_item_ids?: string[];
        newly_unlocked_achievements?: any[];
      }>(res, {});
      if (!res.ok) {
        setErrorMsg(data.error || (lang === 'ru' ? 'Не удалось купить предмет.' : 'Failed to purchase item.'));
      } else {
        confetti({ particleCount: 36, spread: 52, origin: { y: 0.6 } });
        if (data.newly_unlocked_achievements?.length) {
          dispatchAchievementUnlocked(data.newly_unlocked_achievements);
        }
        const ownedSet = new Set<string>(
          Array.isArray(data.owned_item_ids) ? data.owned_item_ids : [item.id]
        );
        ownedSet.add(item.id);
        setItems((prev) =>
          prev.map((it) => (ownedSet.has(it.id) ? { ...it, is_owned: true } : it))
        );
        const nextXp = typeof data.new_xp === 'number' ? data.new_xp : typeof data.xp === 'number' ? data.xp : undefined;
        patchUser((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            ...(nextXp !== undefined ? { xp: nextXp } : { xp: Math.max(0, prev.xp - item.cost_xp) }),
            ...(typeof data.total_xp === 'number' ? { total_xp: data.total_xp } : {}),
            ...(typeof data.level === 'number' ? { level: data.level } : {}),
            ...(data.profile && typeof data.profile === 'object' ? data.profile : {}),
          };
        });
        setSuccessMsg(
          lang === 'ru'
            ? `Предмет «${item.name_ru}» добавлен в вашу коллекцию!`
            : `«${item.name_en}» added to your collection!`
        );
        refresh().catch(() => {});
      }
    } catch (e: any) {
      setErrorMsg(e.message || 'Error occurred');
    } finally {
      setActionLoading(null);
    }
  };

  const handleEquipToggle = async (item: ShopItem, willEquip: boolean) => {
    if (!user) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setActionLoading(item.id);
    try {
      const res = await authFetch('/api/shop/equip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item_id: item.id, equip: willEquip }),
      });
      const data = await safeJson<{
        error?: string;
        is_equipped?: boolean;
        equipped?: Record<string, string | null>;
        newly_unlocked_achievements?: any[];
      }>(res, {});
      if (!res.ok) {
        setErrorMsg(data.error || (lang === 'ru' ? 'Не удалось обновить оформление.' : 'Failed to update equipment.'));
      } else {
        if (data.newly_unlocked_achievements?.length) {
          dispatchAchievementUnlocked(data.newly_unlocked_achievements);
        }
        const effectiveEquipped =
          typeof data.is_equipped === 'boolean' ? data.is_equipped : willEquip;
        setItems((prev) =>
          prev.map((it) => {
            if (it.category !== item.category) return it;
            if (it.id === item.id) return { ...it, is_owned: true, is_equipped: effectiveEquipped };
            return effectiveEquipped ? { ...it, is_equipped: false } : it;
          })
        );
        if (data.equipped && typeof data.equipped === 'object') {
          patchUser(data.equipped as any);
        }
        setSuccessMsg(
          effectiveEquipped
            ? lang === 'ru'
              ? `Оформление «${item.name_ru}» применено к профилю`
              : `Equipped «${item.name_en}»`
            : lang === 'ru'
              ? `Оформление «${item.name_ru}» снято`
              : `Unequipped «${item.name_en}»`
        );
        setPinnedPreviews((prev) => {
          const next = { ...prev };
          delete next[item.category];
          return next;
        });
        refresh().catch(() => {});
      }
    } catch (e: any) {
      setErrorMsg(e.message || 'Error occurred');
    } finally {
      setActionLoading(null);
    }
  };

  // Combined live preview layers: hover overrides pinned overrides equipped
  const activeFrame = hoverPreviews.frame ?? pinnedPreviews.frame?.value ?? user?.equipped_frame;
  const activeBanner =
    hoverPreviews.banner ??
    pinnedPreviews.banner?.value ??
    user?.equipped_banner ??
    'from-[#0e0d12] via-[#16141d] to-[#0c0b0e]';
  const activeNameStyle = hoverPreviews.name_style ?? pinnedPreviews.name_style?.value ?? user?.equipped_name_style;
  const activeBadge = hoverPreviews.badge ?? pinnedPreviews.badge?.value ?? user?.equipped_badge;
  const activeTitle = hoverPreviews.title ?? pinnedPreviews.title?.value ?? user?.equipped_title;
  const activeTheme = hoverPreviews.theme ?? pinnedPreviews.theme?.value ?? user?.equipped_theme;
  const activeEffect = hoverPreviews.effect ?? pinnedPreviews.effect?.value ?? user?.equipped_effect;
  const themeStyle = getProfileThemeStyle(activeTheme);

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center sm:p-4 bg-[#09090B]/85 backdrop-blur-md overflow-y-auto overscroll-contain animate-fadeIn"
        role="dialog"
        aria-modal="true"
        aria-label={t('shopTitle')}
      >
        <div className="relative w-full max-w-5xl aod-liquid-glass-strong rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[94dvh] sm:max-h-[90dvh]">
          {/* Header Bar */}
          <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-[rgba(228,231,236,0.06)] bg-[#09090C]/90">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#7A141A]/20 border border-[#8B1E24]/45 flex items-center justify-center text-[#E6E8EE] shrink-0">
                <ShoppingBag className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="aod-serif-heading text-lg sm:text-xl text-[#E6E8EE] font-normal leading-tight truncate">
                  {t('shopTitle')}
                </h2>
                <p className="text-xs text-[#6E7480] truncate">
                  {lang === 'ru'
                    ? `${items.length} предметов · в коллекции: ${ownedCount}`
                    : `${items.length} items · owned: ${ownedCount}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {user && (
                <div className="flex items-center gap-2.5 px-3 py-1.5 bg-[#070709] border border-[rgba(228,231,236,0.08)] rounded-xl text-xs font-mono tabular-nums">
                  <span className="text-[#E6E8EE] font-medium">{user.xp} XP</span>
                  <span className="hidden sm:inline text-[#8B919E] opacity-40">·</span>
                  <span className="hidden sm:inline text-[#8B919E]">Ур. {userLevel}</span>
                </div>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label={t('closeBtn')}
                className="w-10 h-10 flex items-center justify-center text-[#8B919E] hover:text-[#E6E8EE] rounded-xl hover:bg-white/[0.04] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Informational Note */}
          <div className="px-4 sm:px-6 py-2.5 bg-[#07070A] border-b border-[rgba(228,231,236,0.06)] text-xs text-[#8B919E] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="w-3.5 h-3.5 text-[#A8242C] shrink-0" />
              <span className="truncate">
                {lang === 'ru'
                  ? 'Уровень и общий XP не снижаются при покупках. Примеряйте любые сочетания всех 7 слоёв.'
                  : 'Level & Total XP never drop on purchases. Mix and preview all 7 layers live.'}
              </span>
            </div>

            {/* Mobile Preview Toggle */}
            <button
              type="button"
              onClick={() => setMobilePreviewOpen((v) => !v)}
              className="sm:hidden shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#131318] border border-white/[0.12] text-[11px] font-medium text-[#F1F3F6] cursor-pointer"
            >
              <Eye className="w-3 h-3 text-[#D94B54]" />
              <span>{lang === 'ru' ? 'Образ' : 'Preview'}</span>
              {pinnedList.length > 0 && (
                <span className="text-[10px] font-mono text-[#E8A5AD]">({pinnedList.length})</span>
              )}
              {mobilePreviewOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>

          {/* Feedback Messages */}
          {catalogError && (
            <div className="mx-4 sm:mx-6 mt-3 px-4 py-2.5 rounded-xl bg-[#8B1E24]/15 border border-[#A8242C]/50 text-xs text-[#E8A5AD] flex items-center justify-between gap-3">
              <span>{catalogError}</span>
              <button
                type="button"
                onClick={() => loadItems(false)}
                className="px-3 min-h-[34px] rounded-lg bg-[#1B1B22] hover:bg-[#8B1E24] text-[#F1F3F6] text-xs font-medium cursor-pointer shrink-0 transition-colors"
              >
                {lang === 'ru' ? 'Повторить' : 'Retry'}
              </button>
            </div>
          )}
          {errorMsg && (
            <div className="mx-4 sm:mx-6 mt-3 px-4 py-2.5 rounded-xl bg-[#8B1E24]/15 border border-[#A8242C]/50 text-xs text-[#E8A5AD]">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="mx-4 sm:mx-6 mt-3 px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/[0.2] text-xs text-[#E6E8EE]">
              {successMsg}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
            {/* Interactive Live 7-Layer Profile Card Preview (collapsible on mobile so catalog is immediately reachable) */}
            <div
              className={`${
                mobilePreviewOpen ? 'block' : 'hidden sm:block'
              } rounded-2xl overflow-hidden border transition-colors duration-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] ${themeStyle.cardClass}`}
            >
              <div className="aod-preview-isolate h-24 sm:h-28 w-full relative overflow-hidden bg-[#09090B]">
                {renderProfileBanner(activeBanner)}
                {renderProfileEffectOverlay(activeEffect)}

                <div className="absolute top-2.5 right-3 z-10 flex items-center gap-2">
                  {isAnimatedBanner(activeBanner) && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md bg-black/75 border border-[#A8242C]/50 text-[#E8A5AD]">
                      <Sparkles className="w-2.5 h-2.5" />
                      {lang === 'ru' ? 'Анимация' : 'Animated'}
                    </span>
                  )}
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-black/75 border border-white/[0.14] text-[#C8CDD5]">
                    {lang === 'ru' ? 'Примерка' : 'Live Preview'}
                  </span>
                </div>
              </div>

              <div className="px-4 sm:px-5 pb-4 pt-3 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="flex items-end gap-3.5 -mt-12 relative z-10 min-w-0">
                  <div
                    className={`relative w-16 h-16 sm:w-20 sm:h-20 rounded-full overflow-hidden bg-[#09090B] shrink-0 ${
                      activeFrame || 'border border-white/[0.22]'
                    }`}
                  >
                    <ProxiedImage
                      src={user?.avatar_url}
                      fallbackSrc="/assets/aistudio/photo_2026-09-21_19-56-44_8c854c0f.jpg"
                      alt="Preview"
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="pb-0.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className={`text-base sm:text-lg font-sans font-medium tracking-[-0.01em] truncate max-w-full ${activeNameStyle || 'text-[#E6E8EE]'}`}>
                        {user?.display_name || user?.nickname || 'Night Apostle'}
                      </span>
                      {renderEquippedTitle(activeTitle, lang, true)}
                      {renderEquippedBadge(activeBadge, lang, true)}
                    </div>
                    <div className="text-xs text-[#949BA6] font-mono flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 min-w-0">
                      <span className="truncate max-w-[160px]">{formatHandle(user?.nickname || 'night_apostle')}</span>
                      <span className="opacity-35">·</span>
                      <span className="tabular-nums shrink-0">
                        Ур. {userLevel} · {user?.xp || 0} XP
                      </span>
                    </div>
                  </div>
                </div>

                <div className="w-32 h-1.5 rounded-full bg-white/[0.1] overflow-hidden shrink-0 self-end sm:self-center">
                  <div className={`h-full w-2/3 ${themeStyle.accentBarClass}`} />
                </div>
              </div>

              {/* Active Pinned Preview Strip */}
              {pinnedList.length > 0 && (
                <div className="px-4 sm:px-5 py-2.5 bg-black/55 border-t border-white/[0.09] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#C8CDD5] min-w-0">
                    <span className="text-[#949BA6] text-xs">
                      {lang === 'ru' ? 'В примерке:' : 'Previewing:'}
                    </span>
                    {pinnedList.map(([cat, info], idx) => (
                      <span key={cat} className="text-[#F1F3F6] font-medium">
                        {idx > 0 && <span className="text-[#949BA6] mr-2">·</span>}
                        {info.name}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPinnedPreviews({})}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#E8A5AD] hover:text-[#F1F3F6] cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{lang === 'ru' ? 'Сбросить' : 'Reset'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* 7 Category Tabs — Single-Row Horizontal Scroll */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-white/[0.1] -mx-4 px-4 sm:mx-0 sm:px-0">
              {SHOP_CATEGORIES.map((cat) => {
                const catCount = categoryCounts[cat] || 0;
                const isActive = activeCategory === cat;
                return (
                  <button
                    type="button"
                    key={cat}
                    onClick={() => setActiveCategory(cat)}
                    className={`relative shrink-0 px-3.5 min-h-[44px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                      isActive ? 'text-[#F1F3F6]' : 'text-[#949BA6] hover:text-[#F1F3F6]'
                    }`}
                  >
                    <span>{lang === 'ru' ? CATEGORY_LABELS[cat].ru : CATEGORY_LABELS[cat].en}</span>
                    <span className="text-[11px] font-mono opacity-65 tabular-nums">{catCount}</span>
                    {isActive && (
                      <span className="absolute bottom-0 left-2.5 right-2.5 h-[2px] bg-[#A8242C] rounded-full" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Rarity & Ownership Filters */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <span className="text-[#949BA6] flex items-center gap-1 mr-1 shrink-0 text-xs">
                  <Filter className="w-3 h-3" />
                  {lang === 'ru' ? 'Редкость:' : 'Rarity:'}
                </span>
                {RARITY_FILTERS.map((r) => (
                  <button
                    type="button"
                    key={r}
                    onClick={() => setRarityFilter(r)}
                    className={`shrink-0 px-2.5 min-h-[34px] rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      rarityFilter === r
                        ? 'bg-[#1B1B22] text-[#F1F3F6] border-[#A8242C]/70'
                        : 'bg-[#131318] text-[#949BA6] border-white/[0.1] hover:text-[#F1F3F6] hover:border-white/[0.18]'
                    }`}
                  >
                    {r === 'all'
                      ? lang === 'ru'
                        ? 'Все'
                        : 'All'
                      : lang === 'ru'
                        ? RARITY_CONFIG[r].labelRu
                        : RARITY_CONFIG[r].labelEn}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center bg-[#0D0D10] border border-[rgba(228,231,236,0.06)] rounded-xl p-0.5 self-start shrink-0">
                {(
                  [
                    { id: 'all', ru: 'Все', en: 'All' },
                    { id: 'available', ru: 'Доступные', en: 'Unowned' },
                    { id: 'owned', ru: 'Мои', en: 'Owned' },
                  ] as const
                ).map((f) => (
                  <button
                    type="button"
                    key={f.id}
                    onClick={() => setOwnershipFilter(f.id)}
                    className={`px-3 min-h-[32px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      ownershipFilter === f.id
                        ? 'bg-[#7A141A] text-[#E6E8EE]'
                        : 'text-[#8B919E] hover:text-[#E6E8EE]'
                    }`}
                  >
                    {lang === 'ru' ? f.ru : f.en}
                  </button>
                ))}
              </div>
            </div>

            {/* Catalog Grid */}
            {loading ? (
              <div className="py-12 text-center text-sm text-[#949BA6]">
                {lang === 'ru' ? 'Загрузка каталога предметов...' : 'Loading catalog...'}
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="py-12 text-center text-sm text-[#949BA6]">
                {lang === 'ru' ? 'По выбранным фильтрам предметов не найдено.' : 'No items match the selected filters.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredItems.map((item) => {
                  const name = lang === 'ru' ? item.name_ru : item.name_en;
                  const desc = lang === 'ru' ? item.description_ru : item.description_en;
                  const canAfford = user ? user.xp >= item.cost_xp : false;
                  const rarityMeta = RARITY_CONFIG[item.rarity] || RARITY_CONFIG.common;
                  const isPinned = pinnedPreviews[item.category]?.id === item.id;
                  const isHovered = hoverPreviews[item.category] === item.preview_value;
                  const animatedBannerItem = item.category === 'banner' && isAnimatedBanner(item.preview_value);

                  return (
                    <div
                      key={item.id}
                      onMouseEnter={() =>
                        setHoverPreviews((prev) =>
                          prev[item.category] === item.preview_value
                            ? prev
                            : { ...prev, [item.category]: item.preview_value }
                        )
                      }
                      onMouseLeave={() =>
                        setHoverPreviews((prev) => {
                          if (prev[item.category] !== item.preview_value) return prev;
                          const next = { ...prev };
                          delete next[item.category];
                          return next;
                        })
                      }
                      className={`group rounded-2xl overflow-hidden aod-gothic-card flex flex-col justify-between transition-all duration-150 ${
                        isPinned
                          ? 'border-[#A8242C] ring-1 ring-[#A8242C]/50'
                          : item.is_equipped
                            ? 'border-white/[0.28] shadow-[inset_0_1px_1px_rgba(255,255,255,0.12)]'
                            : isHovered
                              ? 'border-white/[0.22]'
                              : rarityMeta.borderClass
                      }`}
                    >
                      {/* TOP LARGE VISUAL SHOWCASE STAGE */}
                      <div className="relative h-28 sm:h-32 w-full bg-[#07070A] border-b border-[rgba(228,231,236,0.06)] overflow-hidden flex items-center justify-center p-4">
                        {/* Floating Rarity & Animated Chips */}
                        <div className="absolute top-2.5 left-2.5 right-2.5 z-20 flex items-center justify-between gap-2 pointer-events-none">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-medium border ${rarityMeta.badgeClass}`}>
                            {lang === 'ru' ? rarityMeta.labelRu : rarityMeta.labelEn}
                          </span>
                          {animatedBannerItem && (
                            <span className="px-2 py-0.5 rounded-md bg-[#7A141A]/80 border border-[#8B1E24]/60 text-[10px] font-medium text-[#E6E8EE]">
                              {lang === 'ru' ? 'Анимация' : 'Animated'}
                            </span>
                          )}
                          {item.is_equipped && (
                            <span className="px-2 py-0.5 rounded-md bg-[#121216]/90 border border-[rgba(228,231,236,0.2)] text-[10px] font-medium text-[#E6E8EE]">
                              {t('shopEquipped')}
                            </span>
                          )}
                        </div>

                        {item.category === 'title' && (
                          <div className="flex flex-col items-center gap-2 pt-3">
                            {renderEquippedTitle(item.preview_value, lang)}
                            <span className="text-[11px] text-[#7E8591] truncate max-w-[180px]">
                              {user?.display_name || user?.nickname || 'apostle'}
                            </span>
                          </div>
                        )}

                        {item.category === 'banner' && (
                          <div className="aod-preview-isolate absolute inset-0">
                            {renderProfileBanner(item.preview_value, true)}
                          </div>
                        )}

                        {item.category === 'frame' && (
                          <div className="pt-3 flex items-center justify-center">
                            <div className={`w-16 h-16 rounded-full bg-[#141418] overflow-hidden shrink-0 ${item.preview_value}`}>
                              <ProxiedImage
                                src={user?.avatar_url}
                                fallbackSrc="/assets/aistudio/photo_2026-09-21_19-56-44_8c854c0f.jpg"
                                alt=""
                                loading="lazy"
                                className="w-full h-full object-cover opacity-90"
                              />
                            </div>
                          </div>
                        )}

                        {item.category === 'name_style' && (
                          <div className="pt-3 px-2 text-center max-w-full">
                            <div className={`text-xl font-sans font-medium ${item.preview_value} truncate`}>
                              {user?.display_name || user?.nickname || 'Night Apostle'}
                            </div>
                          </div>
                        )}

                        {item.category === 'badge' && (
                          <div className="pt-3 flex items-center gap-2.5">
                            <span className="text-sm text-[#E4E7EC] font-medium truncate max-w-[140px]">
                              {user?.display_name || user?.nickname || 'apostle'}
                            </span>
                            {renderEquippedBadge(item.preview_value, lang)}
                          </div>
                        )}

                        {item.category === 'theme' && (() => {
                          const ts = getProfileThemeStyle(item.preview_value);
                          return (
                            <div className={`w-full max-w-[220px] mt-4 p-3 rounded-xl border ${ts.cardClass} space-y-2`}>
                              <div className="h-2 w-full rounded-full bg-white/[0.1] overflow-hidden">
                                <div className={`h-full w-3/4 ${ts.accentBarClass}`} />
                              </div>
                              <div className="text-[11px] font-semibold text-[#C8CDD5]">
                                {lang === 'ru' ? 'Тема профиля' : 'Profile Theme'}
                              </div>
                            </div>
                          );
                        })()}

                        {item.category === 'effect' && (
                          <div className="aod-preview-isolate absolute inset-0 bg-gradient-to-br from-[#0B0B0F] via-[#1A1A22] to-[#0B0B0F]">
                            {renderProfileEffectOverlay(item.preview_value)}
                          </div>
                        )}
                      </div>

                      {/* BODY: Title, Description, Price & Buy/Equip Footer */}
                      <div className="p-4 flex-1 flex flex-col justify-between gap-3.5">
                        <div className="space-y-1">
                          <h3 className="font-sans text-[15px] text-[#E6E8EE] font-medium tracking-[-0.01em] truncate leading-snug">
                            {name}
                          </h3>
                          <p className="text-xs text-[#7E8591] leading-relaxed line-clamp-2 min-h-[32px]">
                            {desc}
                          </p>
                        </div>

                        <div className="space-y-2.5 pt-2 border-t border-[rgba(228,231,236,0.06)]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-base font-medium text-[#E4E7EC] tabular-nums">
                              {item.cost_xp.toLocaleString()} XP
                            </span>
                            <button
                              type="button"
                              onClick={() => handleTogglePinPreview(item)}
                              title={lang === 'ru' ? 'Примерить в предпросмотре' : 'Pin in live preview'}
                              className={`px-2.5 h-8 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                                isPinned
                                  ? 'bg-[#7A141A]/30 border-[#8B1E24] text-[#E6E8EE]'
                                  : 'aod-glass-btn text-[#B4B9C4] hover:text-white'
                              }`}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>
                                {isPinned
                                  ? lang === 'ru'
                                    ? 'В примерке'
                                    : 'Active'
                                  : lang === 'ru'
                                    ? 'Примерка'
                                    : 'Try'}
                              </span>
                            </button>
                          </div>

                          {item.is_owned ? (
                            item.is_equipped ? (
                              <button
                                type="button"
                                onClick={() => handleEquipToggle(item, false)}
                                disabled={actionLoading === item.id}
                                className="w-full text-xs font-medium min-h-[38px] rounded-xl aod-glass-btn text-[#E6E8EE] hover:text-white transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                              >
                                <Check className="w-3.5 h-3.5 text-[#E6E8EE]" />
                                <span>{t('shopUnequip')}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleEquipToggle(item, true)}
                                disabled={actionLoading === item.id}
                                className="w-full text-xs font-medium min-h-[38px] rounded-xl aod-glass-btn text-[#E4E7EC] hover:border-[#8B1E24] transition-colors cursor-pointer"
                              >
                                {t('shopEquip')}
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleBuy(item)}
                              disabled={(Boolean(user) && !canAfford) || actionLoading === item.id}
                              className="w-full text-xs font-medium min-h-[38px] rounded-xl bg-[#7A141A] hover:bg-[#8B1E24] disabled:bg-white/[0.03] disabled:text-[#6E7480] disabled:border-[rgba(228,231,236,0.06)] border border-[#8B1E24]/50 disabled:cursor-not-allowed text-[#E6E8EE] transition-colors cursor-pointer"
                            >
                              {!user
                                ? lang === 'ru'
                                  ? 'Войти для покупки'
                                  : 'Sign in to buy'
                                : canAfford
                                  ? t('shopBuy')
                                  : t('insufficientXp')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
