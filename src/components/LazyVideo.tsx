import { useEffect, useRef, useState, type VideoHTMLAttributes } from 'react';

/** Thumbnail <video> that only holds a source (and a GPU decoder) while it is near the viewport. */
export function LazyVideo({ src, ...rest }: VideoHTMLAttributes<HTMLVideoElement> & { src: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const el = ref.current;
    // dropping src alone keeps the decoded frame; load() after removing it frees the decoder
    if (el && !near && el.getAttribute('src')) {
      el.removeAttribute('src');
      el.load();
    }
  }, [near]);
  return <video ref={ref} src={near ? src : undefined} preload="metadata" {...rest} />;
}
