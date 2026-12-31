// The same bundled typefaces are available offline for every exported card.
let fonts: Promise<void> | undefined;
export function loadCardFonts() {
  return (fonts ??= Promise.all(
    [
      ['Display', 'Spectral700', '700'],
      ['Sans', 'Sans500', '500'],
      ['Mono', 'Mono500', '500'],
    ].map(async ([name, file, weight]) => {
      const face = new FontFace('Year' + name, `url(/collection/year/${file}.woff2)`, { weight });
      document.fonts.add(await face.load());
    }),
  )
    .then(() => {})
    .catch(() => {
      fonts = undefined;
    }));
}
