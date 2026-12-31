import { peek } from '../../../util/audioPlayback/mediaPool';
import { useEffect, useMemo, useRef } from '@teact';
import type { ApiMessage } from '../../../api/types';
import type { SpeechWord } from '../../../util/speech/types';
import { makeMessageTrackKeyFrom } from '../../../global/selectors/audioPlayer';
import { subscribe } from '../../../util/audioPlayback/playbackController';

export default function TimedTranscript({ message, words }: { message: ApiMessage; words: SpeechWord[] }) {
  const key = makeMessageTrackKeyFrom(message);
  const root = useRef<HTMLSpanElement>();
  const starts = useMemo(() => {
    const timed = words.every((w, i) => w.start !== undefined && (!i || w.start >= words[i - 1].start!));
    const total = words.reduce((n, w) => n + w.text.length + 1, 0);
    let offset = 0;
    return words.map((w) => {
      const position = timed ? w.start! : offset / total * (message.content.voice?.duration || 1);
      offset += w.text.length + 1;
      return position;
    });
  }, [words, message.content.voice?.duration]);
  useEffect(() => {
    let timer: number | undefined;
    let last: Element | undefined;
    const update = () => {
      window.clearTimeout(timer);
      const audio = peek(key);
      const time = audio && !audio.ended && (audio.currentTime || !audio.paused) ? audio.currentTime : -1;
      let lo = 0;
      let hi = starts.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (starts[mid] <= time) lo = mid + 1;
        else hi = mid;
      }
      const active = root.current?.children[lo - 1];
      if (active !== last) {
        last?.classList.remove('lc-speaking');
        active?.classList.add('lc-speaking');
        last = active;
      }
      if (audio && !audio.paused && !audio.ended) timer = window.setTimeout(update, 50);
    };
    const onSeek = () => update();
    let bound: HTMLMediaElement | undefined;
    const bind = () => {
      const element = peek(key);
      if (bound !== element) {
        bound?.removeEventListener('seeked', onSeek);
        bound = element;
        bound?.addEventListener('seeked', onSeek);
      }
      update();
    };
    bind();
    const rebinder = subscribe(bind);
    return () => {
      window.clearTimeout(timer);
      last?.classList.remove('lc-speaking');
      bound?.removeEventListener('seeked', onSeek);
      rebinder();
    };
  }, [key, starts]);
  return <span ref={root}>{words.map((word, i) => (
    <span key={i}>
      {i && !word.join && !words[i - 1].text.endsWith('\n') ? ' ' : ''}{word.text}
    </span>
  ))}</span>;
}
