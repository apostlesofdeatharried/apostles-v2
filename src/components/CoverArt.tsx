import React, { useState, useEffect } from 'react';
import {
  MEDIA_PROXY_CHANGED_EVENT,
  resolvePreferredMediaUrl,
  setMediaProxyPreferred,
  toProxyMediaUrl,
} from '../utils/mediaProxy.js';

interface CoverArtProps {
  title: string;
  coverUrl?: string | null;
  format?: 'album' | 'ep' | 'single' | string;
  year?: number | string;
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'full';
  hideBottomMeta?: boolean;
}

export const CoverArt: React.FC<CoverArtProps> = React.memo(({
  title,
  coverUrl,
  className = '',
}) => {
  const rawUrl = (coverUrl || '').trim();
  const [resolvedUrl, setResolvedUrl] = useState<string>(() => resolvePreferredMediaUrl(rawUrl));
  const [triedProxy, setTriedProxy] = useState<boolean>(() =>
    resolvePreferredMediaUrl(rawUrl).includes('/api/media-proxy/')
  );
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    const preferred = resolvePreferredMediaUrl(rawUrl);
    setResolvedUrl(preferred);
    setTriedProxy(preferred.includes('/api/media-proxy/'));
    setImgError(false);
  }, [rawUrl]);

  useEffect(() => {
    if (!rawUrl) return;
    const onProxyChanged = () => {
      const proxyUrl = toProxyMediaUrl(rawUrl);
      if (proxyUrl && !triedProxy && !imgError) {
        setResolvedUrl(proxyUrl);
        setTriedProxy(true);
      }
    };
    window.addEventListener(MEDIA_PROXY_CHANGED_EVENT, onProxyChanged);
    return () => window.removeEventListener(MEDIA_PROXY_CHANGED_EVENT, onProxyChanged);
  }, [rawUrl, triedProxy, imgError]);

  const hasValidArtwork = Boolean(rawUrl.length > 0 && !imgError);

  if (hasValidArtwork && resolvedUrl) {
    return (
      <div className={`relative overflow-hidden bg-[#0A0A0D] select-none ${className}`}>
        <img
          src={resolvedUrl}
          alt={title}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            if (!triedProxy) {
              const proxyUrl = toProxyMediaUrl(rawUrl);
              if (proxyUrl && proxyUrl !== resolvedUrl) {
                setMediaProxyPreferred(true);
                setTriedProxy(true);
                setResolvedUrl(proxyUrl);
                return;
              }
            }
            setImgError(true);
          }}
          className="w-full h-full object-cover select-none transition-transform duration-500 group-hover:scale-[1.03]"
        />
        <div className="absolute inset-0 ring-1 ring-inset ring-[rgba(228,231,236,0.06)] pointer-events-none" />
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden select-none bg-[#0A0A0D] ring-1 ring-inset ring-[rgba(228,231,236,0.06)] ${className}`}
      aria-label={title}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(228,231,236,0.03)_0%,rgba(8,8,11,0.96)_100%)] pointer-events-none"
      />
    </div>
  );
});

CoverArt.displayName = 'CoverArt';
