# Video audio transcripts

Result: **no transcripts**. Windows Application Control blocked the speech tool. Nothing was bypassed.

## What was tried

1. ffmpeg (imageio-ffmpeg 9.0.2) `volumedetect` and `silencedetect` on all four files.
2. One allowed route: `openai-whisper` and CPU `torch` 2.15 in a scratch `uv` venv outside the repo.
   - The install worked.
   - `import whisper` failed: `WinError 4551`, Application Control blocked `torch\lib\torch_python.dll`.
   - Stopped there. No model was downloaded and no policy change was tried.

faster-whisper failed the same way earlier (ctranslate2 DLL). Any PyTorch or CTranslate2 route is likely blocked on this host.

## Audio check

| Video | Audio stream | Length | Mean / max volume | Speech? |
| --- | --- | --- | --- | --- |
| context1 (HeyClicky demo) | yes, AAC 48 kHz stereo | 1:49 | -21.9 / 0 dB | not confirmed (loud, with short pauses) |
| context2 (FL Studio guide) | yes | 0:17 | -25.7 / 0 dB | not confirmed |
| context3 (Logical notch) | yes | 0:55 | -14.0 / 0 dB | not confirmed |
| context4 (HeyClicky talk) | yes | 2:27 | -18.6 / 0 dB | not confirmed (a pause near the end) |

Volume tells us there is sound. It cannot tell speech from music. Nobody listened.

## Transcripts

None for any video.

## Effect on videos.md

- No change. Its notes come from on-screen captions and frames only.
- Videos 2 and 3 have sound, but their content stays unknown. Treat any claim from them as caption-only.
- To get transcripts, run Whisper on the Mac (or any host without this policy) on the four mp4s.
- Extract the audio first: `ffmpeg -i in.mp4 -vn -ac 1 -ar 16000 out.wav`.
