export function reactionAsset(emoji: string, animated = false) {
  const slug = Array.from(emoji.replace(/\uFE0F/g, ''), (char) => char.codePointAt(0)!.toString(16)).join('-');
  return animated ? `./telemoji/${slug}.tgs` : `./reaction-icons-v2/${slug}.png`;
}
