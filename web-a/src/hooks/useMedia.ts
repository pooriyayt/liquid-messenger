import { useEffect } from '../lib/teact/teact';

import { ApiMediaFormat } from '../api/types';

import { selectIsSynced } from '../global/selectors';
import { IS_PROGRESSIVE_SUPPORTED } from '../util/browser/windowEnvironment';
import * as mediaLoader from '../util/mediaLoader';
import useSelector from './data/useSelector';
import useForceUpdate from './useForceUpdate';

const readers = new Map<string, number>();
function retain(hash: string) {
  readers.set(hash, (readers.get(hash) || 0) + 1);
  return () => {
    const left = (readers.get(hash) || 1) - 1;
    if (left) readers.set(hash, left);
    else {
      readers.delete(hash);
      const value = mediaLoader.getFromMemory(hash);
      if (typeof value !== 'string' || !value.startsWith('blob:')) return;
      setTimeout(() => {
        if (readers.has(hash) || mediaLoader.getFromMemory(hash) !== value) return;
        if (Array.from(document.querySelectorAll('img,video,audio,source')).some((el) => el.getAttribute('src') === value)) return;
        mediaLoader.release(hash);
      }, 30000);
    }
  };
}

const useMedia = (
  mediaHash: string | false | undefined,
  noLoad = false,
  mediaFormat = ApiMediaFormat.BlobUrl,
  delay?: number | false,
  cacheBuster?: number,
) => {
  const isStreaming = IS_PROGRESSIVE_SUPPORTED && mediaFormat === ApiMediaFormat.Progressive;
  const mediaData = mediaHash
    ? (isStreaming ? mediaLoader.getProgressiveUrl(mediaHash)
      : mediaLoader.getFromMemory(mediaHash)) : undefined;

  useEffect(() => mediaHash && !isStreaming ? retain(mediaHash) : undefined, [mediaHash, isStreaming]);
  const forceUpdate = useForceUpdate();
  const isSynced = useSelector(selectIsSynced);

  useEffect(() => {
    if (!noLoad && mediaHash && !mediaData) {
      const startedAt = Date.now();

      mediaLoader.fetch(mediaHash, mediaFormat).then(() => {
        const spentTime = Date.now() - startedAt;
        if (!delay || spentTime >= delay) {
          forceUpdate();
        } else {
          setTimeout(forceUpdate, delay - spentTime);
        }
      });
    }
  }, [noLoad, mediaHash, mediaData, mediaFormat, cacheBuster, delay, isSynced]);

  return mediaData;
};

export default useMedia;
