// A Three.js texture from a live MediaStreamTrack (camera bubbles, the boardroom display, the
// Meeting floor's screens).

import { useEffect, useState } from "react";
import { LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, VideoTexture } from "three";

/** `ready`: the first frame is in (before that the texture draws black). */
export type LiveVideo = { texture: VideoTexture; aspect: number; ready: boolean; video: HTMLVideoElement };

export type VideoTextureOptions = {
  /**
   * Mipmaps and anisotropy, for a shared desktop seen small or at an angle (a hall screen from
   * across the room): small text stays clean instead of shimmering. A sampler setting only, so no
   * new shader program; the mip chain is rebuilt on each new frame (15 a second for a share).
   */
  sharp?: boolean;
};

/** A video texture for `track` while it is set; null otherwise. Disposed when the track changes. */
export function useVideoTexture(track: MediaStreamTrack | null, opts: VideoTextureOptions = {}): LiveVideo | null {
  const [live, setLive] = useState<LiveVideo | null>(null);
  const sharp = !!opts.sharp;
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
    if (sharp) {
      texture.generateMipmaps = true;
      texture.minFilter = LinearMipmapLinearFilter;
      texture.magFilter = LinearFilter;
      texture.anisotropy = 8;
    }
    const settings = track.getSettings();
    const first = settings.width && settings.height ? settings.width / settings.height : 16 / 9;
    let ready = false;
    let aspect = first;
    setLive({ texture, aspect, ready, video });
    const update = () => {
      if (video.videoWidth && video.videoHeight) aspect = video.videoWidth / video.videoHeight;
      if (video.readyState >= 2) ready = true;
      setLive({ texture, aspect, ready, video });
    };
    video.addEventListener("loadedmetadata", update);
    video.addEventListener("loadeddata", update);
    video.addEventListener("resize", update);
    void video.play().catch(() => {});
    return () => {
      video.removeEventListener("loadedmetadata", update);
      video.removeEventListener("loadeddata", update);
      video.removeEventListener("resize", update);
      video.pause();
      video.srcObject = null;
      texture.dispose();
      setLive(null);
    };
  }, [track, sharp]);
  return live;
}
