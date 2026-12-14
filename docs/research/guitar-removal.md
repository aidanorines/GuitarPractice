# Removing the guitar from a recording

Researched 2026-12-13. **Decision: left out of the app for now.** The user chose to build the core app without it.

## Why it was left out
- **The quality is only fair.** Demucs's 6-stem model (`htdemucs_6s`), which has a guitar stem, rates guitar quality as "okay". Expect guitar bleeding through and artifacts in the other parts. No public benchmark covers guitar.
- **The main tool is barely maintained.** `facebookresearch/demucs` was archived on 2025-01-01. The author's fork, `adefossez/demucs`, takes only important bug fixes.
- **It's a heavy install.** The simplest route is Python plus PyTorch, a download of a few GB. Each song takes about a minute to process.

## If this comes back later
- Run it once per song and save the result next to the song as a "no guitar" audio file.
- Try both `htdemucs_6s` and a guitar-specific Mel-Roformer or MDX23C model, through `python-audio-separator`. Compare them on a song the user knows well.
- ONNX ports of `htdemucs_6s` exist and might run in Node through onnxruntime, with no Python. The chunking and STFT pre-processing would then have to be written in JS.
- With alphaTab, the separated track becomes the backing track. No other changes are needed.

## Sources
- [htdemucs 6-stem ONNX model card](https://huggingface.co/StemSplitio/htdemucs-6s-onnx)
- [HTDemucs 6s Core ML card](https://huggingface.co/schism-audio/htdemucs-6s-coreml)
- [MVSEP algorithms](https://mvsep.com/algorithms)
- [facebookresearch/demucs (archived)](https://github.com/facebookresearch/demucs)
- [adefossez/demucs](https://github.com/adefossez/demucs)
- [python-audio-separator](https://github.com/nomadkaraoke/python-audio-separator)
