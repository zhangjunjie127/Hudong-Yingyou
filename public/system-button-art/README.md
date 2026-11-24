# System button artwork

Nine button families are provided as transparent PNGs with `default`, `focus`,
and `pressed` states. Labels are rendered separately by the game.
`progress-track.png` and `progress-fill.png` are independent progress layers.

The artwork was generated with OpenAI gpt-image-2.6 using the user's approved
reference, then cropped and normalized with
`scripts/prepare-system-button-art.mjs`. The runtime embeds the generated
`src/shared/system-button-art.generated.ts` data so sandboxed and offline
exported games do not depend on a network URL. The original generated sheets
are local working files under `output/imagegen/system-button-presets`.
