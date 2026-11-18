// A Three.js texture from a live MediaStreamTrack (camera bubbles, the boardroom display).

import { useEffect, useState } from "react";
import { SRGBColorSpace, VideoTexture } from "three";

export type LiveVideo = { texture: VideoTexture; aspect: number };

/** A video texture for `track` while it is set; null otherwise. Disposed when the track changes. */
export function useVideoTexture(track: MediaStreamTrack | null): LiveVideo | null {
  const [live, setLive] = useState<LiveVideo | null>(null);
  useEffect(() => {
    if (!track) {
      setLive(null);
      return;
    }
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = new MediaStream([track]);
    const texture = new VideoTexture(video);
    texture.colorSpace = SRGBColorSpace;
    const settings = track.getSettings();
    const first = settings.width && settings.height ? settings.width / settings.height : 16 / 9;
    setLive({ texture, aspect: first });
    const sized = () => video.videoWidth && video.videoHeight && setLive({ texture, aspect: video.videoWidth / video.videoHeight });
    video.addEventListener("loadedmetadata", sized);
    video.addEventListener("resize", sized);
    void video.play().catch(() => {});
    return () => {
      video.removeEventListener("loadedmetadata", sized);
      video.removeEventListener("resize", sized);
      video.pause();
      video.srcObject = null;
      texture.dispose();
      setLive(null);
    };
  }, [track]);
  return live;
}
