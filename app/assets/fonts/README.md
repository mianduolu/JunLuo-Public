# Fonts

The app follows the system font by default. Optional bundled fonts live in this directory.

Included font:

- `Xiaolai-Subset.ttf`: the bundled font (about 3 MB, generated from `Xiaolai-Regular.ttf`). It covers GB2312, Latin, punctuation and every character used by the repository's text sources. Characters absent from the source font fall back to the platform font.
- `Xiaolai-Regular.ttf`: the full 21 MB source font, kept for regeneration only. It is not bundled.
- `Xiaolai-Subset.report.json`: generated coverage/size report.
- `OFL-Xiaolai.txt`: the accompanying SIL Open Font License 1.1 text.

Regenerate the subset after changing UI copy or adding a source font:

```bash
cd app
python scripts/subset-font.py
```

The script fails if any character covered by the full font is missing from the subset.

To add another selectable font:

1. Place the `.ttf` or `.otf` file in this directory and keep its license file alongside it.
2. Register its static `require(...)`, selection id, and label in `src/fonts/fontCatalog.ts`.
3. Add the family mapping in `getFontFamily(...)`.

Expo bundles font files referenced statically by the app, so dropping in a file without registering it does not expose it in settings.
