# Certificate typography

`NotoSansArabic-{Regular,Bold}.ttf` and `NotoSans-{Regular,Bold}.ttf` come from the [Noto fonts repository](https://github.com/notofonts/noto-fonts/tree/main/hinted/ttf) under the accompanying SIL Open Font License (`Noto-LICENSE.txt`). Their WOFF2 equivalents are losslessly compressed web copies, generated with the workspace's existing `wawoff2` development tool.

The PDFs embed font subsets. Arabic is shaped into visual presentation forms before rendering; `certificateFontkit` explicitly lays out those forms left-to-right to avoid reversing them twice. Latin runs use Noto Sans, because the Arabic typeface does not cover Latin letters.

The older `etra-sans-regular.otf` remains for compatibility, but is not used to generate new certificates: its CFF subset failed validation in Poppler and its layout could reverse mixed Arabic/Latin text.
