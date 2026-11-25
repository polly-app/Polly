#!/bin/zsh
# Runs the pinned HyperFrames CLI with telemetry and update checks off, using the Mac's Chrome.
export HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 HYPERFRAMES_NO_UPDATE_CHECK=1 HYPERFRAMES_SKIP_SKILLS=1
export HYPERFRAMES_BROWSER_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" PUPPETEER_SKIP_DOWNLOAD=1
export HYPERFRAMES_FFMPEG_PATH=/opt/homebrew/bin/ffmpeg HYPERFRAMES_FFPROBE_PATH=/opt/homebrew/bin/ffprobe
exec node /Users/maduriadithyavardhanreddy/Developer/motioncut-spike/engine/node_modules/hyperframes/bin/hyperframes.mjs "$@"
