import React, { useRef, useState } from 'react';
import { useI18n } from '../context/I18nContext.js';
import { authFetch, useAuth } from '../context/AuthContext.js';
import { dispatchAchievementUnlocked } from './AchievementToast.js';
import { CrimsonRoseMark } from './CrimsonRoseMark.js';
import { safeJson } from '../utils/logic.js';
import { Send, Bot, Mail } from 'lucide-react';

export const Footer: React.FC = () => {
  const { t, lang } = useI18n();
  const { user, refresh } = useAuth();
  const [sealPulse, setSealPulse] = useState(false);
  const sealClicksRef = useRef(0);
  const sealUnlockedRef = useRef(false);

  const handleObsidianSealClick = () => {
    sealClicksRef.current += 1;
    setSealPulse(true);
    window.setTimeout(() => setSealPulse(false), 240);

    if (sealClicksRef.current >= 3 && !sealUnlockedRef.current && user) {
      sealUnlockedRef.current = true;
      authFetch('/api/achievements/easter-egg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'velvet_cipher' }),
      })
        .then((res) => (res.ok ? safeJson<any>(res, null) : null))
        .then((data) => {
          if (data?.newly_unlocked_achievements?.length > 0) {
            dispatchAchievementUnlocked(data.newly_unlocked_achievements);
            refresh();
          }
        })
        .catch(() => {
          sealUnlockedRef.current = false;
        });
    }
  };

  return (
    <footer data-nosnippet="" className="relative z-10 w-full xl:pl-16 bg-[#060608]/95 border-t border-[rgba(228,231,236,0.06)] pt-10 pb-[calc(12rem+env(safe-area-inset-bottom))] xl:pb-32 text-[#636975] text-xs transition-all">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 space-y-7">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-center gap-3.5">
            <CrimsonRoseMark size="sm" />
            <div className="space-y-1">
              <div className="aod-serif-brand text-sm sm:text-base tracking-[0.2em] text-[#E4E7EC]">
                APOSTLES OF DEATHMARRIED
              </div>
              <p className="text-xs text-[#636975]">
                {lang === 'ru'
                  ? 'Некоммерческий музыкальный архив и фан-сообщество слушателей'
                  : 'Non-commercial music archive and listener community'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="https://t.me/apostlesofdeathmarried"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-xl aod-glass-btn text-[#A8AEBA] hover:text-[#E4E7EC] text-xs font-medium hover:border-[#8B1E24]/50"
              aria-label="Telegram Channel"
            >
              <Send className="w-3.5 h-3.5 text-[#8B1E24]" />
              <span>{t('channel')}</span>
            </a>
            <a
              href="https://t.me/deathmrd_bot"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-xl aod-glass-btn text-[#A8AEBA] hover:text-[#E4E7EC] text-xs font-medium hover:border-[#8B1E24]/50"
              aria-label="Telegram Bot"
            >
              <Bot className="w-3.5 h-3.5 text-[#8B1E24]" />
              <span>{t('bot')}</span>
            </a>
            <a
              href="mailto:deathmarriedthoughts@gmail.com"
              className="inline-flex items-center gap-2 px-4 min-h-[40px] rounded-xl aod-glass-btn text-[#A8AEBA] hover:text-[#E4E7EC] text-xs font-medium hover:border-[#8B1E24]/50"
              aria-label="Email"
            >
              <Mail className="w-3.5 h-3.5 text-[#8B1E24]" />
              <span>{t('emailContact')}</span>
            </a>
          </div>
        </div>

        <div data-nosnippet="" className="pt-5 border-t border-[rgba(228,231,236,0.06)] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <p className="text-xs leading-relaxed text-[#636975] max-w-3xl">
            {t('disclaimer')}{' '}
            {lang === 'ru' ? 'DMCA и правообладателям:' : 'DMCA & copyright:'}{' '}
            deathmarriedthoughts@gmail.com.
          </p>

          <div className="inline-flex items-center gap-2 text-[11px] text-[#636975] shrink-0 tabular-nums">
            <span>© {new Date().getFullYear()} apostlesofdeathmarried.ru</span>
            <button
              type="button"
              onClick={handleObsidianSealClick}
              aria-label="Archive seal"
              className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs transition-all duration-200 cursor-pointer select-none ${
                sealPulse
                  ? 'text-[#8B1E24] scale-125'
                  : 'text-[#636975]/70 hover:text-[#8B1E24]'
              }`}
            >
              ✦
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
};
