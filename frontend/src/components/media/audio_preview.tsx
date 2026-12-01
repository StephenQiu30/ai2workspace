export function AudioPreview({src, title}: {src: string; title: string}) {
  return <audio src={src} controls aria-label={title} className="max-w-full" />;
}
